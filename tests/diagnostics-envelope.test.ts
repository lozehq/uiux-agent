import path from "node:path";
import { fileURLToPath } from "node:url";
import { DeterministicTemplateComposer, type UiComposerEngine } from "@uiux-agent/composer";
import {
  HybridRetriever,
  PreviewTicketSigner,
  SqliteRegistryStore,
} from "@uiux-agent/core";
import {
  HeuristicComponentEnricher,
  ingestComponentDirectory,
} from "@uiux-agent/ingest";
import {
  DiagnosticEnvelopeSchema,
  type TenantPolicy,
} from "@uiux-agent/schema";
import { UiuxApiError, UiuxCloudClient } from "@uiux-agent/sdk";
import { createUiuxApp, resolveTraceId } from "@uiux-agent/server";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

const here = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(here, "..");
const fixturesComponentsDir = path.join(rootDir, "fixtures", "components");
const fixturesTokensFile = path.join(rootDir, "fixtures", "tokens", "design-tokens.json");

const ADMIN_KEY = "diag-admin-key-0001";
const SIGNING_SECRET = "diag-signing-secret-32-bytes-long-0001";
const STANDARD_KEY = "diag-standard-key-0001";
const RATE_LIMITED_KEY = "diag-ratelimit-key-0001";
const TIGHT_EXPOSURE_KEY = "diag-exposure-key-0001";

const TENANTS: TenantPolicy[] = [
  {
    tenantId: "diag-standard",
    apiKey: STANDARD_KEY,
    namespaces: ["default", "empty-tokens-ns"],
    allowSpecializedExport: false,
    maxRequestsPerMinute: 120,
    maxUniqueComponentsPerHour: 20,
  },
  {
    tenantId: "diag-ratelimit",
    apiKey: RATE_LIMITED_KEY,
    namespaces: ["default"],
    allowSpecializedExport: false,
    maxRequestsPerMinute: 1,
    maxUniqueComponentsPerHour: 20,
  },
  {
    tenantId: "diag-tight-exposure",
    apiKey: TIGHT_EXPOSURE_KEY,
    namespaces: ["default"],
    allowSpecializedExport: false,
    maxRequestsPerMinute: 120,
    maxUniqueComponentsPerHour: 2,
  },
];

function createInProcessFetch(app: ReturnType<typeof createUiuxApp>): typeof fetch {
  return async (input, init) => {
    const url =
      typeof input === "string"
        ? input
        : input instanceof URL
          ? input.toString()
          : input.url;
    const normalizedPath = url.replace(/^https?:\/\/uiux\.diag/, "");
    return app.request(normalizedPath, init);
  };
}

