import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  ClaudePlanner,
  ClaudeUiComposer,
  GenerationTraceStore,
  PreviewArtifactStore,
  collapseHostSlots,
  collapseNodeMounts,
  drainToolRunner,
  expandHostSlotPlaceholders,
  expandPlaceholdersInHtml,
  hasLeftoverPlaceholder,
  hostSlotPlaceholder,
  type HostSlotSpec,
} from "@uiux-agent/composer";
import { HybridRetriever, SqliteDesignSessionStore, SqliteRegistryStore } from "@uiux-agent/core";
import { HeuristicComponentEnricher, ingestComponentDirectory } from "@uiux-agent/ingest";
import { createUiuxApp } from "@uiux-agent/server";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

/**
 * Step 14: the model delivers its result through tools. Covers the slot
 * placeholders, the three-step synthesis submit, the planner's loose submit
 * with field hints, and the one-time delivery nudge. The tool runner below
 * follows the SDK's BetaToolRunner: a reply pushed with setMessagesParams
 * replaces the automatic append, and the tools of the last assistant message run.
 */

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

type Block = { type: string } & Record<string, unknown>;
interface Message { role: "user" | "assistant"; content: unknown }
interface Tool { name: string; input_schema?: Record<string, unknown>; parse?: (input: unknown) => unknown; run: (input: unknown) => Promise<string> | string }
interface Params { model: string; system?: string; tools: Tool[]; messages: Message[]; max_iterations?: number; tool_choice?: unknown; thinking?: unknown; [key: string]: unknown }
type Model = (params: Params, turn: number) => Block[];

const text = (value: string): Block => ({ type: "text", text: value, citations: null });
const thinking = (value: string): Block => ({ type: "thinking", thinking: value, signature: "sig" });
let useCounter = 0;
const toolUse = (name: string, input: unknown): Block => ({ type: "tool_use", id: `toolu_${++useCounter}`, name, input });

/** Stand-in for BetaToolRunner; `log` holds the params of every model turn. */
function fakeRunner(initial: Params, model: Model, log: Params[]) {
  let params: Params = { ...initial, messages: [...initial.messages] };
  let mutated = false;
  return {
    setMessagesParams(mutator: (current: Params) => Params) {
      params = mutator(params);
      mutated = true;
    },
    async *[Symbol.asyncIterator]() {
      const max = params.max_iterations ?? 10;
      for (let turn = 0; turn < max; turn++) {
        log.push({ ...params, messages: [...params.messages] });
        const content = model(params, turn);
        mutated = false;
        yield {
          async *[Symbol.asyncIterator]() {},
          async finalMessage() {
            return { model: params.model, stop_reason: "end_turn", content, usage: { input_tokens: 10, output_tokens: 5, cache_read_input_tokens: 0 } };
          },
        };
        if (!mutated) params = { ...params, messages: [...params.messages, { role: "assistant", content }] };
        const last = params.messages.at(-1)!;
        const uses = last.role === "assistant" && Array.isArray(last.content) ? (last.content as Block[]).filter((block) => block.type === "tool_use") : [];
        if (uses.length > 0) {
          const results = [];
          for (const use of uses) {
            const tool = params.tools.find((candidate) => candidate.name === use.name);
            results.push({ type: "tool_result", tool_use_id: use.id, content: tool ? await tool.run(use.input) : "unknown tool" });
          }
          params = { ...params, messages: [...params.messages, { role: "user", content: results }] };
          continue;
        }
        if (last.role === "user") continue;
        return;
      }
    },
  };
}

/** Client whose n-th toolRunner call is answered by the n-th model. */
function fakeClient(models: Model[]) {
  const logs: Params[][] = [];
  const client = {
    beta: {
      messages: {
        toolRunner(params: Params) {
          const model = models[logs.length];
          if (!model) throw new Error(`Unexpected toolRunner call #${logs.length + 1}`);
          const log: Params[] = [];
          logs.push(log);
          return fakeRunner(params, model, log);
        },
      },
    },
  };
  return { client, logs };
}

/** The JSON of the last tool_result for a given tool, read from a later turn's messages. */
function toolResults(log: Params[]): unknown[] {
  const last = log.at(-1)!;
  return last.messages
    .filter((message) => message.role === "user" && Array.isArray(message.content))
    .flatMap((message) => (message.content as Block[]).filter((block) => block.type === "tool_result"))
    .map((block) => JSON.parse(String(block.content)));
}

