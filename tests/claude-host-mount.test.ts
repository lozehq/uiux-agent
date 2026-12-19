import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  ClaudeUiComposer,
  GenerationTraceStore,
  HOST_RUNTIME_IMPORT,
  PreviewArtifactStore,
  hostSlotPlaceholder,
} from "@uiux-agent/composer";
import { HybridRetriever, SqliteDesignSessionStore, SqliteRegistryStore } from "@uiux-agent/core";
import { HeuristicComponentEnricher, ingestComponentDirectory } from "@uiux-agent/ingest";
import {
  GenerateUiResponseSchema,
  SessionGenerationResponseSchema,
  type DesignSession,
  type GenerationTrace,
} from "@uiux-agent/schema";
import { createUiuxApp } from "@uiux-agent/server";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

/**
 * Step 13: Claude synthesis mounts mother components natively for a host stack.
 * Every model call is scripted (no network, no API cost); the server-side slot
 * checks, gates and leak checks run for real.
 */

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const TENANT_KEY = "sk_claude_host_tenant_key";
const REACT_HOST = { dependencies: { react: "^19.0.0", "react-dom": "^19.0.0", tailwindcss: "^4.0.0", typescript: "^5.0.0" } };
const VUE_HOST = { dependencies: { vue: "^3.5.0", tailwindcss: "^4.0.0" } };
const PRIVATE_PATHS = ["spotlight-bento/SpotlightBento.tsx", "kinetic-command-palette/KineticCommandPalette.tsx", "lib/cn.ts", "elastic-kanban-board/ElasticKanbanBoard.vue"];
const LEAKS = [/VAULT_PROPRIETARY/, /@vault/i, /sourceRepo/, /extensionGuide/];
const headers = { authorization: `Bearer ${TENANT_KEY}`, "content-type": "application/json" };

type Tool = { name: string; run: (input: unknown) => Promise<string> };
interface RunnerParams { tools: Tool[]; model: string; system: string; messages: Array<{ content: string }> }
interface HostMount { nodeId: string; componentId: string; kind: string; placeholder: string }
interface SynthPayload {
  blueprint: { nodes: Array<{ nodeId: string; componentId: string; strategy: string; title: string }> };
  hostMounts?: HostMount[];
  hostFallbacks?: Array<{ nodeId: string; componentId: string; reason: string }>;
  hostStack?: { framework: string };
}
type Turn = (tools: Map<string, Tool>, params: RunnerParams) => Promise<void>;

/** Scripted stand-in for client.beta.messages.toolRunner that also records each call's params. */
function scriptedClient(turns: Turn[]) {
  const calls: RunnerParams[] = [];
  let cursor = 0;
  const client = {
    beta: {
      messages: {
        toolRunner(params: RunnerParams) {
          calls.push(params);
          const handler = turns[cursor++];
          if (!handler) throw new Error(`Unexpected toolRunner call #${cursor}`);
          const tools = new Map(params.tools.map((tool) => [tool.name, tool]));
          return {
            async *[Symbol.asyncIterator]() {
              await handler(tools, params);
              yield {
                async *[Symbol.asyncIterator]() {},
                async finalMessage() {
                  return { model: params.model, stop_reason: "end_turn", content: [], usage: { input_tokens: 10, output_tokens: 20, cache_read_input_tokens: 0 } };
                },
              };
            },
          };
        },
      },
    },
  };
  return { client, calls };
}

function planTurn(framework: string, nodes: Array<{ nodeId: string; componentId: string; region: string; title: string; strategy?: string }>): Turn {
  return async (tools) => {
    const reply = JSON.parse(await tools.get("plan_submit_blueprint")!.run({
      blueprintVersion: "1.0",
      title: "Host Mount Studio",
      intentSummary: "A landing page built from the host stack's own components.",
      targetFramework: framework,
      layoutArchetype: "landing",
      nodes: nodes.map((node) => ({ strategy: "reuse", summary: `${node.title} section`, rationale: "Fits the request.", ...node })),
    }));
    expect(reply.status ?? "ok").not.toMatch(/error/);
  };
}

const REACT_PLAN = planTurn("react-tsx", [
  { nodeId: "node-grid", componentId: "spotlight-bento", region: "main", title: "Spotlight Grid" },
  { nodeId: "node-command", componentId: "kinetic-command-palette", region: "main", title: "Command Palette", strategy: "extend" },
]);
const REACT_IDS = ["spotlight-bento", "kinetic-command-palette"];

