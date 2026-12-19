import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  DeterministicTemplateComposer,
  PreviewArtifactStore,
  type UiComposerEngine,
} from "@uiux-agent/composer";
import {
  HybridRetriever,
  InMemoryJobStore,
  SqliteDesignSessionStore,
  SqliteRegistryStore,
} from "@uiux-agent/core";
import { HeuristicComponentEnricher, ingestComponentDirectory } from "@uiux-agent/ingest";
import {
  DesignSessionSchema,
  DiagnosticEnvelopeSchema,
  JobEventSchema,
  JobHandleSchema,
  JobStatusResponseSchema,
  SessionGenerationResponseSchema,
  type JobEvent,
  type TenantPolicy,
} from "@uiux-agent/schema";
import { UiuxApiError, UiuxCloudClient, parseSseStream } from "@uiux-agent/sdk";
import { createUiuxApp } from "@uiux-agent/server";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const here = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(here, "..");
const fixturesComponentsDir = path.join(rootDir, "fixtures", "components");
const fixturesTokensFile = path.join(rootDir, "fixtures", "tokens", "design-tokens.json");
const ADMIN_KEY = "sse-admin-key-0123456789abcdef";
const SIGNING_SECRET = "sse-signing-secret-0123456789abcdef";
const TENANT_KEY = "sk_sse_tenant_a_0123456789";
const OTHER_TENANT_KEY = "sk_sse_tenant_b_0123456789";
const BASE = "http://uiux.sse";

const TENANTS: TenantPolicy[] = [
  {
    tenantId: "sse-tenant-a",
    apiKey: TENANT_KEY,
    namespaces: ["default"],
    allowSpecializedExport: false,
    maxRequestsPerMinute: 500,
    maxUniqueComponentsPerHour: 50,
  },
  {
    tenantId: "sse-tenant-b",
    apiKey: OTHER_TENANT_KEY,
    namespaces: ["default"],
    allowSpecializedExport: false,
    maxRequestsPerMinute: 500,
    maxUniqueComponentsPerHour: 50,
  },
];

const GENERATE_BODY = {
  prompt: "Build a polished AI product page",
  componentIds: ["aurora-hero-stage", "spotlight-bento"],
  deliveryMode: "hosted-bundle",
};

/** Lets a test hold the composer mid-run to watch events arrive live. */
class Gate {
  private release: () => void = () => undefined;
  private promise: Promise<void> = Promise.resolve();
  close(): void {
    this.promise = new Promise((resolve) => {
      this.release = resolve;
    });
  }
  open(): void {
    this.release();
  }
  wait(): Promise<void> {
    return this.promise;
  }
}

async function readEvents(response: Response): Promise<{ events: JobEvent[]; raw: string }> {
  const raw = await response.clone().text();
  const events: JobEvent[] = [];
  for await (const message of parseSseStream(response.body!)) {
    if (!message.event) continue;
    events.push(JobEventSchema.parse({ id: message.id, type: message.event, data: JSON.parse(message.data) }));
  }
  return { events, raw };
}