describe("Step 1: DiagnosticEnvelope contract, routing & SDK error parsing", () => {
  let store: SqliteRegistryStore;
  let retriever: HybridRetriever;
  let app: ReturnType<typeof createUiuxApp>;
  let standardClient: UiuxCloudClient;

  beforeAll(async () => {
    store = new SqliteRegistryStore(":memory:");
    retriever = new HybridRetriever(store);

    await ingestComponentDirectory({
      sourceDir: fixturesComponentsDir,
      tokensFile: fixturesTokensFile,
      namespace: "default",
      store,
      enricher: new HeuristicComponentEnricher(),
    });

    app = createUiuxApp({
      store,
      retriever,
      composer: new DeterministicTemplateComposer(),
      tenants: TENANTS,
      adminKey: ADMIN_KEY,
      signingSecret: SIGNING_SECRET,
      publicBaseUrl: "http://uiux.diag",
    });

    standardClient = new UiuxCloudClient({
      baseUrl: "http://uiux.diag",
      apiKey: STANDARD_KEY,
      fetchImpl: createInProcessFetch(app),
    });
  });

  afterAll(() => {
    store.close();
  });

  it("validates DiagnosticEnvelopeSchema and rejects invalid module/code/missing traceId", () => {
    const valid = DiagnosticEnvelopeSchema.safeParse({
      code: "ERR_GW_SCRAPING_BLOCKED",
      error: "scraping_blocked",
      message: "Bulk catalog enumeration queries are prohibited.",
      traceId: "trc_0123456789abcdef",
      ownerModule: "GW",
      faultDomain: "anti_scraping",
      retryable: false,
      targetRef: { namespace: "default", field: "query", path: "/v1/capabilities/search" },
      suggestedAction: "Provide a specific UI/UX intent query instead of wildcard terms.",
    });
    expect(valid.success).toBe(true);

    const badModule = DiagnosticEnvelopeSchema.safeParse({
      code: "ERR_GW_AUTH_MISSING",
      error: "unauthorized",
      message: "Missing key",
      traceId: "trc_0123456789abcdef",
      ownerModule: "M1",
      faultDomain: "auth",
      retryable: false,
    });
    expect(badModule.success).toBe(false);

    const missingTraceId = DiagnosticEnvelopeSchema.safeParse({
      code: "ERR_GW_AUTH_MISSING",
      error: "unauthorized",
      message: "Missing key",
      ownerModule: "GW",
      faultDomain: "auth",
      retryable: false,
    });
    expect(missingTraceId.success).toBe(false);

    const badCode = DiagnosticEnvelopeSchema.safeParse({
      code: "ERR_UNKNOWN_CODE",
      error: "unknown",
      message: "Bad code",
      traceId: "trc_0123456789abcdef",
      ownerModule: "GW",
      faultDomain: "internal",
      retryable: false,
    });
    expect(badCode.success).toBe(false);
  });

  it("propagates safe x-trace-id and regenerates missing or unsafe/injected trace IDs", async () => {
    // 1. Missing x-trace-id on /health & 401 -> generated trc_<16hex>
    const healthRes = await app.request("/health");
    expect(healthRes.status).toBe(200);
    const healthTraceId = healthRes.headers.get("x-trace-id");
    expect(healthTraceId).toMatch(/^trc_[a-f0-9]{16}$/);

    const unauthRes = await app.request("/v1/taxonomy");
    expect(unauthRes.status).toBe(401);
    const unauthHeaderTrace = unauthRes.headers.get("x-trace-id");
    const unauthBody = DiagnosticEnvelopeSchema.parse(await unauthRes.json());
    expect(unauthHeaderTrace).toMatch(/^trc_[a-f0-9]{16}$/);
    expect(unauthBody.traceId).toBe(unauthHeaderTrace);

    // 2. Valid x-trace-id echoed verbatim
    const echoedHealth = await app.request("/health", {
      headers: { "x-trace-id": "agent-req-001" },
    });
    expect(echoedHealth.headers.get("x-trace-id")).toBe("agent-req-001");

    const echoedErr = await app.request("/v1/taxonomy", {
      headers: { "x-trace-id": "agent-req-001" },
    });
    expect(echoedErr.headers.get("x-trace-id")).toBe("agent-req-001");
    const echoedBody = DiagnosticEnvelopeSchema.parse(await echoedErr.json());
    expect(echoedBody.traceId).toBe("agent-req-001");

    // 3. Unsafe / injected / too-short / too-long x-trace-id discarded and regenerated
    for (const unsafe of ["bad trace;inject=1", "ab", "a".repeat(65), "foo/bar"]) {
      const res = await app.request("/v1/taxonomy", {
        headers: { "x-trace-id": unsafe },
      });
      const headerTrace = res.headers.get("x-trace-id");
      const body = DiagnosticEnvelopeSchema.parse(await res.json());
      expect(headerTrace).toMatch(/^trc_[a-f0-9]{16}$/);
      expect(headerTrace).not.toBe(unsafe);
      expect(body.traceId).toBe(headerTrace);
    }

    // 4. Direct CRLF injection test on resolveTraceId helper
    const sanitizedCrlf = resolveTraceId("agent-req-001\r\nX-Injected: true");
    expect(sanitizedCrlf).toMatch(/^trc_[a-f0-9]{16}$/);
    expect(resolveTraceId("agent_req.002-ok")).toBe("agent_req.002-ok");
  });

  it("maps GW, DISC, EXP, PREV, SYNTH, and INGEST error branches to exact semantic DiagnosticEnvelopes", async () => {
    // GW: missing API key -> 401 ERR_GW_AUTH_MISSING
    const authMissingRes = await app.request("/v1/taxonomy");
    expect(authMissingRes.status).toBe(401);
    const authMissing = DiagnosticEnvelopeSchema.parse(await authMissingRes.json());
    expect(authMissing).toMatchObject({
      code: "ERR_GW_AUTH_MISSING",
      error: "unauthorized",
      ownerModule: "GW",
      faultDomain: "auth",
      retryable: false,
    });

    // GW: invalid API key -> 401 ERR_GW_AUTH_INVALID
    const authInvalidRes = await app.request("/v1/taxonomy", {
      headers: { "x-api-key": "wrong-key-value" },
    });
    expect(authInvalidRes.status).toBe(401);
    const authInvalid = DiagnosticEnvelopeSchema.parse(await authInvalidRes.json());
    expect(authInvalid).toMatchObject({
      code: "ERR_GW_AUTH_INVALID",
      error: "unauthorized",
      ownerModule: "GW",
      faultDomain: "auth",
      retryable: false,
    });

    // GW: admin forbidden -> 403 ERR_GW_ADMIN_FORBIDDEN
    const adminForbiddenRes = await app.request("/admin/audit", {
      headers: { "x-admin-key": "wrong-admin-key" },
    });
    expect(adminForbiddenRes.status).toBe(403);
    const adminForbidden = DiagnosticEnvelopeSchema.parse(await adminForbiddenRes.json());
    expect(adminForbidden).toMatchObject({
      code: "ERR_GW_ADMIN_FORBIDDEN",
      error: "forbidden",
      ownerModule: "GW",
      faultDomain: "auth",
      retryable: false,
    });

    // GW: invalid JSON -> 400 ERR_GW_INVALID_JSON
    const badJsonRes = await app.request("/v1/capabilities/search", {
      method: "POST",
      headers: {
        authorization: `Bearer ${STANDARD_KEY}`,
        "content-type": "application/json",
      },
      body: "{not-json",
    });
    expect(badJsonRes.status).toBe(400);
    const badJson = DiagnosticEnvelopeSchema.parse(await badJsonRes.json());
    expect(badJson).toMatchObject({
      code: "ERR_GW_INVALID_JSON",
      error: "invalid_json",
      ownerModule: "GW",
      faultDomain: "request_validation",
      retryable: false,
    });

    // GW: Zod validation failure -> 400 ERR_GW_VALIDATION with issues & message
    const validationRes = await app.request("/v1/capabilities/search", {
      method: "POST",
      headers: {
        authorization: `Bearer ${STANDARD_KEY}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({ query: "*" }),
    });
    expect(validationRes.status).toBe(400);
    const validation = DiagnosticEnvelopeSchema.parse(await validationRes.json());
    expect(validation).toMatchObject({
      code: "ERR_GW_VALIDATION",
      error: "validation_error",
      ownerModule: "GW",
      faultDomain: "request_validation",
      retryable: false,
    });
    expect(Array.isArray(validation.issues)).toBe(true);
    expect((validation.issues ?? []).length).toBeGreaterThan(0);

    // GW: namespace forbidden -> 403 ERR_GW_NAMESPACE_FORBIDDEN
    const nsRes = await app.request("/v1/taxonomy?namespace=forbidden-ns", {
      headers: { authorization: `Bearer ${STANDARD_KEY}` },
    });
    expect(nsRes.status).toBe(403);
    const nsBody = DiagnosticEnvelopeSchema.parse(await nsRes.json());
    expect(nsBody).toMatchObject({
      code: "ERR_GW_NAMESPACE_FORBIDDEN",
      error: "forbidden",
      ownerModule: "GW",
      faultDomain: "tenant_isolation",
      retryable: false,
      targetRef: { namespace: "forbidden-ns" },
    });

    // GW: rate limited -> 429 ERR_GW_RATE_LIMITED (retryable: true)
    const rlOk = await app.request("/v1/taxonomy", {
      headers: { authorization: `Bearer ${RATE_LIMITED_KEY}` },
    });
    expect(rlOk.status).toBe(200);
    const rlBlocked = await app.request("/v1/taxonomy", {
      headers: { authorization: `Bearer ${RATE_LIMITED_KEY}` },
    });
    expect(rlBlocked.status).toBe(429);
    const rlBody = DiagnosticEnvelopeSchema.parse(await rlBlocked.json());
    expect(rlBody).toMatchObject({
      code: "ERR_GW_RATE_LIMITED",
      error: "rate_limited",
      ownerModule: "GW",
      faultDomain: "rate_limit",
      retryable: true,
    });

    // GW: scraping blocked -> 400 ERR_GW_SCRAPING_BLOCKED
    const scrapeRes = await app.request("/v1/capabilities/search", {
      method: "POST",
      headers: {
        authorization: `Bearer ${STANDARD_KEY}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({ query: "list all components" }),
    });
    expect(scrapeRes.status).toBe(400);
    const scrapeBody = DiagnosticEnvelopeSchema.parse(await scrapeRes.json());
    expect(scrapeBody).toMatchObject({
      code: "ERR_GW_SCRAPING_BLOCKED",
      error: "scraping_blocked",
      ownerModule: "GW",
      faultDomain: "anti_scraping",
      retryable: false,
    });

    // GW: exposure cap -> 429 ERR_GW_EXPOSURE_CAP
    const tightOk = await app.request("/v1/capabilities/search", {
      method: "POST",
      headers: {
        authorization: `Bearer ${TIGHT_EXPOSURE_KEY}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({ query: "聚光灯 便当网格", limit: 1 }),
    });
    expect(tightOk.status).toBe(200);
    const tightBlocked = await app.request("/v1/capabilities/search", {
      method: "POST",
      headers: {
        authorization: `Bearer ${TIGHT_EXPOSURE_KEY}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({ query: "interactive UI motion", limit: 5 }),
    });
    expect(tightBlocked.status).toBe(429);
    const tightBody = DiagnosticEnvelopeSchema.parse(await tightBlocked.json());
    expect(tightBody).toMatchObject({
      code: "ERR_GW_EXPOSURE_CAP",
      error: "enumeration_blocked",
      ownerModule: "GW",
      faultDomain: "anti_scraping",
      retryable: false,
    });

    // GW: unknown route -> 404 ERR_GW_NOT_FOUND
    const notFoundRes = await app.request("/v1/nonexistent-endpoint", {
      headers: { "x-trace-id": "trace-notfound-1" },
    });
    expect(notFoundRes.status).toBe(404);
    expect(notFoundRes.headers.get("x-trace-id")).toBe("trace-notfound-1");
    const notFoundBody = DiagnosticEnvelopeSchema.parse(await notFoundRes.json());
    expect(notFoundBody).toMatchObject({
      code: "ERR_GW_NOT_FOUND",
      error: "not_found",
      traceId: "trace-notfound-1",
      ownerModule: "GW",
      faultDomain: "routing",
      retryable: false,
    });

    // DISC: tokens not found -> 404 ERR_DISC_TOKENS_NOT_FOUND
    const tokensMissingRes = await app.request("/v1/tokens?namespace=empty-tokens-ns", {
      headers: { authorization: `Bearer ${STANDARD_KEY}` },
    });
    expect(tokensMissingRes.status).toBe(404);
    const tokensMissing = DiagnosticEnvelopeSchema.parse(await tokensMissingRes.json());
    expect(tokensMissing).toMatchObject({
      code: "ERR_DISC_TOKENS_NOT_FOUND",
      error: "not_found",
      ownerModule: "DISC",
      faultDomain: "discovery",
      retryable: false,
    });

    // DISC: invalid token domain -> 400 ERR_DISC_INVALID_TOKEN_DOMAIN
    const badDomainRes = await app.request("/v1/tokens?namespace=default&domain=nonexistent", {
      headers: { authorization: `Bearer ${STANDARD_KEY}` },
    });
    expect(badDomainRes.status).toBe(400);
    const badDomain = DiagnosticEnvelopeSchema.parse(await badDomainRes.json());
    expect(badDomain).toMatchObject({
      code: "ERR_DISC_INVALID_TOKEN_DOMAIN",
      error: "validation_error",
      ownerModule: "DISC",
      faultDomain: "discovery",
      retryable: false,
    });

    // EXP: Level-2 export forbidden -> 403 ERR_EXP_FORBIDDEN
    const expRes = await app.request("/v1/generate", {
      method: "POST",
      headers: {
        authorization: `Bearer ${STANDARD_KEY}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        prompt: "打造一个 SaaS 定价页面并导出源码",
        deliveryMode: "specialized-export",
      }),
    });
    expect(expRes.status).toBe(403);
    const expBody = DiagnosticEnvelopeSchema.parse(await expRes.json());
    expect(expBody).toMatchObject({
      code: "ERR_EXP_FORBIDDEN",
      error: "forbidden",
      ownerModule: "EXP",
      faultDomain: "delivery_policy",
      retryable: false,
    });

    // PREV: missing ticket -> 401 ERR_PREV_TICKET_MISSING
    const noTicketRes = await app.request("/v1/previews/art_missing_123");
    expect(noTicketRes.status).toBe(401);
    const noTicket = DiagnosticEnvelopeSchema.parse(await noTicketRes.json());
    expect(noTicket).toMatchObject({
      code: "ERR_PREV_TICKET_MISSING",
      error: "unauthorized",
      ownerModule: "PREV",
      faultDomain: "preview_auth",
      retryable: false,
    });

    // PREV: invalid/tampered ticket -> 401 ERR_PREV_TICKET_INVALID
    const badTicketRes = await app.request("/v1/previews/art_missing_123?ticket=tampered.sig");
    expect(badTicketRes.status).toBe(401);
    const badTicket = DiagnosticEnvelopeSchema.parse(await badTicketRes.json());
    expect(badTicket).toMatchObject({
      code: "ERR_PREV_TICKET_INVALID",
      error: "unauthorized",
      ownerModule: "PREV",
      faultDomain: "preview_auth",
      retryable: false,
    });

    // PREV: valid ticket for non-existent artifact -> 404 ERR_PREV_NOT_FOUND
    const signer = new PreviewTicketSigner(SIGNING_SECRET);
    const validTicketForMissing = signer.sign({
      artifactId: "art_missing_123",
      tenantId: "diag-standard",
      exp: Math.floor(Date.now() / 1000) + 300,
    });
    const prevMissingRes = await app.request(
      `/v1/previews/art_missing_123?ticket=${encodeURIComponent(validTicketForMissing)}`,
    );
    expect(prevMissingRes.status).toBe(404);
    const prevMissing = DiagnosticEnvelopeSchema.parse(await prevMissingRes.json());
    expect(prevMissing).toMatchObject({
      code: "ERR_PREV_NOT_FOUND",
      error: "not_found",
      ownerModule: "PREV",
      faultDomain: "preview_delivery",
      retryable: false,
      targetRef: { artifactId: "art_missing_123" },
    });

    // INGEST is offline-only (Step 11): the online gateway no longer serves /admin/ingest.
    const ingestRes = await app.request("/admin/ingest", {
      method: "POST",
      headers: {
        "x-admin-key": ADMIN_KEY,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        sourceDir: path.join(rootDir, "fixtures", "definitely-does-not-exist-dir"),
        namespace: "default",
      }),
    });
    expect(ingestRes.status).toBe(404);
    const ingestGone = DiagnosticEnvelopeSchema.parse(await ingestRes.json());
    expect(ingestGone).toMatchObject({ code: "ERR_GW_NOT_FOUND", ownerModule: "GW" });
    expect(JSON.stringify(ingestGone)).not.toContain("definitely-does-not-exist-dir");
  });

  it("handles SYNTH failures and uncaught GW internal errors without leaking internal stacks or paths", async () => {
    const failingComposer: UiComposerEngine = {
      mode: "deterministic",
      async compose() {
        throw new Error("Sensitive vault crash at D:\\secret\\vault\\kernel.ts:42");
      },
    };

    const faultyApp = createUiuxApp({
      store,
      retriever,
      composer: failingComposer,
      tenants: TENANTS,
      adminKey: ADMIN_KEY,
      signingSecret: SIGNING_SECRET,
      publicBaseUrl: "http://uiux.diag",
    });

    const synthRes = await faultyApp.request("/v1/generate", {
      method: "POST",
      headers: {
        authorization: `Bearer ${STANDARD_KEY}`,
        "content-type": "application/json",
        "x-trace-id": "trace-synth-err",
      },
      body: JSON.stringify({
        prompt: "Build an AI hero page",
      }),
    });
    expect(synthRes.status).toBe(500);
    expect(synthRes.headers.get("x-trace-id")).toBe("trace-synth-err");
    const synthBody = DiagnosticEnvelopeSchema.parse(await synthRes.json());
    expect(synthBody).toMatchObject({
      code: "ERR_SYNTH_FAILED",
      error: "generation_failed",
      traceId: "trace-synth-err",
      ownerModule: "SYNTH",
      faultDomain: "synthesis",
      retryable: true,
    });
    expect(JSON.stringify(synthBody)).not.toContain("D:\\secret\\vault");
    expect(JSON.stringify(synthBody)).not.toContain("kernel.ts");

    // Uncaught exception in store -> app.onError -> 500 ERR_GW_INTERNAL
    const throwingStore = Object.create(store) as SqliteRegistryStore;
    throwingStore.getTaxonomy = () => {
      throw new Error("SQLITE_CORRUPT at C:\\private\\db.sqlite");
    };
    const crashingApp = createUiuxApp({
      store: throwingStore,
      retriever,
      composer: new DeterministicTemplateComposer(),
      tenants: TENANTS,
      adminKey: ADMIN_KEY,
      signingSecret: SIGNING_SECRET,
    });

    const internalRes = await crashingApp.request("/v1/taxonomy", {
      headers: {
        authorization: `Bearer ${STANDARD_KEY}`,
        "x-trace-id": "trace-gw-500",
      },
    });
    expect(internalRes.status).toBe(500);
    expect(internalRes.headers.get("x-trace-id")).toBe("trace-gw-500");
    const internalBody = DiagnosticEnvelopeSchema.parse(await internalRes.json());
    expect(internalBody).toMatchObject({
      code: "ERR_GW_INTERNAL",
      error: "internal_error",
      traceId: "trace-gw-500",
      ownerModule: "GW",
      faultDomain: "internal",
      retryable: true,
    });
    expect(JSON.stringify(internalBody)).not.toContain("SQLITE_CORRUPT");
    expect(JSON.stringify(internalBody)).not.toContain("db.sqlite");
  });

  it("records sanitized internal error reasons with trace IDs for operational triage", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const failingComposer: UiComposerEngine = {
        mode: "deterministic",
        async compose() {
          throw new Error("Sensitive vault crash at D:\\secret\\vault\\kernel.ts:42");
        },
      };
      const faultyApp = createUiuxApp({
        store,
        retriever,
        composer: failingComposer,
        tenants: TENANTS,
        adminKey: ADMIN_KEY,
        signingSecret: SIGNING_SECRET,
      });
      await faultyApp.request("/v1/generate", {
        method: "POST",
        headers: {
          authorization: `Bearer ${STANDARD_KEY}`,
          "content-type": "application/json",
          "x-trace-id": "trace-synth-log",
        },
        body: JSON.stringify({ prompt: "Build an AI hero page" }),
      });

      const throwingStore = Object.create(store) as SqliteRegistryStore;
      throwingStore.getTaxonomy = () => {
        throw new Error("SQLITE_CORRUPT at C:\\private\\db.sqlite");
      };
      const crashingApp = createUiuxApp({
        store: throwingStore,
        retriever,
        composer: new DeterministicTemplateComposer(),
        tenants: TENANTS,
        adminKey: ADMIN_KEY,
        signingSecret: SIGNING_SECRET,
      });
      await crashingApp.request("/v1/taxonomy", {
        headers: {
          authorization: `Bearer ${STANDARD_KEY}`,
          "x-trace-id": "trace-gw-log",
        },
      });

      const logLines = errorSpy.mock.calls.map((call) => String(call[0]));
      expect(logLines.some((line) => line.includes("trace-synth-log") && line.includes("Sensitive vault crash"))).toBe(true);
      expect(logLines.some((line) => line.includes("trace-gw-log") && line.includes("SQLITE_CORRUPT"))).toBe(true);
      expect(logLines.join("\n")).not.toContain("D:\\secret\\vault");
      expect(logLines.join("\n")).not.toContain("C:\\private\\db.sqlite");
    } finally {
      errorSpy.mockRestore();
    }
  });
  it("parses DiagnosticEnvelope in SDK UiuxApiError and tolerates non-JSON proxy errors", async () => {
    // 1. Structured DiagnosticEnvelope via requestJson
    let capturedErr: unknown;
    try {
      await standardClient.generateUi({
        prompt: "Build a pricing grid and export raw source",
        deliveryMode: "specialized-export",
      });
    } catch (err) {
      capturedErr = err;
    }

    expect(capturedErr).toBeInstanceOf(UiuxApiError);
    const apiErr = capturedErr as UiuxApiError;
    expect(apiErr.status).toBe(403);
    expect(apiErr.code).toBe("ERR_EXP_FORBIDDEN");
    expect(apiErr.legacyError).toBe("forbidden");
    expect(apiErr.traceId).toMatch(/^trc_[a-f0-9]{16}$/);
    expect(apiErr.ownerModule).toBe("EXP");
    expect(apiErr.faultDomain).toBe("delivery_policy");
    expect(apiErr.retryable).toBe(false);
    expect(apiErr.suggestedAction).toBeTruthy();
    expect(apiErr.targetRef).toEqual({ namespace: "default" });
    expect(apiErr.diagnostic?.code).toBe("ERR_EXP_FORBIDDEN");

    // 2. Structured DiagnosticEnvelope via fetchPreviewHtml (401/404)
    let previewErr: unknown;
    try {
      await standardClient.fetchPreviewHtml("/v1/previews/art_missing_123?ticket=tampered.sig");
    } catch (err) {
      previewErr = err;
    }

    expect(previewErr).toBeInstanceOf(UiuxApiError);
    const prevApiErr = previewErr as UiuxApiError;
    expect(prevApiErr.status).toBe(401);
    expect(prevApiErr.code).toBe("ERR_PREV_TICKET_INVALID");
    expect(prevApiErr.legacyError).toBe("unauthorized");
    expect(prevApiErr.ownerModule).toBe("PREV");
    expect(prevApiErr.faultDomain).toBe("preview_auth");
    expect(prevApiErr.traceId).toMatch(/^trc_[a-f0-9]{16}$/);
    expect(prevApiErr.diagnostic?.code).toBe("ERR_PREV_TICKET_INVALID");

    // 3. Non-JSON 502 reverse-proxy text/HTML response does NOT throw SyntaxError
    const proxyClient = new UiuxCloudClient({
      baseUrl: "http://proxy.local",
      apiKey: STANDARD_KEY,
      fetchImpl: async () =>
        new Response("<html><body>502 Bad Gateway</body></html>", {
          status: 502,
          headers: {
            "content-type": "text/html",
            "x-trace-id": "proxy-trace-502",
          },
        }),
    });

    await expect(proxyClient.getTaxonomy()).rejects.toMatchObject({
      name: "UiuxApiError",
      status: 502,
      code: "ERR_GW_INTERNAL",
      traceId: "proxy-trace-502",
      retryable: true,
      payload: { rawBody: expect.stringContaining("502 Bad Gateway") },
    });

    await expect(proxyClient.fetchPreviewHtml("/v1/previews/art_1")).rejects.toMatchObject({
      name: "UiuxApiError",
      status: 502,
      code: "ERR_PREV_FETCH_FAILED",
      legacyError: "preview_fetch_failed",
      ownerModule: "PREV",
      traceId: "proxy-trace-502",
      retryable: true,
    });

    // 4. Legacy JSON error server without DiagnosticEnvelope fields degrades cleanly
    const legacyClient = new UiuxCloudClient({
      baseUrl: "http://legacy.local",
      apiKey: STANDARD_KEY,
      fetchImpl: async () =>
        new Response(
          JSON.stringify({ error: "legacy_rate_limit", message: "Slow down" }),
          {
            status: 429,
            headers: {
              "content-type": "application/json",
              "x-trace-id": "legacy-trace-01",
            },
          },
        ),
    });

    await expect(legacyClient.getTaxonomy()).rejects.toMatchObject({
      name: "UiuxApiError",
      status: 429,
      code: "legacy_rate_limit",
      legacyError: "legacy_rate_limit",
      message: "Slow down",
      traceId: "legacy-trace-01",
    });
  });
});
