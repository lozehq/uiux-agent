import { createHash } from "node:crypto";
import {
  SessionRevisionConflictError,
  toPublicDesignSession,
  type DesignSessionRecord,
  type DesignSessionStore,
} from "@uiux-agent/core";
import {
  CreateDesignSessionRequestSchema,
  GenerateUiRequestSchema,
  SessionGenerateRequestSchema,
  SessionGenerationResponseSchema,
  SessionPatchRequestSchema,
  type GenerateUiRequest,
  type SessionPatchChanges,
  type SynthesizedUiOutput,
  type TenantPolicy,
  type TraceStep,
  type UiIr,
  type UiBlueprint,
} from "@uiux-agent/schema";
import type { Hono, MiddlewareHandler } from "hono";
import type { Context } from "hono";
import type { AuthVariables } from "./auth.js";
import { jsonDiagnostic, reportInternalError } from "./diagnostics.js";
import { generateUiForTenant, type GenerationServiceDeps } from "./generation-service.js";
import {
  jobAccepted,
  registerJobRoutes,
  startSessionJob,
  wantsAsync,
  type JobRunner,
  type JobServiceDeps,
} from "./job-service.js";
import type { IdempotencyClaim } from "@uiux-agent/core";

interface SessionServiceDeps {
  sessions: DesignSessionStore;
  generation: GenerationServiceDeps;
  tenantAuth: MiddlewareHandler<{ Variables: AuthVariables }>;
  /** Async job state behind `Prefer: respond-async` and the SSE status stream. */
  jobs: JobServiceDeps;
}

type Operation = "generate" | "patch";
interface OperationInfo {
  key: string;
  operation: Operation;
  fingerprint: string;
  tenantId: string;
  sessionId: string;
}

function invalidJson(c: Context): Response {
  return jsonDiagnostic(c, {
    status: 400,
    code: "ERR_GW_INVALID_JSON",
    error: "invalid_json",
    message: "Request body must be valid JSON.",
    ownerModule: "GW",
    faultDomain: "request_validation",
    retryable: false,
    suggestedAction: "Send a valid JSON object with the required request fields.",
  });
}

function validationError(c: Context, issues: unknown[]): Response {
  return jsonDiagnostic(c, {
    status: 400,
    code: "ERR_GW_VALIDATION",
    error: "validation_error",
    message: "Request parameters failed validation.",
    ownerModule: "GW",
    faultDomain: "request_validation",
    retryable: false,
    issues,
    suggestedAction: "Fix the reported request fields and retry.",
  });
}

function sessionNotFound(c: Context, namespace: string): Response {
  return jsonDiagnostic(c, {
    status: 404,
    code: "ERR_IR_SESSION_NOT_FOUND",
    error: "not_found",
    message: "Design session does not exist or is not available to this tenant.",
    ownerModule: "IR",
    faultDomain: "session",
    retryable: false,
    targetRef: { namespace },
    suggestedAction: "Create a new design session or check the session tenant and ID.",
  });
}

function revisionConflict(c: Context, namespace: string, nodeId?: string): Response {
  return jsonDiagnostic(c, {
    status: 409,
    code: "ERR_IR_REVISION_CONFLICT",
    error: "revision_conflict",
    message: "The session revision has changed. Fetch the latest revision before patching.",
    ownerModule: "IR",
    faultDomain: "concurrency",
    retryable: false,
    targetRef: { namespace, ...(nodeId ? { nodeId } : {}) },
    suggestedAction: "Fetch the latest session and retry with its current baseRevision.",
  });
}

function missingIdempotencyKey(c: Context, namespace: string): Response {
  return jsonDiagnostic(c, {
    status: 400,
    code: "ERR_IR_IDEMPOTENCY_KEY_REQUIRED",
    error: "idempotency_key_required",
    message: "Idempotency-Key is required for session generation and patch operations.",
    ownerModule: "IR",
    faultDomain: "request_validation",
    retryable: false,
    targetRef: { namespace },
    suggestedAction: "Retry with a stable Idempotency-Key for this logical operation.",
  });
}