describe("Step 10: async session jobs with SSE status push", () => {
  let registry: SqliteRegistryStore;
  let retriever: HybridRetriever;
  let sessions: SqliteDesignSessionStore;
  let jobs: InMemoryJobStore;
  let app: ReturnType<typeof createUiuxApp>;
  let failingApp: ReturnType<typeof createUiuxApp>;
  let failingSessions: SqliteDesignSessionStore;
  const gate = new Gate();
  let composerCalls = 0;

  beforeAll(async () => {
    registry = new SqliteRegistryStore(":memory:");
    retriever = new HybridRetriever(registry);
    await ingestComponentDirectory({
      sourceDir: fixturesComponentsDir,
      tokensFile: fixturesTokensFile,
      namespace: "default",
      store: registry,
      enricher: new HeuristicComponentEnricher(),
    });
    const delegate = new DeterministicTemplateComposer();
    const composer: UiComposerEngine = {
      mode: "deterministic",
      compose: async (input) => {
        composerCalls += 1;
        await gate.wait();
        return delegate.compose(input);
      },
    };
    sessions = new SqliteDesignSessionStore(":memory:");
    jobs = new InMemoryJobStore();
    app = createUiuxApp({
      store: registry,
      retriever,
      composer,
      sessionStore: sessions,
      artifactStore: new PreviewArtifactStore(),
      jobStore: jobs,
      jobHeartbeatMs: 20,
      tenants: TENANTS,
      adminKey: ADMIN_KEY,
      signingSecret: SIGNING_SECRET,
      publicBaseUrl: BASE,
    });

    failingSessions = new SqliteDesignSessionStore(":memory:");
    failingApp = createUiuxApp({
      store: registry,
      retriever,
      composer: {
        mode: "deterministic",
        compose: async () => {
          throw new Error("synthetic synth crash at C:\\Users\\dev\\vault\\secret.tsx");
        },
      },
      sessionStore: failingSessions,
      tenants: TENANTS,
      adminKey: ADMIN_KEY,
      signingSecret: SIGNING_SECRET,
      publicBaseUrl: BASE,
    });
  });

  afterAll(() => {
    registry.close();
    sessions.close();
    failingSessions.close();
  });

  function request(
    target: typeof app,
    method: string,
    url: string,
    options: { body?: unknown; key?: string; idempotencyKey?: string; headers?: Record<string, string> } = {},
  ): Promise<Response> {
    const headers: Record<string, string> = {
      authorization: `Bearer ${options.key ?? TENANT_KEY}`,
      "content-type": "application/json",
      ...(options.headers ?? {}),
    };
    if (options.idempotencyKey) headers["idempotency-key"] = options.idempotencyKey;
    return Promise.resolve(
      target.request(url, {
        method,
        headers,
        ...(options.body === undefined ? {} : { body: JSON.stringify(options.body) }),
      }),
    );
  }

  async function createSession(target = app) {
    const response = await request(target, "POST", "/v1/sessions", { body: { namespace: "default" } });
    expect(response.status).toBe(201);
    return DesignSessionSchema.parse(await response.json());
  }

  function startAsyncGenerate(sessionId: string, idempotencyKey: string, target = app) {
    return request(target, "POST", `/v1/sessions/${sessionId}/generate`, {
      body: GENERATE_BODY,
      idempotencyKey,
      headers: { prefer: "respond-async" },
    });
  }

  function inProcessFetch(target = app): typeof fetch {
    return (async (input: string | URL | Request, init?: RequestInit) => {
      const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
      return target.request(`${url.pathname}${url.search}`, init);
    }) as typeof fetch;
  }

  it("answers 202 with a job handle and streams progress, preview.ready and job.completed", async () => {
    const session = await createSession();
    const accepted = await startAsyncGenerate(session.sessionId, "sse-generate-1");
    expect(accepted.status).toBe(202);
    expect(accepted.headers.get("preference-applied")).toBe("respond-async");
    const handle = JobHandleSchema.parse(await accepted.json());
    expect(accepted.headers.get("location")).toBe(handle.statusUrl);
    expect(handle).toMatchObject({ sessionId: session.sessionId, operation: "generate" });
    expect(handle.eventsUrl).toBe(`${BASE}/v1/jobs/${handle.jobId}/events`);

    const stream = await request(app, "GET", `/v1/jobs/${handle.jobId}/events`);
    expect(stream.status).toBe(200);
    expect(stream.headers.get("content-type")).toContain("text/event-stream");
    const { events, raw } = await readEvents(stream);

    expect(raw).toMatch(/^retry: \d+/);
    expect(events.map((event) => event.id)).toEqual(events.map((_, index) => String(index + 1)));
    const progress = events.filter((event) => event.type === "stage.progress");
    expect(progress.length).toBeGreaterThanOrEqual(3);
    const percents = progress.map((event) => (event.type === "stage.progress" ? event.data.percent : 0));
    expect([...percents].sort((a, b) => a - b)).toEqual(percents);
    expect(new Set(percents).size).toBe(percents.length);
    expect(progress.map((event) => event.type === "stage.progress" && event.data.stage)).toContain("understand");

    const types = events.map((event) => event.type);
    expect(types.slice(-2)).toEqual(["preview.ready", "job.completed"]);
    const completed = events.at(-1);
    if (completed?.type !== "job.completed") throw new Error("missing job.completed");
    const result = SessionGenerationResponseSchema.parse(completed.data.result);
    expect(result.revision).toBe(1);
    const ready = events.at(-2);
    if (ready?.type !== "preview.ready") throw new Error("missing preview.ready");
    expect(ready.data.previewUrl).toBe(result.generation.previewUrl);
    expect(ready.data.uiIrNodes.map((node) => node.nodeId)).toEqual(result.uiIr.nodes.map((node) => node.nodeId));

    // Stream carries only public data: no vault source, sentinels or private paths.
    expect(raw).not.toContain("VAULT_PROPRIETARY_KERNEL_SENTINEL");
    expect(raw).not.toContain("@vault");
    expect(raw).not.toContain("sourceFiles");
    expect(raw).not.toContain("extensionGuide");

    // Polling stays available and agrees with the stream.
    const polled = JobStatusResponseSchema.parse(await (await request(app, "GET", `/v1/jobs/${handle.jobId}`)).json());
    expect(polled).toMatchObject({ status: "succeeded", percent: 100, revision: 1, lastEventId: String(events.length) });
    expect(polled.result?.generation.artifactId).toBe(result.generation.artifactId);
    const current = DesignSessionSchema.parse(await (await request(app, "GET", `/v1/sessions/${session.sessionId}`)).json());
    expect(current.revision).toBe(1);
    expect(current.artifactId).toBe(result.generation.artifactId);

    // The internal decision record is still written for async runs.
    const trace = await app.request(`/admin/artifacts/${result.generation.artifactId}/trace`, {
      headers: { "x-admin-key": ADMIN_KEY },
    });
    expect(trace.status).toBe(200);
  });

  it("resumes from Last-Event-ID and rejects a malformed one", async () => {
    const session = await createSession();
    const handle = JobHandleSchema.parse(await (await startAsyncGenerate(session.sessionId, "sse-resume-1")).json());
    const full = await readEvents(await request(app, "GET", `/v1/jobs/${handle.jobId}/events`));
    expect(full.events.length).toBeGreaterThan(3);

    const resumed = await readEvents(
      await request(app, "GET", `/v1/jobs/${handle.jobId}/events`, { headers: { "last-event-id": "2" } }),
    );
    expect(resumed.events.map((event) => event.id)).toEqual(full.events.slice(2).map((event) => event.id));
    expect(resumed.events.at(-1)?.type).toBe("job.completed");

    const caughtUp = await readEvents(
      await request(app, "GET", `/v1/jobs/${handle.jobId}/events`, { headers: { "last-event-id": "999" } }),
    );
    expect(caughtUp.events).toEqual([]);

    const bad = await request(app, "GET", `/v1/jobs/${handle.jobId}/events`, { headers: { "last-event-id": "abc" } });
    expect(bad.status).toBe(400);
    expect(DiagnosticEnvelopeSchema.parse(await bad.json())).toMatchObject({ code: "ERR_GW_VALIDATION", ownerModule: "GW" });
  });

  it("keeps jobs tenant-isolated and behind API key auth", async () => {
    const session = await createSession();
    const handle = JobHandleSchema.parse(await (await startAsyncGenerate(session.sessionId, "sse-isolation-1")).json());
    await readEvents(await request(app, "GET", `/v1/jobs/${handle.jobId}/events`));

    for (const url of [`/v1/jobs/${handle.jobId}`, `/v1/jobs/${handle.jobId}/events`]) {
      const other = await request(app, "GET", url, { key: OTHER_TENANT_KEY });
      expect(other.status).toBe(404);
      const error = DiagnosticEnvelopeSchema.parse(await other.json());
      expect(error).toMatchObject({ code: "ERR_IR_JOB_NOT_FOUND", ownerModule: "IR" });
      expect(JSON.stringify(error)).not.toContain(session.sessionId);

      const anonymous = await app.request(url);
      expect(anonymous.status).toBe(401);
    }
  });

  it("pushes events live while the job runs, with keep-alive comments", async () => {
    const session = await createSession();
    gate.close();
    try {
      const handle = JobHandleSchema.parse(await (await startAsyncGenerate(session.sessionId, "sse-live-1")).json());
      const stream = await request(app, "GET", `/v1/jobs/${handle.jobId}/events`);
      const reader = stream.body!.getReader();
      const decoder = new TextDecoder();
      let seen = "";
      while (!seen.includes(": keep-alive")) {
        const { value, done } = await reader.read();
        if (done) throw new Error("stream closed before the job finished");
        seen += decoder.decode(value, { stream: true });
      }
      expect(seen).not.toContain("event: job.completed");
      const running = JobStatusResponseSchema.parse(await (await request(app, "GET", `/v1/jobs/${handle.jobId}`)).json());
      expect(["queued", "running"]).toContain(running.status);

      gate.open();
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        seen += decoder.decode(value, { stream: true });
      }
      expect(seen).toContain("event: preview.ready");
      expect(seen).toContain("event: job.completed");
    } finally {
      gate.open();
    }
  });

  it("returns the same job for an async retry and a 201 replay for a sync retry", async () => {
    const session = await createSession();
    gate.close();
    let first;
    try {
      first = JobHandleSchema.parse(await (await startAsyncGenerate(session.sessionId, "sse-idem-1")).json());
      const inFlight = await startAsyncGenerate(session.sessionId, "sse-idem-1");
      expect(inFlight.status).toBe(202);
      expect(JobHandleSchema.parse(await inFlight.json()).jobId).toBe(first.jobId);
    } finally {
      gate.open();
    }
    const done = await readEvents(await request(app, "GET", `/v1/jobs/${first.jobId}/events`));
    expect(done.events.at(-1)?.type).toBe("job.completed");
    const callsAfterFirst = composerCalls;

    const asyncRetry = await startAsyncGenerate(session.sessionId, "sse-idem-1");
    expect(asyncRetry.status).toBe(202);
    expect(JobHandleSchema.parse(await asyncRetry.json()).jobId).toBe(first.jobId);

    const syncRetry = await request(app, "POST", `/v1/sessions/${session.sessionId}/generate`, {
      body: GENERATE_BODY,
      idempotencyKey: "sse-idem-1",
    });
    expect(syncRetry.status).toBe(201);
    expect(SessionGenerationResponseSchema.parse(await syncRetry.json()).revision).toBe(1);
    expect(composerCalls).toBe(callsAfterFirst);
  });

  it("leaves the default synchronous contract unchanged", async () => {
    const session = await createSession();
    const sync = await request(app, "POST", `/v1/sessions/${session.sessionId}/generate`, {
      body: GENERATE_BODY,
      idempotencyKey: "sse-sync-1",
    });
    expect(sync.status).toBe(201);
    expect(sync.headers.get("preference-applied")).toBeNull();
    expect(SessionGenerationResponseSchema.parse(await sync.json()).revision).toBe(1);
  });

  it("reports precondition errors synchronously even in async mode", async () => {
    const session = await createSession();
    const missingKey = await request(app, "POST", `/v1/sessions/${session.sessionId}/generate`, {
      body: GENERATE_BODY,
      headers: { prefer: "respond-async" },
    });
    expect(missingKey.status).toBe(400);
    expect(DiagnosticEnvelopeSchema.parse(await missingKey.json()).code).toBe("ERR_IR_IDEMPOTENCY_KEY_REQUIRED");

    const stalePatch = await request(app, "POST", `/v1/sessions/${session.sessionId}/patch`, {
      body: { nodeId: "node-x", baseRevision: 3, changes: { title: "x" } },
      idempotencyKey: "sse-stale-patch",
      headers: { prefer: "respond-async" },
    });
    expect(stalePatch.status).toBe(409);
    expect(DiagnosticEnvelopeSchema.parse(await stalePatch.json()).code).toBe("ERR_IR_REVISION_CONFLICT");
  });

  it("drives generate and patch jobs through the SDK, with live progress callbacks", async () => {
    const client = new UiuxCloudClient({ baseUrl: BASE, apiKey: TENANT_KEY, fetchImpl: inProcessFetch() });
    const session = await client.sessions.create();
    const seen: string[] = [];
    const generateJob = await client.sessions.startGenerate(session.sessionId, {
      prompt: GENERATE_BODY.prompt,
      componentIds: GENERATE_BODY.componentIds,
      deliveryMode: "hosted-bundle",
    });
    const generated = await client.jobs.wait(generateJob.jobId, { onEvent: (event) => seen.push(event.type) });
    expect(generated.revision).toBe(1);
    expect(seen).toContain("stage.progress");
    expect(seen.slice(-2)).toEqual(["preview.ready", "job.completed"]);

    const target = generated.uiIr.nodes[0]!;
    const patchJob = await client.sessions.startPatch(session.sessionId, {
      nodeId: target.nodeId,
      baseRevision: 1,
      changes: { title: "Patched over SSE" },
    });
    expect(patchJob.operation).toBe("patch");
    const patched = await client.jobs.wait(patchJob.jobId);
    expect(patched.revision).toBe(2);
    expect(patched.uiIr.nodes.find((node) => node.nodeId === target.nodeId)?.title).toBe("Patched over SSE");

    const status = await client.jobs.get(patchJob.jobId);
    expect(status).toMatchObject({ status: "succeeded", revision: 2 });
  });

  it("reconnects with Last-Event-ID after a dropped stream without duplicating events", async () => {
    const realFetch = inProcessFetch();
    const session = await createSession();
    const handle = JobHandleSchema.parse(await (await startAsyncGenerate(session.sessionId, "sse-reconnect-1")).json());
    const full = await readEvents(await request(app, "GET", `/v1/jobs/${handle.jobId}/events`));

    const lastEventIds: (string | null)[] = [];
    let calls = 0;
    const flakyFetch = (async (input: string | URL | Request, init?: RequestInit) => {
      const isEvents = String(input).endsWith("/events");
      if (!isEvents) return realFetch(input, init);
      calls += 1;
      lastEventIds.push(new Headers(init?.headers).get("last-event-id"));
      const response = await realFetch(input, init);
      if (calls > 1) return response;
      // First connection drops after two events (no retry hint, no terminal event).
      const blocks = (await response.text()).split("\n\n").filter((block) => block.startsWith("id:") || block.includes("\nid:"));
      return new Response(`${blocks.slice(0, 2).join("\n\n")}\n\n`, {
        status: 200,
        headers: { "content-type": "text/event-stream" },
      });
    }) as typeof fetch;

    const client = new UiuxCloudClient({ baseUrl: BASE, apiKey: TENANT_KEY, fetchImpl: flakyFetch });
    const received: JobEvent[] = [];
    for await (const event of client.jobs.streamEvents(handle.jobId, { reconnectDelayMs: 5 })) received.push(event);

    expect(lastEventIds).toEqual([null, "2"]);
    expect(received.map((event) => event.id)).toEqual(full.events.map((event) => event.id));
    expect(received.at(-1)?.type).toBe("job.completed");
  });

  it("emits job.failed with a diagnostic envelope and surfaces it as UiuxApiError", async () => {
    const session = await createSession(failingApp);
    const accepted = await startAsyncGenerate(session.sessionId, "sse-fail-1", failingApp);
    expect(accepted.status).toBe(202);
    const handle = JobHandleSchema.parse(await accepted.json());

    const { events, raw } = await readEvents(await request(failingApp, "GET", `/v1/jobs/${handle.jobId}/events`));
    const failed = events.at(-1);
    if (failed?.type !== "job.failed") throw new Error("missing job.failed");
    expect(failed.data.httpStatus).toBe(500);
    expect(failed.data.error).toMatchObject({ code: "ERR_SYNTH_FAILED", ownerModule: "SYNTH", retryable: true });
    expect(raw).not.toContain("secret.tsx");
    expect(raw).not.toContain("C:\\\\Users");

    const client = new UiuxCloudClient({ baseUrl: BASE, apiKey: TENANT_KEY, fetchImpl: inProcessFetch(failingApp) });
    const error = await client.jobs.wait(handle.jobId).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(UiuxApiError);
    expect(error).toMatchObject({ status: 500, code: "ERR_SYNTH_FAILED", ownerModule: "SYNTH" });

    // The failed job released its idempotency claim, so the same key can run again.
    const retry = await startAsyncGenerate(session.sessionId, "sse-fail-1", failingApp);
    expect(retry.status).toBe(202);
    const retryHandle = JobHandleSchema.parse(await retry.json());
    expect(retryHandle.jobId).not.toBe(handle.jobId);
    // Let the retry finish before teardown closes the stores.
    const retried = await readEvents(await request(failingApp, "GET", `/v1/jobs/${retryHandle.jobId}/events`));
    expect(retried.events.at(-1)?.type).toBe("job.failed");
  });

  it("rejects exhausted rate limits synchronously in async mode without creating a job", async () => {
    const localSessions = new SqliteDesignSessionStore(":memory:");
    const localJobs = new InMemoryJobStore();
    let localCalls = 0;
    const delegate = new DeterministicTemplateComposer();
    const limitedApp = createUiuxApp({
      store: registry,
      retriever,
      composer: {
        mode: "deterministic",
        compose: async (input) => {
          localCalls += 1;
          return delegate.compose(input);
        },
      },
      sessionStore: localSessions,
      jobStore: localJobs,
      tenants: [{ ...TENANTS[0]!, maxRequestsPerMinute: 2 }],
      adminKey: ADMIN_KEY,
      signingSecret: SIGNING_SECRET,
      publicBaseUrl: BASE,
    });
    try {
      const s1 = localSessions.createSession({ tenantId: TENANTS[0]!.tenantId, namespace: "default" });
      const s2 = localSessions.createSession({ tenantId: TENANTS[0]!.tenantId, namespace: "default" });
      const first = await startAsyncGenerate(s1.sessionId, "async-rate-1", limitedApp);
      expect(first.status).toBe(202);
      const handle = JobHandleSchema.parse(await first.json());
      // Consumes the 2nd request of the 2 req/min window to observe completion.
      const firstEvents = await readEvents(await request(limitedApp, "GET", `/v1/jobs/${handle.jobId}/events`));
      expect(firstEvents.events.at(-1)?.type).toBe("job.completed");

      const second = await startAsyncGenerate(s2.sessionId, "async-rate-2", limitedApp);
      expect(second.status).toBe(429);
      expect(DiagnosticEnvelopeSchema.parse(await second.json())).toMatchObject({
        code: "ERR_GW_RATE_LIMITED",
        ownerModule: "GW",
        faultDomain: "rate_limit",
      });
      expect(localJobs.findByIdempotencyKey({
        tenantId: TENANTS[0]!.tenantId,
        sessionId: s2.sessionId,
        operation: "generate",
        key: "async-rate-2",
      })).toBeUndefined();
      expect(localCalls).toBe(1);
    } finally {
      localSessions.close();
    }
  });

  it("caps active async jobs per tenant synchronously and releases idempotency for retry", async () => {
    const localSessions = new SqliteDesignSessionStore(":memory:");
    const localJobs = new InMemoryJobStore({ maxActiveJobsPerTenant: 1 });
    const localGate = new Gate();
    let notifyEntered!: () => void;
    const entered = new Promise<void>((resolve) => {
      notifyEntered = resolve;
    });
    let localCalls = 0;
    const delegate = new DeterministicTemplateComposer();
    const cappedApp = createUiuxApp({
      store: registry,
      retriever,
      composer: {
        mode: "deterministic",
        compose: async (input) => {
          localCalls += 1;
          notifyEntered();
          await localGate.wait();
          return delegate.compose(input);
        },
      },
      sessionStore: localSessions,
      jobStore: localJobs,
      tenants: TENANTS,
      adminKey: ADMIN_KEY,
      signingSecret: SIGNING_SECRET,
      publicBaseUrl: BASE,
    });
    try {
      const s1 = localSessions.createSession({ tenantId: TENANTS[0]!.tenantId, namespace: "default" });
      const s2 = localSessions.createSession({ tenantId: TENANTS[0]!.tenantId, namespace: "default" });
      localGate.close();
      const first = await startAsyncGenerate(s1.sessionId, "cap-job-1", cappedApp);
      expect(first.status).toBe(202);
      const firstHandle = JobHandleSchema.parse(await first.json());
      await entered;

      const blocked = await startAsyncGenerate(s2.sessionId, "cap-job-2", cappedApp);
      expect(blocked.status).toBe(429);
      expect(DiagnosticEnvelopeSchema.parse(await blocked.json())).toMatchObject({
        code: "ERR_GW_RATE_LIMITED",
        ownerModule: "GW",
        faultDomain: "rate_limit",
      });
      expect(localCalls).toBe(1);

      localGate.open();
      await readEvents(await request(cappedApp, "GET", `/v1/jobs/${firstHandle.jobId}/events`));

      // The rejected request released its idempotency claim, so retrying with the same key succeeds.
      const retried = await startAsyncGenerate(s2.sessionId, "cap-job-2", cappedApp);
      expect(retried.status).toBe(202);
      const retriedHandle = JobHandleSchema.parse(await retried.json());
      const done = await readEvents(await request(cappedApp, "GET", `/v1/jobs/${retriedHandle.jobId}/events`));
      expect(done.events.at(-1)?.type).toBe("job.completed");
      expect(localCalls).toBe(2);
    } finally {
      localGate.open();
      localSessions.close();
    }
  });

  it("rejects a concurrent async request on the same session with a different key synchronously", async () => {
    const session = await createSession();
    gate.close();
    const callsBefore = composerCalls;
    try {
      const first = await startAsyncGenerate(session.sessionId, "sse-concurrent-diff-1");
      expect(first.status).toBe(202);
      const firstHandle = JobHandleSchema.parse(await first.json());

      const second = await startAsyncGenerate(session.sessionId, "sse-concurrent-diff-2");
      expect(second.status).toBe(409);
      expect(DiagnosticEnvelopeSchema.parse(await second.json())).toMatchObject({
        code: "ERR_IR_IDEMPOTENCY_IN_PROGRESS",
        ownerModule: "IR",
        faultDomain: "concurrency",
        retryable: true,
      });

      gate.open();
      const done = await readEvents(await request(app, "GET", `/v1/jobs/${firstHandle.jobId}/events`));
      expect(done.events.at(-1)?.type).toBe("job.completed");
      expect(composerCalls).toBe(callsBefore + 1);
    } finally {
      gate.open();
    }
  });
});

