import { createRequire } from "node:module";
import { describe, expect, it } from "vitest";
import { HybridRetriever, SqliteRegistryStore } from "@uiux-agent/core";
import { GenerateUiRequestSchema, UiBlueprintSchema } from "@uiux-agent/schema";
import { createUiuxApp } from "@uiux-agent/server";
import { ClaudePlanner } from "../packages/composer/src/plane-a/planner.js";
import { synthesizeWithClaude } from "../packages/composer/src/plane-b/claude-synth.js";
import { resolveBlueprintCompatibility } from "../packages/composer/src/plane-b/compat-solver.js";
import { modelUpstreamError } from "../packages/composer/src/model-errors.js";
import { ComposerError } from "../packages/composer/src/errors.js";

const Anthropic = createRequire(new URL("../packages/composer/package.json", import.meta.url))("@anthropic-ai/sdk").default;
const catalog = { getDesignTokens: () => null, searchCapabilities: async () => [], getPublicContractsByIds: () => [] };
const request = GenerateUiRequestSchema.parse({ prompt: "Create an Agent interface" });
const secret = "DO_NOT_LEAK_PROVIDER_SECRET";
const nativeFailure = () => new TypeError("fetch failed " + secret, {
  cause: Object.assign(new Error("C:/private/provider " + secret), { code: "ECONNREFUSED" }),
});

describe("stage-specific model failures", () => {
  it.each(["PLAN", "SYNTH"] as const)("classifies %s connection failure without exposing the raw cause", owner => {
    const error = modelUpstreamError(new Anthropic.APIConnectionError({ cause: nativeFailure() }), owner, "default")!;
    expect(error.details).toMatchObject({ code: `ERR_${owner}_MODEL_UNAVAILABLE`, ownerModule: owner, httpStatus: 503, retryable: true,
      issues: [expect.objectContaining({ reason: "connection_failed", transportCode: "ECONNREFUSED" })] });
    expect(JSON.stringify(error.details)).not.toMatch(/DO_NOT_LEAK|private|provider_secret/i);
  });
  it.each([400, 401, 403, 404, 422])("classifies upstream HTTP %i as rejection, not bad tenant auth or blueprint", status => {
    const error = modelUpstreamError(Anthropic.APIError.generate(status, { error: { type: "invalid_request_error", message: secret } }, secret, new Headers()), "PLAN")!;
    expect(error.details).toMatchObject({ code: "ERR_PLAN_MODEL_REJECTED", httpStatus: 502, retryable: false,
      issues: [expect.objectContaining({ upstreamStatus: status })] });
    expect(JSON.stringify(error.details)).not.toContain(secret);
  });
  it.each([408, 429, 500, 503, 529])("classifies upstream HTTP %i as unavailable with safe retry guidance", status => {
    const error = modelUpstreamError(Anthropic.APIError.generate(status, {}, secret, new Headers()), "SYNTH")!;
    expect(error.details).toMatchObject({ code: "ERR_SYNTH_MODEL_UNAVAILABLE", httpStatus: 503, retryable: true });
  });
  it("distinguishes timeout, cancellation and malformed protocol", () => {
    expect(modelUpstreamError(new Anthropic.APIConnectionTimeoutError(), "PLAN")?.details)
      .toMatchObject({ code: "ERR_PLAN_MODEL_UNAVAILABLE", issues: [expect.objectContaining({ reason: "request_timeout" })] });
    expect(modelUpstreamError(new Anthropic.APIUserAbortError(), "PLAN")?.details.retryable).toBe(false);
    expect(modelUpstreamError(new SyntaxError(secret), "SYNTH")?.details)
      .toMatchObject({ code: "ERR_SYNTH_MODEL_PROTOCOL", httpStatus: 502, retryable: false,
        issues: [expect.objectContaining({ errorType: "SyntaxError" })] });
    expect(modelUpstreamError(new Error("unrelated database failure"), "SYNTH")).toBeUndefined();
    const existing = new ComposerError({ code: "ERR_SYNTH_COMPAT_CONFLICT", ownerModule: "SYNTH", faultDomain: "compatibility", httpStatus: 422, message: "Existing check" });
    expect(modelUpstreamError(existing, "SYNTH")).toBe(existing);
  });
  it.each([
    ["overloaded_error", "UNAVAILABLE", 503, true],
    ["rate_limit_error", "UNAVAILABLE", 503, true],
    ["authentication_error", "REJECTED", 502, false],
    ["invalid_request_error", "REJECTED", 502, false],
  ] as const)("classifies streamed %s errors without relying on HTTP status or provider text", (type, kind, status, retryable) => {
    const error = new Anthropic.APIError(undefined, { type, message: secret }, secret, undefined);
    const mapped = modelUpstreamError(error, "PLAN")!;
    expect(mapped.details).toMatchObject({ code: `ERR_PLAN_MODEL_${kind}`, httpStatus: status, retryable,
      issues: [expect.objectContaining({ upstreamType: type })] });
    expect(JSON.stringify(mapped.details)).not.toContain(secret);
  });
});