function idempotencyConflict(c: Context, namespace: string): Response {
  return jsonDiagnostic(c, {
    status: 409,
    code: "ERR_IR_IDEMPOTENCY_CONFLICT",
    error: "idempotency_conflict",
    message: "This Idempotency-Key is already associated with a different operation or request body.",
    ownerModule: "IR",
    faultDomain: "concurrency",
    retryable: false,
    targetRef: { namespace },
    suggestedAction: "Use a new Idempotency-Key for the different operation or request body.",
  });
}

function idempotencyPending(c: Context, namespace: string): Response {
  return jsonDiagnostic(c, {
    status: 409,
    code: "ERR_IR_IDEMPOTENCY_IN_PROGRESS",
    error: "idempotency_in_progress",
    message: "The same operation is already in progress. Retry after it completes.",
    ownerModule: "IR",
    faultDomain: "concurrency",
    retryable: true,
    targetRef: { namespace },
    suggestedAction: "Retry with the same Idempotency-Key after the in-flight operation finishes.",
  });
}

function sessionBusy(c: Context, namespace: string): Response {
  return jsonDiagnostic(c, {
    status: 409,
    code: "ERR_IR_IDEMPOTENCY_IN_PROGRESS",
    error: "session_operation_in_progress",
    message: "Another operation is already in progress for this session. Retry after it completes.",
    ownerModule: "IR",
    faultDomain: "concurrency",
    retryable: true,
    targetRef: { namespace },
    suggestedAction: "Wait for the in-flight session operation to finish, then fetch the latest session and retry.",
  });
}

function activeJobLimitExceeded(c: Context, namespace: string): Response {
  return jsonDiagnostic(c, {
    status: 429,
    code: "ERR_GW_RATE_LIMITED",
    error: "rate_limited",
    message: "Too many concurrent async jobs are already in progress for this tenant.",
    ownerModule: "GW",
    faultDomain: "rate_limit",
    retryable: true,
    targetRef: { namespace },
    suggestedAction: "Wait for existing async jobs to complete before starting another.",
  });
}

function patchUnsupported(c: Context, namespace: string, nodeId: string): Response {
  return jsonDiagnostic(c, {
    status: 400,
    code: "ERR_IR_PATCH_UNSUPPORTED",
    error: "patch_unsupported",
    message: "This composer cannot guarantee deterministic node-only patching.",
    ownerModule: "IR",
    faultDomain: "session",
    retryable: false,
    targetRef: { namespace, nodeId },
    suggestedAction: "Use the deterministic session composer or regenerate with supported node overrides.",
  });
}

function sessionReadError(c: Context, error: unknown, namespace: string): Response {
  reportInternalError(c, "DATA", error);
  return jsonDiagnostic(c, {
    status: 500,
    code: "ERR_DATA_SESSION_READ",
    error: "session_read_failed",
    message: "The session state could not be loaded safely. Retry the operation.",
    ownerModule: "DATA",
    faultDomain: "persistence",
    retryable: true,
    targetRef: { namespace },
    suggestedAction: "Retry after checking the session store health.",
  });
}

function persistenceError(c: Context, error: unknown, namespace: string): Response {
  reportInternalError(c, "DATA", error);
  return jsonDiagnostic(c, {
    status: 500,
    code: "ERR_DATA_SESSION_WRITE",
    error: "session_persistence_failed",
    message: "The session state could not be persisted safely. Retry the operation.",
    ownerModule: "DATA",
    faultDomain: "persistence",
    retryable: true,
    targetRef: { namespace },
    suggestedAction: "Retry with the same operation key after checking the session store health.",
  });
}

function loadSession(
  c: Context,
  tenant: TenantPolicy,
  sessionId: string,
  deps: SessionServiceDeps,
): DesignSessionRecord | Response {
  try {
    const session = deps.sessions.getSession(tenant.tenantId, sessionId);
    if (!session) return sessionNotFound(c, "default");
    return session;
  } catch (error) {
    return sessionReadError(c, error, "default");
  }
}