describe("slot placeholders", () => {
  const slotHtml = '<div class="uiux-host-root" data-uiux-mount="react" data-component-id="spotlight-bento" data-uiux-props="{&quot;path&quot;:&quot;a\\b`c${d}&quot;}"></div>';
  const slots: HostSlotSpec[] = [{ nodeId: "node-grid", componentId: "spotlight-bento", kind: "react", slotHtml }];
  const placeholder = hostSlotPlaceholder("node-grid");

  it("expands the issued, self-closing and single-quoted forms and leaves unknown nodes", () => {
    expect(placeholder).toBe('<uiux-host-slot node="node-grid"></uiux-host-slot>');
    for (const form of [placeholder, "<uiux-host-slot node='node-grid'/>", '<uiux-host-slot node="node-grid" />', '<UIUX-HOST-SLOT node="node-grid"></uiux-host-slot >']) {
      expect(expandPlaceholdersInHtml(`<section>${form}</section>`, slots)).toBe(`<section>${slotHtml}</section>`);
    }
    const unknown = '<uiux-host-slot node="node-nope"></uiux-host-slot>';
    const expanded = expandPlaceholdersInHtml(`${placeholder}${unknown}`, slots);
    expect(expanded).toBe(`${slotHtml}${unknown}`);
    expect(hasLeftoverPlaceholder(expanded)).toBe(true);
    expect(hasLeftoverPlaceholder(expandPlaceholdersInHtml(placeholder, slots))).toBe(false);
    expect(hasLeftoverPlaceholder("<uiux-host-slot node=node-grid>")).toBe(true);
  });

  it("expands inside JSON-escaped string literals and keeps the module valid", () => {
    const markup = `<main><section data-uiux-node="node-grid">${placeholder}</section></main>`;
    const module = `const MARKUP = ${JSON.stringify(markup)};\nconst OTHER = 'x ${placeholder.replaceAll('"', "\\'")}';\nexport function mountApp(root: HTMLElement): void { root.innerHTML = MARKUP; }\n`;
    const expanded = expandHostSlotPlaceholders(module, slots);
    const literal = /const MARKUP = ("(?:[^"\\]|\\.)*");/.exec(expanded)![1]!;
    expect(JSON.parse(literal)).toBe(`<main><section data-uiux-node="node-grid">${slotHtml}</section></main>`);
    const other = /const OTHER = ("(?:[^"\\]|\\.)*");/.exec(expanded)![1]!;
    expect(JSON.parse(other)).toBe(`x ${slotHtml}`);
    expect(hasLeftoverPlaceholder(expanded)).toBe(false);
  });

  it("expands inside template literals, with and without substitutions, escaping backslashes, backticks and ${", () => {
    const plain = "`<section>" + placeholder + "</section>`";
    const withTitle = "`<section><h2>${title}</h2>" + placeholder + "</section>`";
    const module = `const A = ${plain};\nconst B = (title: string) => ${withTitle};\n`;
    const expanded = expandHostSlotPlaceholders(module, slots);
    const a = /const A = (`[\s\S]*?`);\n/.exec(expanded)![1]!;
    const b = /const B = \(title: string\) => (`[\s\S]*?`);\n/.exec(expanded)![1]!;
    expect(new Function(`return ${a};`)()).toBe(`<section>${slotHtml}</section>`);
    expect(new Function("title", `return ${b};`)("Grid")).toBe(`<section><h2>Grid</h2>${slotHtml}</section>`);
  });

  it("collapses issued slots and a node's stale mount element back to its placeholder", () => {
    expect(collapseHostSlots(`<section>${slotHtml}</section>`, slots)).toBe(`<section>${placeholder}</section>`);
    const stale = '<section data-uiux-node="node-grid"><h2>Old</h2><div class="uiux-host-root" data-uiux-mount="react" data-component-id="spotlight-bento" data-uiux-props="{&quot;title&quot;:&quot;Old&quot;}"></div></section>';
    expect(collapseHostSlots(stale, slots)).toBe(stale);
    expect(collapseNodeMounts(stale, "node-grid")).toBe(`<section data-uiux-node="node-grid"><h2>Old</h2>${placeholder}</section>`);
  });
});