describe("real installed SDK error paths", () => {
  it("does not label a refused connection as an invalid blueprint", async () => {
    const client = new Anthropic({ apiKey: "offline", maxRetries: 0, fetch: async () => { throw nativeFailure(); } });
    await expect(new ClaudePlanner({ client, model: "auto/fixture", maxIterations: 1 }).plan({ request, catalog }))
      .rejects.toMatchObject({ details: { code: "ERR_PLAN_MODEL_UNAVAILABLE", httpStatus: 503 } });
  });
  it("keeps real blueprint-delivery failures separate", async () => {
    const client: any = { beta: { messages: { toolRunner() { return { async *[Symbol.asyncIterator]() {
      yield { async *[Symbol.asyncIterator]() {}, async finalMessage() {
        return { model: "fixture", stop_reason: "end_turn", content: [], usage: { input_tokens: 0, output_tokens: 0 } };
      } };
    } }; } } } };
    await expect(new ClaudePlanner({ client, model: "fixture", maxIterations: 1 }).plan({ request, catalog }))
      .rejects.toMatchObject({ details: { code: "ERR_PLAN_INVALID_BLUEPRINT", issues: [expect.objectContaining({ reason: "missing_submission" })] } });
  });
  it("recognizes a provider error carried inside a real HTTP 200 SSE stream", async () => {
    const client = new Anthropic({ apiKey: "offline", maxRetries: 0, fetch: async () =>
      new Response(`event: error\ndata: ${JSON.stringify({ type: "error", error: { type: "overloaded_error", message: secret } })}\n\n`,
        { headers: { "content-type": "text/event-stream" } }) });
    await expect(new ClaudePlanner({ client, model: "auto/fixture", maxIterations: 1 }).plan({ request, catalog }))
      .rejects.toMatchObject({ details: { code: "ERR_PLAN_MODEL_UNAVAILABLE", httpStatus: 503,
        issues: [expect.objectContaining({ upstreamType: "overloaded_error" })] } });
  });
  it("reports a rejected model route through SYNTH without echoing response content", async () => {
    const store = new SqliteRegistryStore(":memory:");
    try {
      const blueprint = UiBlueprintSchema.parse({ title: "Agent", intentSummary: "Agent interface", targetFramework: "html-css-js", layoutArchetype: "workspace",
        nodes: [{ nodeId: "main", componentId: "custom/main", strategy: "create", region: "main", title: "Main", summary: "Test", rationale: "Test" }] });
      const solved = resolveBlueprintCompatibility({ blueprint, namespace: "default", deliveryMode: "hosted-bundle", explicitComponentIds: new Set(), store });
      const client = new Anthropic({ apiKey: "offline", maxRetries: 0, fetch: async () =>
        new Response(JSON.stringify({ error: { type: "not_found_error", message: secret } }), { status: 404, headers: { "content-type": "application/json" } }) });
      const error = await synthesizeWithClaude({ request, solved, store }, { client, model: "auto/fixture", maxIterations: 1 }).catch(error => error);
      expect(error.details).toMatchObject({ code: "ERR_SYNTH_MODEL_REJECTED", httpStatus: 502, retryable: false });
      expect(JSON.stringify(error.details)).not.toContain(secret);
    } finally { store.close(); }
  });
  it("returns the semantic 503 envelope through the public generation endpoint", async () => {
    const store = new SqliteRegistryStore(":memory:");
    try {
      const app = createUiuxApp({ store, retriever: new HybridRetriever(store),
        composer: { mode: "claude", compose: async () => { throw modelUpstreamError(nativeFailure(), "PLAN", "default"); } },
        tenants: [{ tenantId: "test", apiKey: "tenant-test-key", namespaces: ["default"], allowSpecializedExport: false, maxRequestsPerMinute: 10, maxUniqueComponentsPerHour: 5 }],
        adminKey: "test-admin", signingSecret: "test-signing-secret",
      });
      const response = await app.request("/v1/generate", { method: "POST", headers: {
        authorization: "Bearer tenant-test-key", "content-type": "application/json", "x-trace-id": "trace-upstream-failure",
      }, body: JSON.stringify(request) });
      expect(response.status).toBe(503);
      const body = await response.json();
      expect(body).toMatchObject({ code: "ERR_PLAN_MODEL_UNAVAILABLE", traceId: "trace-upstream-failure", ownerModule: "PLAN", retryable: true });
      expect(body.previewUrl).toBeUndefined();
      expect(JSON.stringify(body)).not.toContain(secret);
    } finally { store.close(); }
  });
});