function nodeNotFound(c: Context, namespace: string, nodeId: string): Response {
  return jsonDiagnostic(c, {
    status: 404,
    code: "ERR_IR_NODE_NOT_FOUND",
    error: "not_found",
    message: `UI IR node "${nodeId}" does not exist in the current session.`,
    ownerModule: "IR",
    faultDomain: "session",
    retryable: false,
    targetRef: { namespace, nodeId },
    suggestedAction: "Fetch the latest UI IR and choose an existing nodeId.",
  });
}

function buildUiIr(
  output: SynthesizedUiOutput,
  request: GenerateUiRequest,
  deps: GenerationServiceDeps,
  blueprint?: UiBlueprint,
): UiIr {
  if (blueprint) {
    return {
      layoutArchetype: blueprint.layoutArchetype,
      targetFramework: blueprint.targetFramework,
      nodes: blueprint.nodes.map((node) => {
        const override = request.nodeOverrides?.[node.componentId];
        return {
          nodeId: node.nodeId,
          componentId: node.componentId,
          title: override?.title ?? node.title,
          summary: override?.summary ?? node.summary,
          region: node.region,
          strategy: node.strategy,
          ...((override?.variant ?? node.variant) ? { variant: override?.variant ?? node.variant } : {}),
          ...((override?.instructions ?? node.instructions) ? { instructions: override?.instructions ?? node.instructions } : {}),
        };
      }),
    };
  }
  return {
    nodes: output.usedCapabilities.map((capability) => {
      const override = request.nodeOverrides?.[capability.id];
      const publicSummary = deps.discovery.getPublicSummary(request.namespace, capability.id);
      return {
        nodeId: `node-${capability.id}`,
        componentId: capability.id,
        title: override?.title ?? capability.name,
        summary: override?.summary ?? publicSummary ?? "",
      };
    }),
  };
}

function patchUiIr(
  previous: UiIr,
  nodeId: string,
  changes: SessionPatchChanges,
): UiIr {
  return {
    ...previous,
    nodes: previous.nodes.map((node) =>
      node.nodeId === nodeId ? { ...node, ...changes } : node,
    ),
  };
}

function canonicalize(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonicalize);
  if (value && typeof value === "object") {
    const sorted: Record<string, unknown> = {};
    for (const key of Object.keys(value as Record<string, unknown>).sort()) {
      const entry = (value as Record<string, unknown>)[key];
      if (entry !== undefined) {
        sorted[key] = canonicalize(entry);
      }
    }
    return sorted;
  }
  return value;
}

export function computeOperationFingerprint(operation: Operation, body: unknown): string {
  return createHash("sha256")
    .update(JSON.stringify(canonicalize({ operation, body })))
    .digest("hex");
}

/**
 * An async retry of a key that is in flight or done answers with its job
 * (202) instead of 409/201, so the caller can keep following one stream.
 */
function asyncReplay(
  c: Context,
  tenant: TenantPolicy,
  session: DesignSessionRecord,
  operation: Operation,
  key: string,
  claim: IdempotencyClaim,
  deps: SessionServiceDeps,
): Response | undefined {
  const existing = deps.jobs.jobs.findByIdempotencyKey({
    tenantId: tenant.tenantId,
    sessionId: session.sessionId,
    operation,
    key,
  });
  if (existing) return jobAccepted(c, existing, deps.jobs);
  if (claim.kind !== "replay") return undefined;
  // The job log expired but the stored result is still replayable: wrap it in a finished job.
  const stored = claim.response;
  return startSessionJob(c, deps.jobs, {
    tenant,
    sessionId: session.sessionId,
    namespace: session.namespace,
    operation,
    idempotencyKey: key,
    run: async (ctx) => ctx.json(stored, 201),
  });
}

