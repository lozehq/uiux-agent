import { createHash } from "node:crypto";
import { createRequire } from "node:module";
import { runInNewContext } from "node:vm";
import ts from "typescript";
import { buildReactPage } from "../packages/composer/src/export/page-react.js";
import { parseHtmlFragment } from "../packages/composer/src/export/page-tree.js";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  DeterministicTemplateComposer,
  GenerationTraceStore,
  PreviewArtifactStore,
  checkHostExport,
} from "@uiux-agent/composer";
import { HybridRetriever, SqliteDesignSessionStore, SqliteRegistryStore } from "@uiux-agent/core";
import { HeuristicComponentEnricher, ingestComponentDirectory } from "@uiux-agent/ingest";
import {
  GenerateUiResponseSchema,
  SessionGenerationResponseSchema,
  type DesignSession,
  type GenerateUiResponse,
} from "@uiux-agent/schema";
import { createUiuxApp } from "@uiux-agent/server";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const here = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(here, "..");
const EXPORT_KEY = "sk_host_export_tenant_key";
const LEGACY_KEY = "sk_host_export_legacy_key";
const PLAIN_KEY = "sk_host_export_plain_key";
const REACT_HOST = { dependencies: { react: "^19.0.0", "react-dom": "^19.0.0", tailwindcss: "^4.0.0", typescript: "^5.0.0" } };
const VUE_HOST = { dependencies: { vue: "^3.5.0", tailwindcss: "^4.0.0" } };
const HTML_HOST = { framework: "html-css-js" };
const REACT_PROMPT = "AI 产品落地页，带聚光灯便当网格和快捷键命令面板";
const VUE_PROMPT = "团队任务看板，带拖拽看板列和极光首屏";
const HTML_PROMPT = "极光首屏的品牌落地页";
const PRIVATE_PATHS = ["spotlight-bento/SpotlightBento.tsx", "kinetic-command-palette/KineticCommandPalette.tsx", "elastic-kanban-board/ElasticKanbanBoard.vue"];
const LEAKS = [/VAULT_PROPRIETARY/, /@vault/i, /sourceRepo/, /extensionGuide/, /curated-magic-bento/];

type ExportResult = { status: number; body: GenerateUiResponse; text: string; html: string; artifactId: string };

