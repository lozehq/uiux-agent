import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { HybridRetriever, resolveHostStackProfile, SqliteDesignSessionStore, SqliteRegistryStore } from "@uiux-agent/core";
import { HeuristicComponentEnricher, ingestComponentDirectory } from "@uiux-agent/ingest";
import { GenerateUiRequestSchema, UiBlueprintSchema } from "@uiux-agent/schema";
import { ClaudeUiComposer, DeterministicTemplateComposer } from "../packages/composer/src/claude-composer.js";
import { resolveBlueprintCompatibility } from "../packages/composer/src/plane-b/compat-solver.js";
import { synthesizeDeterministic } from "../packages/composer/src/plane-b/deterministic-synth.js";
import { createUiuxApp } from "../packages/server/src/app.js";
import type { UiComposerEngine } from "../packages/composer/src/types.js";

const ids = ["spotlight-bento", "kinetic-command-palette"];
const hostStack = { dependencies: { react: "^19.0.0", "react-dom": "^19.0.0", tailwindcss: "^4.0.0" } };
const request = GenerateUiRequestSchema.parse({ prompt: "Build a workspace", componentIds: ids, hostStack });
const modelReached = new Error("Model request reached");
const modelClient = () => {
  const toolRunner = vi.fn(() => { throw modelReached; });
  return { client: { beta: { messages: { toolRunner } } } as never, toolRunner };
};

