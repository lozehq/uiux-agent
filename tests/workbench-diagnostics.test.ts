import { describe, expect, it, vi } from "vitest";
import { createRequire } from "node:module";
import { DiagnosticCapture, summarizeReply, replayToolCalls, type DiagnosticSnapshot } from "../scripts/workbench-diagnostics.mts";
import { assertPublicPayload } from "../scripts/validate-agent-workbench.mts";
import { drainToolRunner } from "../packages/composer/src/tool-loop.js";
import { SubmitPipeline } from "../packages/composer/src/plane-b/claude-submit.js";
import { synthesisDraftTools, synthesisSubmitTool } from "../packages/composer/src/plane-b/claude-submit-tools.js";
import { UiBlueprintSchema } from "../packages/schema/src/index.js";

const guard = (value: unknown) => assertPublicPayload(JSON.stringify(value), ["test-secret"], ["PRIVATE_MOTHER_BYTES"]);
function capture() {
  const snapshots: DiagnosticSnapshot[] = [];
  const events: unknown[] = [];
  const diagnostic = new DiagnosticCapture({ request: { prompt: "Offline diagnostic" }, guard,
    persist: snapshot => snapshots.push(structuredClone(snapshot)), onEvent: event => events.push(event) });
  return { diagnostic, snapshots, events };
}

describe("first rejection diagnostic capture", () => {
  it("keeps rule, property and candidate version without recording arbitrary errors or thought", () => {
    const summary = summarizeReply("vault_submit_synthesized_ui", {
      status: "mother_integrity_error",
      error: "C:/private SECRET SOURCE",
      thinking: "DO_NOT_SAVE",
      issues: [{ ruleId: "wrapper-non-layout", selector: ".thread", property: "overflow-y", message: "DO_NOT_SAVE" }],
    }, guard);
    expect(summary).toMatchObject({ status: "mother_integrity_error", stage: "G-MOTHER",
      issues: [{ ruleId: "wrapper-non-layout", selector: ".thread", property: "overflow-y" }] });
    expect(JSON.stringify(summary)).not.toMatch(/SECRET|DO_NOT_SAVE|private/);
  });
  it("distinguishes pre-compiler schema/missing-draft errors without inventing a G1 cause", () => {
    expect(summarizeReply("vault_submit_synthesized_ui", { status: "compile_error", error: "Output schema validation failed." }, guard).stage).toBe("submission-schema");
    expect(summarizeReply("vault_submit_synthesized_ui", { status: "compile_error", error: "Nothing to compile yet: call vault_write_css first." }, guard).stage).toBe("submission-draft");
    expect(summarizeReply("vault_submit_synthesized_ui", { status: "compile_error", error: "Unknown compiler failure" }, guard).stage).toBe("compile-unclassified");
  });
  it("redacts unsafe diagnostic selectors and field paths rather than echoing secrets", () => {
    const result = summarizeReply("vault_submit_synthesized_ui", { status: "mother_integrity_error",
      issues: [{ ruleId: "script-query", detail: "test-secret", selector: "C:/private", path: ["test-secret"] }] }, guard);
    expect(JSON.stringify(result)).not.toMatch(/test-secret|C:/);
    expect(result.issues?.[0]?.ruleId).toBe("script-query");
  });
  it("saves ordered writes and raw submitted fields separately, then stops after the first rejection", async () => {
    const { diagnostic, snapshots, events } = capture();
    const run = vi.fn(async () => '{"status":"saved"}');
    await diagnostic.run("vault_write_css", { css: ".thread{display:grid}" }, run);
    expect(diagnostic.signal.aborted).toBe(false);
    await diagnostic.run("vault_submit_synthesized_ui", { css: "", title: "Agent" },
      async () => '{"status":"compile_error","error":"Nothing to compile yet: call vault_write_app_module first."}');
    expect(diagnostic.signal.aborted).toBe(true);
    expect(diagnostic.rejection?.stage).toBe("submission-draft");
    expect(snapshots.at(-1)?.calls.map(c => c.input)).toEqual([{ css: ".thread{display:grid}" }, { css: "", title: "Agent" }]);
    expect(snapshots.at(-1)?.calls[1]?.inputSha256).toHaveLength(64);
    await expect(diagnostic.run("vault_write_css", { css: "new" }, run)).rejects.toThrow("diagnostic_stopped");
    expect(run).toHaveBeenCalledTimes(1);
    expect(events).toHaveLength(2);
  });
  it("never persists unsafe candidates and marks the snapshot unavailable", async () => {
    const { diagnostic, snapshots } = capture();
    await diagnostic.run("vault_write_app_module", { appModuleTs: "PRIVATE_MOTHER_BYTES" }, async () => '{"status":"saved"}');
    expect(diagnostic.snapshotAvailable).toBe(false);
    expect(JSON.stringify(snapshots)).not.toContain("PRIVATE_MOTHER_BYTES");
  });
  it("does not abort a successful compile or classify it as a failure", async () => {
    const { diagnostic } = capture();
    await diagnostic.run("vault_submit_synthesized_ui", { title: "Agent" }, async () => '{"status":"compiled_ok"}');
    expect(diagnostic.signal.aborted).toBe(false);
    expect(diagnostic.rejection).toBeUndefined();
    expect(summarizeReply("vault_submit_synthesized_ui", { status: "compiled_ok", repairedCss: true }, guard))
      .toMatchObject({ status: "compiled_ok", repairedCss: true });
  });
  it("records a tool exception without leaking the exception text", async () => {
    const { diagnostic, events } = capture();
    await expect(diagnostic.run("vault_submit_synthesized_ui", {}, async () => { throw new Error("test-secret"); })).rejects.toThrow();
    expect(diagnostic.signal.aborted).toBe(true);
    expect(JSON.stringify(events)).not.toContain("test-secret");
  });
});

