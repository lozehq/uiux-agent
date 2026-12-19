import { InMemoryJobStore, type JobRecord } from "@uiux-agent/core";
import {
  DiagnosticEnvelopeSchema,
  JobHandleSchema,
  JobStatusResponseSchema,
  SessionGenerationResponseSchema,
  type JobEvent,
  type JobHandle,
  type JobOperation,
  type JobStage,
  type JobStatusResponse,
  type TenantPolicy,
  type TraceStep,
  isTerminalJobEvent,
} from "@uiux-agent/schema";
import { Context, type Hono, type MiddlewareHandler } from "hono";
import { streamSSE } from "hono/streaming";
import type { AuthVariables } from "./auth.js";
import { jsonDiagnostic, reportInternalError } from "./diagnostics.js";

type AppContext = Context<{ Variables: AuthVariables }>;

export interface JobServiceDeps {
  jobs: InMemoryJobStore;
  publicBaseUrl?: string;
  /** Interval between SSE keep-alive comments while a job is still running. */
  heartbeatMs?: number;
  /** Reconnect delay suggested to EventSource clients via the SSE `retry` field. */
  retryMs?: number;
}

/** Runs one session operation and returns the same Response the sync endpoint would. */
export type JobRunner = (
  c: AppContext,
  onStage?: (stage: TraceStep["stage"]) => void,
) => Promise<Response>;

/** RFC 7240 `Prefer: respond-async` switches session generate/patch to a 202 job. */
export function wantsAsync(c: Context): boolean {
  return /(?:^|[,;\s])respond-async(?:$|[,;\s])/i.test(c.req.header("prefer") ?? "");
}

/** Internal trace stages mapped to the public SSE stages and their progress percent. */
const STAGE_PROGRESS: Partial<Record<TraceStep["stage"], { stage: JobStage; percent: number }>> = {
  request: { stage: "understand", percent: 5 },
  retrieval: { stage: "match", percent: 20 },
  plan: { stage: "plan", percent: 35 },
  compatibility: { stage: "resolve", percent: 50 },
  closure: { stage: "resolve", percent: 55 },
  synthesis: { stage: "compose", percent: 65 },
  compile: { stage: "engineer", percent: 80 },
  "leak-gate": { stage: "engineer", percent: 85 },
};

function baseUrl(deps: JobServiceDeps): string {
  return deps.publicBaseUrl?.replace(/\/$/, "") ?? "";
}

function toHandle(job: JobRecord, deps: JobServiceDeps): JobHandle {
  const base = baseUrl(deps);
  return JobHandleSchema.parse({
    jobId: job.jobId,
    sessionId: job.sessionId,
    operation: job.operation,
    status: job.status,
    statusUrl: `${base}/v1/jobs/${job.jobId}`,
    eventsUrl: `${base}/v1/jobs/${job.jobId}/events`,
    createdAt: job.createdAt,
  });
}

function toStatus(job: JobRecord, deps: JobServiceDeps): JobStatusResponse {
  return JobStatusResponseSchema.parse({
    ...toHandle(job, deps),
    updatedAt: job.updatedAt,
    lastEventId: String(job.events.length),
    ...(job.stage ? { stage: job.stage } : {}),
    ...(job.percent !== undefined ? { percent: job.percent } : {}),
    ...(job.revision !== undefined ? { revision: job.revision } : {}),
    ...(job.result ? { result: job.result } : {}),
    ...(job.httpStatus !== undefined ? { httpStatus: job.httpStatus } : {}),
    ...(job.error ? { error: job.error } : {}),
  });
}

export function jobAccepted(c: Context, job: JobRecord, deps: JobServiceDeps): Response {
  const handle = toHandle(job, deps);
  c.header("Location", handle.statusUrl);
  c.header("Preference-Applied", "respond-async");
  return c.json(handle, 202);
}

/**
 * Creates a job, answers HTTP 202 at once and runs the operation after the
 * response. The run gets a detached context (same tenant and traceId) because
 * the request context is finished by then.
 */
