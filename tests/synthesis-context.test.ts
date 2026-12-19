import path from "node:path";
import { fileURLToPath } from "node:url";
import type Anthropic from "@anthropic-ai/sdk";
import { SqliteRegistryStore, type RegistryStore } from "@uiux-agent/core";
import { HeuristicComponentEnricher, ingestComponentDirectory } from "@uiux-agent/ingest";
import { GenerateUiRequestSchema, UiBlueprintSchema, type HostStackProfile } from "@uiux-agent/schema";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { synthesizeWithClaude, type ClaudeSynthesisContext } from "../packages/composer/src/plane-b/claude-synth.js";
import { resolveBlueprintCompatibility } from "../packages/composer/src/plane-b/compat-solver.js";

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const ids = ["spotlight-bento", "kinetic-command-palette"];
const hostStack: HostStackProfile = {
  profileVersion: "1.0", framework: "react-tsx", styleSystem: "tailwind",
  metaFramework: "none", typescript: true, allowedExternalPackages: ["react", "react-dom"],
  source: "explicit", evidence: "Offline test", warnings: [],
};
type RunnerParams = Parameters<Anthropic["beta"]["messages"]["toolRunner"]>[0];
const captured = new Error("Request captured without contacting a model");

/** Stop at the real request boundary, including system prompt and every tool schema. */
async function inspectRequest(context: ClaudeSynthesisContext, inspect: (params: RunnerParams) => Promise<void>) {
  const toolRunner = vi.fn((params: RunnerParams) => ({
    async *[Symbol.asyncIterator]() {
      await inspect(params);
      throw captured;
    },
  }));
  const client = { beta: { messages: { toolRunner } } } as unknown as Anthropic;
  await synthesizeWithClaude(context, { client, model: "offline-test", maxIterations: 4 }).then(
    () => { throw new Error("Expected to stop after inspecting the request"); },
    (error: unknown) => { if (error !== captured) throw error; },
  );
  expect(toolRunner).toHaveBeenCalledTimes(1);
}

function payload(params: RunnerParams): Record<string, unknown> {
  return JSON.parse(params.messages[0]!.content as string);
}

function tool(params: RunnerParams, name: string) {
  const found = params.tools.find((entry) => entry.name === name);
  expect(found, name).toBeDefined();
  return found!;
}