describe("drainToolRunner delivery nudge", () => {
  function deliverTool(state: { delivered: boolean }): Tool {
    return { name: "deliver", run: () => { state.delivered = true; return JSON.stringify({ status: "compiled_ok" }); } };
  }
  function start(model: Model, state: { delivered: boolean }) {
    const log: Params[] = [];
    const runner = fakeRunner({ model: "m", tools: [deliverTool(state)], messages: [{ role: "user", content: "go" }], thinking: { type: "adaptive" }, max_iterations: 6 }, model, log);
    return { runner, log };
  }

  it("does nothing on the normal path", async () => {
    const state = { delivered: false };
    const { runner, log } = start((_params, turn) => (turn === 0 ? [toolUse("deliver", {})] : [text("Done.")]), state);
    const result = await drainToolRunner(runner, { pendingTool: () => (state.delivered ? null : "deliver"), nudgeText: (tool) => `call ${tool}` });
    expect(result.nudges).toBe(0);
    expect(log).toHaveLength(2);
    expect(log.every((params) => params.tool_choice === undefined)).toBe(true);
    expect(result.inputTokens).toBe(20);
  });

  it("first asks without forcing: pushes the reply without thinking and leaves tool choice and thinking alone", async () => {
    const state = { delivered: false };
    const nudged: string[] = [];
    const { runner, log } = start((_params, turn) => {
      if (turn === 0) return [thinking("plan"), text("Here is the code: const x = 1;"), text("  ")];
      if (turn === 1) return [toolUse("deliver", { css: "" })];
      return [text("Delivered.")];
    }, state);
    const result = await drainToolRunner(runner, {
      pendingTool: () => (state.delivered ? null : "deliver"),
      nudgeText: (tool) => `You have not delivered. Call ${tool} now.`,
      onNudge: (tool) => nudged.push(tool),
    });
    expect(result.nudges).toBe(1);
    expect(nudged).toEqual(["deliver"]);
    expect(state.delivered).toBe(true);
    expect(log).toHaveLength(3);
    const asked = log[1]!;
    expect(asked.tool_choice).toBeUndefined();
    expect(asked.thinking).toEqual({ type: "adaptive" });
    expect(asked.messages.at(-2)).toEqual({ role: "assistant", content: [{ type: "text", text: "Here is the code: const x = 1;" }] });
    expect(asked.messages.at(-1)).toEqual({ role: "user", content: "You have not delivered. Call deliver now." });
    expect(log[2]!.tool_choice).toBeUndefined();
  });

  it("forces the pending tool with thinking off on the second follow-up, then hands tool choice back", async () => {
    const state = { delivered: false };
    const { runner, log } = start((_params, turn) => {
      if (turn === 0) return [text("Code in text.")];
      if (turn === 1) return [text("I'll submit it now.")];
      if (turn === 2) return [toolUse("deliver", { css: "" })];
      return [text("Delivered.")];
    }, state);
    const result = await drainToolRunner(runner, { pendingTool: () => (state.delivered ? null : "deliver"), nudgeText: (tool) => `call ${tool}` });
    expect(result.nudges).toBe(2);
    expect(state.delivered).toBe(true);
    expect(log).toHaveLength(4);
    expect(log[1]!.tool_choice).toBeUndefined();
    const forced = log[2]!;
    expect(forced.tool_choice).toEqual({ type: "tool", name: "deliver" });
    expect(forced.thinking).toEqual({ type: "disabled" });
    expect(forced.messages.at(-2)).toEqual({ role: "assistant", content: [{ type: "text", text: "I'll submit it now." }] });
    const after = log[3]!;
    expect(after.tool_choice).toEqual({ type: "auto" });
    expect(after.thinking).toEqual({ type: "disabled" });
    expect(after.messages.at(-2)).toEqual({ role: "assistant", content: [{ type: "tool_use", id: expect.any(String), name: "deliver", input: { css: "" } }] });
  });

  it("nudges at most twice, forces on the only follow-up when one is allowed, and keeps a reply that held only thinking", async () => {
    const state = { delivered: false };
    const { runner, log } = start(() => [thinking("still thinking")], state);
    const result = await drainToolRunner(runner, { pendingTool: () => (state.delivered ? null : "deliver"), nudgeText: (tool) => `call ${tool}` });
    expect(result.nudges).toBe(2);
    expect(log).toHaveLength(3);
    expect(log[1]!.messages.at(-2)).toEqual({ role: "assistant", content: [{ type: "text", text: "(no reply text)" }] });

    const once = start(() => [text("Code in text.")], { delivered: false });
    expect((await drainToolRunner(once.runner, { pendingTool: () => "deliver", nudgeText: () => "x", maxNudges: 1 })).nudges).toBe(1);
    expect(once.log[1]!.tool_choice).toEqual({ type: "tool", name: "deliver" });
  });

  it("does not nudge once delivery is done, when nudges are off, or for a runner it cannot steer", async () => {
    const done = start(() => [text("All set.")], { delivered: true });
    expect((await drainToolRunner(done.runner, { pendingTool: () => null, nudgeText: () => "x" })).nudges).toBe(0);
    expect(done.log).toHaveLength(1);

    const off = start(() => [text("Code in text.")], { delivered: false });
    expect((await drainToolRunner(off.runner, { pendingTool: () => "deliver", nudgeText: () => "x", maxNudges: 0 })).nudges).toBe(0);

    const plain = {
      async *[Symbol.asyncIterator]() {
        yield { async *[Symbol.asyncIterator]() {}, async finalMessage() { return { model: "m", content: [text("hi")], usage: { input_tokens: 1, output_tokens: 1 } }; } };
      },
    };
    const result = await drainToolRunner(plain, { pendingTool: () => "deliver", nudgeText: () => "x" });
    expect(result).toMatchObject({ model: "m", nudges: 0, inputTokens: 1 });
  });
});

