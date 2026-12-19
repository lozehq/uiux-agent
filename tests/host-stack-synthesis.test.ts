import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  DeterministicTemplateComposer,
  GenerationTraceStore,
  PreviewArtifactStore,
  checkBundleForVaultLeak,
  displayTitle,
  isAllowedHostPackage,
  prepareHostStack,
  resolveVaultImport,
  synthesizeReactProps,
} from "@uiux-agent/composer";
import {
  HybridRetriever,
  SqliteDesignSessionStore,
  SqliteRegistryStore,
  resolveHostStackProfile,
} from "@uiux-agent/core";
import { HeuristicComponentEnricher, ingestComponentDirectory } from "@uiux-agent/ingest";
import { SessionGenerationResponseSchema, type DesignSession, type PublicComponentContract } from "@uiux-agent/schema";
import { createUiuxApp } from "@uiux-agent/server";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const here = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(here, "..");
const TENANT_KEY = "sk_host_stack_tenant_key";
const REACT_HOST = { dependencies: { react: "^19.0.0", "react-dom": "^19.0.0", tailwindcss: "^4.0.0", typescript: "^5.0.0" } };
const VUE_HOST = { dependencies: { vue: "^3.5.0", tailwindcss: "^4.0.0" } };
const PRIVATE_PATHS = ["spotlight-bento/SpotlightBento.tsx", "kinetic-command-palette/KineticCommandPalette.tsx", "lib/cn.ts", "elastic-kanban-board/ElasticKanbanBoard.vue"];

describe("host stack profile", () => {
  it("infers the framework, style system and allowed packages from dependencies", () => {
    const react = resolveHostStackProfile(REACT_HOST)!;
    expect(react).toMatchObject({ framework: "react-tsx", styleSystem: "tailwind", typescript: true, source: "dependencies" });
    expect(react.allowedExternalPackages).toEqual(expect.arrayContaining(["react", "react-dom", "tailwindcss"]));
    expect(resolveHostStackProfile({ dependencies: { nuxt: "^3.0.0", vue: "^3.0.0" } })).toMatchObject({ framework: "vue-sfc", metaFramework: "nuxt" });
    expect(resolveHostStackProfile({ dependencies: { lodash: "^4.0.0" } })?.framework).toBe("html-css-js");
    expect(resolveHostStackProfile(undefined)).toBeUndefined();
    expect(resolveHostStackProfile({})).toBeUndefined();
  });

  it("lets an explicit framework win and records the disagreement", () => {
    const profile = resolveHostStackProfile({ framework: "vue-sfc", dependencies: { react: "^19.0.0" } })!;
    expect(profile.framework).toBe("vue-sfc");
    expect(profile.source).toBe("explicit");
    expect(profile.warnings.length).toBeGreaterThan(0);
  });
});

describe("host bundle sandbox helpers", () => {
  it("allows only runtime packages and keeps vault imports inside the closure", () => {
    expect(isAllowedHostPackage("react-dom/client")).toBe(true);
    expect(isAllowedHostPackage("framer-motion")).toBe(true);
    expect(isAllowedHostPackage("fs")).toBe(false);
    expect(isAllowedHostPackage("left-pad")).toBe(false);
    const modules = new Map([["uiux-vault:/lib/cn.ts", ""], ["uiux-vault:/a/A.tsx", ""]]);
    expect(resolveVaultImport("uiux-vault:/a/A.tsx", "../lib/cn", modules)).toBe("uiux-vault:/lib/cn.ts");
    expect(resolveVaultImport("uiux-vault:/a/A.tsx", "@/lib/cn", modules)).toBe("uiux-vault:/lib/cn.ts");
    expect(resolveVaultImport("uiux-vault:/a/A.tsx", "../../etc/passwd", modules)).toBeUndefined();
  });

  it("flags vault markers and private paths in a compiled bundle", () => {
    const closure = { components: [{ id: "x", entryFile: "widget/Widget.tsx", sourceFiles: [{ relativePath: "widget/Widget.tsx" }] }], sharedModules: [] } as never;
    expect(checkBundleForVaultLeak("<script>ok()</script>", closure).passed).toBe(true);
    expect(checkBundleForVaultLeak("<script>/* @vault */</script>", closure).passed).toBe(false);
    expect(checkBundleForVaultLeak("<script>load('widget/Widget.tsx')</script>", closure).findings[0]).toContain("private source path");
  });

  it("derives sample props from the component's own props type", () => {
    const source = `export interface Tier { id: string; name: string; monthlyPrice: number; highlighted?: boolean; features: string[] }
export interface PricingProps { tiers: Tier[]; open: boolean; onOpenChange: (open: boolean) => void; onSelectPlan: (id: string) => void; icon?: React.ReactNode }
export function Pricing(props: PricingProps) { return null; }`;
    const spec = synthesizeReactProps(source, "Pricing", { title: "定价", summary: "s", cjk: false });
    const tiers = spec.props.tiers as Array<Record<string, unknown>>;
    expect(tiers).toHaveLength(3);
    expect(tiers.map((tier) => tier.name)).toEqual(["Starter", "Pro", "Enterprise"]);
    expect(tiers[0]!.features).toEqual(["Unlimited projects", "Priority support"]);
    expect(tiers[1]!.features).toEqual(["Unlimited projects", "Priority support", "Advanced analytics"]);
    expect(tiers[2]!.features).toEqual(["Unlimited projects", "Priority support", "Advanced analytics", "Single sign-on"]);
    const zh = synthesizeReactProps(source, "Pricing", { title: "定价", summary: "s", cjk: true });
    expect((zh.props.tiers as Array<Record<string, unknown>>).map((tier) => tier.name)).toEqual(["入门版", "专业版", "企业版"]);
    expect(tiers[1]!.highlighted).toBe(true);
    expect(spec.controlled).toEqual([{ prop: "open", event: "onOpenChange", initial: false }]);
    expect(spec.callbacks).toEqual(["onSelectPlan"]);
    expect(displayTitle("极光首屏 / Aurora Hero", "zh-CN")).toBe("极光首屏");
    expect(displayTitle("极光首屏 / Aurora Hero", "en-US")).toBe("Aurora Hero");
  });
});

