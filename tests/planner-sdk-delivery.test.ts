import { createRequire } from "node:module";
import { ClaudePlanner, ClaudeUiComposer, ComposerError, drainToolRunner, type PlaneAReadOnlyCatalog } from "@uiux-agent/composer";
import { HybridRetriever, SqliteDesignSessionStore, SqliteRegistryStore } from "@uiux-agent/core";
import { HeuristicComponentEnricher, ingestComponentDirectory } from "@uiux-agent/ingest";
import { fileURLToPath } from "node:url";
import { createUiuxApp } from "@uiux-agent/server";
import type { GenerateUiRequest } from "@uiux-agent/schema";
import { describe, expect, it, vi } from "vitest";

// Load the installed SDK used by composer. fetch below supplies SSE locally; no network or keys.
const Anthropic = createRequire(new URL("../packages/composer/package.json", import.meta.url))("@anthropic-ai/sdk").default;
const blueprint = {
  blueprintVersion: "1.0", title: "Agent workspace", intentSummary: "A public demo workspace.",
  targetFramework: "html-css-js", layoutArchetype: "workspace",
  nodes: [{ nodeId: "node-demo", componentId: "demo", region: "main", strategy: "create", title: "Task progress", summary: "Public progress.", rationale: "A self-contained demo." }],
};
const request: GenerateUiRequest = { namespace: "default", prompt: "Create an agent workspace", deliveryMode: "hosted-bundle" };
const tool = (input: unknown, id = "tool_local", name = "plan_submit_blueprint") => ({ type: "tool_use", id, name, input });
interface Reply { stop: string | null; blocks: Record<string, unknown>[]; closeBlocks?: boolean; partialJson?: string; splitJson?: boolean }

/** Real streamed protocol, including completion events and stop_reason (not a fake tool runner). */
function localClient(replies: Reply[]) {
  const fetch = vi.fn(async () => {
    const reply = replies[fetch.mock.calls.length - 1];
    if (!reply) throw new Error("Unexpected model request beyond the fixture's budget");
    const event = (type: string, rest: object) => `event: ${type}\ndata: ${JSON.stringify({ type, ...rest })}\n\n`;
    let body = event("message_start", { message: {
      id: `msg_local_${fetch.mock.calls.length}`, type: "message", role: "assistant", model: "offline-fixture",
      content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 1, output_tokens: 0 },
    } });
    reply.blocks.forEach((block, index) => {
      body += event("content_block_start", { index, content_block: block.type === "tool_use" ? { ...block, input: {} } : { type: "text", text: "" } });
      if (block.type === "tool_use") {
        const json = reply.partialJson ?? JSON.stringify(block.input);
        const chunks = reply.splitJson ? [json.slice(0, 17), json.slice(17, 80), json.slice(80)] : [json];
        for (const chunk of chunks) body += event("content_block_delta", { index, delta: { type: "input_json_delta", partial_json: chunk } });
      } else {
        body += event("content_block_delta", { index, delta: { type: "text_delta", text: block.text } });
      }
      if (reply.closeBlocks !== false) body += event("content_block_stop", { index });
    });
    body += event("message_delta", { delta: { stop_reason: reply.stop, stop_sequence: null }, usage: { output_tokens: 2 } });
    body += event("message_stop", {});
    return new Response(body, { headers: { "content-type": "text/event-stream" } });
  });
  const client = new Anthropic({ apiKey: "offline-fixture-only", maxRetries: 0, fetch });
  return { client, fetch };
}
const catalog = (): PlaneAReadOnlyCatalog => ({ getDesignTokens: () => null, searchCapabilities: vi.fn(async () => []), getPublicContractsByIds: () => [] });
async function failure(replies: Reply[]) {
  const { client, fetch } = localClient(replies);
  const error = await new ClaudePlanner({ client, maxIterations: replies.length }).plan({ request, catalog: catalog() }).catch(e => e);
  expect(error).toBeInstanceOf(ComposerError);
  expect(error.code).toBe("ERR_PLAN_INVALID_BLUEPRINT");
  return { error: error as ComposerError, fetch };
}