function claimOperation(
  c: Context,
  tenant: TenantPolicy,
  session: DesignSessionRecord,
  operation: Operation,
  body: unknown,
  deps: SessionServiceDeps,
): OperationInfo | Response {
  const key = c.req.header("idempotency-key")?.trim();
  if (!key) return missingIdempotencyKey(c, session.namespace);
  const operationFingerprint = computeOperationFingerprint(operation, body);
  try {
    const claim = deps.sessions.claimIdempotency({
      tenantId: session.tenantId,
      sessionId: session.sessionId,
      key,
      operation,
      fingerprint: operationFingerprint,
    });
    if ((claim.kind === "replay" || claim.kind === "pending") && wantsAsync(c)) {
      const accepted = asyncReplay(c, tenant, session, operation, key, claim, deps);
      if (accepted) return accepted;
    }
    if (claim.kind === "replay") return c.json(claim.response, 201);
    if (claim.kind === "conflict") return idempotencyConflict(c, session.namespace);
    if (claim.kind === "pending") return idempotencyPending(c, session.namespace);
    if (claim.kind === "busy") return sessionBusy(c, session.namespace);
    if (claim.kind === "recovered") {
      if (claim.artifactId) {
        deps.generation.artifacts.delete(claim.artifactId, session.tenantId);
      }
      const restored = deps.sessions.getSession(session.tenantId, session.sessionId);
      if (!restored) return sessionNotFound(c, session.namespace);
      Object.assign(session, restored);
    }
    return {
      key,
      operation,
      fingerprint: operationFingerprint,
      tenantId: session.tenantId,
      sessionId: session.sessionId,
    };
  } catch (error) {
    return persistenceError(c, error, session.namespace);
  }
}

function failOperation(deps: SessionServiceDeps, info: OperationInfo): void {
  try {
    deps.sessions.failIdempotency({
      tenantId: info.tenantId,
      sessionId: info.sessionId,
      key: info.key,
      operation: info.operation,
      fingerprint: info.fingerprint,
    });
  } catch (error) {
    // The original operation error is more useful to the caller; log cleanup failure separately.
    console.error("[session] failed to release idempotency claim.");
  }
}

async function executeSessionGeneration(
  c: Context,
  tenant: TenantPolicy,
  session: DesignSessionRecord,
  request: GenerateUiRequest,
  baseRevision: number,
  info: OperationInfo,
  deps: SessionServiceDeps,
  patchTarget?: { nodeId: string; changes: SessionPatchChanges },
  onStage?: (stage: TraceStep["stage"]) => void,
): Promise<Response> {
  const snapshot = session;
  let committed: DesignSessionRecord | undefined;

  const compensate = (artifactId?: string): void => {
    if (committed) {
      try {
        deps.sessions.restoreSession(snapshot);
      } catch (error) {
        reportInternalError(c, "DATA", error);
      }
    }
    if (artifactId) deps.generation.artifacts.delete(artifactId, tenant.tenantId);
    failOperation(deps, info);
  };

  const result = await generateUiForTenant(c, tenant, request, deps.generation, {
    accessChecked: true,
    ...(onStage ? { onStage } : {}),
    ...(patchTarget ? {
      patch: {
        targetNodeId: patchTarget.nodeId,
        changes: patchTarget.changes,
        previousUiIr: session.uiIr,
        previousOutput: session.lastOutput,
      },
    } : {}),
    beforeArtifact: ({ artifactId, output, request: currentRequest, blueprint }) => {
      const committedRequest =
        baseRevision === 0
          ? {
              ...currentRequest,
              componentIds: output.usedCapabilities.map((capability) => capability.id),
            }
          : currentRequest;
      const uiIr = patchTarget
        ? patchUiIr(session.uiIr, patchTarget.nodeId, patchTarget.changes)
        : buildUiIr(output, committedRequest, deps.generation, blueprint);
      try {
        committed = deps.sessions.commitRevision({
          tenantId: tenant.tenantId,
          sessionId: session.sessionId,
          baseRevision,
          request: committedRequest,
          uiIr,
          artifactId,
          lastOutput: output,
          recovery: {
            operation: info.operation,
            key: info.key,
            fingerprint: info.fingerprint,
            snapshot,
          },
        });
        return undefined;
      } catch (error) {
        if (error instanceof SessionRevisionConflictError) {
          return revisionConflict(c, session.namespace, patchTarget?.nodeId);
        }
        return persistenceError(c, error, session.namespace);
      }
    },
  });

  if (result instanceof Response) {
    compensate(committed?.artifactId);
    return result;
  }
  if (!committed) {
    return persistenceError(c, new Error("Session revision was not committed."), session.namespace);
  }

  try {
    const response = SessionGenerationResponseSchema.parse({
      sessionId: session.sessionId,
      revision: committed.revision,
      uiIr: committed.uiIr,
      generation: result.response,
    });
    const delivered = deps.sessions.completeSessionOperation({
      tenantId: tenant.tenantId,
      sessionId: session.sessionId,
      revision: committed.revision,
      previewUrl: result.response.previewUrl,
      expiresAt: result.response.expiresAt,
      key: info.key,
      operation: info.operation,
      fingerprint: info.fingerprint,
      response,
    });
    return c.json({ ...response, uiIr: delivered.uiIr }, 201);
  } catch (error) {
    compensate(committed.artifactId);
    return error instanceof SessionRevisionConflictError
      ? revisionConflict(c, session.namespace, patchTarget?.nodeId)
      : persistenceError(c, error, session.namespace);
  }
}