export function startSessionJob(
  c: AppContext,
  deps: JobServiceDeps,
  input: {
    tenant: TenantPolicy;
    sessionId: string;
    namespace: string;
    operation: JobOperation;
    idempotencyKey: string;
    run: JobRunner;
  },
): Response {
  // traceId is set by traceIdMiddleware outside the typed AuthVariables.
  const traceValue: unknown = (c as Context).get("traceId");
  const traceId = typeof traceValue === "string" ? traceValue : "";
  const job = deps.jobs.create({
    tenantId: input.tenant.tenantId,
    sessionId: input.sessionId,
    namespace: input.namespace,
    operation: input.operation,
    idempotencyKey: input.idempotencyKey,
    traceId: traceId || "trc_unknown",
  });
  const detached = new Context<{ Variables: AuthVariables }>(c.req.raw);
  detached.set("tenant", input.tenant);
  if (traceId) (detached as Context).set("traceId", traceId);
  setImmediate(() => {
    void runJob(detached, deps, job, input.run);
  });
  return jobAccepted(c, job, deps);
}

async function runJob(c: AppContext, deps: JobServiceDeps, job: JobRecord, run: JobRunner): Promise<void> {
  const tenantId = job.tenantId;
  let lastPercent = 0;
  const onStage = (traceStage: TraceStep["stage"]): void => {
    const mapped = STAGE_PROGRESS[traceStage];
    if (!mapped || mapped.percent <= lastPercent) return;
    lastPercent = mapped.percent;
    deps.jobs.append(tenantId, job.jobId, {
      type: "stage.progress",
      data: { jobId: job.jobId, stage: mapped.stage, percent: mapped.percent, traceId: job.traceId },
    });
  };

  let response: Response;
  try {
    response = await run(c, onStage);
  } catch (error) {
    reportInternalError(c, "IR", error);
    response = internalJobError(c, job.namespace);
  }
  await finishJob(c, deps, job, response);
}

async function finishJob(c: AppContext, deps: JobServiceDeps, job: JobRecord, response: Response): Promise<void> {
  let body: unknown;
  try {
    body = await response.json();
  } catch {
    body = undefined;
  }
  if (response.status === 201) {
    const parsed = SessionGenerationResponseSchema.safeParse(body);
    if (parsed.success) {
      const result = parsed.data;
      deps.jobs.append(job.tenantId, job.jobId, {
        type: "preview.ready",
        data: {
          jobId: job.jobId,
          sessionId: result.sessionId,
          revision: result.revision,
          artifactId: result.generation.artifactId,
          previewUrl: result.generation.previewUrl,
          expiresAt: result.generation.expiresAt,
          uiIrNodes: result.uiIr.nodes,
        },
      });
      deps.jobs.append(job.tenantId, job.jobId, {
        type: "job.completed",
        data: { jobId: job.jobId, sessionId: result.sessionId, revision: result.revision, result },
      });
      return;
    }
    reportInternalError(c, "IR", new Error("Async job produced an invalid session response."));
    return finishJob(c, deps, job, internalJobError(c, job.namespace));
  }

  const envelope = DiagnosticEnvelopeSchema.safeParse(body);
  const failure = envelope.success
    ? { httpStatus: clampStatus(response.status), error: envelope.data }
    : {
        httpStatus: 500,
        error: DiagnosticEnvelopeSchema.parse(await internalJobError(c, job.namespace).json()),
      };
  deps.jobs.append(job.tenantId, job.jobId, {
    type: "job.failed",
    data: { jobId: job.jobId, sessionId: job.sessionId, ...failure },
  });
}

function clampStatus(status: number): number {
  return status >= 400 && status <= 599 ? status : 500;
}

function internalJobError(c: Context, namespace: string): Response {
  return jsonDiagnostic(c, {
    status: 500,
    code: "ERR_GW_INTERNAL",
    error: "internal_error",
    message: "The async session job stopped unexpectedly.",
    ownerModule: "IR",
    faultDomain: "internal",
    retryable: true,
    targetRef: { namespace },
    suggestedAction: "Retry the operation with the same Idempotency-Key.",
  });
}