describe("host-stack synthesis over the demo fixtures", () => {
  let store: SqliteRegistryStore;
  let sessions: SqliteDesignSessionStore;
  let traceDir: string;
  let traces: GenerationTraceStore;
  let app: ReturnType<typeof createUiuxApp>;

  beforeAll(async () => {
    store = new SqliteRegistryStore(":memory:");
    await ingestComponentDirectory({
      sourceDir: path.join(rootDir, "fixtures", "components"),
      tokensFile: path.join(rootDir, "fixtures", "tokens", "design-tokens.json"),
      namespace: "default",
      store,
      enricher: new HeuristicComponentEnricher(),
    });
    sessions = new SqliteDesignSessionStore(":memory:");
    traceDir = mkdtempSync(path.join(tmpdir(), "uiux-host-trace-"));
    traces = new GenerationTraceStore({ directory: traceDir });
    app = createUiuxApp({
      store,
      retriever: new HybridRetriever(store),
      composer: new DeterministicTemplateComposer(),
      sessionStore: sessions,
      artifactStore: new PreviewArtifactStore(),
      tenants: [{ tenantId: "host", apiKey: TENANT_KEY, namespaces: ["default"], allowSpecializedExport: false, maxRequestsPerMinute: 200, maxUniqueComponentsPerHour: 100 }],
      adminKey: "sk_host_stack_admin_key",
      signingSecret: "host-stack-signing-secret-0123456789",
      publicBaseUrl: "http://uiux.host",
      traceStore: traces,
    });
  });

  afterAll(() => {
    store.close();
    rmSync(traceDir, { recursive: true, force: true });
  });

  const headers = { authorization: `Bearer ${TENANT_KEY}`, "content-type": "application/json" };

  async function generate(body: Record<string, unknown>) {
    const res = await app.request("/v1/generate", { method: "POST", headers, body: JSON.stringify({ deliveryMode: "hosted-bundle", ...body }) });
    const text = await res.text();
    const json = JSON.parse(text) as { artifactId: string; previewUrl: string };
    const html = await (await app.request(json.previewUrl.replace("http://uiux.host", ""))).text();
    return { status: res.status, text, json, html, trace: traces.getByArtifact(json.artifactId)! };
  }

  it("mounts the picked React components natively and keeps vault metadata out", async () => {
    const { status, text, html, trace } = await generate({ prompt: "AI 产品落地页，带聚光灯便当网格和快捷键命令面板", hostStack: REACT_HOST });
    expect(status).toBe(201);
    expect(html).toMatch(/data-uiux-mount=\\?"react"?/);
    expect(html.match(/<script>/g)?.length).toBeGreaterThanOrEqual(2);
    for (const leaked of [/VAULT_PROPRIETARY/, /@vault/i, /sourceRepo/, /extensionGuide/]) {
      expect(html).not.toMatch(leaked);
      expect(text).not.toMatch(leaked);
      expect(JSON.stringify(trace)).not.toMatch(leaked);
    }
    for (const privatePath of PRIVATE_PATHS) {
      expect(html).not.toContain(privatePath);
      expect(JSON.stringify(trace)).not.toContain(privatePath);
    }
    expect(trace.plan?.targetFramework).toBe("react-tsx");
    expect(trace.design.find((d) => d.aspect === "host stack")?.source).toBe("host-stack");
    const rendering = trace.design.find((d) => d.aspect === "rendering")!;
    expect(rendering.source).toBe("host-stack");
    expect(rendering.value).toContain("react");
    expect(trace.steps.some((s) => s.name === "bundle_gate" && s.status === "ok")).toBe(true);
    expect(trace.qualityNotes.some((n) => n.includes("generic card"))).toBe(false);
  });

  it("puts the mount attributes on the slot element, not on the node section", async () => {
    const { html } = await generate({ prompt: "AI 产品落地页，带聚光灯便当网格和快捷键命令面板", hostStack: REACT_HOST });
    const nodeTags = html.match(/<section[^>]*data-uiux-node[^>]*>/g) ?? [];
    expect(nodeTags.length).toBeGreaterThan(0);
    for (const tag of nodeTags) expect(tag).not.toContain("data-uiux-mount");
    // The fixture tokens are dark, so the document root carries the dark theme for libraries that read it there.
    expect(html).toMatch(/<html lang="[^"]+" class="dark" data-theme="dark">/);
    expect(html).toMatch(/class=\\?"uiux-host-root(?: dark)?\\?"(?: data-theme=\\?"dark\\?")? data-uiux-mount=\\?"react\\?" data-component-id=/);
  });

  it("mounts a Vue SFC and a plain HTML component for a Vue host", async () => {
    const { html, trace } = await generate({ prompt: "团队任务看板，带拖拽看板列和极光首屏", hostStack: VUE_HOST });
    expect(trace.plan?.targetFramework).toBe("vue-sfc");
    expect(html).toMatch(/data-uiux-mount=\\?"vue/);
    expect(html).toMatch(/data-uiux-mount=\\?"html/);
    expect(html).toContain("auroraDrift");
    expect(html).not.toMatch(/VAULT_PROPRIETARY|@vault/);
  });

  it("keeps the template path unchanged when no host stack is given", async () => {
    const { html, trace } = await generate({ prompt: "AI 产品落地页，带聚光灯便当网格和快捷键命令面板" });
    expect(html).not.toContain("data-uiux-mount");
    expect(trace.design.find((d) => d.aspect === "rendering")?.value).toBe("deterministic template");
    expect(trace.steps.some((s) => s.name === "bundle_gate")).toBe(false);
  });

  it("still patches one node of a host-stack session without touching the others", async () => {
    const created = (await (await app.request("/v1/sessions", { method: "POST", headers, body: JSON.stringify({ namespace: "default" }) })).json()) as DesignSession;
    const genRes = await app.request(`/v1/sessions/${created.sessionId}/generate`, {
      method: "POST",
      headers: { ...headers, "idempotency-key": "host-gen-1" },
      body: JSON.stringify({ prompt: "AI 产品落地页，带聚光灯便当网格和快捷键命令面板", hostStack: REACT_HOST }),
    });
    expect(genRes.status).toBe(201);
    const rev1 = SessionGenerationResponseSchema.parse(await genRes.json());
    const target = rev1.uiIr.nodes[0]!;
    const patchRes = await app.request(`/v1/sessions/${created.sessionId}/patch`, {
      method: "POST",
      headers: { ...headers, "idempotency-key": "host-patch-1" },
      body: JSON.stringify({ nodeId: target.nodeId, baseRevision: 1, changes: { title: "Host Patched Title" } }),
    });
    expect(patchRes.status).toBe(201);
    const rev2 = SessionGenerationResponseSchema.parse(await patchRes.json());
    const html = await (await app.request(rev2.generation.previewUrl.replace("http://uiux.host", ""))).text();
    expect(html).toContain("Host Patched Title");
    expect(html).toContain("data-uiux-mount");
    expect(html).toContain('<div id="uiux-preview-provenance"></div>');
  });

  it("uses explicit node copy for mounted props while retaining section defaults otherwise", () => {
    const contract = store.getPublicContract("default", "spotlight-bento") as PublicComponentContract;
    const base = store.getPrivateBundleClosure("default", [contract.id]);
    const vault = base.components[0]!;
    const closure = { ...base, components: [{ ...vault, examples: [], sourceFiles: [{ ...vault.sourceFiles.find(file => file.relativePath === vault.entryFile)!,
      content: 'export function SpotlightBento(props: { title: string; summary: string }) { return <section><h2>{props.title}</h2><p>{props.summary}</p></section>; }',
    }] }] };
    const input = { nodes: [{ nodeId: "copy-node", componentId: contract.id, region: "grid" as const, strategy: "reuse" as const,
      title: "Requested headline", summary: "Requested body", rationale: "Explicit copy" }],
      contracts: new Map([[contract.id, contract]]), closure, pageTitle: "Page", pageSummary: "Page description", lang: "en",
    };
    expect(prepareHostStack(input).mounts.get("copy-node")?.spec.props.title).not.toBe("Requested headline");
    const overridden = { ...input, nodeOverrides: { [contract.id]: { title: "Requested headline", summary: "Requested body" } } };
    expect(prepareHostStack(overridden).mounts.get("copy-node")?.spec.props).toMatchObject({ title: "Requested headline", summary: "Requested body" });
    const patched = { ...input, nodeOverrides: { [contract.id]: { title: "Patched headline", summary: "Patched body" } } };
    expect(prepareHostStack(patched).mounts.get("copy-node")?.spec.props).toMatchObject({ title: "Patched headline", summary: "Patched body" });
    const demoClosure = { ...closure, components: closure.components.map(component => ({ ...component,
      examples: [{ title: "Demo", code: '<SpotlightBento title="Demo title" summary="Demo body" />' }],
    })) };
    expect(prepareHostStack({ ...input, closure: demoClosure }).mounts.get("copy-node")?.spec.props).toMatchObject({ title: "Demo title", summary: "Demo body" });
    expect(prepareHostStack({ ...overridden, closure: demoClosure }).mounts.get("copy-node")?.spec.props).toMatchObject({ title: "Requested headline", summary: "Requested body" });
  });

  it("falls back to the template card for a component whose source cannot be shipped", () => {
    const contract = store.getPublicContract("default", "spotlight-bento") as PublicComponentContract;
    const base = store.getPrivateBundleClosure("default", ["spotlight-bento"]);
    const vault = base.components[0]!;
    const node = { nodeId: "n1", componentId: "spotlight-bento", region: "grid", strategy: "reuse", title: "Bento", summary: "s" } as never;
    const withSource = (content: string) => ({
      ...base,
      components: [{ ...vault, sourceFiles: vault.sourceFiles.map((file) => ({ ...file, content })) }],
    });
    const prepare = (content: string) => prepareHostStack({
      nodes: [node],
      contracts: new Map([[contract.id, contract]]),
      closure: withSource(content),
      pageTitle: "Page",
      pageSummary: "Summary",
      lang: "en-US",
    });

    const markerInString = prepare('export const SpotlightBento = () => "VAULT_PROPRIETARY_KERNEL_SENTINEL_X";');
    expect(markerInString.bundle).toBeNull();
    expect(markerInString.fallbacks[0]?.reason).toContain("vault marker");

    const unknownPackage = prepare('import danger from "child_process";\nexport const SpotlightBento = () => null;');
    expect(unknownPackage.bundle).toBeNull();
    expect(unknownPackage.fallbacks[0]?.reason).toContain("child_process");

    const commentOnly = prepare('// @vault VAULT_PROPRIETARY_KERNEL_SENTINEL_X\nexport const SpotlightBento = () => null;');
    expect(commentOnly.fallbacks).toEqual([]);
    expect(commentOnly.mounts.get("n1")?.kind).toBe("react");
  });

  it("fills content from the demo example when there is one, and never from contract text", () => {
    const contract = store.getPublicContract("default", "spotlight-bento") as PublicComponentContract;
    const base = store.getPrivateBundleClosure("default", ["spotlight-bento"]);
    const node = { nodeId: "n1", componentId: "spotlight-bento", region: "grid", strategy: "reuse", title: "聚光便当 / Bento", summary: "s" } as never;
    const prepare = (examples: Array<{ title: string; code: string }>, lang: string) => prepareHostStack({
      nodes: [node],
      contracts: new Map([[contract.id, contract]]),
      closure: { ...base, components: [{ ...base.components[0]!, examples }] },
      pageTitle: "Page",
      pageSummary: "Summary",
      lang,
    });

    const plain = prepare([], "zh-CN").mounts.get("n1")!;
    expect(plain.content).toBe("placeholder");
    const items = plain.spec.props.items as Array<Record<string, unknown>>;
    const visible = JSON.stringify(items);
    for (const phrase of [...contract.useCases, ...contract.visualTags, ...contract.interactionPrimitives]) {
      expect(visible).not.toContain(phrase);
    }
    expect(items[0]!.title).toBe("快速上手");

    const demo = prepare([{ title: "Basic", code: `<SpotlightBento items={[{ id: "x", title: "Realtime sync", description: "Edits land everywhere." }]} spotlightRadius={240} onSelectItem={() => {}} />` }], "en-US").mounts.get("n1")!;
    expect(demo.content).toBe("demo");
    expect(demo.spec.props.items).toEqual([{ id: "x", title: "Realtime sync", description: "Edits land everywhere." }]);
    expect(demo.spec.props.spotlightRadius).toBe(240);
    expect(demo.spec.props).not.toHaveProperty("onSelectItem");
    expect(demo.spec.callbacks).toContain("onSelectItem");
  });
});
