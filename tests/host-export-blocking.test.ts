import path from "node:path";
import { fileURLToPath } from "node:url";
import { DeterministicTemplateComposer, GenerationTraceStore, PreviewArtifactStore } from "@uiux-agent/composer";
import { HybridRetriever, SqliteDesignSessionStore, SqliteRegistryStore } from "@uiux-agent/core";
import { HeuristicComponentEnricher, ingestComponentDirectory } from "@uiux-agent/ingest";
import { GenerateUiResponseSchema, type GenerateUiResponse } from "@uiux-agent/schema";
import { createUiuxApp } from "@uiux-agent/server";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

/**
 * Spec 15: export mode only mounts what the host may ship (redistributable license, the host's own
 * framework or plain HTML), and a package that fails sanitization delivers nothing at all.
 */

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const KEY = "sk_host_export_blocking_key";
const REACT_HOST = { dependencies: { react: "^19.0.0", "react-dom": "^19.0.0", tailwindcss: "^4.0.0", typescript: "^5.0.0" } };
const VUE_HOST = { dependencies: { vue: "^3.5.0", tailwindcss: "^4.0.0" } };
const REACT_PROMPT = "AI 产品落地页，带聚光灯便当网格和快捷键命令面板";
const REACT_IDS = ["spotlight-bento", "kinetic-command-palette"];

type ClosureComponent = ReturnType<SqliteRegistryStore["getPrivateBundleClosure"]>["components"][number];

/** Store whose private closure for one component is rewritten. */
function rewriteComponent(store: SqliteRegistryStore, componentId: string, rewrite: (component: ClosureComponent) => ClosureComponent): SqliteRegistryStore {
  return new Proxy(store, {
    get(target, prop, receiver) {
      if (prop === "getPrivateBundleClosure") {
        return (namespace: string, ids: string[]) => {
          const closure = target.getPrivateBundleClosure(namespace, ids);
          return { ...closure, components: closure.components.map((component) => (component.id === componentId ? rewrite(component) : component)) };
        };
      }
      const value = Reflect.get(target, prop, receiver);
      return typeof value === "function" ? value.bind(target) : value;
    },
  });
}

describe("host export blocking", () => {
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

  function makeApp(registry: SqliteRegistryStore = store) {
    const traces = new GenerationTraceStore();
    const artifacts = new PreviewArtifactStore();
    const app = createUiuxApp({
      store: registry,
      retriever: new HybridRetriever(registry),
      composer: new DeterministicTemplateComposer(),
      sessionStore: new SqliteDesignSessionStore(":memory:"),
      artifactStore: artifacts,
      tenants: [{ tenantId: "blocking", apiKey: KEY, namespaces: ["default"], allowSpecializedExport: true, allowHostSourceExport: true, maxRequestsPerMinute: 500, maxUniqueComponentsPerHour: 200 }],
      adminKey: "sk_host_export_blocking_admin",
      signingSecret: "host-export-blocking-secret-0123456789",
      publicBaseUrl: "http://uiux.block",
      traceStore: traces,
    });
    return { app, traces, artifacts };
  }

  async function generate(context: ReturnType<typeof makeApp>, body: Record<string, unknown>) {
    const res = await context.app.request("/v1/generate", {
      method: "POST",
      headers: { authorization: `Bearer ${KEY}`, "content-type": "application/json" },
      body: JSON.stringify({ deliveryMode: "specialized-export", prompt: REACT_PROMPT, ...body }),
    });
    const text = await res.text();
    if (res.status !== 201) return { status: res.status, text, body: undefined, html: "", trace: undefined };
    const parsed: GenerateUiResponse = GenerateUiResponseSchema.parse(JSON.parse(text));
    const html = await (await context.app.request(parsed.previewUrl.replace("http://uiux.block", ""))).text();
    return { status: res.status, text, body: parsed, html, trace: context.traces.getByArtifact(parsed.artifactId) };
  }

  it("refuses a pinned native export whose selected license cannot be redistributed", async () => {
    const context = makeApp(rewriteComponent(store, "spotlight-bento", (component) => ({
      ...component,
      provenance: { ...component.provenance, license: "GPL-3.0" },
    })));
    const result = await generate(context, { hostStack: REACT_HOST, componentIds: REACT_IDS });
    expect(result.status, result.text).toBe(422);
    expect(JSON.parse(result.text)).toMatchObject({ code: "ERR_SYNTH_NATIVE_REQUIRED" });
    expect(result.body).toBeUndefined();
    expect(result.html).toBe("");
  });

  it("keeps non-pinned export license filtering and never ships the blocked native source", async () => {
    const context = makeApp(rewriteComponent(store, "spotlight-bento", (component) => ({
      ...component,
      provenance: { ...component.provenance, license: "GPL-3.0" },
    })));
    const result = await generate(context, { hostStack: REACT_HOST });
    expect(result.status, result.text).toBe(201);
    const ids = result.body!.specializedExport!.manifest!.components.map((component) => component.componentId);
    // Automatic selection may include other licensed blocks, but never the blocked asset.
    expect(ids).toContain("kinetic-command-palette");
    expect(ids).not.toContain("spotlight-bento");
    expect(result.html).not.toMatch(/data-uiux-mount=\\?"react\\?" data-component-id=\\?"spotlight-bento/);
    expect(result.html).toMatch(/data-uiux-mount=\\?"react\\?" data-component-id=\\?"kinetic-command-palette/);
    expect(JSON.stringify(result.trace)).toContain("its license does not allow redistributing source");
    expect(result.text).not.toContain("GPL-3.0");
  });

  it("does not mount a component from another framework than the host in export mode", async () => {
    const context = makeApp();
    // No Vue pricing asset exists, so planning keeps the React pricing matrix on its own runtime.
    const prompt = "团队任务看板和 SaaS 动态定价方案矩阵";
    const exported = await generate(context, { prompt, hostStack: VUE_HOST });
    expect(exported.status, exported.text).toBe(201);
    expect(exported.body!.usedCapabilities.map((capability) => capability.id)).toContain("morphing-pricing-matrix");
    expect(exported.body!.specializedExport!.manifest!.components.map((component) => component.componentId)).not.toContain("morphing-pricing-matrix");
    expect(exported.html).not.toMatch(/data-uiux-mount=\\?"react/);
    expect(JSON.stringify(exported.trace)).toContain("it uses another framework than the host");

    // The same request delivered as a hosted bundle still mounts the React component on its own runtime.
    const hosted = await generate(context, { prompt, hostStack: VUE_HOST, deliveryMode: "hosted-bundle" });
    expect(hosted.status).toBe(201);
    expect(hosted.html).toMatch(/data-uiux-mount=\\?"react/);
  });

  it("delivers nothing when the package still names private source after sanitization", async () => {
    const context = makeApp(rewriteComponent(store, "spotlight-bento", (component) => ({
      ...component,
      sourceFiles: component.sourceFiles.map((file) => file.relativePath === component.entryFile
        ? { ...file, content: `${file.content}\nexport const UIUX_ORIGIN = ${JSON.stringify(component.provenance.sourceRepo ?? "curated-magic-bento")};\n` }
        : file),
    })));
    const result = await generate(context, { hostStack: REACT_HOST, componentIds: REACT_IDS });
    expect(result.status).toBe(500);
    expect(result.text).toContain("ERR_EXP_SANITIZE_FAILED");
    expect(result.text).not.toContain("previewUrl");
    expect(result.text).not.toContain("curated-magic-bento");
    expect(context.artifacts.size()).toBe(0);
  });
});