const VALID_BLUEPRINT = {
  blueprintVersion: "1.0",
  title: "Sign-in",
  intentSummary: "A calm sign-in page.",
  targetFramework: "html-css-js",
  layoutArchetype: "form-flow",
  nodes: [{ nodeId: "node-login-form", region: "main", strategy: "create", componentId: "login-form", title: "Sign-in form", summary: "Email and password.", rationale: "No public capability fits a sign-in form." }],
};
const CATALOG = { searchCapabilities: async () => [], getPublicContractsByIds: () => [], getDesignTokens: () => null };
const PLAN_REQUEST = { namespace: "default", prompt: "登录页", deliveryMode: "hosted-bundle" };

describe("planner delivery", () => {
  it("states the field limits, nudges a text-only reply, and answers a bad blueprint with a fixable hint", async () => {
    const tooLong = { ...VALID_BLUEPRINT, nodes: [{ ...VALID_BLUEPRINT.nodes[0]!, rationale: "x".repeat(450) }] };
    const { client, logs } = fakeClient([
      (_params, turn) => {
        if (turn === 0) return [text(`Here is the blueprint: ${JSON.stringify(VALID_BLUEPRINT)}`)];
        if (turn === 1) return [toolUse("plan_submit_blueprint", tooLong)];
        if (turn === 2) return [toolUse("plan_submit_blueprint", VALID_BLUEPRINT)];
        return [text("Submitted.")];
      },
    ]);
    const blueprint = await new ClaudePlanner({ client: client as never }).plan({ request: PLAN_REQUEST as never, catalog: CATALOG });
    expect(blueprint.title).toBe("Sign-in");

    const log = logs[0]!;
    expect(log[0]!.max_iterations).toBe(6);
    expect(log[0]!.system).toContain("text replies are discarded");
    expect(log[0]!.system).toContain("rationale (1-400 characters)");
    expect(log[0]!.system).not.toContain("exactly once");
    const submitTool = log[0]!.tools.find((tool) => tool.name === "plan_submit_blueprint")!;
    expect((submitTool.input_schema?.required as unknown[] | undefined) ?? []).toEqual([]);
    // The schema shows the blueprint's shape, and the SDK's own parse is a pass-through so run() checks and traces every slip.
    expect(Object.keys((submitTool.input_schema?.properties as Record<string, unknown> | undefined) ?? {})).toEqual(expect.arrayContaining(["title", "nodes"]));
    expect(submitTool.parse?.({ blueprint: "x" })).toEqual({ blueprint: "x" });

    expect(log[1]!.tool_choice).toBeUndefined();
    const [error, ok] = toolResults(log) as Array<{ status: string; issues?: Array<{ path: string }>; hint?: string }>;
    expect(error!.status).toBe("blueprint_error");
    expect(error!.issues?.map((issue) => issue.path)).toContain("nodes.0.rationale");
    expect(error!.hint).toContain("call plan_submit_blueprint again");
    expect(ok!.status).toBe("blueprint_ok");
  });

  it("accepts a blueprint wrapped in one key or sent as a JSON string", async () => {
    for (const input of [{ blueprint: VALID_BLUEPRINT }, { blueprint: JSON.stringify(VALID_BLUEPRINT) }, JSON.stringify(VALID_BLUEPRINT)]) {
      const { client } = fakeClient([(_params, turn) => (turn === 0 ? [toolUse("plan_submit_blueprint", input)] : [text("Submitted.")])]);
      const blueprint = await new ClaudePlanner({ client: client as never }).plan({ request: PLAN_REQUEST as never, catalog: CATALOG });
      expect(blueprint.title).toBe("Sign-in");
    }
  });

  it("names the keys it received when the top-level fields are missing", async () => {
    const { client, logs } = fakeClient([
      (_params, turn) => {
        if (turn === 0) return [toolUse("plan_submit_blueprint", { plan: { pages: [] } })];
        if (turn === 1) return [toolUse("plan_submit_blueprint", VALID_BLUEPRINT)];
        return [text("Submitted.")];
      },
    ]);
    await new ClaudePlanner({ client: client as never }).plan({ request: PLAN_REQUEST as never, catalog: CATALOG });
    const [error] = toolResults(logs[0]!) as Array<{ status: string; receivedKeys?: string[]; hint?: string }>;
    expect(error!.status).toBe("blueprint_error");
    expect(error!.receivedKeys).toEqual(["plan"]);
    expect(error!.hint).toMatch(/top level/i);
    expect(error!.hint).toContain("call plan_submit_blueprint again");
  });

  it("fails with the planner error when the model never submits, after two nudges", async () => {
    const { client, logs } = fakeClient([() => [text("I think a sign-in page is best.")]]);
    await expect(new ClaudePlanner({ client: client as never }).plan({ request: PLAN_REQUEST as never, catalog: CATALOG })).rejects.toThrow(/did not submit a valid UI blueprint/);
    expect(logs[0]).toHaveLength(3);
    expect(logs[0]![1]!.tool_choice).toBeUndefined();
    expect(logs[0]![2]!.tool_choice).toEqual({ type: "tool", name: "plan_submit_blueprint" });
  });
});

