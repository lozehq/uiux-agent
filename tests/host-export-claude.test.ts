import path from "node:path";
import { fileURLToPath } from "node:url";
import { ClaudeUiComposer, GenerationTraceStore, HOST_RUNTIME_IMPORT, PreviewArtifactStore } from "@uiux-agent/composer";
import { HybridRetriever, SqliteDesignSessionStore, SqliteRegistryStore } from "@uiux-agent/core";
import { HeuristicComponentEnricher, ingestComponentDirectory } from "@uiux-agent/ingest";
import { GenerateUiResponseSchema } from "@uiux-agent/schema";
import { createUiuxApp } from "@uiux-agent/server";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

/**
 * Spec 15: Claude synthesis builds the same host export as the deterministic path.
 * Every model call is scripted (no network, no API cost); the export runs for real.
 */

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const KEY = "sk_host_export_claude_key";
const REACT_HOST = { dependencies: { react: "^19.0.0", "react-dom": "^19.0.0", tailwindcss: "^4.0.0", typescript: "^5.0.0" } };

type Tool = { name: string; run: (input: unknown) => Promise<string> };
interface RunnerParams { tools: Tool[]; model: string; system: string; messages: Array<{ content: string }> }
interface SynthPayload {
  blueprint: { nodes: Array<{ nodeId: string; componentId: string; strategy: string; title: string }> };
  hostMounts?: Array<{ nodeId: string; placeholder: string }>;
}
type Turn = (tools: Map<string, Tool>, params: RunnerParams) => Promise<void>;

function scriptedClient(turns: Turn[]) {
  let cursor = 0;
  return {
    beta: {
      messages: {
        toolRunner(params: RunnerParams) {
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
}

const planTurn: Turn = async (tools) => {
  await tools.get("plan_submit_blueprint")!.run({
    blueprintVersion: "1.0",
    title: "Host Export Studio",
    intentSummary: "A landing page built from the host stack's own components.",
    targetFramework: "react-tsx",
    layoutArchetype: "landing",
    nodes: [
      { nodeId: "node-grid", componentId: "spotlight-bento", region: "main", title: "Spotlight Grid", strategy: "reuse", summary: "Grid section", rationale: "Fits the request." },
      { nodeId: "node-command", componentId: "kinetic-command-palette", region: "main", title: "Command Palette", strategy: "reuse", summary: "Command section", rationale: "Fits the request." },
    ],
  });
};

const synthTurn: Turn = async (tools, params) => {
  const payload = JSON.parse(params.messages[0]!.content) as SynthPayload;
  const mounts = new Map((payload.hostMounts ?? []).map((mount) => [mount.nodeId, mount.placeholder]));
  const sections = payload.blueprint.nodes
    .map((node) => `<section class="node" data-uiux-node="${node.nodeId}"><h2>${node.title}</h2>${mounts.get(node.nodeId) ?? ""}</section>`)
    .join("");
  const markup = `<main class="page"><h1>Host Export Studio</h1>${sections}</main>`;
  const appModuleTs = `${HOST_RUNTIME_IMPORT}\nconst MARKUP = ${JSON.stringify(markup)};\nexport function mountApp(root: HTMLElement): void {\n  root.innerHTML = MARKUP;\n  mountHostNodes(root);\n}\n`;
  const reply = JSON.parse(await tools.get("vault_submit_synthesized_ui")!.run({
    title: "Host Export Studio",
    designRationale: "Mounted the host components and wrote the page shell around them.",
    usedCapabilities: payload.blueprint.nodes.map((node) => ({ id: node.componentId, name: node.title, adaptations: ["placed in the page shell"] })),
    css: ".page { display: grid; gap: 24px; padding: 32px; }",
    appModuleTs,
    decisionLog: { componentChoices: payload.blueprint.nodes.map((node) => ({ nodeId: node.nodeId, componentId: node.componentId, why: "Mounted natively." })) },
  })) as { status: string };
  expect(reply.status).toBe("compiled_ok");
};

describe("host export from Claude synthesis", () => {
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

  it("exports the page Claude wrote, with both mounted components and the gate passed", async () => {
    const traces = new GenerationTraceStore();
    const app = createUiuxApp({
      store,
      retriever: new HybridRetriever(store),
      composer: new ClaudeUiComposer({ client: scriptedClient([planTurn, synthTurn]) as never, maxIterations: 4 }),
      sessionStore: new SqliteDesignSessionStore(":memory:"),
      artifactStore: new PreviewArtifactStore(),
      tenants: [{ tenantId: "claude-export", apiKey: KEY, namespaces: ["default"], allowSpecializedExport: true, allowHostSourceExport: true, maxRequestsPerMinute: 500, maxUniqueComponentsPerHour: 100 }],
      adminKey: "sk_host_export_claude_admin",
      signingSecret: "host-export-claude-secret-0123456789",
      publicBaseUrl: "http://uiux.claude-export",
      traceStore: traces,
    });
    const res = await app.request("/v1/generate", {
      method: "POST",
      headers: { authorization: `Bearer ${KEY}`, "content-type": "application/json" },
      body: JSON.stringify({ deliveryMode: "specialized-export", prompt: "AI 产品落地页，带聚光灯便当网格和快捷键命令面板", hostStack: REACT_HOST, componentIds: ["spotlight-bento", "kinetic-command-palette"] }),
    });
    const text = await res.text();
    expect(res.status, text).toBe(201);
    const body = GenerateUiResponseSchema.parse(JSON.parse(text));
    const manifest = body.specializedExport!.manifest!;
    expect(manifest.framework).toBe("react-tsx");
    expect(manifest.components.map((component) => component.componentId).sort()).toEqual(["kinetic-command-palette", "spotlight-bento"]);
    const page = body.specializedExport!.files!.find((file) => file.path === manifest.entry)!.contents;
    expect(page).toContain("Host Export Studio");
    expect(page).toContain('data-uiux-node={"node-grid"}');
    expect(page).not.toContain("mountHostNodes");
    expect(text).not.toMatch(/VAULT_PROPRIETARY|@vault|sourceRepo|extensionGuide/i);
    const trace = traces.getByArtifact(body.artifactId)!;
    expect(trace.steps.find((step) => step.name === "export_build")?.status).toBe("ok");
    expect(trace.steps.find((step) => step.name === "export_gate")?.status).toBe("ok");
  });
});