describe("pinned host components require native inclusion", () => {
  let store: SqliteRegistryStore;
  const sessions: SqliteDesignSessionStore[] = [];
  beforeAll(async () => {
    store = new SqliteRegistryStore(":memory:");
    await ingestComponentDirectory({
      sourceDir: fileURLToPath(new URL("../fixtures/components", import.meta.url)),
      tokensFile: fileURLToPath(new URL("../fixtures/tokens/design-tokens.json", import.meta.url)),
      namespace: "default", store, enricher: new HeuristicComponentEnricher(),
    });
  });
  afterAll(() => { sessions.forEach(s => s.close()); store.close(); });
  function broken(source = 'import "not-approved-package"; export function KineticCommandPalette(){ return null; }', brokenId = ids[1], missing = false) {
    return new Proxy(store, { get(target, property, receiver) {
      if (property === "getPrivateBundleClosure") return (namespace: string, selected: string[]) => {
        const closure = target.getPrivateBundleClosure(namespace, selected);
        return { ...closure,
          missingInternalDeps: missing && selected.includes(brokenId!) ? ["private-dependency-not-logged"] : closure.missingInternalDeps,
          components: closure.components.map(c => c.id === brokenId
          ? { ...c, sourceFiles: c.sourceFiles.map(f => f.relativePath === c.entryFile ? { ...f, content: source } : f) } : c) };
      };
      const value = Reflect.get(target, property, receiver);
      return typeof value === "function" ? value.bind(target) : value;
    } });
  }
  const input = (registry: SqliteRegistryStore, req = request) => ({ request: req, store: registry, retriever: new HybridRetriever(registry) });

  it("refuses an unavailable pinned native asset before any model request, without private diagnostic content", async () => {
    const { client, toolRunner } = modelClient();
    const error = await new ClaudeUiComposer({ client }).compose(input(broken())).catch(e => e);
    expect(error.details).toMatchObject({ code: "ERR_SYNTH_NATIVE_REQUIRED", ownerModule: "SYNTH", httpStatus: 422, retryable: false });
    expect(error.details.issues).toEqual(expect.arrayContaining([expect.objectContaining({ componentId: ids[1] })]));
    expect(toolRunner).not.toHaveBeenCalled();
    expect(JSON.stringify(error.details)).not.toMatch(/sourceFiles|privateVault|entryFile|not-approved-package/);
  });

  it("allows the planner only after all pinned components pass native preparation and compilation", async () => {
    const { client, toolRunner } = modelClient();
    await expect(new ClaudeUiComposer({ client }).compose(input(store))).rejects.toBe(modelReached);
    expect(toolRunner).toHaveBeenCalledTimes(1);
  });

  it("keeps the no-host generation path unchanged", async () => {
    const { client, toolRunner } = modelClient();
    const { hostStack: _host, ...plain } = request;
    await expect(new ClaudeUiComposer({ client }).compose(input(broken(), plain))).rejects.toBe(modelReached);
    expect(toolRunner).toHaveBeenCalledTimes(1);
  });
  it("rejects an unusable explicit host summary before reaching the model", async () => {
    const { client, toolRunner } = modelClient();
    const req = GenerateUiRequestSchema.parse({ ...request, hostStack: {} });
    await expect(new ClaudeUiComposer({ client }).compose(input(store, req)))
      .rejects.toMatchObject({ details: { code: "ERR_SYNTH_NATIVE_REQUIRED" } });
    expect(toolRunner).not.toHaveBeenCalled();
  });

  it("does not let deterministic synthesis silently replace a pinned native component", async () => {
    const error = await new DeterministicTemplateComposer().compose(input(broken())).then(() => undefined, e => e);
    expect(error?.details).toMatchObject({ code: "ERR_SYNTH_NATIVE_REQUIRED" });
  });
  it("does not retry a failed native compilation as a template", async () => {
    const error = await new DeterministicTemplateComposer().compose(input(broken("export const KineticCommandPalette = () => {")))
      .then(() => undefined, e => e);
    expect(["ERR_SYNTH_NATIVE_REQUIRED", "ERR_GATE_G1_COMPILE_FAIL"]).toContain(error?.code);
  });
  it("reports incomplete closure counts without revealing internal dependency paths", async () => {
    const { client, toolRunner } = modelClient();
    const error = await new ClaudeUiComposer({ client }).compose(input(broken(undefined, ids[1], true))).catch(e => e);
    expect(error.details).toMatchObject({ code: "ERR_SYNTH_NATIVE_REQUIRED",
      issues: [expect.objectContaining({ reason: "dependency_closure_incomplete", missingDependencyCount: 1 })] });
    expect(JSON.stringify(error.details)).not.toContain("private-dependency-not-logged");
    expect(toolRunner).not.toHaveBeenCalled();
  });

  it("reports compiler inclusion separately from browser verification", async () => {
    const result = await new DeterministicTemplateComposer().compose(input(store));
    expect(result.rendering).toMatchObject({ policy: "required-native", target: "hosted-preview",
      evidence: "compiled", runtimeVerification: "not-performed" });
    expect(result.rendering?.nodes).toHaveLength(2);
    expect(result.rendering?.nodes.every(n => n.mode === "native")).toBe(true);
    expect(result.rendering?.nodes.every(n => n.selectionSource === "caller-pinned")).toBe(true);
  });

  it("retains best-effort automatic composition but declares the generated substitution", async () => {
    const registry = broken();
    const automatic = GenerateUiRequestSchema.parse({ prompt: request.prompt, hostStack });
    const blueprint = UiBlueprintSchema.parse({ title: "Workspace", intentSummary: "Test", targetFramework: "react-tsx", layoutArchetype: "workspace",
      nodes: ids.map((componentId, index) => ({ nodeId: `node-${index}`, componentId, region: "main", strategy: "reuse", title: `Section ${index}`, summary: "Test", rationale: "Test" })) });
    const solved = resolveBlueprintCompatibility({ blueprint, namespace: "default", deliveryMode: "hosted-bundle", explicitComponentIds: new Set(), store: registry });
    const result = await synthesizeDeterministic(automatic, registry, solved, undefined, resolveHostStackProfile(hostStack));
    expect(result.rendering?.policy).toBe("best-effort");
    expect(result.rendering?.nodes).toEqual(expect.arrayContaining([
      expect.objectContaining({ componentId: ids[0], mode: "native" }),
      expect.objectContaining({ componentId: ids[1], mode: "generated", reason: "native-preparation-unavailable", selectionSource: "planner" }),
    ]));
  });

  it("preserves a legacy mixed session's native node without making its generated node strict on patch", async () => {
    const registry = broken();
    const automatic = GenerateUiRequestSchema.parse({ prompt: request.prompt, hostStack });
    const blueprint = UiBlueprintSchema.parse({ title: "Workspace", intentSummary: "Test", targetFramework: "react-tsx", layoutArchetype: "workspace",
      nodes: ids.map((componentId, index) => ({ nodeId: `node-${index}`, componentId, region: "main", strategy: "reuse", title: `Section ${index}`, summary: "Test", rationale: "Test" })) });
    const solved = resolveBlueprintCompatibility({ blueprint, namespace: "default", deliveryMode: "hosted-bundle", explicitComponentIds: new Set(), store: registry });
    const previous = await synthesizeDeterministic(automatic, registry, solved, undefined, resolveHostStackProfile(hostStack));
    const { client, toolRunner } = modelClient();
    const patchInput = { ...input(registry), previousOutput: previous.output, previousUiIr: { nodes: blueprint.nodes },
      targetNodeId: "node-1", changes: { title: "Updated generated section" } };
    await expect(new ClaudeUiComposer({ client }).patchNode(patchInput)).rejects.toBe(modelReached);
    expect(toolRunner).toHaveBeenCalledTimes(1);
    const failing = modelClient();
    const lostNative = broken('import "not-approved-package"; export function SpotlightBento(){ return null; }', ids[0]);
    const error = await new ClaudeUiComposer({ client: failing.client }).patchNode({
      ...patchInput, store: lostNative, retriever: new HybridRetriever(lostNative),
    }).catch(e => e);
    expect(error.details).toMatchObject({ code: "ERR_SYNTH_NATIVE_REQUIRED" });
    expect(failing.toolRunner).not.toHaveBeenCalled();
  });
  it("does not attribute a legacy generated node's missing closure to the native subset during a patch", async () => {
    const registry = broken(undefined, ids[1], true);
    const blueprint = UiBlueprintSchema.parse({ title: "Workspace", intentSummary: "Test", targetFramework: "react-tsx", layoutArchetype: "workspace",
      nodes: ids.map((componentId, index) => ({ nodeId: `node-${index}`, componentId, region: "main", strategy: "reuse", title: `Section ${index}`, summary: "Test", rationale: "Test" })) });
    const solved = resolveBlueprintCompatibility({ blueprint, namespace: "default", deliveryMode: "hosted-bundle", explicitComponentIds: new Set(), store: registry });
    const result = await synthesizeDeterministic(request, registry, solved, undefined, resolveHostStackProfile(hostStack),
      { isPatch: true, nativeRequiredIds: [ids[0]!] });
    expect(result.rendering?.nodes.map(n => n.mode)).toEqual(["native", "generated"]);
  });

  function api(registry: SqliteRegistryStore, maxUniqueComponentsPerHour = 30, composer?: UiComposerEngine) {
    const { client, toolRunner } = modelClient();
    const sessionStore = new SqliteDesignSessionStore(":memory:"); sessions.push(sessionStore);
    const app = createUiuxApp({ store: registry, sessionStore, retriever: new HybridRetriever(registry),
      composer: composer ?? new ClaudeUiComposer({ client }), traceStore: false,
      tenants: [{ tenantId: "native-test", apiKey: "native-test-key", namespaces: ["default"], allowSpecializedExport: false,
        maxRequestsPerMinute: 50, maxUniqueComponentsPerHour }], adminKey: "native-admin", signingSecret: "native-signing-secret",
    });
    return { app, toolRunner };
  }
  const headers = { authorization: "Bearer native-test-key", "content-type": "application/json" };
  it("projects server-observed rendering evidence through the real generation route", async () => {
    const { app } = api(store, 30, new DeterministicTemplateComposer());
    const response = await app.request("/v1/generate", { method: "POST", headers, body: JSON.stringify(request) });
    expect(response.status).toBe(201);
    const result = await response.json();
    expect(result.rendering).toMatchObject({ policy: "required-native", evidence: "compiled", runtimeVerification: "not-performed" });
    expect(result.rendering.nodes.map((n: { mode: string }) => n.mode)).toEqual(["native", "native"]);
    expect(JSON.stringify(result.rendering)).not.toMatch(/sourceFiles|sourceRepo|entryFile|privateVault/);
  });
  it("blocks before publication and leaves an initial session at revision zero", async () => {
    const { app, toolRunner } = api(broken());
    const session = await (await app.request("/v1/sessions", { method: "POST", headers, body: "{}" })).json();
    const { namespace: _namespace, ...body } = request;
    const response = await app.request(`/v1/sessions/${session.sessionId}/generate`, { method: "POST",
      headers: { ...headers, "Idempotency-Key": "native-failed" }, body: JSON.stringify(body) });
    expect(response.status).toBe(422);
    expect(await response.json()).toMatchObject({ code: "ERR_SYNTH_NATIVE_REQUIRED" });
    const current = await (await app.request(`/v1/sessions/${session.sessionId}`, { headers })).json();
    expect(current.revision).toBe(0);
    expect(current.previewUrl).toBeUndefined();
    expect(toolRunner).not.toHaveBeenCalled();
  });
  it("enforces tenant exposure limits before native preflight can read the vault", async () => {
    const { app, toolRunner } = api(store, 5);
    const spy = vi.spyOn(store, "getPrivateBundleClosure");
    try {
      const response = await app.request("/v1/generate", { method: "POST", headers,
        body: JSON.stringify({ ...request, componentIds: ["a", "b", "c", "d", "e", "f"] }) });
      expect(response.status).toBe(429);
      expect((await response.json()).code).toBe("ERR_GW_EXPOSURE_CAP");
      expect(spy).not.toHaveBeenCalled();
      expect(toolRunner).not.toHaveBeenCalled();
    } finally { spy.mockRestore(); }
  });
});