describe("planner delivery through the installed streaming SDK", () => {
  it("accepts a normal tool_use submission on the last allowed turn", async () => {
    const { client, fetch } = localClient([{ stop: "tool_use", blocks: [tool(blueprint)] }]);
    expect(await new ClaudePlanner({ client, maxIterations: 1 }).plan({ request, catalog: catalog() })).toEqual(blueprint);
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("stops after verified submission instead of paying for a completion reply", async () => {
    const { client, fetch } = localClient([{ stop: "tool_use", blocks: [tool(blueprint)] }]);
    expect(await new ClaudePlanner({ client, maxIterations: 3 }).plan({ request, catalog: catalog() })).toEqual(blueprint);
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("continues after validation failure, repairs once, and stops immediately after acceptance", async () => {
    const { client, fetch } = localClient([
      { stop: "tool_use", blocks: [tool({ ...blueprint, nodes: [] })] },
      { stop: "tool_use", blocks: [tool(blueprint, "tool_fixed")] },
    ]);
    expect(await new ClaudePlanner({ client, maxIterations: 4 }).plan({ request, catalog: catalog() })).toEqual(blueprint);
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it("recovers a completed blueprint mislabeled end_turn without another API request", async () => {
    const { client, fetch } = localClient([{ stop: "end_turn", blocks: [tool(blueprint)] }]);
    expect(await new ClaudePlanner({ client, maxIterations: 1 }).plan({ request, catalog: catalog() })).toEqual(blueprint);
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("recovers split JSON after both delivery nudges without dispatching the submission twice", async () => {
    const { client, fetch } = localClient([
      { stop: "end_turn", blocks: [{ type: "text", text: "Preparing." }] },
      { stop: "end_turn", blocks: [{ type: "text", text: "Will submit." }] },
      { stop: "end_turn", blocks: [tool(blueprint)], splitJson: true },
    ]);
    expect(await new ClaudePlanner({ client, maxIterations: 3 }).plan({ request, catalog: catalog() })).toEqual(blueprint);
    expect(fetch).toHaveBeenCalledTimes(3);
  });

  it("uses the same blueprint validation and emits only safe field diagnostics", async () => {
    const invalid = { ...blueprint, title: { private: "DO_NOT_LOG_PAYLOAD" }, nodes: [{ ...blueprint.nodes[0], region: "DO_NOT_LOG_REGION" }] };
    const { error, fetch } = await failure([{ stop: "end_turn", blocks: [tool(invalid)] }]);
    expect(error.details.issues).toEqual([expect.objectContaining({
      reason: "invalid_blueprint", stopReason: "end_turn", endTurnToolMismatch: true, submissionAttempts: 1,
      validationIssues: expect.arrayContaining([expect.objectContaining({ field: "title" }), expect.objectContaining({ field: "nodes.0.region" })]),
    })]);
    expect(JSON.stringify(error.details)).not.toMatch(/DO_NOT_LOG/);
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it.each(["max_tokens", "model_context_window_exceeded", "refusal", "stop_sequence", null])("does not rescue a submission stopped by %s", async (stop) => {
    const { error, fetch } = await failure([{ stop, blocks: [tool(blueprint)] }]);
    expect(error.details.issues).toEqual([expect.objectContaining({ reason: "missing_submission", submissionAttempts: 0 })]);
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("does not execute a truncated submission after a forced follow-up", async () => {
    const { error, fetch } = await failure([
      { stop: "end_turn", blocks: [{ type: "text", text: "I will submit." }] },
      { stop: "end_turn", blocks: [{ type: "text", text: "Submitting now." }] },
      { stop: "max_tokens", blocks: [tool(blueprint)] },
    ]);
    expect(error.details.issues).toEqual([expect.objectContaining({ reason: "missing_submission", submissionAttempts: 0, stopReason: "max_tokens" })]);
    expect(fetch).toHaveBeenCalledTimes(3);
  });

  it("reports field validation for normally dispatched invalid submissions too", async () => {
    const { error } = await failure([{ stop: "tool_use", blocks: [tool({ ...blueprint, nodes: [] })] }]);
    expect(error.details.issues).toEqual([expect.objectContaining({ reason: "invalid_blueprint", submissionAttempts: 1, endTurnToolMismatch: false })]);
  });

  it("does not accept JSON from an ordinary text reply", async () => {
    const { error } = await failure([{ stop: "end_turn", blocks: [{ type: "text", text: JSON.stringify(blueprint) }] }]);
    expect(error.details.issues).toEqual([expect.objectContaining({ reason: "missing_submission", submissionAttempts: 0 })]);
  });

  it("does not execute other tools or ambiguous duplicate submissions in a terminal reply", async () => {
    for (const blocks of [
      [tool({ query: "demo", limit: 1 }, "search", "plan_search_capabilities")],
      [tool(blueprint), tool({ ...blueprint, title: "Another page" }, "tool_other")],
      [tool(blueprint), tool({ query: "demo", limit: 1 }, "search", "plan_search_capabilities")],
    ]) {
      const { client } = localClient([{ stop: "end_turn", blocks }]);
      const c = catalog();
      await expect(new ClaudePlanner({ client, maxIterations: 1 }).plan({ request, catalog: c })).rejects.toThrow(ComposerError);
      expect(c.searchCapabilities).toHaveBeenCalledTimes(1); // only the server's initial retrieval
      expect(c.searchCapabilities).toHaveBeenCalledWith(request.prompt, 6);
    }
  });

  it("requires a completed tool block even if the unfinished JSON already validates", async () => {
    const { error } = await failure([{ stop: "end_turn", blocks: [tool(blueprint)], closeBlocks: false }]);
    expect(error.details.issues).toEqual([expect.objectContaining({ reason: "stop_reason_mismatch", submissionAttempts: 0 })]);
  });

  it("does not accept truncated tool arguments", async () => {
    const { client } = localClient([{ stop: "end_turn", blocks: [tool(blueprint)], partialJson: '{"title":"partial"' }]);
    await expect(new ClaudePlanner({ client, maxIterations: 1 }).plan({ request, catalog: catalog() })).rejects.toThrow();
  });

  it("rejects truncated JSON even when the SDK recovers all required blueprint fields", async () => {
    const { error } = await failure([{ stop: "end_turn", blocks: [tool(blueprint)], partialJson: JSON.stringify(blueprint).slice(0, -1) }]);
    expect(error.details.issues).toEqual([expect.objectContaining({ reason: "stop_reason_mismatch", submissionAttempts: 0 })]);
  });

  it.each([
    { stop: "end_turn", blocks: [tool({ ...blueprint, title: { private: "DO_NOT_LOG_PAYLOAD" } })],
      expectedStatus: 500, expectedCode: "ERR_PLAN_INVALID_BLUEPRINT" },
    { stop: "end_turn", blocks: [tool(blueprint)], partialJson: '{"title": DO_NOT_LOG_PAYLOAD}',
      expectedStatus: 502, expectedCode: "ERR_PLAN_MODEL_PROTOCOL" },
  ])("returns safe PLAN diagnostics through the API without any preview", async (reply) => {
    const { client } = localClient([reply]);
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const store = new SqliteRegistryStore(":memory:");
    const sessions = new SqliteDesignSessionStore(":memory:");
    try {
      const app = createUiuxApp({ store, sessionStore: sessions, retriever: new HybridRetriever(store),
        composer: new ClaudeUiComposer({ client, maxIterations: 1 }), traceStore: false,
        tenants: [{ tenantId: "offline", apiKey: "offline-test-key", namespaces: ["default"], allowSpecializedExport: false, maxRequestsPerMinute: 10, maxUniqueComponentsPerHour: 10 }],
        adminKey: "offline-admin-key", signingSecret: "offline-signing-secret",
      });
      const response = await app.request("/v1/generate", { method: "POST", headers: { authorization: "Bearer offline-test-key", "content-type": "application/json" }, body: JSON.stringify(request) });
      const body = await response.json();
      expect(response.status).toBe(reply.expectedStatus);
      expect(body).toMatchObject({ code: reply.expectedCode, ownerModule: "PLAN", issues: [expect.objectContaining({ reason: expect.any(String) })] });
      expect(body).not.toHaveProperty("previewUrl");
      expect(JSON.stringify(body)).not.toContain("DO_NOT_LOG_PAYLOAD");
      expect(JSON.stringify(log.mock.calls)).not.toContain("DO_NOT_LOG_PAYLOAD");
    } finally {
      log.mockRestore();
      sessions.close();
      store.close();
    }
  });

  it("executes a forced intermediate tool once and continues to final delivery", async () => {
    const { client, fetch } = localClient([
      { stop: "end_turn", blocks: [{ type: "text", text: "Preparing." }] },
      { stop: "end_turn", blocks: [{ type: "text", text: "Will write." }] },
      { stop: "tool_use", blocks: [tool({}, "write", "write_draft")] },
      { stop: "tool_use", blocks: [tool({}, "submit", "submit_draft")] },
    ]);
    let drafted = false;
    let delivered = false;
    const write = vi.fn(async () => { drafted = true; return "saved"; });
    const submit = vi.fn(async () => { delivered = true; return "accepted"; });
    const runner = client.beta.messages.toolRunner({ model: "offline", max_tokens: 64, max_iterations: 6, stream: true,
      messages: [{ role: "user", content: "demo" }],
      tools: [
        { name: "write_draft", input_schema: { type: "object" }, run: write },
        { name: "submit_draft", input_schema: { type: "object" }, run: submit },
      ],
    });
    await drainToolRunner(runner, { stopOnDelivery: true,
      pendingTool: () => delivered ? null : drafted ? "submit_draft" : "write_draft", nudgeText: name => `Call ${name}`,
    });
    expect(write).toHaveBeenCalledTimes(1);
    expect(submit).toHaveBeenCalledTimes(1);
    expect(fetch).toHaveBeenCalledTimes(4);
    expect(delivered).toBe(true);
  });

  it("does not force tool choice or disable thinking on Kimi 3 recovery turns", async () => {
    const { client, fetch } = localClient([
      { stop: "end_turn", blocks: [{ type: "text", text: "Preparing" }] },
      { stop: "end_turn", blocks: [{ type: "text", text: "Submitting" }] },
      { stop: "tool_use", blocks: [tool(blueprint)] },
    ]);
    const seen: Array<Record<string, unknown>> = [];
    const originalFetch = client.fetch;
    client.fetch = (url: unknown, options: { body: string }) => {
      seen.push(JSON.parse(options.body));
      return originalFetch(url, options);
    };
    expect(await new ClaudePlanner({ client, model: "auto/kimi-k3.1-pro" }).plan({ request, catalog: catalog() })).toEqual(blueprint);
    expect(fetch).toHaveBeenCalledTimes(3);
    for (const body of seen) {
      expect(body.reasoning_effort).toBe("low");
      expect(body.output_config).toEqual({ effort: "low" });
      expect(body).not.toHaveProperty("thinking");
      expect(body).not.toHaveProperty("tool_choice");
    }
    expect(seen).toHaveLength(3);
  });

  it("can compose an explicitly selected asset with one model request and the normal gates", async () => {
    const id = "aurora-hero-stage";
    const candidate = { title: "Agent", designRationale: "Reuse the selected capability", usedCapabilities: [{ id, name: "Agent", adaptations: ["New workspace content"] }],
      css: ".workspace{display:grid;gap:24px}",
      appModuleTs: `export function mountApp(root){root.innerHTML='<main class="workspace" data-uiux-node="node-${id}"><h1>Task progress</h1></main>';}`,
    };
    const { client, fetch } = localClient([{ stop: "tool_use", blocks: [tool(candidate, "synth_only", "vault_submit_synthesized_ui")] }]);
    const store = new SqliteRegistryStore(":memory:");
    try {
      await ingestComponentDirectory({ sourceDir: fileURLToPath(new URL("../fixtures/components", import.meta.url)), namespace: "default", store, enricher: new HeuristicComponentEnricher() });
      const composer = new ClaudeUiComposer({ client, planningMode: "selected-components" });
      const result = await composer.compose({ request: { ...request, componentIds: [id] }, store, retriever: new HybridRetriever(store) });
      expect(result.bundle.html).toContain("Task progress");
      expect(result.bundle.css).toContain("display:grid");
      expect(result.blueprint?.nodes.map(n => n.componentId)).toEqual([id]);
      expect(fetch).toHaveBeenCalledTimes(1);
    } finally { store.close(); }
  });

  it("delivers a complete page through the API in two model requests (plan + atomic synthesis)", async () => {
    const candidate = { title: "Agent workspace", designRationale: "Public task timeline", usedCapabilities: [],
      css: ".workspace{display:grid;gap:24px;background:#f8f6ef;color:#18251f}",
      appModuleTs: 'export function mountApp(root){root.innerHTML=\'<main class="workspace" data-uiux-node="node-demo"><h1>Task progress</h1><details><summary>Tool result</summary>24 items</details></main>\';}',
    };
    const { client, fetch } = localClient([
      { stop: "tool_use", blocks: [tool(blueprint)] },
      { stop: "tool_use", blocks: [tool(candidate, "tool_synth", "vault_submit_synthesized_ui")] },
    ]);
    const store = new SqliteRegistryStore(":memory:");
    const sessions = new SqliteDesignSessionStore(":memory:");
    try {
      const app = createUiuxApp({ store, sessionStore: sessions, retriever: new HybridRetriever(store),
        composer: new ClaudeUiComposer({ client }), traceStore: false,
        tenants: [{ tenantId: "offline", apiKey: "offline-test-key", namespaces: ["default"], allowSpecializedExport: false, maxRequestsPerMinute: 10, maxUniqueComponentsPerHour: 10 }],
        adminKey: "offline-admin-key", signingSecret: "offline-signing-secret",
      });
      const response = await app.request("/v1/generate", { method: "POST", headers: { authorization: "Bearer offline-test-key", "content-type": "application/json" }, body: JSON.stringify(request) });
      const body = await response.json();
      expect(response.status, JSON.stringify(body)).toBe(201);
      const preview = await app.request(body.previewUrl);
      const html = await preview.text();
      expect(preview.status).toBe(200);
      expect(html).toContain("display:grid");
      expect(html).toContain("Task progress");
      expect(fetch).toHaveBeenCalledTimes(2);
    } finally { sessions.close(); store.close(); }
  });

  it("keeps the compatibility path opt-in and executes a recovered submission only once", async () => {
    for (const enabled of [false, true]) {
      const { client, fetch } = localClient([{ stop: "end_turn", blocks: [tool(blueprint)] }]);
      const run = vi.fn(async () => "ok");
      let delivered = false;
      const recover = vi.fn(async (input: unknown) => { expect(input).toEqual(blueprint); delivered = true; });
      const runner = client.beta.messages.toolRunner({ model: "offline", max_tokens: 64, max_iterations: 1, stream: true,
        messages: [{ role: "user", content: "demo" }],
        tools: [{ name: "plan_submit_blueprint", input_schema: { type: "object" }, run }],
      });
      await drainToolRunner(runner, { pendingTool: () => delivered ? null : "plan_submit_blueprint", nudgeText: () => "submit",
        ...(enabled ? { endTurnSubmission: { name: "plan_submit_blueprint", run: recover } } : {}),
      });
      expect(run).not.toHaveBeenCalled();
      expect(recover).toHaveBeenCalledTimes(enabled ? 1 : 0);
      expect(fetch).toHaveBeenCalledTimes(1);
    }
  });
});