describe("synthesis request context (offline)", () => {
  let store: SqliteRegistryStore;
  beforeAll(async () => {
    store = new SqliteRegistryStore(":memory:");
    await ingestComponentDirectory({
      sourceDir: path.join(rootDir, "fixtures/components"),
      tokensFile: path.join(rootDir, "fixtures/tokens/design-tokens.json"),
      namespace: "default", store, enricher: new HeuristicComponentEnricher(),
    });
  });
  afterAll(() => store.close());

  function context(componentIds = ids, registry: RegistryStore = store): ClaudeSynthesisContext {
    const request = GenerateUiRequestSchema.parse({ namespace: "default", deliveryMode: "hosted-bundle", prompt: "Build a product page" });
    const blueprint = UiBlueprintSchema.parse({
      blueprintVersion: "1.0", title: "Context test", intentSummary: "Build a product page",
      targetFramework: "react-tsx", layoutArchetype: "landing",
      nodes: (componentIds.length ? componentIds : ["custom/intro"]).map((componentId) => ({
        nodeId: `node-${componentId.replaceAll("/", "-")}`, componentId,
        region: "main", strategy: componentIds.length ? "reuse" : "create",
        title: "Introduction", summary: "Product information", rationale: "Matches the request",
      })),
    });
    return {
      request, store: registry,
      solved: resolveBlueprintCompatibility({ blueprint, namespace: "default", deliveryMode: "hosted-bundle", explicitComponentIds: new Set(componentIds), store: registry }),
    };
  }

  it("attaches exact tokens up front and preserves the cheap compatibility read", async () => {
    const tokens = store.getDesignTokens("default");
    expect(tokens).not.toBeNull();
    const reads = vi.spyOn(store, "getDesignTokens");
    try {
      await inspectRequest(context(), async (params) => {
        expect(payload(params).designTokens).toEqual(tokens);
        expect(params.system).toContain("designTokens");
        expect(params.system).toContain("already included");
        expect(JSON.parse(await tool(params, "vault_read_design_tokens").run({}) as string)).toEqual(tokens);
        expect(reads).toHaveBeenCalledTimes(1);
        expect(params.model).toBe("offline-test");
        expect(params.output_config?.effort).toBe("medium");
        expect(params.max_tokens).toBe(64000);
      });
    } finally {
      reads.mockRestore();
    }
  });

  it("omits empty-closure tools when every mother is mounted and sends no mother source anywhere in the request", async () => {
    const closure = store.getPrivateBundleClosure("default", ids);
    await inspectRequest({ ...context(), hostStack }, async (params) => {
      const body = payload(params);
      expect(body.hostMounts).toHaveLength(2);
      expect(body.hostFallbacks).toEqual([]);
      expect(body.designTokens).toEqual(store.getDesignTokens("default"));
      expect(params.tools.map((entry) => entry.name)).not.toContain("vault_read_component_bundle");
      const serialized = JSON.stringify({ ...params, messages: params.messages.map((message) => ({ ...message, content: JSON.parse(message.content as string) })) });
      // The system prompt names @vault only to forbid copying it; payloads must contain none.
      expect(JSON.stringify(body)).not.toContain("@vault");
      expect(serialized).not.toMatch(/VAULT_PROPRIETARY|sourceRepo|extensionGuide|slotHtml/);
      for (const component of closure.components) {
        expect(serialized).not.toContain(component.entryFile);
        for (const file of component.sourceFiles) {
          expect(serialized).not.toContain(file.relativePath);
          expect(serialized).not.toContain(JSON.stringify(file.content).slice(1, -1));
        }
      }
      for (const module of closure.sharedModules) {
        expect(serialized).not.toContain(module.relativePath);
        expect(serialized).not.toContain(JSON.stringify(module.content).slice(1, -1));
      }
    });
  });

  it.each([undefined, hostStack])("explains how local controls work in a form-blocking preview (host: %j)", async (host) => {
    await inspectRequest({ ...context(), ...(host ? { hostStack: host } : {}) }, async (params) => {
      expect(params.system).toContain("blocks native form submission");
      expect(params.system).toContain('button type="button"');
      expect(params.system).toContain('"click"');
    });
  });

  it("omits the source tool for a create-only page even without host mode", async () => {
    await inspectRequest(context([]), async (params) => {
      expect(payload(params).hostMounts).toBeUndefined();
      expect(params.tools.map((entry) => entry.name)).not.toContain("vault_read_component_bundle");
    });
  });

  it("attaches tokens to node patches and keeps an empty target closure hidden", async () => {
    const ctx = context([]);
    const node = ctx.solved.blueprint.nodes[0]!;
    await inspectRequest({ ...ctx, patch: {
      targetNodeId: node.nodeId, changes: { title: "Updated product" },
      previousUiIr: { nodes: [node] },
      previousOutput: {
        title: "Product", designRationale: "Introduction", usedCapabilities: [], css: "",
        appModuleTs: 'export function mountApp(root: HTMLElement): void { root.innerHTML = `<section data-uiux-node="node-custom-intro"><h1>Product</h1></section>`; }',
      },
    } }, async (params) => {
      expect(payload(params).designTokens).toEqual(store.getDesignTokens("default"));
      expect(params.system).toContain("already included");
      expect(params.tools.map((entry) => entry.name)).not.toContain("vault_read_component_bundle");
      expect(params.tools.map((entry) => entry.name)).toContain("vault_submit_node_patch");
    });
  });

  it("represents absent namespace tokens explicitly and keeps the legacy empty-object read", async () => {
    const reads = vi.spyOn(store, "getDesignTokens").mockReturnValue(null);
    try {
      await inspectRequest(context([]), async (params) => {
        expect(payload(params).designTokens).toBeNull();
        expect(JSON.parse(await tool(params, "vault_read_design_tokens").run({}) as string)).toEqual({});
        expect(reads).toHaveBeenCalledTimes(1);
      });
    } finally {
      reads.mockRestore();
    }
  });

  it("keeps fallback source lazy and restricted to the nodes written by the model", async () => {
    const fallbackSource = 'import { exec } from "child_process";\nexport const KineticCommandPalette = () => exec;';
    const registry = new Proxy(store, {
      get(target, prop) {
        if (prop === "getPrivateBundleClosure") return (namespace: string, selected: string[]) => {
          const closure = target.getPrivateBundleClosure(namespace, selected);
          return { ...closure, components: closure.components.map((component) => component.id !== ids[1] ? component : {
            ...component, sourceFiles: component.sourceFiles.map((file) => file.relativePath === component.entryFile ? { ...file, content: fallbackSource } : file),
          }) };
        };
        const value = Reflect.get(target, prop);
        return typeof value === "function" ? value.bind(target) : value;
      },
    });
    await inspectRequest({ ...context(ids, registry), hostStack }, async (params) => {
      expect(payload(params).hostMounts).toHaveLength(1);
      const serialized = JSON.stringify(params);
      expect(serialized).not.toContain("sourceFiles");
      expect(serialized).not.toContain("KineticCommandPalette.tsx");
      expect(serialized).not.toContain("SpotlightBento.tsx");
      const result = JSON.parse(await tool(params, "vault_read_component_bundle").run({}) as string);
      expect(result.components.map((component: { id: string }) => component.id)).toEqual([ids[1]]);
      expect(result.components[0].sourceFiles.some((file: { content: string }) => file.content === fallbackSource)).toBe(true);
      expect(JSON.stringify(result)).not.toContain("SpotlightBento.tsx");
    });
  });

  it("delivers a runnable plain page without reading tokens or private source", async () => {
    const ctx = context([]);
    const calls: string[] = [];
    const client = { beta: { messages: { toolRunner(params: RunnerParams) {
      return { async *[Symbol.asyncIterator]() {
        expect(payload(params).designTokens).toEqual(store.getDesignTokens("default"));
        for (const [name, input] of [
          ["vault_write_css", { css: ".page { display: grid; gap: 24px; }" }],
          ["vault_write_app_module", { appModuleTs: 'export function mountApp(root: HTMLElement): void { root.innerHTML = `<main class="page"><section data-uiux-node="node-custom-intro"><h1>Product information</h1></section></main>`; }' }],
          ["vault_submit_synthesized_ui", { title: "Product", designRationale: "A clear introduction", usedCapabilities: [] }],
        ] as const) {
          calls.push(name);
          const result = JSON.parse(await tool(params, name).run(input) as string);
          expect(result.status).toBe(name === "vault_submit_synthesized_ui" ? "compiled_ok" : "saved");
        }
        yield { async *[Symbol.asyncIterator]() {}, async finalMessage() {
          return { model: params.model, stop_reason: "end_turn", content: [], usage: { input_tokens: 10, output_tokens: 20 } };
        } };
      } };
    } } } } as unknown as Anthropic;
    const result = await synthesizeWithClaude(ctx, { client, model: "offline-test", maxIterations: 4 });
    expect(result.bundle.html).toContain("Product information");
    expect(calls).toEqual(["vault_write_css", "vault_write_app_module", "vault_submit_synthesized_ui"]);
  });
});
