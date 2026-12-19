import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  DeterministicTemplateComposer,
  PreviewArtifactStore,
  type UiComposerEngine,
} from "@uiux-agent/composer";
import {
  AntiScrapingGuard,
  HybridRetriever,
  SqliteDesignSessionStore,
  SqliteGuardStateStore,
  SqliteRegistryStore,
} from "@uiux-agent/core";
import {
  HeuristicComponentEnricher,
  ingestComponentDirectory,
} from "@uiux-agent/ingest";
import {
  DesignSessionSchema,
  DiagnosticEnvelopeSchema,
  SessionGenerateRequestSchema,
  SessionGenerationResponseSchema,
  type GenerateUiRequest,
  type TenantPolicy,
  type UiIr,
} from "@uiux-agent/schema";
import { UiuxApiError, UiuxCloudClient } from "@uiux-agent/sdk";
import { computeOperationFingerprint, createUiuxApp } from "@uiux-agent/server";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

const here = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(here, "..");
const fixturesComponentsDir = path.join(rootDir, "fixtures", "components");
const fixturesTokensFile = path.join(rootDir, "fixtures", "tokens", "design-tokens.json");
const ADMIN_KEY = "{{SECRET_ss3i9vxy}}";
const SIGNING_SECRET = "{{SECRET_dbp54bv4}}";
const TENANT_KEY = "{{SECRET_wj4atqb3}}";
const OTHER_TENANT_KEY = "{{SECRET_3q37mvmk}}";

const TENANTS: TenantPolicy[] = [
  {
    tenantId: "session-tenant-a",
    apiKey: TENANT_KEY,
    namespaces: ["default"],
    allowSpecializedExport: false,
    maxRequestsPerMinute: 120,
    maxUniqueComponentsPerHour: 30,
  },
  {
    tenantId: "session-tenant-b",
    apiKey: OTHER_TENANT_KEY,
    namespaces: ["default"],
    allowSpecializedExport: false,
    maxRequestsPerMinute: 120,
    maxUniqueComponentsPerHour: 30,
  },
];