describe("offline replay uses real submission checks", () => {
  it("replays saved drafts and reproduces the original schema failure without a model", async () => {
    const { diagnostic, snapshots } = capture();
    const p = new SubmitPipeline({ namespace: "default", closure: { components: [], sharedModules: [], mergedExternalDeps: {}, missingInternalDeps: [] }, tokens: null, gateOptions: {} });
    const blueprint = UiBlueprintSchema.parse({ title: "Agent", intentSummary: "Test", targetFramework: "html-css-js", layoutArchetype: "workspace",
      nodes: [{ nodeId: "node-main", componentId: "main", region: "main", strategy: "create", title: "Main", summary: "Test", rationale: "Test" }] });
    const tools = [...synthesisDraftTools(p), synthesisSubmitTool(p, blueprint)];
    const inputs = [{ name: "vault_write_css", input: { css: ".thread{display:grid}" } },
      { name: "vault_submit_synthesized_ui", input: { title: "Agent", designRationale: "Test", usedCapabilities: [] } }];
    for (const call of inputs) {
      const tool = tools.find(t => t.name === call.name)!;
      await diagnostic.run(call.name, call.input, input => (tool.run as (input: unknown) => Promise<unknown>)(input));
    }
    const fresh = new SubmitPipeline({ namespace: "default", closure: { components: [], sharedModules: [], mergedExternalDeps: {}, missingInternalDeps: [] }, tokens: null, gateOptions: {} });
    const replayed: string[] = [];
    await replayToolCalls([...synthesisDraftTools(fresh), synthesisSubmitTool(fresh, blueprint)],
      snapshots.at(-1)!.calls, guard, (_call, reply) => { replayed.push(JSON.parse(reply as string).status); });
    expect(replayed).toEqual(["saved", "compile_error"]);
    expect(fresh.drafts.css).toBe(".thread{display:grid}");
    expect(fresh.drafts.appModuleTs).toBeUndefined();
  });
  it("rejects modified hashes and unknown tools before executing any call", async () => {
    const run = vi.fn();
    await expect(replayToolCalls([{ name: "vault_write_css", run }], [{ name: "vault_write_css", input: {}, inputSha256: "wrong" }], guard, () => {})).rejects.toThrow("snapshot_hash");
    expect(run).not.toHaveBeenCalled();
  });
});

it("prevents a second network request through the installed SDK after a rejected tool", async () => {
  const Anthropic = createRequire(new URL("../packages/composer/package.json", import.meta.url))("@anthropic-ai/sdk").default;
  const { diagnostic } = capture();
  let network = 0;
  const event = (type: string, rest: object) => `event: ${type}\ndata: ${JSON.stringify({ type, ...rest })}\n\n`;
  const body = event("message_start", { message: { id: "msg", type: "message", role: "assistant", model: "offline", content: [],
    stop_reason: null, stop_sequence: null, usage: { input_tokens: 1, output_tokens: 0 } } })
    + event("content_block_start", { index: 0, content_block: { type: "tool_use", id: "t1", name: "vault_submit_synthesized_ui", input: {} } })
    + event("content_block_delta", { index: 0, delta: { type: "input_json_delta", partial_json: "{}" } })
    + event("content_block_stop", { index: 0 })
    + event("message_delta", { delta: { stop_reason: "tool_use", stop_sequence: null }, usage: { output_tokens: 1 } })
    + event("message_stop", {});
  const client = new Anthropic({ apiKey: "offline", maxRetries: 0, fetch: async () => {
    diagnostic.signal.throwIfAborted();
    network++;
    return new Response(body, { headers: { "content-type": "text/event-stream" } });
  } });
  const runner = client.beta.messages.toolRunner({ model: "offline", thread: false, stream: true, max_tokens: 100, max_iterations: 3,
    tools: [{ name: "vault_submit_synthesized_ui", input_schema: { type: "object", properties: {} },
      run: (input: unknown) => diagnostic.run("vault_submit_synthesized_ui", input, async () => '{"status":"mother_integrity_error","issues":[]}') }],
    messages: [{ role: "user", content: "test" }] });
  await expect(drainToolRunner(runner, { pendingTool: () => "vault_submit_synthesized_ui", nudgeText: () => "", stopOnDelivery: true })).rejects.toThrow();
  expect(network).toBe(1);
  expect(diagnostic.rejection?.status).toBe("mother_integrity_error");
});