function guardSessionAccess(
  c: Context,
  tenant: TenantPolicy,
  namespace: string,
  deps: SessionServiceDeps,
): Response | undefined {
  const nsCheck = deps.generation.guard.checkNamespace(tenant, namespace);
  if (!nsCheck.allowed) {
    return jsonDiagnostic(c, {
      status: nsCheck.statusCode ?? 403,
      code: "ERR_GW_NAMESPACE_FORBIDDEN",
      error: "forbidden",
      message: nsCheck.reason ?? "Namespace access is forbidden.",
      ownerModule: "GW",
      faultDomain: "tenant_isolation",
      retryable: false,
      targetRef: { namespace },
      suggestedAction: "Use an authorized namespace or request tenant access.",
    });
  }
  const rateCheck = deps.generation.guard.checkRateLimit(tenant, namespace);
  if (!rateCheck.allowed) {
    return jsonDiagnostic(c, {
      status: rateCheck.statusCode ?? 429,
      code: "ERR_GW_RATE_LIMITED",
      error: "rate_limited",
      message: rateCheck.reason ?? "Rate limit exceeded.",
      ownerModule: "GW",
      faultDomain: "rate_limit",
      retryable: true,
      targetRef: { namespace },
      suggestedAction: "Retry after the current rate-limit window or reduce request frequency.",
    });
  }
  return undefined;
}