function payloadOf(params: RunnerParams): SynthPayload {
  return JSON.parse(params.messages[0]!.content) as SynthPayload;
}

interface ModuleOptions {
  /** Per-node override of the slot text placed in the node; null leaves it out. */
  slot?: Record<string, string | null>;
  imports?: string;
  mountCall?: string;
}

/** A page that places every issued slot in its own node and writes the other nodes by hand. */
function hostModule(payload: SynthPayload, options: ModuleOptions = {}): string {
  const mounts = new Map((payload.hostMounts ?? []).map((mount) => [mount.nodeId, mount]));
  const sections = payload.blueprint.nodes.map((node) => {
    const issued = mounts.get(node.nodeId)?.placeholder;
    const slot = node.nodeId in (options.slot ?? {}) ? options.slot![node.nodeId] : issued;
    const body = slot ?? `<ul class="hand-written"><li>${node.title}</li></ul>`;
    return `<section class="node" data-uiux-node="${node.nodeId}"><h2>${node.title}</h2>${body}</section>`;
  });
  const markup = `<main class="page"><h1>Host Mount Studio</h1>${sections.join("")}</main>`;
  const imports = options.imports ?? (mounts.size > 0 ? HOST_RUNTIME_IMPORT : "");
  const mountCall = options.mountCall ?? (mounts.size > 0 ? "mountHostNodes(root);" : "");
  return `${imports}\nconst MARKUP = ${JSON.stringify(markup)};\nexport function mountApp(root: HTMLElement): void {\n  root.innerHTML = MARKUP;\n  ${mountCall}\n}\n`;
}

function submission(payload: SynthPayload, appModuleTs: string) {
  return {
    title: "Host Mount Studio",
    designRationale: "Mounted the host components and wrote the page shell around them.",
    usedCapabilities: payload.blueprint.nodes
      .filter((node) => node.strategy !== "create")
      .map((node) => ({ id: node.componentId, name: node.title, adaptations: ["placed in the page shell"] })),
    css: ".page { display: grid; gap: 24px; padding: 32px; } .node > h2 { margin: 0 0 12px; }",
    appModuleTs,
    decisionLog: {
      componentChoices: payload.blueprint.nodes.map((node) => ({
        nodeId: node.nodeId,
        componentId: node.componentId,
        why: payload.hostMounts?.some((mount) => mount.nodeId === node.nodeId) ? "Mounted natively." : "Written by the model.",
      })),
    },
  };
}

type SubmitReply = { status: string; issues?: Array<{ ruleId: string; nodeId?: string; placeholder?: string; slotHtml?: string }>; hint?: string };

async function submit(tools: Map<string, Tool>, input: unknown): Promise<SubmitReply> {
  return JSON.parse(await tools.get("vault_submit_synthesized_ui")!.run(input));
}

async function call(tools: Map<string, Tool>, name: string, input: unknown = {}): Promise<Record<string, unknown>> {
  return JSON.parse(await tools.get(name)!.run(input)) as Record<string, unknown>;
}

/** Synth turn: each attempt builds a module from the payload; the last one must pass unless `expectPass` is false. */
function synthTurn(attempts: Array<(payload: SynthPayload) => string>, check?: (replies: Awaited<ReturnType<typeof submit>>[], payload: SynthPayload) => void, expectPass = true): Turn {
  return async (tools, params) => {
    const payload = payloadOf(params);
    const replies = [];
    for (const attempt of attempts) replies.push(await submit(tools, submission(payload, attempt(payload))));
    if (expectPass) expect(replies.at(-1)!.status).toBe("compiled_ok");
    check?.(replies, payload);
  };
}

/** Store whose private closure for one component is rewritten, to model sources that cannot be mounted. */
function withBrokenSource(store: SqliteRegistryStore, componentId: string, content: string): SqliteRegistryStore {
  return new Proxy(store, {
    get(target, prop, receiver) {
      if (prop === "getPrivateBundleClosure") {
        return (namespace: string, ids: string[]) => {
          const closure = target.getPrivateBundleClosure(namespace, ids);
          return {
            ...closure,
            components: closure.components.map((component) =>
              component.id === componentId
                ? { ...component, sourceFiles: component.sourceFiles.map((file) => (file.relativePath === component.entryFile ? { ...file, content } : file)) }
                : component,
            ),
          };
        };
      }
      const value = Reflect.get(target, prop, receiver);
      return typeof value === "function" ? value.bind(target) : value;
    },
  });
}