function jobNotFound(c: Context, jobId: string): Response {
  return jsonDiagnostic(c, {
    status: 404,
    code: "ERR_IR_JOB_NOT_FOUND",
    error: "not_found",
    message: "Job does not exist, has expired, or is not available to this tenant.",
    ownerModule: "IR",
    faultDomain: "session",
    retryable: false,
    targetRef: { jobId },
    suggestedAction: "Read the session with GET /v1/sessions/:id or start a new operation.",
  });
}

function invalidLastEventId(c: Context, jobId: string): Response {
  return jsonDiagnostic(c, {
    status: 400,
    code: "ERR_GW_VALIDATION",
    error: "validation_error",
    message: "Last-Event-ID must be a non-negative integer event id from this job's stream.",
    ownerModule: "GW",
    faultDomain: "request_validation",
    retryable: false,
    targetRef: { jobId, field: "Last-Event-ID" },
    suggestedAction: "Send the id of the last event you received, or omit the header to replay from the start.",
  });
}

export function registerJobRoutes(
  app: Hono<{ Variables: AuthVariables }>,
  deps: JobServiceDeps & {
    tenantAuth: MiddlewareHandler<{ Variables: AuthVariables }>;
    guardAccess: (c: Context, tenant: TenantPolicy, namespace: string) => Response | undefined;
  },
): void {
  const heartbeatMs = deps.heartbeatMs ?? 15_000;
  const retryMs = deps.retryMs ?? 3_000;

  app.get("/v1/jobs/:jobId", deps.tenantAuth, (c) => {
    const tenant = c.get("tenant");
    const jobId = c.req.param("jobId");
    const job = deps.jobs.get(tenant.tenantId, jobId);
    if (!job) return jobNotFound(c, jobId);
    const blocked = deps.guardAccess(c, tenant, job.namespace);
    if (blocked) return blocked;
    return c.json(toStatus(job, deps));
  });

  app.get("/v1/jobs/:jobId/events", deps.tenantAuth, (c) => {
    const tenant = c.get("tenant");
    const jobId = c.req.param("jobId");
    const job = deps.jobs.get(tenant.tenantId, jobId);
    if (!job) return jobNotFound(c, jobId);
    const blocked = deps.guardAccess(c, tenant, job.namespace);
    if (blocked) return blocked;

    const rawLastId = c.req.header("last-event-id")?.trim();
    if (rawLastId !== undefined && rawLastId !== "" && !/^\d{1,9}$/.test(rawLastId)) {
      return invalidLastEventId(c, jobId);
    }
    const lastEventId = rawLastId ? Number(rawLastId) : 0;
    c.header("X-Accel-Buffering", "no");

    return streamSSE(c, async (stream) => {
      let lastSent = lastEventId;
      let writes: Promise<void> = Promise.resolve();
      let finish: () => void = () => undefined;
      const finished = new Promise<void>((resolve) => {
        finish = resolve;
      });

      const send = (event: JobEvent): void => {
        writes = writes.then(async () => {
          const seq = Number(event.id);
          if (seq <= lastSent || stream.aborted) return;
          lastSent = seq;
          await stream.writeSSE({ id: event.id, event: event.type, data: JSON.stringify(event.data) });
        });
        if (isTerminalJobEvent(event)) finish();
      };

      // Subscribe before replaying so no event falls between the two; `send` drops duplicates.
      const unsubscribe = deps.jobs.subscribe(tenant.tenantId, jobId, send);
      const heartbeat = setInterval(() => {
        writes = writes.then(async () => {
          if (!stream.aborted) await stream.write(": keep-alive\n\n");
        });
      }, heartbeatMs);
      stream.onAbort(() => finish());

      try {
        await stream.write(`retry: ${retryMs}\n\n`);
        for (const event of deps.jobs.eventsAfter(tenant.tenantId, jobId, lastEventId)) send(event);
        const current = deps.jobs.get(tenant.tenantId, jobId);
        if (!current || current.status === "succeeded" || current.status === "failed") finish();
        await finished;
        await writes;
      } finally {
        clearInterval(heartbeat);
        unsubscribe();
      }
    });
  });
}