export function registerSessionRoutes(
  app: Hono<{ Variables: AuthVariables }>,
  deps: SessionServiceDeps,
): void {
  app.post("/v1/sessions", deps.tenantAuth, async (c) => {
    const tenant = c.get("tenant");
    let rawBody: unknown;
    try {
      rawBody = await c.req.json();
    } catch {
      return invalidJson(c);
    }
    const parsed = CreateDesignSessionRequestSchema.safeParse(rawBody);
    if (!parsed.success) return validationError(c, parsed.error.issues);

    const blocked = guardSessionAccess(c, tenant, parsed.data.namespace, deps);
    if (blocked) return blocked;

    try {
      const session = deps.sessions.createSession({
        tenantId: tenant.tenantId,
        namespace: parsed.data.namespace,
      });
      return c.json(toPublicDesignSession(session), 201);
    } catch (error) {
      return persistenceError(c, error, parsed.data.namespace);
    }
  });

  app.get("/v1/sessions/:id", deps.tenantAuth, (c) => {
    const tenant = c.get("tenant");
    const session = loadSession(c, tenant, c.req.param("id"), deps);
    if (session instanceof Response) return session;
    const blocked = guardSessionAccess(c, tenant, session.namespace, deps);
    if (blocked) return blocked;
    return c.json(toPublicDesignSession(session));
  });

  app.post("/v1/sessions/:id/generate", deps.tenantAuth, async (c) => {
    const tenant = c.get("tenant");
    const session = loadSession(c, tenant, c.req.param("id"), deps);
    if (session instanceof Response) return session;
    const blocked = guardSessionAccess(c, tenant, session.namespace, deps);
    if (blocked) return blocked;

    let rawBody: unknown;
    try {
      rawBody = await c.req.json();
    } catch {
      return invalidJson(c);
    }
    const parsed = SessionGenerateRequestSchema.safeParse(rawBody);
    if (!parsed.success) return validationError(c, parsed.error.issues);
    const requestParsed = GenerateUiRequestSchema.safeParse({
      ...parsed.data,
      namespace: session.namespace,
    });
    if (!requestParsed.success) return validationError(c, requestParsed.error.issues);

    const claimed = claimOperation(c, tenant, session, "generate", parsed.data, deps);
    if (claimed instanceof Response) return claimed;
    const info = { ...claimed, tenantId: tenant.tenantId, sessionId: session.sessionId };

    if (session.revision !== 0) {
      failOperation(deps, info);
      return revisionConflict(c, session.namespace);
    }

    const run: JobRunner = (ctx, onStage) =>
      executeSessionGeneration(ctx, tenant, session, requestParsed.data, 0, info, deps, undefined, onStage);
    if (wantsAsync(c)) {
      if (deps.jobs.jobs.isAtActiveLimit(tenant.tenantId)) {
        failOperation(deps, info);
        return activeJobLimitExceeded(c, session.namespace);
      }
      return startSessionJob(c, deps.jobs, {
        tenant,
        sessionId: session.sessionId,
        namespace: session.namespace,
        operation: "generate",
        idempotencyKey: info.key,
        run,
      });
    }
    return run(c);
  });

  app.post("/v1/sessions/:id/patch", deps.tenantAuth, async (c) => {
    const tenant = c.get("tenant");
    const session = loadSession(c, tenant, c.req.param("id"), deps);
    if (session instanceof Response) return session;
    const blocked = guardSessionAccess(c, tenant, session.namespace, deps);
    if (blocked) return blocked;

    let rawBody: unknown;
    try {
      rawBody = await c.req.json();
    } catch {
      return invalidJson(c);
    }
    const parsed = SessionPatchRequestSchema.safeParse(rawBody);
    if (!parsed.success) return validationError(c, parsed.error.issues);
    const patch = parsed.data;
    const claimed = claimOperation(c, tenant, session, "patch", patch, deps);
    if (claimed instanceof Response) return claimed;
    const info = { ...claimed, tenantId: tenant.tenantId, sessionId: session.sessionId };

    if (session.revision !== patch.baseRevision) {
      failOperation(deps, info);
      return revisionConflict(c, session.namespace, patch.nodeId);
    }
    const target = session.uiIr.nodes.find((node) => node.nodeId === patch.nodeId);
    if (!target || !session.generateRequest) {
      failOperation(deps, info);
      return nodeNotFound(c, session.namespace, patch.nodeId);
    }
    if (
      deps.generation.composer.mode !== "deterministic" &&
      typeof deps.generation.composer.patchNode !== "function"
    ) {
      failOperation(deps, info);
      return patchUnsupported(c, session.namespace, patch.nodeId);
    }

    const previous = session.generateRequest.nodeOverrides?.[target.componentId] ?? {};
    const request: GenerateUiRequest = {
      ...session.generateRequest,
      nodeOverrides: {
        ...(session.generateRequest.nodeOverrides ?? {}),
        [target.componentId]: { ...previous, ...patch.changes },
      },
    };
    const run: JobRunner = (ctx, onStage) =>
      executeSessionGeneration(
        ctx,
        tenant,
        session,
        request,
        patch.baseRevision,
        info,
        deps,
        { nodeId: patch.nodeId, changes: patch.changes },
        onStage,
      );
    if (wantsAsync(c)) {
      if (deps.jobs.jobs.isAtActiveLimit(tenant.tenantId)) {
        failOperation(deps, info);
        return activeJobLimitExceeded(c, session.namespace);
      }
      return startSessionJob(c, deps.jobs, {
        tenant,
        sessionId: session.sessionId,
        namespace: session.namespace,
        operation: "patch",
        idempotencyKey: info.key,
        run,
      });
    }
    return run(c);
  });

  registerJobRoutes(app, {
    ...deps.jobs,
    tenantAuth: deps.tenantAuth,
    guardAccess: (c, tenant, namespace) => guardSessionAccess(c, tenant, namespace, deps),
  });
}