describe("Claude synthesis with host-stack native mounts", () => {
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

  function makeApp(turns: Turn[], registry: SqliteRegistryStore = store) {
    const { client, calls } = scriptedClient(turns);
    const traces = new GenerationTraceStore();
    const app = createUiuxApp({
      store: registry,
      retriever: new HybridRetriever(registry),
      composer: new ClaudeUiComposer({ client: client as never, maxIterations: 4 }),
      sessionStore: new SqliteDesignSessionStore(":memory:"),
      artifactStore: new PreviewArtifactStore(),
      tenants: [{ tenantId: "claude-host", apiKey: TENANT_KEY, namespaces: ["default"], allowSpecializedExport: false, maxRequestsPerMinute: 500, maxUniqueComponentsPerHour: 100 }],
      adminKey: "sk_claude_host_admin_key",
      signingSecret: "claude-host-signing-secret-0123456789",
      publicBaseUrl: "http://uiux.claude-host",
      traceStore: traces,
    });
    return { app, calls, traces };
  }

  async function generate(context: ReturnType<typeof makeApp>, body: Record<string, unknown>) {
    const res = await context.app.request("/v1/generate", {
      method: "POST",
      headers,
      body: JSON.stringify({ deliveryMode: "hosted-bundle", prompt: "AI 产品落地页，带聚光灯便当网格和快捷键命令面板", ...body }),
    });
    const text = await res.text();
    if (res.status !== 201) return { status: res.status, text, html: "", trace: undefined };
    const { artifactId, previewUrl } = GenerateUiResponseSchema.parse(JSON.parse(text));
    const html = await (await context.app.request(previewUrl.replace("http://uiux.claude-host", ""))).text();
    return { status: res.status, text, html, trace: context.traces.getByArtifact(artifactId) as GenerationTrace };
  }

  const submissionsOf = (trace: GenerationTrace) => trace.steps.filter((step) => step.name === "vault_submit_synthesized_ui");

  it("mounts React mother components natively and keeps vault data out of the payload, response, preview and trace", async () => {
    const context = makeApp([REACT_PLAN, synthTurn([(payload) => hostModule(payload)])]);
    const { status, text, html, trace } = await generate(context, { hostStack: REACT_HOST, componentIds: REACT_IDS });
    expect(status, text).toBe(201);

    const synthCall = context.calls[1]!;
    expect(synthCall.system).toContain(HOST_RUNTIME_IMPORT);
    expect(synthCall.system).not.toContain("no imports, React, or JSX");
    const payload = payloadOf(synthCall);
    expect(payload.hostStack?.framework).toBe("react-tsx");
    expect(payload.hostMounts?.map((mount) => mount.nodeId).sort()).toEqual(["node-command", "node-grid"]);
    expect(payload.hostMounts?.every((mount) => mount.kind === "react")).toBe(true);
    expect(payload.hostFallbacks).toEqual([]);
    expect(payload.hostMounts?.map((mount) => mount.placeholder).sort()).toEqual([hostSlotPlaceholder("node-command"), hostSlotPlaceholder("node-grid")]);
    expect(synthCall.tools.map((tool) => tool.name)).toEqual([
      "vault_read_design_tokens", "vault_write_css", "vault_write_app_module", "vault_write_mount_copy", "vault_submit_synthesized_ui",
    ]);
    const grid = payload.hostMounts?.find((mount) => mount.nodeId === "node-grid") as (HostMount & { content?: Record<string, unknown>; contentSource?: string }) | undefined;
    expect(grid?.contentSource).toBe("placeholder");
    expect(Object.keys(grid?.content ?? {})).toEqual(["items"]);
    expect(synthCall.system).toContain("vault_write_mount_copy");
    expect(synthCall.system).toContain("text replies are discarded");

    expect(html).toMatch(/data-uiux-mount=\\?"react/);
    expect(html).not.toContain("uiux-host-slot");
    const payloadJson = synthCall.messages[0]!.content;
    expect(payloadJson).not.toContain("data-uiux-mount");
    expect(payloadJson).not.toContain("slotHtml");
    for (const leak of LEAKS) {
      expect(payloadJson).not.toMatch(leak);
      expect(text).not.toMatch(leak);
      expect(html).not.toMatch(leak);
      expect(JSON.stringify(trace)).not.toMatch(leak);
    }
    for (const privatePath of PRIVATE_PATHS) {
      expect(payloadJson).not.toContain(privatePath);
      expect(html).not.toContain(privatePath);
      expect(JSON.stringify(trace)).not.toContain(privatePath);
    }

    const rendering = trace!.design.find((entry) => entry.aspect === "rendering")!;
    expect(rendering.source).toBe("host-stack");
    expect(rendering.value).toContain("2 react");
    for (const name of ["host_prepare", "host_mount_probe", "bundle_gate"]) {
      expect(trace!.steps.find((step) => step.name === name)?.status, name).toBe("ok");
    }
    expect(submissionsOf(trace!).map((step) => step.status)).toEqual(["compiled_ok"]);
  });

  it("lets the model write a mounted component's copy in its own shape, and rejects any other shape", async () => {
    const copyReplies: Array<Record<string, unknown>> = [];
    const items = [
      { id: "sync", title: "Realtime sync", description: "Edits land everywhere at once." },
      { id: "offline", title: "Offline mode", description: "Keep working without a connection." },
    ];
    const context = makeApp([
      REACT_PLAN,
      async (tools, params) => {
        const payload = payloadOf(params);
        copyReplies.push(await call(tools, "vault_write_mount_copy", { nodeId: "node-grid", props: { items: [{ id: "a", heading: "Wrong key" }], onSelectItem: "x" } }));
        copyReplies.push(await call(tools, "vault_write_mount_copy", { nodeId: "node-grid", props: { items: "not a list" } }));
        copyReplies.push(await call(tools, "vault_write_mount_copy", { nodeId: "node-nope", props: {} }));
        copyReplies.push(await call(tools, "vault_write_mount_copy", { nodeId: "node-grid", props: { items } }));
        const reply = await submit(tools, submission(payload, hostModule(payload)));
        expect(reply.status).toBe("compiled_ok");
      },
    ]);
    const { status, html, trace } = await generate(context, { hostStack: REACT_HOST, componentIds: REACT_IDS });
    expect(status).toBe(201);
    expect(copyReplies.map((reply) => reply.status)).toEqual(["mount_copy_error", "mount_copy_error", "mount_copy_error", "saved"]);
    const paths = (copyReplies[0]!.issues as Array<{ path: string }>).map((issue) => issue.path);
    expect(paths).toEqual(expect.arrayContaining(["onSelectItem", "items[0].heading", "items[0].title", "items[0].description"]));
    expect(html).toContain("Realtime sync");
    expect(html).toContain("Keep working without a connection.");
    expect(html).not.toContain("Built for speed");
    expect(trace!.steps.filter((step) => step.name === "vault_write_mount_copy").map((step) => step.status)).toEqual([
      "mount_copy_error", "mount_copy_error", "mount_copy_error", "ok",
    ]);
  });

  it("returns a host_mount_error with the node and its placeholder, then accepts the self-healed page", async () => {
    let missing: { nodeId?: string; placeholder?: string; slotHtml?: string } | undefined;
    const context = makeApp([
      REACT_PLAN,
      synthTurn(
        [(payload) => hostModule(payload, { slot: { "node-grid": null } }), (payload) => hostModule(payload)],
        (replies, payload) => {
          expect(replies[0]!.status).toBe("host_mount_error");
          missing = replies[0]!.issues?.find((issue) => issue.ruleId === "missing-slot");
          expect(missing?.placeholder).toBe(payload.hostMounts!.find((mount) => mount.nodeId === "node-grid")!.placeholder);
          expect(missing?.slotHtml).toBeUndefined();
          expect(JSON.stringify(replies[0])).not.toContain("data-uiux-mount=");
        },
      ),
    ]);
    const { status, trace } = await generate(context, { hostStack: REACT_HOST, componentIds: REACT_IDS });
    expect(status).toBe(201);
    expect(missing?.nodeId).toBe("node-grid");
    const steps = submissionsOf(trace!);
    expect(steps.map((step) => [step.attempt, step.status])).toEqual([[1, "host_mount_error"], [2, "compiled_ok"]]);
    expect(steps[0]!.violations).toContain("node-grid: missing-slot");
  });

  it("returns a mother_integrity_error when the page CSS would restyle a mounted component, then accepts the fix", async () => {
    const replies: SubmitReply[] = [];
    const context = makeApp([
      REACT_PLAN,
      async (tools, params) => {
        const payload = payloadOf(params);
        const appModuleTs = hostModule(payload);
        replies.push(await submit(tools, { ...submission(payload, appModuleTs), css: ".page { display: grid; } .node { color: #fff; } .node button { border-radius: 0; }" }));
        replies.push(await submit(tools, submission(payload, appModuleTs)));
      },
    ]);
    const { status, trace } = await generate(context, { hostStack: REACT_HOST, componentIds: REACT_IDS });
    expect(status).toBe(201);
    expect(replies.map((reply) => reply.status)).toEqual(["mother_integrity_error", "compiled_ok"]);
    expect(replies[0]!.issues?.map((issue) => issue.ruleId)).toEqual(expect.arrayContaining(["inherited-text-on-wrapper", "untargeted-selector"]));
    expect(replies[0]!.hint).toContain("never restyled");
    const steps = submissionsOf(trace!);
    expect(steps.map((step) => step.status)).toEqual(["mother_integrity_error", "compiled_ok"]);
  });

  it("removes only cosmetic violations when self-repair runs out, and scopes the page CSS", async () => {
    const replies: SubmitReply[] = [];
    const badCss = ".page { display: grid; gap: 24px; } .node { display: flex; color: #fff; } .node button { border-radius: 0; } .flex { color: red; }";
    const context = makeApp([
      REACT_PLAN,
      async (tools, params) => {
        const payload = payloadOf(params);
        const appModuleTs = hostModule(payload);
        replies.push(await submit(tools, { ...submission(payload, appModuleTs), css: badCss }));
        replies.push(await submit(tools, { ...submission(payload, appModuleTs), css: badCss }));
      },
    ]);
    const { status, text, html, trace } = await generate(context, { hostStack: REACT_HOST, componentIds: REACT_IDS });
    expect(status, text).toBe(201);
    expect(replies.map((reply) => reply.status)).toEqual(["mother_integrity_error", "mother_integrity_error"]);
    const salvage = trace!.steps.find((step) => step.name === "g_mother_salvage");
    expect(salvage?.status).toBe("ok");
    expect(salvage?.violations).toEqual(expect.arrayContaining([".node: inherited-text-on-wrapper", ".node button: untargeted-selector", ".flex: untargeted-selector"]));
    expect(trace!.qualityNotes.join(" ")).toContain("G-MOTHER removed");
    // The delivered CSS keeps the page's own rules, scoped to the page root and away from the mounts.
    expect(html).toMatch(/:where\(#uiux-app\) \.page:not\(\.uiux-host-root, ?\.uiux-host-root \*\)/);
    expect(html).not.toMatch(/:where\(#uiux-app\) \.flex/);
    expect(html).not.toContain("border-radius:0");
    expect(html).not.toMatch(/\.node\{[^}]*color:#fff/);
  });

  it("withholds the former salvage fixture when removal would discard a display declaration", async () => {
    // This used to be silently deleted. The quality fix must fail closed instead.
    const badCss = ".page { display: grid; gap: 24px; } .node { display: flex; color: #fff; } .node button { border-radius: 0; } .flex { display: block; }";
    const context = makeApp([REACT_PLAN, async (tools, params) => {
      const payload = payloadOf(params);
      await submit(tools, { ...submission(payload, hostModule(payload)), css: badCss });
    }]);
    const { status, text, html } = await generate(context, { hostStack: REACT_HOST, componentIds: REACT_IDS });
    expect(status).toBe(422);
    expect(JSON.parse(text)).toMatchObject({ code: "ERR_GATE_MOTHER_INTEGRITY", ownerModule: "GATE" });
    expect(JSON.parse(text).artifactId).toBeUndefined();
    expect(html).toBe("");
  });

  it("rejects a React import, a hand-written mount element and an unknown placeholder", async () => {
    const context = makeApp([
      REACT_PLAN,
      synthTurn(
        [
          (payload) => hostModule(payload, { imports: `${HOST_RUNTIME_IMPORT}\nimport React from "react";` }),
          (payload) => hostModule(payload, { slot: { "node-grid": '<div data-uiux-mount="react" data-uiux-component="spotlight-bento"></div>' } }),
          (payload) => hostModule(payload, { slot: { "node-grid": '<uiux-host-slot node="node-nope"></uiux-host-slot>' } }),
          (payload) => hostModule(payload),
        ],
        (replies) => {
          expect(replies[0]!.issues?.map((issue) => issue.ruleId)).toEqual(["disallowed-import"]);
          expect(replies[1]!.issues?.map((issue) => `${issue.ruleId}@${issue.nodeId ?? ""}`)).toContain("slot-tampered@node-grid");
          const unknown = replies[2]!.issues?.map((issue) => `${issue.ruleId}@${issue.nodeId ?? ""}`);
          expect(unknown).toContain("unknown-slot@");
          expect(unknown).toContain("missing-slot@node-grid");
        },
      ),
    ]);
    const { status } = await generate(context, { hostStack: REACT_HOST, componentIds: REACT_IDS });
    expect(status).toBe(201);
  });

  it("fails with ERR_SYNTH_HOST_MOUNT when the model never places the slots, and saves no artifact", async () => {
    const context = makeApp([
      REACT_PLAN,
      synthTurn([(payload) => hostModule(payload, { mountCall: "" })], (replies) => {
        expect(replies[0]!.issues?.map((issue) => issue.ruleId)).toEqual(["missing-mount-call"]);
      }, false),
    ]);
    const { status, text } = await generate(context, { hostStack: REACT_HOST, componentIds: REACT_IDS });
    expect(status).toBe(422);
    const body = JSON.parse(text) as Record<string, unknown> & { diagnostic?: Record<string, unknown> };
    const diagnostic = (body.diagnostic ?? body) as { code: string; ownerModule: string; faultDomain: string; suggestedAction?: string };
    expect(diagnostic.code).toBe("ERR_SYNTH_HOST_MOUNT");
    expect(diagnostic.ownerModule).toBe("SYNTH");
    expect(diagnostic.faultDomain).toBe("synthesis");
    expect(diagnostic.suggestedAction).toContain("hostStack");
    expect(text).not.toContain("artifactId");
    expect(context.traces.list()[0]?.status).toBe("failed");
  });

  it("omits source reads for native mounts and saves the page in three calls", async () => {
    let replies: Array<Record<string, unknown>> = [];
    const context = makeApp([
      REACT_PLAN,
      async (tools, params) => {
        const payload = payloadOf(params);
        expect(tools.has("vault_read_component_bundle")).toBe(false);
        for (const privatePath of PRIVATE_PATHS) expect(JSON.stringify(params)).not.toContain(privatePath);
        const full = submission(payload, hostModule(payload));
        const { css, appModuleTs, ...rest } = full;
        replies.push(await call(tools, "vault_submit_synthesized_ui", rest));
        replies.push(await call(tools, "vault_write_css", { css }));
        replies.push(await call(tools, "vault_write_app_module", { appModuleTs: hostModule(payload, { slot: { "node-grid": null } }) }));
        replies.push(await call(tools, "vault_submit_synthesized_ui", rest));
        // Only the module is resaved; the CSS draft is kept.
        replies.push(await call(tools, "vault_write_app_module", { appModuleTs }));
        replies.push(await call(tools, "vault_submit_synthesized_ui", rest));
      },
    ]);
    const { status, text, trace } = await generate(context, { hostStack: REACT_HOST, componentIds: REACT_IDS });
    expect(status, text).toBe(201);
    expect(replies.map((reply) => reply.status)).toEqual(["compile_error", "saved", "saved", "host_mount_error", "saved", "compiled_ok"]);
    expect(JSON.stringify(replies[0])).toContain("vault_write_css");
    expect(trace!.steps.filter((step) => step.name === "vault_write_css").length).toBe(1);
    expect(trace!.steps.filter((step) => step.name === "vault_write_app_module").length).toBe(2);
  });

  it("declares a generated fallback when an automatically selected component cannot be mounted", async () => {
    const registry = withBrokenSource(store, "kinetic-command-palette", 'import { exec } from "child_process";\nexport const KineticCommandPalette = () => exec;');
    let closureIds: string[] = [];
    const context = makeApp([
      REACT_PLAN,
      async (tools, params) => {
        const closure = (await call(tools, "vault_read_component_bundle")) as { components: Array<{ id: string }> };
        closureIds = closure.components.map((component) => component.id);
        await synthTurn([(payload) => hostModule(payload)], (_replies, payload) => {
          expect(payload.hostMounts?.map((mount) => mount.nodeId)).toEqual(["node-grid"]);
          expect(payload.hostFallbacks).toEqual([{ nodeId: "node-command", componentId: "kinetic-command-palette", reason: expect.stringContaining("child_process") }]);
        })(tools, params);
      },
    ], registry);
    const { status, html, trace, text } = await generate(context, { hostStack: REACT_HOST });
    expect(status).toBe(201);
    expect(closureIds).toEqual(["kinetic-command-palette"]);
    expect(html).toContain("hand-written");
    expect(trace!.design.find((entry) => entry.aspect === "rendering")?.value).toContain("1 node(s)");
    expect(trace!.qualityNotes.some((note) => note.includes("node-command") && note.includes("written by the model"))).toBe(true);
    expect(JSON.parse(text).rendering.nodes).toEqual(expect.arrayContaining([
      expect.objectContaining({ componentId: "kinetic-command-palette", mode: "generated" }),
    ]));
  });

  it("keeps the plain fallback for automatic selection when the native probe cannot compile", async () => {
    const registry = withBrokenSource(store, "spotlight-bento", "export const SpotlightBento = () => {");
    const context = makeApp([REACT_PLAN, synthTurn([(payload) => hostModule(payload)])], registry);
    const { status, html, trace } = await generate(context, { hostStack: REACT_HOST });
    expect(status).toBe(201);
    const synthCall = context.calls[1]!;
    expect(synthCall.system).toContain("no imports, React, or JSX");
    expect(synthCall.system).not.toContain(HOST_RUNTIME_IMPORT);
    expect(payloadOf(synthCall).hostMounts).toBeUndefined();
    expect(html).not.toContain("data-uiux-mount");
    expect(trace!.steps.find((step) => step.name === "host_mount_probe")?.status).toBe("compile_error");
    expect(trace!.design.find((entry) => entry.aspect === "rendering")?.value).toBe("model-written");
    expect(trace!.steps.some((step) => step.name === "bundle_gate")).toBe(false);
  });

  it.each([
    ["kinetic-command-palette", 'import { exec } from "child_process"; export const KineticCommandPalette = () => exec;'],
    ["spotlight-bento", "export const SpotlightBento = () => {"],
  ])("rejects the formerly degraded pinned case for %s before model calls", async (componentId, source) => {
    const context = makeApp([], withBrokenSource(store, componentId, source));
    const { status, text, html } = await generate(context, { hostStack: REACT_HOST, componentIds: REACT_IDS });
    expect(status).toBe(422);
    expect(JSON.parse(text)).toMatchObject({ code: "ERR_SYNTH_NATIVE_REQUIRED", ownerModule: "SYNTH" });
    expect(context.calls).toHaveLength(0);
    expect(html).toBe("");
  });

  it("mounts a Vue SFC and a plain HTML component for a Vue host", async () => {
    const context = makeApp([
      planTurn("vue-sfc", [
        { nodeId: "node-hero", componentId: "aurora-hero-stage", region: "hero", title: "Aurora Hero" },
        { nodeId: "node-board", componentId: "elastic-kanban-board", region: "main", title: "Task Board" },
      ]),
      synthTurn([(payload) => hostModule(payload)]),
    ]);
    const { status, text, html } = await generate(context, {
      prompt: "团队任务看板，带拖拽看板列和极光首屏",
      hostStack: VUE_HOST,
      componentIds: ["aurora-hero-stage", "elastic-kanban-board"],
    });
    expect(status, text).toBe(201);
    expect(payloadOf(context.calls[1]!).hostMounts?.map((mount) => mount.kind).sort()).toEqual(["html", "vue"]);
    expect(html).toMatch(/data-uiux-mount=\\?"vue/);
    expect(html).toMatch(/data-uiux-mount=\\?"html/);
    expect(html).not.toMatch(/VAULT_PROPRIETARY|@vault/);
  });

  it("keeps the plain prompt and payload when no host stack is given", async () => {
    const context = makeApp([REACT_PLAN, synthTurn([(payload) => hostModule(payload)])]);
    const { status, trace } = await generate(context, { componentIds: REACT_IDS });
    expect(status).toBe(201);
    const synthCall = context.calls[1]!;
    expect(synthCall.system).toContain("no imports, React, or JSX");
    expect(synthCall.system).not.toContain("uiux-host:runtime");
    const payload = payloadOf(synthCall) as unknown as Record<string, unknown>;
    for (const key of ["hostMounts", "hostFallbacks", "hostStack"]) expect(payload).not.toHaveProperty(key);
    expect(trace!.steps.some((step) => step.name.startsWith("host_"))).toBe(false);
  });

  it.each([HOST_RUNTIME_IMPORT, "import {mountHostNodes} from 'uiux-host:runtime';"])("patches a mounted session with runtime import %s", async (runtimeImport) => {
    let patchReplies: Array<{ status: string; issues?: Array<{ ruleId: string }> }> = [];
    let previousGrid = "";
    const context = makeApp([
      REACT_PLAN,
      async (tools, params) => {
        const payload = payloadOf(params);
        await call(tools, "vault_write_mount_copy", { nodeId: "node-grid", props: { items: [{ id: "g", title: "Grid copy kept", description: "Written by the model." }] } });
        await call(tools, "vault_write_mount_copy", { nodeId: "node-command", props: { actions: [{ id: "c", label: "Command copy kept", group: "General" }] } });
        expect((await submit(tools, submission(payload, hostModule(payload, { imports: runtimeImport })))).status).toBe("compiled_ok");
      },
      async (tools, params) => {
        const payload = JSON.parse(params.messages[0]!.content) as { targetHostSlot?: string; previousNodeHtml: string; targetHostContent?: Record<string, unknown> };
        expect(JSON.stringify(payload.targetHostContent)).toContain("Command copy kept");
        expect(params.tools.map((tool) => tool.name)).toContain("vault_write_mount_copy");
        expect(JSON.parse(await tools.get("vault_write_mount_copy")!.run({ nodeId: "node-grid", props: {} })).status).toBe("mount_copy_error");
        expect(params.system).toContain("targetHostSlot");
        expect(payload.targetHostSlot).toBe(hostSlotPlaceholder("node-command"));
        expect(payload.previousNodeHtml).toContain(hostSlotPlaceholder("node-command"));
        expect(payload.previousNodeHtml).not.toContain("data-uiux-mount");
        expect(params.tools.map((tool) => tool.name)).not.toContain("vault_write_css");
        const run = async (nodeHtml: string) => JSON.parse(await tools.get("vault_submit_node_patch")!.run({ nodeId: "node-command", nodeHtml }));
        patchReplies.push(await run('<section class="node" data-uiux-node="node-command"><h2>Palette Renamed</h2></section>'));
        patchReplies.push(await run(`<section class="node" data-uiux-node="node-command"><h2>Palette Renamed</h2>${payload.targetHostSlot}</section>`));
      },
    ]);
    const created = (await (await context.app.request("/v1/sessions", { method: "POST", headers, body: JSON.stringify({ namespace: "default" }) })).json()) as DesignSession;
    const gen = await context.app.request(`/v1/sessions/${created.sessionId}/generate`, {
      method: "POST",
      headers: { ...headers, "idempotency-key": "claude-host-gen-1" },
      body: JSON.stringify({ prompt: "AI 产品落地页，带聚光灯便当网格和快捷键命令面板", hostStack: REACT_HOST, componentIds: REACT_IDS }),
    });
    expect(gen.status, await gen.clone().text()).toBe(201);
    const rev1 = SessionGenerationResponseSchema.parse(await gen.json());
    const rev1Html = await (await context.app.request(rev1.generation.previewUrl.replace("http://uiux.claude-host", ""))).text();
    previousGrid = rev1Html.match(/data-uiux-node=\\?"node-grid[\s\S]*?<\\?\/section>/)?.[0] ?? "";
    expect(previousGrid).toContain("data-uiux-mount");

    const patched = await context.app.request(`/v1/sessions/${created.sessionId}/patch`, {
      method: "POST",
      headers: { ...headers, "idempotency-key": "claude-host-patch-1" },
      body: JSON.stringify({ nodeId: "node-command", baseRevision: 1, changes: { title: "Palette Renamed" } }),
    });
    expect(patched.status, await patched.clone().text()).toBe(201);
    expect(patchReplies.map((reply) => reply.status)).toEqual(["host_mount_error", "compiled_ok"]);
    expect(patchReplies[0]!.issues?.map((issue) => issue.ruleId)).toEqual(["missing-slot"]);
    const rev2 = SessionGenerationResponseSchema.parse(await patched.json());
    const html = await (await context.app.request(rev2.generation.previewUrl.replace("http://uiux.claude-host", ""))).text();
    expect(html).toContain("Palette Renamed");
    expect(html.match(/data-uiux-mount=\\?"react/g)?.length).toBe(2);
    expect(html).toContain(previousGrid);
    expect(previousGrid).toContain("Grid copy kept");
    expect(html).toContain("Command copy kept");
    expect(context.calls[2]!.system).toContain("Host mount mode");
  });
});