describe("InMemoryJobStore", () => {
  it("isolates tenants, numbers events and evicts finished jobs after retention", () => {
    let now = 1_000_000;
    const store = new InMemoryJobStore({ retentionMs: 1_000, now: () => now });
    const job = store.create({
      tenantId: "t1",
      sessionId: "s1",
      namespace: "default",
      operation: "generate",
      idempotencyKey: "k1",
      traceId: "trc_test",
    });
    const seen: string[] = [];
    store.subscribe("t2", job.jobId, (event) => seen.push(`t2:${event.id}`));
    const unsubscribe = store.subscribe("t1", job.jobId, (event) => seen.push(`t1:${event.id}`));
    store.append("t1", job.jobId, {
      type: "stage.progress",
      data: { jobId: job.jobId, stage: "plan", percent: 35, traceId: "trc_test" },
    });
    expect(store.append("t2", job.jobId, {
      type: "stage.progress",
      data: { jobId: job.jobId, stage: "plan", percent: 40, traceId: "trc_test" },
    })).toBeUndefined();
    expect(store.get("t2", job.jobId)).toBeUndefined();
    expect(store.get("t1", job.jobId)).toMatchObject({ status: "running", stage: "plan", percent: 35 });
    expect(seen).toEqual(["t1:1"]);
    unsubscribe();

    store.append("t1", job.jobId, {
      type: "job.failed",
      data: {
        jobId: job.jobId,
        sessionId: "s1",
        httpStatus: 409,
        error: {
          code: "ERR_IR_REVISION_CONFLICT",
          error: "revision_conflict",
          message: "conflict",
          traceId: "trc_test",
          ownerModule: "IR",
          faultDomain: "concurrency",
          retryable: false,
        },
      },
    });
    // Finished jobs accept no further events.
    expect(store.append("t1", job.jobId, {
      type: "stage.progress",
      data: { jobId: job.jobId, stage: "compose", percent: 65, traceId: "trc_test" },
    })).toBeUndefined();
    expect(store.eventsAfter("t1", job.jobId, 1).map((event) => event.type)).toEqual(["job.failed"]);
    expect(store.findByIdempotencyKey({ tenantId: "t1", sessionId: "s1", operation: "generate", key: "k1" })?.jobId).toBe(job.jobId);

    now += 2_000;
    store.create({ tenantId: "t1", sessionId: "s1", namespace: "default", operation: "patch", idempotencyKey: "k2", traceId: "trc_2" });
    expect(store.get("t1", job.jobId)).toBeUndefined();
    expect(store.findByIdempotencyKey({ tenantId: "t1", sessionId: "s1", operation: "generate", key: "k1" })).toBeUndefined();
  });
});