describe("synthesis delivery", () => {
  const TENANT_KEY = "sk_submit_delivery_key";
  const headers = { authorization: `Bearer ${TENANT_KEY}`, "content-type": "application/json" };
  const REACT_IDS = ["spotlight-bento", "kinetic-command-palette"];
  const NODES = [
    { nodeId: "node-grid", componentId: "spotlight-bento", region: "main", title: "Spotlight Grid", strategy: "reuse" },
    { nodeId: "node-command", componentId: "kinetic-command-palette", region: "main", title: "Command Palette", strategy: "extend" },
  ];
  const BLUEPRINT = {
    blueprintVersion: "1.0",
    title: "Delivery Studio",
    intentSummary: "A landing page with a spotlight grid and a command palette.",
    targetFramework: "react-tsx",
    layoutArchetype: "landing",
    nodes: NODES.map((node) => ({ summary: `${node.title} section`, rationale: "Fits the request.", ...node })),
  };
  const sections = NODES.map((node) => `<section class="node" data-uiux-node="${node.nodeId}"><h2>${node.title}</h2><ul><li>${node.title}</li></ul></section>`).join("");
  const MODULE = `const MARKUP = ${JSON.stringify(`<main class="page"><h1>Delivery Studio</h1>${sections}</main>`)};\nexport function mountApp(root: HTMLElement): void {\n  root.innerHTML = MARKUP;\n}\n`;
  const CSS = ".page { display: grid; gap: 24px; padding: 32px; } .node h2 { margin: 0 0 12px; }";
  const FINAL = {
    title: "Delivery Studio",
    designRationale: "Wrote the page shell around both capabilities.",
    usedCapabilities: NODES.map((node) => ({ id: node.componentId, name: node.title, adaptations: ["placed in the page shell"] })),
  };
  const planModel: Model = (_params, turn) => (turn === 0 ? [toolUse("plan_submit_blueprint", BLUEPRINT)] : [text("Planned.")]);

  let store: SqliteRegistryStore;
  beforeAll(async () => {
    store = new SqliteRegistryStore(":memory:");
    await ingestComponentDirectory({
      sourceDir: path.join(rootDir, "fixtures", "components"),
      tokensFile: path.join(rootDir, "fixtures", "tokens", "design-tokens.json"),
      namespace: "default",
      store,
      enricher: new HeuristicComponentEnricher(),
    });
  });
  afterAll(() => store.close());

  async function generate(synthModel: Model) {
    const { client, logs } = fakeClient([planModel, synthModel]);
    const traces = new GenerationTraceStore();
    const app = createUiuxApp({
      store,
      retriever: new HybridRetriever(store),
      composer: new ClaudeUiComposer({ client: client as never }),
      sessionStore: new SqliteDesignSessionStore(":memory:"),
      artifactStore: new PreviewArtifactStore(),
      tenants: [{ tenantId: "submit-delivery", apiKey: TENANT_KEY, namespaces: ["default"], allowSpecializedExport: false, maxRequestsPerMinute: 500, maxUniqueComponentsPerHour: 100 }],
      adminKey: "sk_submit_delivery_admin",
      signingSecret: "submit-delivery-signing-secret-0123456789",
      publicBaseUrl: "http://uiux.submit-delivery",
      traceStore: traces,
    });
    const res = await app.request("/v1/generate", {
      method: "POST",
      headers,
      body: JSON.stringify({ deliveryMode: "hosted-bundle", prompt: "AI 产品落地页，带聚光灯便当网格和快捷键命令面板", componentIds: REACT_IDS }),
    });
    const summary = traces.list()[0];
    return { status: res.status, text: await res.text(), logs, trace: summary ? traces.get(summary.traceId) : null };
  }

  it("nudges a text-only reply into the first missing part, then delivers in three calls", async () => {
    const { status, text: body, logs, trace } = await generate((_params, turn) => {
      if (turn === 0) return [thinking("draft"), text(`\`\`\`css\n${CSS}\n\`\`\``)];
      if (turn === 1) return [toolUse("vault_write_css", { css: CSS })];
      if (turn === 2) return [toolUse("vault_write_app_module", { appModuleTs: MODULE })];
      if (turn === 3) return [toolUse("vault_submit_synthesized_ui", FINAL)];
      return [text("Delivered.")];
    });
    expect(status, body).toBe(201);
    const synth = logs[1]!;
    expect(synth[0]!.tools.map((tool) => tool.name)).toEqual([
      "vault_read_component_bundle", "vault_read_design_tokens", "vault_write_css", "vault_write_app_module", "vault_submit_synthesized_ui",
    ]);
    expect(synth[1]!.tool_choice).toBeUndefined();
    expect(String(synth[1]!.messages.at(-1)!.content)).toContain("text replies are discarded");
    expect(String(synth[1]!.messages.at(-1)!.content)).toContain("vault_write_css");
    expect(synth[2]!.tool_choice).toBeUndefined();
    const submitTool = synth[0]!.tools.find((tool) => tool.name === "vault_submit_synthesized_ui")!;
    expect(submitTool.parse?.({ title: 4 })).toEqual({ title: 4 });
    const results = toolResults(synth) as Array<{ status: string; next?: string }>;
    expect(results.map((result) => result.status)).toEqual(["saved", "saved", "compiled_ok"]);
    expect(trace!.steps.filter((step) => step.name === "delivery_nudge")).toHaveLength(1);
  });

  it("traces a submit whose input breaks the schema as a fixable error instead of failing in the SDK", async () => {
    const { status, text: body, trace } = await generate((_params, turn) => {
      if (turn === 0) return [toolUse("vault_write_css", { css: CSS })];
      if (turn === 1) return [toolUse("vault_write_app_module", { appModuleTs: MODULE })];
      if (turn === 2) return [toolUse("vault_submit_synthesized_ui", { ...FINAL, usedCapabilities: "all of them" })];
      if (turn === 3) return [toolUse("vault_submit_synthesized_ui", FINAL)];
      return [text("Delivered.")];
    });
    expect(status, body).toBe(201);
    const submits = trace!.steps.filter((step) => step.name === "vault_submit_synthesized_ui");
    expect(submits.map((step) => step.status)).toEqual(["compile_error", "compiled_ok"]);
  });

  it("fails without an artifact when the model never calls the tools, after two nudges", async () => {
    const { status, text: body, logs, trace } = await generate(() => [text("Here is the page as code: <main>...</main>")]);
    expect(status).toBeGreaterThanOrEqual(400);
    expect(body).not.toContain("artifactId");
    expect(logs[1]).toHaveLength(3);
    expect(trace!.status).toBe("failed");
    expect(trace!.steps.filter((step) => step.name === "delivery_nudge")).toHaveLength(2);
  });
});