describe("Step 5: stateful Session/UI IR loop", () => {
  let registry: SqliteRegistryStore;
  let retriever: HybridRetriever;
  let sessions: SqliteDesignSessionStore;
  let artifacts: PreviewArtifactStore;
  let app: ReturnType<typeof createUiuxApp>;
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
        return delegate.compose(input);
      },
    };
    sessions = new SqliteDesignSessionStore(":memory:");
    artifacts = new PreviewArtifactStore();
    app = createUiuxApp({
      store: registry,
      retriever,
      composer,
      sessionStore: sessions,
      artifactStore: artifacts,
      tenants: TENANTS,
      adminKey: ADMIN_KEY,
      signingSecret: SIGNING_SECRET,
      publicBaseUrl: "http://uiux.session",
    });
  });

  afterAll(() => {
    registry.close();
    sessions.close();
  });

  beforeEach(() => {
    composerCalls = 0;
  });

  async function request(
    method: string,
    url: string,
    body?: unknown,
    key = TENANT_KEY,
    idempotencyKey?: string,
  ) {
    const headers: Record<string, string> = {
      authorization: `Bearer ${key}`,
      "content-type": "application/json",
    };
    if (idempotencyKey) headers["idempotency-key"] = idempotencyKey;
    return app.request(url, {
      method,
      headers,
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  }

  async function createSession() {
    const response = await request("POST", "/v1/sessions", { namespace: "default" });
    expect(response.status).toBe(201);
    return DesignSessionSchema.parse(await response.json());
  }

  async function generate(sessionId: string, key = "generate-1", componentIds = ["aurora-hero-stage", "spotlight-bento"]) {
    return request("POST", `/v1/sessions/${sessionId}/generate`, {
      prompt: "Build a polished AI product page",
      componentIds,
      deliveryMode: "hosted-bundle",
    }, TENANT_KEY, key);
  }

  async function patch(sessionId: string, nodeId: string, baseRevision: number, key = "patch-1", changes = { title: "Patched Hero", summary: "Only this node changed" }) {
    return request("POST", `/v1/sessions/${sessionId}/patch`, {
      nodeId,
      baseRevision,
      changes,
    }, TENANT_KEY, key);
  }

  it("creates an empty revision-zero Session and isolates it by tenant", async () => {
    const session = await createSession();
    expect(session.revision).toBe(0);
    expect(session.uiIr.nodes).toEqual([]);
    expect(session.namespace).toBe("default");

    const other = await request("GET", `/v1/sessions/${session.sessionId}`, undefined, OTHER_TENANT_KEY);
    expect(other.status).toBe(404);
    const error = DiagnosticEnvelopeSchema.parse(await other.json());
    expect(error).toMatchObject({
      code: "ERR_IR_SESSION_NOT_FOUND",
      ownerModule: "IR",
      faultDomain: "session",
      retryable: false,
    });
    expect(JSON.stringify(error)).not.toContain("aurora-hero-stage");

    const otherGenerate = await request(
      "POST",
      `/v1/sessions/${session.sessionId}/generate`,
      { prompt: "Cross tenant generation", componentIds: ["aurora-hero-stage"] },
      OTHER_TENANT_KEY,
      "other-tenant-generate",
    );
    expect(otherGenerate.status).toBe(404);
    expect(DiagnosticEnvelopeSchema.parse(await otherGenerate.json()).code).toBe(
      "ERR_IR_SESSION_NOT_FOUND",
    );
  });

  it("generates revision one with public UI IR and no private source fields", async () => {
    const session = await createSession();
    const response = await generate(session.sessionId);
    expect(response.status).toBe(201);
    const result = SessionGenerationResponseSchema.parse(await response.json());
    expect(result.revision).toBe(1);
    expect(result.sessionId).toBe(session.sessionId);
    expect(result.uiIr.nodes.length).toBe(2);
    expect(result.generation.previewUrl).toContain("/v1/previews/");
    expect(JSON.stringify(result)).not.toContain("sourceFiles");
    expect(JSON.stringify(result)).not.toContain("extensionGuide");
    expect(JSON.stringify(result)).not.toContain("VAULT_PROPRIETARY_KERNEL_SENTINEL");

    const latest = await request("GET", `/v1/sessions/${session.sessionId}`);
    expect(latest.status).toBe(200);
    expect(DesignSessionSchema.parse(await latest.json()).revision).toBe(1);
  });

  it("applies a real node-only title and summary patch without changing the other node", async () => {
    const session = await createSession();
    const generated = SessionGenerationResponseSchema.parse(await (await generate(session.sessionId)).json());
    const target = generated.uiIr.nodes[0]!;
    const other = generated.uiIr.nodes[1]!;
    const response = await patch(session.sessionId, target.nodeId, 1);

    expect(response.status).toBe(201);
    const patched = SessionGenerationResponseSchema.parse(await response.json());
    expect(patched.revision).toBe(2);
    expect(patched.uiIr.nodes[0]?.title).toBe("Patched Hero");
    expect(patched.uiIr.nodes[0]?.summary).toBe("Only this node changed");
    expect(patched.uiIr.nodes[1]?.title).toBe(other.title);
    expect(patched.uiIr.nodes[1]?.summary).toBe(other.summary);

    const previewUrl = new URL(patched.generation.previewUrl);
    const preview = await app.request(`${previewUrl.pathname}${previewUrl.search}`);
    const html = await preview.text();
    expect(html).toContain("Patched Hero");
    // The bundled script escapes non-ASCII text, so match the title's ASCII half.
    expect(html).toContain(other.title.split(" / ")[0]!);
    expect(composerCalls).toBe(2);
  });

  it("rejects stale revisions and missing nodes without invoking the composer", async () => {
    const session = await createSession();
    const generated = SessionGenerationResponseSchema.parse(await (await generate(session.sessionId)).json());
    const target = generated.uiIr.nodes[0]!;
    await patch(session.sessionId, target.nodeId, 1, "patch-first");
    const callsBefore = composerCalls;

    const stale = await patch(session.sessionId, target.nodeId, 1, "patch-stale", { title: "Must not apply" });
    expect(stale.status).toBe(409);
    expect(composerCalls).toBe(callsBefore);
    const conflict = DiagnosticEnvelopeSchema.parse(await stale.json());
    expect(conflict).toMatchObject({
      code: "ERR_IR_REVISION_CONFLICT",
      ownerModule: "IR",
      faultDomain: "concurrency",
      retryable: false,
      targetRef: { nodeId: target.nodeId },
    });

    const missing = await patch(session.sessionId, "node-does-not-exist", 2, "patch-missing");
    expect(missing.status).toBe(404);
    expect(composerCalls).toBe(callsBefore);
    const notFound = DiagnosticEnvelopeSchema.parse(await missing.json());
    expect(notFound).toMatchObject({
      code: "ERR_IR_NODE_NOT_FOUND",
      ownerModule: "IR",
      faultDomain: "session",
      targetRef: { nodeId: "node-does-not-exist" },
    });

    const noKey = await request("POST", `/v1/sessions/${session.sessionId}/generate`, {
      prompt: "This request has no idempotency key",
      componentIds: ["aurora-hero-stage"],
    });
    expect(noKey.status).toBe(400);
    const required = DiagnosticEnvelopeSchema.parse(await noKey.json());
    expect(required).toMatchObject({
      code: "ERR_IR_IDEMPOTENCY_KEY_REQUIRED",
      ownerModule: "IR",
      faultDomain: "request_validation",
    });
  });

  it("replays generation idempotency without duplicate side effects", async () => {
    const session = await createSession();
    const first = await generate(session.sessionId, "same-generation-key");
    expect(first.status).toBe(201);
    const firstBody = SessionGenerationResponseSchema.parse(await first.json());
    const artifactsAfterFirst = artifacts.size();

    const replay = await generate(session.sessionId, "same-generation-key");
    expect(replay.status).toBe(201);
    const replayBody = SessionGenerationResponseSchema.parse(await replay.json());
    expect(replayBody.generation.artifactId).toBe(firstBody.generation.artifactId);
    expect(replayBody.revision).toBe(1);
    expect(composerCalls).toBe(1);
    expect(artifacts.size()).toBe(artifactsAfterFirst);
  });

  it("replays patch idempotency without advancing the revision twice", async () => {
    const session = await createSession();
    const generated = SessionGenerationResponseSchema.parse(await (await generate(session.sessionId)).json());
    const target = generated.uiIr.nodes[0]!;
    const first = await patch(session.sessionId, target.nodeId, 1, "same-patch-key");
    expect(first.status).toBe(201);
    const firstBody = SessionGenerationResponseSchema.parse(await first.json());
    const artifactsAfterFirst = artifacts.size();

    const replay = await patch(session.sessionId, target.nodeId, 1, "same-patch-key");
    expect(replay.status).toBe(201);
    const replayBody = SessionGenerationResponseSchema.parse(await replay.json());
    expect(replayBody.revision).toBe(2);
    expect(replayBody.generation.artifactId).toBe(firstBody.generation.artifactId);
    expect(composerCalls).toBe(2);
    expect(artifacts.size()).toBe(artifactsAfterFirst);
  });

  it("rejects duplicate component IDs before creating any generation side effects", async () => {
    const session = await createSession();
    const response = await generate(session.sessionId, "duplicate-ids", [
      "aurora-hero-stage",
      "aurora-hero-stage",
    ]);
    expect(response.status).toBe(400);
    expect(composerCalls).toBe(0);
    const body = DiagnosticEnvelopeSchema.parse(await response.json());
    expect(body.code).toBe("ERR_GW_VALIDATION");
  });

  it("binds idempotency keys to operation type and request body", async () => {
    const session = await createSession();
    const generated = SessionGenerationResponseSchema.parse(
      await (await generate(session.sessionId, "shared-operation-key")).json(),
    );
    const target = generated.uiIr.nodes[0]!;
    const callsBefore = composerCalls;

    const crossOperation = await patch(
      session.sessionId,
      target.nodeId,
      1,
      "shared-operation-key",
    );
    expect(crossOperation.status).toBe(409);
    expect(composerCalls).toBe(callsBefore);
    expect(DiagnosticEnvelopeSchema.parse(await crossOperation.json()).code).toBe(
      "ERR_IR_IDEMPOTENCY_CONFLICT",
    );

    const changedBody = await patch(
      session.sessionId,
      target.nodeId,
      1,
      "patch-body-key",
      { title: "First body" },
    );
    expect(changedBody.status).toBe(201);
    const conflictingBody = await patch(
      session.sessionId,
      target.nodeId,
      1,
      "patch-body-key",
      { title: "Different body" },
    );
    expect(conflictingBody.status).toBe(409);
    expect(DiagnosticEnvelopeSchema.parse(await conflictingBody.json()).code).toBe(
      "ERR_IR_IDEMPOTENCY_CONFLICT",
    );
  });

  it("atomically admits only one concurrent request with the same idempotency key", async () => {
    const session = await createSession();
    const responses = await Promise.all([
      generate(session.sessionId, "concurrent-key"),
      generate(session.sessionId, "concurrent-key"),
    ]);
    const statuses = responses.map((response) => response.status).sort((a, b) => a - b);
    expect(statuses).toEqual([201, 409]);
    expect(composerCalls).toBe(1);

    const pending = responses.find((response) => response.status === 409)!;
    const body = DiagnosticEnvelopeSchema.parse(await pending.json());
    expect(body.code).toBe("ERR_IR_IDEMPOTENCY_IN_PROGRESS");
    expect(body.retryable).toBe(true);
    const latest = await request("GET", `/v1/sessions/${session.sessionId}`);
    expect(DesignSessionSchema.parse(await latest.json()).revision).toBe(1);
  });

  it("rejects non-deterministic patching instead of promising node isolation", async () => {
    const delegate = new DeterministicTemplateComposer();
    const claudeModeComposer: UiComposerEngine = {
      mode: "claude",
      compose: (input) => delegate.compose(input),
    };
    const localSessions = new SqliteDesignSessionStore(":memory:");
    const localApp = createUiuxApp({
      store: registry,
      retriever,
      composer: claudeModeComposer,
      sessionStore: localSessions,
      artifactStore: new PreviewArtifactStore(),
      tenants: TENANTS,
      adminKey: ADMIN_KEY,
      signingSecret: SIGNING_SECRET,
      publicBaseUrl: "http://uiux.session",
    });
    try {
      const created = await localApp.request("/v1/sessions", {
        method: "POST",
        headers: { authorization: `Bearer ${TENANT_KEY}`, "content-type": "application/json" },
        body: JSON.stringify({ namespace: "default" }),
      });
      const session = DesignSessionSchema.parse(await created.json());
      const generatedResponse = await localApp.request(`/v1/sessions/${session.sessionId}/generate`, {
        method: "POST",
        headers: {
          authorization: `Bearer ${TENANT_KEY}`,
          "content-type": "application/json",
          "idempotency-key": "claude-mode-generate",
        },
        body: JSON.stringify({
          prompt: "Build a page",
          componentIds: ["aurora-hero-stage"],
        }),
      });
      const generated = SessionGenerationResponseSchema.parse(await generatedResponse.json());
      const target = generated.uiIr.nodes[0]!;
      const response = await localApp.request(`/v1/sessions/${session.sessionId}/patch`, {
        method: "POST",
        headers: {
          authorization: `Bearer ${TENANT_KEY}`,
          "content-type": "application/json",
          "idempotency-key": "claude-mode-patch",
        },
        body: JSON.stringify({
          nodeId: target.nodeId,
          baseRevision: 1,
          changes: { title: "Not guaranteed" },
        }),
      });
      expect(response.status).toBe(400);
      const body = DiagnosticEnvelopeSchema.parse(await response.json());
      expect(body).toMatchObject({
        code: "ERR_IR_PATCH_UNSUPPORTED",
        ownerModule: "IR",
        targetRef: { nodeId: target.nodeId },
      });
      expect(localSessions.getSession("session-tenant-a", session.sessionId)?.revision).toBe(1);
    } finally {
      localSessions.close();
    }
  });

  it("rolls back revision and deletes artifacts when delivery persistence fails", async () => {
    const localSessions = new SqliteDesignSessionStore(":memory:");
    const originalCompleteOperation = localSessions.completeSessionOperation.bind(localSessions);
    localSessions.completeSessionOperation = () => {
      throw new Error("injected delivery persistence failure");
    };
    const localArtifacts = new PreviewArtifactStore();
    const localApp = createUiuxApp({
      store: registry,
      retriever,
      composer: new DeterministicTemplateComposer(),
      sessionStore: localSessions,
      artifactStore: localArtifacts,
      tenants: TENANTS,
      adminKey: ADMIN_KEY,
      signingSecret: SIGNING_SECRET,
      publicBaseUrl: "http://uiux.session",
    });
    try {
      const created = await localApp.request("/v1/sessions", {
        method: "POST",
        headers: { authorization: `Bearer ${TENANT_KEY}`, "content-type": "application/json" },
        body: JSON.stringify({ namespace: "default" }),
      });
      const session = DesignSessionSchema.parse(await created.json());
      const response = await localApp.request(`/v1/sessions/${session.sessionId}/generate`, {
        method: "POST",
        headers: {
          authorization: `Bearer ${TENANT_KEY}`,
          "content-type": "application/json",
          "idempotency-key": "delivery-failure-key",
        },
        body: JSON.stringify({
          prompt: "Build a page that must roll back",
          componentIds: ["aurora-hero-stage"],
        }),
      });
      expect(response.status).toBe(500);
      expect(localArtifacts.size()).toBe(0);
      expect(localSessions.getSession("session-tenant-a", session.sessionId)?.revision).toBe(0);
      const body = DiagnosticEnvelopeSchema.parse(await response.json());
      expect(body).toMatchObject({
        code: "ERR_DATA_SESSION_WRITE",
        ownerModule: "DATA",
        faultDomain: "persistence",
      });

      localSessions.completeSessionOperation = originalCompleteOperation;
      const retry = await localApp.request(`/v1/sessions/${session.sessionId}/generate`, {
        method: "POST",
        headers: {
          authorization: `Bearer ${TENANT_KEY}`,
          "content-type": "application/json",
          "idempotency-key": "delivery-failure-key",
        },
        body: JSON.stringify({
          prompt: "Build a page that must roll back",
          componentIds: ["aurora-hero-stage"],
        }),
      });
      expect(retry.status).toBe(201);
      expect(localSessions.getSession("session-tenant-a", session.sessionId)?.revision).toBe(1);
      expect(localArtifacts.size()).toBe(1);
    } finally {
      localSessions.close();
    }
  });
  it("reloads the recovered Session before executing a route retry", async () => {
    const localSessions = new SqliteDesignSessionStore(":memory:");
    const localApp = createUiuxApp({
      store: registry,
      retriever,
      composer: new DeterministicTemplateComposer(),
      sessionStore: localSessions,
      artifactStore: new PreviewArtifactStore(),
      tenants: TENANTS,
      adminKey: ADMIN_KEY,
      signingSecret: SIGNING_SECRET,
      publicBaseUrl: "http://uiux.session",
    });
    try {
      const created = localSessions.createSession({
        tenantId: "session-tenant-a",
        namespace: "default",
      });
      const body = SessionGenerateRequestSchema.parse({
        prompt: "Build a recovered page",
        componentIds: ["aurora-hero-stage"],
        deliveryMode: "hosted-bundle",
      });
      const fingerprint = computeOperationFingerprint("generate", body);
      const operation = {
        tenantId: "session-tenant-a",
        sessionId: created.sessionId,
        key: "route-recovery-key",
        operation: "generate" as const,
        fingerprint,
      };
      expect(localSessions.claimIdempotency({
        ...operation,
        now: Date.now() - 6 * 60 * 1000,
      }).kind).toBe("claimed");
      const request = {
        ...body,
        namespace: "default",
      } satisfies GenerateUiRequest;
      const uiIr = {
        nodes: [{
          nodeId: "node-aurora-hero-stage",
          componentId: "aurora-hero-stage",
          title: "Unfinished title",
          summary: "Unfinished summary",
        }],
      } satisfies UiIr;
      localSessions.commitRevision({
        ...operation,
        baseRevision: 0,
        request,
        uiIr,
        artifactId: "art-route-recovery",
        recovery: { ...operation, snapshot: created },
      });

      const response = await localApp.request(`/v1/sessions/${created.sessionId}/generate`, {
        method: "POST",
        headers: {
          authorization: `Bearer ${TENANT_KEY}`,
          "content-type": "application/json",
          "idempotency-key": "route-recovery-key",
        },
        body: JSON.stringify(body),
      });
      expect(response.status).toBe(201);
      const result = SessionGenerationResponseSchema.parse(await response.json());
      expect(result.revision).toBe(1);
      expect(localSessions.getSession("session-tenant-a", created.sessionId)?.revision).toBe(1);
    } finally {
      localSessions.close();
    }
  });

  it("rolls back a revision when the committed request fails schema validation", () => {
    const store = new SqliteDesignSessionStore(":memory:");
    try {
      const created = store.createSession({ tenantId: "validation-tenant", namespace: "default" });
      const request = {
        namespace: "default",
        prompt: "Duplicate IDs must not be committed",
        componentIds: ["same-component", "same-component"],
        deliveryMode: "hosted-bundle",
      } satisfies GenerateUiRequest;
      const uiIr = {
        nodes: [{
          nodeId: "node-same-component",
          componentId: "same-component",
          title: "Invalid duplicate",
          summary: "Invalid duplicate",
        }],
      } satisfies UiIr;
      expect(() => store.commitRevision({
        tenantId: "validation-tenant",
        sessionId: created.sessionId,
        baseRevision: 0,
        request,
        uiIr,
        artifactId: "art-invalid",
      })).toThrow();
      expect(store.getSession("validation-tenant", created.sessionId)?.revision).toBe(0);
    } finally {
      store.close();
    }
  });
  it("recovers a committed-but-unfinished operation after a pending timeout", () => {
    const store = new SqliteDesignSessionStore(":memory:");
    try {
      const created = store.createSession({ tenantId: "crash-tenant", namespace: "default" });
      const operation = {
        tenantId: "crash-tenant",
        sessionId: created.sessionId,
        key: "crash-operation",
        operation: "generate" as const,
        fingerprint: "crash-fingerprint",
      };
      expect(store.claimIdempotency(operation).kind).toBe("claimed");
      const request = {
        namespace: "default",
        prompt: "Simulate a crash after commit",
        componentIds: ["aurora-hero-stage"],
        deliveryMode: "hosted-bundle",
      } satisfies GenerateUiRequest;
      const uiIr = {
        nodes: [{
          nodeId: "node-aurora-hero-stage",
          componentId: "aurora-hero-stage",
          title: "Unfinished title",
          summary: "Unfinished summary",
        }],
      } satisfies UiIr;
      store.commitRevision({
        tenantId: "crash-tenant",
        sessionId: created.sessionId,
        baseRevision: 0,
        request,
        uiIr,
        artifactId: "art-crash",
        recovery: { ...operation, snapshot: created },
      });

      const recovered = store.claimIdempotency({
        ...operation,
        now: Date.now() + 6 * 60 * 1000,
      });
      expect(recovered).toEqual({ kind: "recovered", artifactId: "art-crash" });
      expect(store.getSession("crash-tenant", created.sessionId)?.revision).toBe(0);
      expect(store.getSession("crash-tenant", created.sessionId)?.uiIr.nodes).toEqual([]);
    } finally {
      store.close();
    }
  });
  it("persists sessions and idempotency records in SQLite", async () => {
    const directory = await mkdtemp(path.join(tmpdir(), "uiux-session-store-"));
    const dbPath = path.join(directory, "sessions.sqlite");
    try {
      const first = new SqliteDesignSessionStore(dbPath);
      const created = first.createSession({ tenantId: "persist-tenant", namespace: "default" });
      const request = {
        namespace: "default",
        prompt: "Persist this session",
        componentIds: ["aurora-hero-stage"],
        deliveryMode: "hosted-bundle",
      } satisfies GenerateUiRequest;
      const uiIr = {
        nodes: [{
          nodeId: "node-aurora-hero-stage",
          componentId: "aurora-hero-stage",
          title: "Persisted title",
          summary: "Persisted summary",
        }],
      } satisfies UiIr;
      first.commitRevision({
        tenantId: "persist-tenant",
        sessionId: created.sessionId,
        baseRevision: 0,
        request,
        uiIr,
        artifactId: "art-persisted",
      });
      const operation = {
        tenantId: "persist-tenant",
        sessionId: created.sessionId,
        key: "persisted-operation",
        operation: "generate" as const,
        fingerprint: "persisted-fingerprint",
      };
      expect(first.claimIdempotency(operation).kind).toBe("claimed");
      first.completeSessionOperation({
        ...operation,
        revision: 1,
        previewUrl: "https://preview.example/art-persisted",
        expiresAt: "2030-01-01T00:00:00.000Z",
        response: { revision: 1 },
      });
      first.close();

      const reopened = new SqliteDesignSessionStore(dbPath);
      const loaded = reopened.getSession("persist-tenant", created.sessionId);
      expect(loaded?.revision).toBe(1);
      expect(loaded?.uiIr.nodes[0]?.title).toBe("Persisted title");
      expect(loaded?.artifactId).toBe("art-persisted");
      expect(loaded?.previewUrl).toBe("https://preview.example/art-persisted");
      const replay = reopened.claimIdempotency(operation);
      expect(replay).toEqual({ kind: "replay", response: { revision: 1 } });
      reopened.close();
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });

  it("supports the SDK session API and exposes structured conflict errors", async () => {
    const inProcessFetch: typeof fetch = async (input, init) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      return app.request(url.replace(/^https?:\/\/uiux\.session/, ""), init);
    };
    const client = new UiuxCloudClient({
      baseUrl: "http://uiux.session",
      apiKey: TENANT_KEY,
      fetchImpl: inProcessFetch,
    });

    const session = await client.sessions.create({ namespace: "default" });
    const generated = await client.sessions.generate(session.sessionId, {
      prompt: "Build an SDK product page",
      componentIds: ["aurora-hero-stage"],
    }, { idempotencyKey: "sdk-generate-key" });
    const target = generated.uiIr.nodes[0]!;
    const patched = await client.sessions.patch(session.sessionId, {
      nodeId: target.nodeId,
      baseRevision: 1,
      changes: { title: "SDK Patched Hero" },
    }, { idempotencyKey: "sdk-patch-key" });
    expect(patched.revision).toBe(2);
    expect(patched.uiIr.nodes[0]?.title).toBe("SDK Patched Hero");

    const latest = await client.sessions.get(session.sessionId);
    expect(latest.revision).toBe(2);

    await expect(
      client.sessions.patch(session.sessionId, {
        nodeId: target.nodeId,
        baseRevision: 1,
        changes: { title: "stale SDK patch" },
      }, { idempotencyKey: "sdk-stale-key" }),
    ).rejects.toMatchObject({
      name: "UiuxApiError",
      code: "ERR_IR_REVISION_CONFLICT",
      ownerModule: "IR",
      faultDomain: "concurrency",
      targetRef: { nodeId: target.nodeId },
    } satisfies Partial<UiuxApiError>);
  });

  it("validates unique componentIds in SessionGenerateRequestSchema before idempotency checks with structured issues", async () => {
    const schemaResult = SessionGenerateRequestSchema.safeParse({
      prompt: "Build a page with duplicate component IDs",
      componentIds: ["aurora-hero-stage", "aurora-hero-stage"],
    });
    expect(schemaResult.success).toBe(false);

    const session = await createSession();
    const response = await request("POST", `/v1/sessions/${session.sessionId}/generate`, {
      prompt: "Build a page with duplicate component IDs",
      componentIds: ["aurora-hero-stage", "aurora-hero-stage"],
    });
    expect(response.status).toBe(400);
    const body = DiagnosticEnvelopeSchema.parse(await response.json());
    expect(body.code).toBe("ERR_GW_VALIDATION");
    expect(body.issues).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          path: ["componentIds"],
        }),
      ]),
    );
  });

  it("prioritizes stale baseRevision conflicts over missing nodeId on patch", async () => {
    const session = await createSession();
    const generated = SessionGenerationResponseSchema.parse(await (await generate(session.sessionId)).json());
    const target = generated.uiIr.nodes[0]!;
    await patch(session.sessionId, target.nodeId, 1, "advance-to-rev-2");

    const staleMissing = await patch(
      session.sessionId,
      "node-no-longer-present",
      1,
      "stale-missing-node",
      { title: "Should report conflict first" },
    );
    expect(staleMissing.status).toBe(409);
    const conflict = DiagnosticEnvelopeSchema.parse(await staleMissing.json());
    expect(conflict).toMatchObject({
      code: "ERR_IR_REVISION_CONFLICT",
      ownerModule: "IR",
      faultDomain: "concurrency",
      targetRef: { nodeId: "node-no-longer-present" },
    });
  });

  it("enforces namespace and rate limits on GET session and classifies store read/create errors under DATA", async () => {
    const localSessions = new SqliteDesignSessionStore(":memory:");
    try {
      const created = localSessions.createSession({
        tenantId: "session-tenant-a",
        namespace: "default",
      });

      const revokedApp = createUiuxApp({
        store: registry,
        retriever,
        composer: new DeterministicTemplateComposer(),
        sessionStore: localSessions,
        artifactStore: new PreviewArtifactStore(),
        tenants: [
          {
            ...TENANTS[0]!,
            namespaces: ["other-namespace"],
          },
        ],
        adminKey: ADMIN_KEY,
        signingSecret: SIGNING_SECRET,
      });
      const forbidden = await revokedApp.request(`/v1/sessions/${created.sessionId}`, {
        method: "GET",
        headers: { authorization: `Bearer ${TENANT_KEY}` },
      });
      expect(forbidden.status).toBe(403);
      expect(DiagnosticEnvelopeSchema.parse(await forbidden.json())).toMatchObject({
        code: "ERR_GW_NAMESPACE_FORBIDDEN",
        ownerModule: "GW",
        faultDomain: "tenant_isolation",
      });

      const limitedApp = createUiuxApp({
        store: registry,
        retriever,
        composer: new DeterministicTemplateComposer(),
        sessionStore: localSessions,
        artifactStore: new PreviewArtifactStore(),
        tenants: [
          {
            ...TENANTS[0]!,
            maxRequestsPerMinute: 1,
          },
        ],
        adminKey: ADMIN_KEY,
        signingSecret: SIGNING_SECRET,
      });
      const firstGet = await limitedApp.request(`/v1/sessions/${created.sessionId}`, {
        method: "GET",
        headers: { authorization: `Bearer ${TENANT_KEY}` },
      });
      expect(firstGet.status).toBe(200);
      const secondGet = await limitedApp.request(`/v1/sessions/${created.sessionId}`, {
        method: "GET",
        headers: { authorization: `Bearer ${TENANT_KEY}` },
      });
      expect(secondGet.status).toBe(429);
      expect(DiagnosticEnvelopeSchema.parse(await secondGet.json())).toMatchObject({
        code: "ERR_GW_RATE_LIMITED",
        ownerModule: "GW",
        faultDomain: "rate_limit",
      });

      const brokenStore = new Proxy(localSessions, {
        get(target, prop, receiver) {
          if (prop === "getSession") {
            return () => {
              throw new Error("SQLITE_BUSY on read");
            };
          }
          if (prop === "createSession") {
            return () => {
              throw new Error("SQLITE_FULL on create");
            };
          }
          const value = Reflect.get(target, prop, receiver);
          return typeof value === "function" ? value.bind(target) : value;
        },
      });
      const brokenApp = createUiuxApp({
        store: registry,
        retriever,
        composer: new DeterministicTemplateComposer(),
        sessionStore: brokenStore,
        artifactStore: new PreviewArtifactStore(),
        tenants: TENANTS,
        adminKey: ADMIN_KEY,
        signingSecret: SIGNING_SECRET,
      });

      const failedRead = await brokenApp.request(`/v1/sessions/${created.sessionId}`, {
        method: "GET",
        headers: { authorization: `Bearer ${TENANT_KEY}` },
      });
      expect(failedRead.status).toBe(500);
      expect(DiagnosticEnvelopeSchema.parse(await failedRead.json())).toMatchObject({
        code: "ERR_DATA_SESSION_READ",
        ownerModule: "DATA",
        faultDomain: "persistence",
        retryable: true,
      });

      const failedCreate = await brokenApp.request("/v1/sessions", {
        method: "POST",
        headers: {
          authorization: `Bearer ${TENANT_KEY}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({ namespace: "default" }),
      });
      expect(failedCreate.status).toBe(500);
      expect(DiagnosticEnvelopeSchema.parse(await failedCreate.json())).toMatchObject({
        code: "ERR_DATA_SESSION_WRITE",
        ownerModule: "DATA",
        faultDomain: "persistence",
        retryable: true,
      });
    } finally {
      localSessions.close();
    }
  });

  it("canonicalizes nested nodeOverrides key order when computing idempotency fingerprints", async () => {
    const session = await createSession();
    const first = await request(
      "POST",
      `/v1/sessions/${session.sessionId}/generate`,
      {
        prompt: "Build a canonical idempotent page",
        componentIds: ["aurora-hero-stage", "spotlight-bento"],
        deliveryMode: "hosted-bundle",
        nodeOverrides: {
          "aurora-hero-stage": { title: "Hero Canonical" },
          "spotlight-bento": { title: "Bento Canonical" },
        },
      },
      TENANT_KEY,
      "canonical-override-key",
    );
    expect(first.status).toBe(201);
    const firstBody = SessionGenerationResponseSchema.parse(await first.json());

    const retry = await request(
      "POST",
      `/v1/sessions/${session.sessionId}/generate`,
      {
        prompt: "Build a canonical idempotent page",
        componentIds: ["aurora-hero-stage", "spotlight-bento"],
        deliveryMode: "hosted-bundle",
        nodeOverrides: {
          "spotlight-bento": { title: "Bento Canonical" },
          "aurora-hero-stage": { title: "Hero Canonical" },
        },
      },
      TENANT_KEY,
      "canonical-override-key",
    );
    expect(retry.status).toBe(201);
    const retryBody = SessionGenerationResponseSchema.parse(await retry.json());
    expect(retryBody.generation.artifactId).toBe(firstBody.generation.artifactId);
    expect(composerCalls).toBe(1);
  });

  it("rejects a concurrent request on the same session with a different Idempotency-Key while one is in-flight", async () => {
    let releaseComposer!: () => void;
    let enteredComposer!: () => void;
    const gate = new Promise<void>((resolve) => {
      releaseComposer = resolve;
    });
    const entered = new Promise<void>((resolve) => {
      enteredComposer = resolve;
    });
    let gatedCalls = 0;
    const delegate = new DeterministicTemplateComposer();
    const localSessions = new SqliteDesignSessionStore(":memory:");
    const localApp = createUiuxApp({
      store: registry,
      retriever,
      composer: {
        mode: "deterministic",
        compose: async (input) => {
          gatedCalls += 1;
          enteredComposer();
          await gate;
          return delegate.compose(input);
        },
      },
      sessionStore: localSessions,
      artifactStore: new PreviewArtifactStore(),
      tenants: TENANTS,
      adminKey: ADMIN_KEY,
      signingSecret: SIGNING_SECRET,
      publicBaseUrl: "http://uiux.session",
    });

    try {
      const created = await localApp.request("/v1/sessions", {
        method: "POST",
        headers: { authorization: `Bearer ${TENANT_KEY}`, "content-type": "application/json" },
        body: JSON.stringify({ namespace: "default" }),
      });
      const session = DesignSessionSchema.parse(await created.json());

      const firstPromise = localApp.request(`/v1/sessions/${session.sessionId}/generate`, {
        method: "POST",
        headers: {
          authorization: `Bearer ${TENANT_KEY}`,
          "content-type": "application/json",
          "idempotency-key": "concurrent-diff-key-1",
        },
        body: JSON.stringify({
          prompt: "Build first concurrent request",
          componentIds: ["aurora-hero-stage"],
          deliveryMode: "hosted-bundle",
        }),
      });
      await entered;

      const secondResponse = await localApp.request(`/v1/sessions/${session.sessionId}/generate`, {
        method: "POST",
        headers: {
          authorization: `Bearer ${TENANT_KEY}`,
          "content-type": "application/json",
          "idempotency-key": "concurrent-diff-key-2",
        },
        body: JSON.stringify({
          prompt: "Build second concurrent request",
          componentIds: ["aurora-hero-stage"],
          deliveryMode: "hosted-bundle",
        }),
      });
      expect(secondResponse.status).toBe(409);
      const secondBody = DiagnosticEnvelopeSchema.parse(await secondResponse.json());
      expect(secondBody).toMatchObject({
        code: "ERR_IR_IDEMPOTENCY_IN_PROGRESS",
        ownerModule: "IR",
        faultDomain: "concurrency",
        retryable: true,
      });

      releaseComposer();
      const firstResponse = await firstPromise;
      expect(firstResponse.status).toBe(201);
      expect(gatedCalls).toBe(1);
    } finally {
      releaseComposer();
      localSessions.close();
    }
  });

  it("enforces namespace revocation and single-deducted rate limits synchronously on session generate and patch", async () => {
    const localSessions = new SqliteDesignSessionStore(":memory:");
    try {
      const session = localSessions.createSession({
        tenantId: "session-tenant-a",
        namespace: "default",
      });

      const revokedApp = createUiuxApp({
        store: registry,
        retriever,
        composer: new DeterministicTemplateComposer(),
        sessionStore: localSessions,
        artifactStore: new PreviewArtifactStore(),
        tenants: [
          {
            ...TENANTS[0]!,
            namespaces: ["other-namespace"],
          },
        ],
        adminKey: ADMIN_KEY,
        signingSecret: SIGNING_SECRET,
        publicBaseUrl: "http://uiux.session",
      });

      const revokedGenerate = await revokedApp.request(`/v1/sessions/${session.sessionId}/generate`, {
        method: "POST",
        headers: {
          authorization: `Bearer ${TENANT_KEY}`,
          "content-type": "application/json",
          "idempotency-key": "revoked-generate",
        },
        body: JSON.stringify({
          prompt: "Should be blocked by namespace",
          componentIds: ["aurora-hero-stage"],
          deliveryMode: "hosted-bundle",
        }),
      });
      expect(revokedGenerate.status).toBe(403);
      expect(DiagnosticEnvelopeSchema.parse(await revokedGenerate.json())).toMatchObject({
        code: "ERR_GW_NAMESPACE_FORBIDDEN",
        ownerModule: "GW",
        faultDomain: "tenant_isolation",
      });

      const limitedApp = createUiuxApp({
        store: registry,
        retriever,
        composer: new DeterministicTemplateComposer(),
        sessionStore: localSessions,
        artifactStore: new PreviewArtifactStore(),
        tenants: [
          {
            ...TENANTS[0]!,
            maxRequestsPerMinute: 2,
          },
        ],
        adminKey: ADMIN_KEY,
        signingSecret: SIGNING_SECRET,
        publicBaseUrl: "http://uiux.session",
      });

      const genRes = await limitedApp.request(`/v1/sessions/${session.sessionId}/generate`, {
        method: "POST",
        headers: {
          authorization: `Bearer ${TENANT_KEY}`,
          "content-type": "application/json",
          "idempotency-key": "rate-gen-1",
        },
        body: JSON.stringify({
          prompt: "First rate-limited session generate",
          componentIds: ["aurora-hero-stage"],
          deliveryMode: "hosted-bundle",
        }),
      });
      expect(genRes.status).toBe(201);
      const genBody = SessionGenerationResponseSchema.parse(await genRes.json());

      // Generate consumed exactly 1 of 2 requests; patch consumes the 2nd and succeeds.
      const patchOk = await limitedApp.request(`/v1/sessions/${session.sessionId}/patch`, {
        method: "POST",
        headers: {
          authorization: `Bearer ${TENANT_KEY}`,
          "content-type": "application/json",
          "idempotency-key": "rate-patch-1",
        },
        body: JSON.stringify({
          nodeId: genBody.uiIr.nodes[0]!.nodeId,
          baseRevision: 1,
          changes: { title: "Second request succeeds" },
        }),
      });
      expect(patchOk.status).toBe(201);

      const patchBlocked = await limitedApp.request(`/v1/sessions/${session.sessionId}/patch`, {
        method: "POST",
        headers: {
          authorization: `Bearer ${TENANT_KEY}`,
          "content-type": "application/json",
          "idempotency-key": "rate-patch-2",
        },
        body: JSON.stringify({
          nodeId: genBody.uiIr.nodes[0]!.nodeId,
          baseRevision: 2,
          changes: { title: "Third request blocked" },
        }),
      });
      expect(patchBlocked.status).toBe(429);
      expect(DiagnosticEnvelopeSchema.parse(await patchBlocked.json())).toMatchObject({
        code: "ERR_GW_RATE_LIMITED",
        ownerModule: "GW",
        faultDomain: "rate_limit",
      });
    } finally {
      localSessions.close();
    }
  });

  it("handles concurrent file-backed writers alongside SqliteGuardStateStore without SQLITE_BUSY", async () => {
    const directory = await mkdtemp(path.join(tmpdir(), "uiux-session-busy-"));
    const dbPath = path.join(directory, "shared.sqlite");
    const storeA = new SqliteDesignSessionStore(dbPath);
    const storeB = new SqliteDesignSessionStore(dbPath);
    const guardStore = new SqliteGuardStateStore(dbPath);
    const guard = new AntiScrapingGuard(undefined, guardStore);
    const policy = { ...TENANTS[0]!, maxRequestsPerMinute: 100 };

    try {
      const session = storeA.createSession({ tenantId: policy.tenantId, namespace: "default" });
      await Promise.all(
        Array.from({ length: 12 }, (_, index) =>
          Promise.resolve().then(() => {
            guard.checkRateLimit(policy, "default");
            const writer = index % 2 === 0 ? storeA : storeB;
            return writer.claimIdempotency({
              tenantId: policy.tenantId,
              sessionId: session.sessionId,
              key: `busy-key-${index}`,
              operation: "generate",
              fingerprint: `fp-${index}`,
            });
          }),
        ),
      );
      expect(storeB.getSession(policy.tenantId, session.sessionId)?.sessionId).toBe(session.sessionId);
    } finally {
      storeA.close();
      storeB.close();
      guardStore.close();
      await rm(directory, { recursive: true, force: true });
    }
  });
});