describe("Level-2 host export with mother source", () => {
  let store: SqliteRegistryStore;
  let traceDir: string;
  let traces: GenerationTraceStore;
  let artifacts: PreviewArtifactStore;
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
    traceDir = mkdtempSync(path.join(tmpdir(), "uiux-host-export-"));
    traces = new GenerationTraceStore({ directory: traceDir });
    artifacts = new PreviewArtifactStore();
    const tenant = { namespaces: ["default"], maxRequestsPerMinute: 500, maxUniqueComponentsPerHour: 200 };
    app = createUiuxApp({
      store,
      retriever: new HybridRetriever(store),
      composer: new DeterministicTemplateComposer(),
      sessionStore: new SqliteDesignSessionStore(":memory:"),
      artifactStore: artifacts,
      tenants: [
        { tenantId: "exporter", apiKey: EXPORT_KEY, allowSpecializedExport: true, allowHostSourceExport: true, ...tenant },
        { tenantId: "legacy", apiKey: LEGACY_KEY, allowSpecializedExport: true, ...tenant },
        { tenantId: "plain", apiKey: PLAIN_KEY, allowSpecializedExport: false, ...tenant },
      ],
      adminKey: "sk_host_export_admin_key",
      signingSecret: "host-export-signing-secret-0123456789",
      publicBaseUrl: "http://uiux.host",
      traceStore: traces,
    });
  });

  afterAll(() => {
    store.close();
    rmSync(traceDir, { recursive: true, force: true });
  });

  const headersFor = (key: string) => ({ authorization: `Bearer ${key}`, "content-type": "application/json" });

  async function generate(body: Record<string, unknown>, key = EXPORT_KEY): Promise<ExportResult> {
    const res = await app.request("/v1/generate", {
      method: "POST",
      headers: headersFor(key),
      body: JSON.stringify({ deliveryMode: "specialized-export", ...body }),
    });
    const text = await res.text();
    if (res.status !== 201) return { status: res.status, body: {} as GenerateUiResponse, text, html: "", artifactId: "" };
    const parsed = GenerateUiResponseSchema.parse(JSON.parse(text));
    const html = await (await app.request(parsed.previewUrl.replace("http://uiux.host", ""))).text();
    return { status: res.status, body: parsed, text, html, artifactId: parsed.artifactId };
  }

  function fileMap(result: ExportResult): Map<string, string> {
    return new Map((result.body.specializedExport?.files ?? []).map((file) => [file.path, file.contents]));
  }

  function expectNoLeaks(result: ExportResult): void {
    for (const leak of LEAKS) expect(result.text).not.toMatch(leak);
    const trace = JSON.stringify(traces.getByArtifact(result.artifactId));
    for (const privatePath of PRIVATE_PATHS) {
      // The export layout reuses the file's own name under components/<id>/; anything else is a leak.
      expect(result.text.replaceAll(`components/${privatePath}`, "")).not.toContain(privatePath);
      expect(result.html).not.toContain(privatePath);
      expect(trace).not.toContain(privatePath);
    }
  }

  function expectSignedFiles(result: ExportResult): void {
    const exported = result.body.specializedExport!;
    const manifest = exported.manifest!;
    expect(manifest.watermarkId).toBe(exported.watermarkId);
    const listed = new Map(manifest.files.map((file) => [file.path, file.sha256]));
    for (const file of exported.files!) {
      expect(file.sha256).toBe(createHash("sha256").update(file.contents, "utf8").digest("hex"));
      if (file.path === "uiux-export/uiux-export.json") continue;
      expect(listed.get(file.path)).toBe(file.sha256);
      expect(file.contents).toContain(`Ref: ${exported.watermarkId}`);
      expect(file.contents).not.toContain("uiux-wm-pending");
    }
  }

  it("exports a React page with the mother components' own source, styles and motion", async () => {
    const result = await generate({ prompt: REACT_PROMPT, hostStack: REACT_HOST });
    expect(result.status).toBe(201);
    const exported = result.body.specializedExport!;
    const manifest = exported.manifest!;
    expect(manifest.framework).toBe("react-tsx");
    expect(manifest.entry).toBe("uiux-export/SynthesizedPage.tsx");
    expect(manifest.components.length).toBeGreaterThan(0);
    for (const component of manifest.components) expect(component.license).toBe("MIT");
    const files = fileMap(result);
    const page = files.get(manifest.entry)!;
    expect(page).toContain("export function SynthesizedPage");
    expect(page).toContain('import { wirePage } from "./page-behaviors"');
    expect([...files.keys()].some((p) => p.startsWith("uiux-export/components/"))).toBe(true);
    // A shared helper imported as ../lib/cn sits under shared/, and the component import points there.
    expect([...files.keys()].some((p) => p.startsWith("uiux-export/shared/"))).toBe(true);
    const componentSources = [...files.entries()].filter(([p]) => p.startsWith("uiux-export/components/") && p.endsWith(".tsx"));
    expect(componentSources.some(([, src]) => src.includes("../../shared/"))).toBe(true);
    for (const [, src] of componentSources) expect(src).not.toMatch(/from "(@\/|\.\.\/lib\/)/);
    expect([...files.keys()].some((p) => /demo|example/i.test(p))).toBe(false);
    expect(files.get("uiux-export/THIRD_PARTY_NOTICES.md")).toContain("MIT License");
    // The export root gets the preview's base font, text color and background as tokens.
    expect(files.get("uiux-export/page.css")).toMatch(/\.uiux-export-root \{ font-family:var\(--font-sans/);
    // Spec 17: the page's own CSS is scoped to the export root and kept off the mounts, so it cannot touch the host project.
    expect(files.get("uiux-export/page.css")).toMatch(/:where\(\.uiux-export-root\) \.uiux-container:not\(\.uiux-host-root, \.uiux-host-root \*\)/);
    expect(files.get("uiux-export/page.css")).not.toMatch(/^\.uiux-container \{/m);
    // Spec 17 §11.3: no global custom properties, so --font-sans and friends never reach the host app.
    expect(files.get("uiux-export/page.css")).not.toMatch(/^\s*(:root|html|body)\s*\{/m);
    expect(files.get("uiux-export/page.css")).toContain("--default-mono-font-family:var(--font-mono)");
    expect(page).toContain('className="uiux-export-root"');
    if (manifest.requiresTailwind) expect(files.get("uiux-export/THIRD_PARTY_NOTICES.md")).toContain('@source "./uiux-export"');
    expect(manifest.dependencies.react).toBeDefined();
    expect(manifest.missingDependencies).not.toContain("react");
    // Provenance is preview chrome, not part of the page source the tenant integrates.
    expect(result.html).toContain('<div id="uiux-preview-provenance"></div>');
    expect(result.text).not.toContain("uiux-preview-provenance");
    // The preview still mounts the same components and the page keeps the same anchors.
    for (const component of manifest.components) expect(result.html).toContain(component.componentId);
    for (const anchor of result.html.match(/data-uiux-node=\\?"([^"\\]+)/g)?.map((m) => m.replace(/.*"/, "")) ?? []) {
      expect(page).toContain(anchor);
    }
    expectSignedFiles(result);
    expectNoLeaks(result);
    const trace = traces.getByArtifact(result.artifactId)!;
    expect(trace.steps.some((s) => s.name === "export_build" && s.status === "ok")).toBe(true);
    expect(trace.steps.some((s) => s.name === "export_gate" && s.status === "ok")).toBe(true);
  });

  it("exports a Vue page whose SFC mounts and HTML component are inlined", async () => {
    const result = await generate({ prompt: VUE_PROMPT, hostStack: VUE_HOST });
    expect(result.status).toBe(201);
    const manifest = result.body.specializedExport!.manifest!;
    expect(manifest.framework).toBe("vue-sfc");
    expect(manifest.entry).toBe("uiux-export/SynthesizedPage.vue");
    const files = fileMap(result);
    const page = files.get(manifest.entry)!;
    expect(page).toContain('<script setup lang="ts">');
    expect(page).toMatch(/\.vue"/);
    expect([...files.keys()].some((p) => p.endsWith(".vue") && p.startsWith("uiux-export/components/"))).toBe(true);
    expectSignedFiles(result);
    expectNoLeaks(result);
  });

  it("exports a plain HTML page that links every component stylesheet", async () => {
    const result = await generate({ prompt: HTML_PROMPT, hostStack: HTML_HOST });
    expect(result.status).toBe(201);
    const manifest = result.body.specializedExport!.manifest!;
    expect(manifest.framework).toBe("html-css-js");
    expect(manifest.entry).toBe("uiux-export/index.html");
    const files = fileMap(result);
    const index = files.get("uiux-export/index.html")!;
    expect(index).toContain('<script type="module" src="./page.js">');
    expect(index).toContain("uiux-host-root");
    for (const component of manifest.components) {
      for (const file of component.files.filter((f) => f.endsWith(".css"))) expect(index).toContain(file.replace("uiux-export/", "./"));
    }
    expect(files.get("uiux-export/page.js")).toContain("wirePage(uiuxRoot)");
    expectSignedFiles(result);
    expectNoLeaks(result);
  });

  it("keeps the old single-file export for a tenant without the host-source flag", async () => {
    const result = await generate({ prompt: REACT_PROMPT, hostStack: REACT_HOST }, LEGACY_KEY);
    expect(result.status).toBe(201);
    expect(result.body.specializedExport?.files).toBeUndefined();
    expect(result.body.specializedExport?.manifest).toBeUndefined();
    expect(result.body.specializedExport?.code.length).toBeGreaterThan(0);
  });

  it("still refuses Level-2 delivery for a tenant without export rights", async () => {
    const result = await generate({ prompt: REACT_PROMPT, hostStack: REACT_HOST }, PLAIN_KEY);
    expect(result.status).toBe(403);
  });

  it("keeps a Level-2 request without a host stack on the old single-file export", async () => {
    const result = await generate({ prompt: REACT_PROMPT });
    expect(result.status).toBe(201);
    expect(result.body.specializedExport?.files).toBeUndefined();
    expect(result.html).not.toContain("data-uiux-mount");
  });

  it("leaves the hosted-bundle preview of the same request unchanged", async () => {
    const res = await app.request("/v1/generate", {
      method: "POST",
      headers: headersFor(EXPORT_KEY),
      body: JSON.stringify({ deliveryMode: "hosted-bundle", prompt: REACT_PROMPT, hostStack: REACT_HOST }),
    });
    expect(res.status).toBe(201);
    const body = GenerateUiResponseSchema.parse(await res.json());
    expect(body.specializedExport).toBeUndefined();
  });

  it("follows a session patch into the exported files", async () => {
    const headers = headersFor(EXPORT_KEY);
    const created = (await (await app.request("/v1/sessions", { method: "POST", headers, body: JSON.stringify({ namespace: "default" }) })).json()) as DesignSession;
    const gen = await app.request(`/v1/sessions/${created.sessionId}/generate`, {
      method: "POST",
      headers: { ...headers, "idempotency-key": "export-gen-1" },
      body: JSON.stringify({ prompt: REACT_PROMPT, hostStack: REACT_HOST, deliveryMode: "specialized-export" }),
    });
    expect(gen.status).toBe(201);
    const rev1 = SessionGenerationResponseSchema.parse(await gen.json());
    expect(rev1.generation.specializedExport?.files?.length).toBeGreaterThan(0);
    const target = rev1.uiIr.nodes[0]!;
    const patch = await app.request(`/v1/sessions/${created.sessionId}/patch`, {
      method: "POST",
      headers: { ...headers, "idempotency-key": "export-patch-1" },
      body: JSON.stringify({ nodeId: target.nodeId, baseRevision: 1, changes: { title: "Exported Patch Title" } }),
    });
    expect(patch.status).toBe(201);
    const rev2 = SessionGenerationResponseSchema.parse(await patch.json());
    const exported = rev2.generation.specializedExport!;
    expect(exported.manifest?.framework).toBe("react-tsx");
    expect(exported.files!.find((f) => f.path === exported.manifest!.entry)!.contents).toContain("Exported Patch Title");
  });
});

describe("host export compile gate", () => {
  const base = {
    framework: "react-tsx" as const,
    entry: "uiux-export/SynthesizedPage.tsx",
    dependencies: { react: "^19.0.0" },
    components: [] as Array<{ componentId: string; license: string; files: string[] }>,
  };
  const file = (filePath: string, contents: string) => ({ path: filePath, contents, sha256: "0".repeat(64) });
  const page = (body: string) => [file(base.entry, `${body}\nexport function SynthesizedPage() { return null; }\n`)];

  it("accepts navigation and remote images while still checking HTML package resources", async () => {
    const html = `<!doctype html><html><head><link rel='stylesheet' href='./page.css'></head><body>
      <a href="#pricing">Plans</a><a href="https://example.com">Visit</a><a href="mailto:help@example.com">Mail</a>
      <img src="https://example.com/image.png"><!-- <script src="./missing.js"></script> -->
      <script type="module" src=./page.js></script></body></html>`;
    await expect(checkHostExport({ ...base, framework: "html-css-js", entry: "uiux-export/index.html", files: [
      file("uiux-export/index.html", html), file("uiux-export/page.js", "export {};"), file("uiux-export/page.css", "body {}"),
    ] })).resolves.toBeDefined();
  });

  it.each([
    '<script src="./missing.js"></script>',
    "<link rel='stylesheet' href='./missing.css'>",
    '<script src="../../outside.js"></script>',
    '<script src="https://example.com/run.js"></script>',
  ])("rejects unavailable or escaping HTML resources: %s", async (resource) => {
    await expect(checkHostExport({ ...base, framework: "html-css-js", entry: "uiux-export/index.html", files: [
      file("uiux-export/index.html", resource), file("uiux-export/page.js", "export {};"), file("../outside.js", "export {};"),
    ] })).rejects.toMatchObject({ code: "ERR_GATE_EXPORT_COMPILE" });
  });

  it("preserves HTML boolean presence in the rendered React export", () => {
    const markup = '<input type="checkbox" checked="" disabled="" required="false" readonly="readonly" aria-disabled="false"><div contenteditable="false"></div>';
    const code = buildReactPage({ nodes: parseHtmlFragment(markup), mounts: [], anchors: [], componentIds: [] }, new Map(), new Map(), {
      pagePath: base.entry, behaviorsImport: "./page-behaviors", stylesheets: [],
    });
    const require = createRequire(new URL("../packages/composer/package.json", import.meta.url));
    const exports: Record<string, unknown> = {};
    runInNewContext(ts.transpileModule(code, { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX } }).outputText, {
      exports, require: (id: string) => id === "./page-behaviors" ? { wirePage() {} } : require(id),
    });
    const React = require("react");
    const rendered = require("react-dom/server").renderToStaticMarkup(React.createElement(exports.SynthesizedPage));
    for (const name of ["checked", "disabled", "required", "readOnly"]) expect(rendered).toContain(`${name}=""`);
    expect(rendered).toContain('aria-disabled="false"');
    expect(rendered).toContain('contentEditable="false"');
  });

  it("accepts a page whose imports all resolve inside the package", async () => {
    await expect(checkHostExport({ ...base, files: [...page('import { a } from "./shared/a";\nvoid a;'), file("uiux-export/shared/a.ts", "export const a = 1;")] })).resolves.toBeDefined();
  });

  for (const [label, spec] of [
    ["a Node built-in", "node:fs"],
    ["a path outside the package", "../../secret"],
    ["an unlisted package", "left-pad"],
  ] as const) {
    it(`rejects ${label} without naming any path`, async () => {
      const error = await checkHostExport({ ...base, files: page(`import x from "${spec}";\nvoid x;`) }).catch((e: unknown) => e);
      expect(error).toMatchObject({ code: "ERR_GATE_EXPORT_COMPILE" });
      expect(String((error as Error).message)).not.toMatch(/uiux-export\/|secret|node:fs|left-pad/);
    });
  }
});
