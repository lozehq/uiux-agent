import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { expect, it } from "vitest";
import { createStudioApp } from "../packages/studio/src/app.js";
import { StyleCatalogStore } from "../packages/studio/src/catalog.js";
import { LivePreviewCompiler } from "../packages/studio/src/preview-compiler.js";

const syncScript = fileURLToPath(new URL("../scripts/sync-style-library.mjs", import.meta.url));

function syncRegistryFixture(root: string, sources: string, responses: Record<string, unknown>) {
  const mock = path.join(root, "mock-fetch.mjs");
  writeFileSync(mock, `const responses = ${JSON.stringify(responses)};
    globalThis.fetch = async (url) => {
      if (/\\/LICENSE(?:\\.md)?$/.test(String(url))) return new Response("MIT License. Permission is hereby granted.");
      return Object.hasOwn(responses, url) ? Response.json(responses[url]) : new Response("Missing fixture", { status: 404 });
    };`);
  execFileSync(process.execPath, ["--import", pathToFileURL(mock).href, syncScript, "--sources", sources, "--force"], {
    env: { ...process.env, UIUX_STYLE_LIBRARY_DIR: root },
    stdio: "pipe",
  });
}

it("indexes the New York v4 item bodies, pairs the official example, and bundles block companions", async () => {
  const root = mkdtempSync(path.join(tmpdir(), "uiux-registry-test-"));
  const catalog = new StyleCatalogStore(root);
  try {
    const prefix = "registry/new-york-v4/";
    const items = [
      {
        name: "accordion",
        type: "registry:ui",
        files: [{ path: prefix + "ui/accordion.tsx", type: "registry:ui", content: "export function Accordion() { return <button>Official example body</button>; }" }],
      },
      {
        name: "accordion-demo",
        type: "registry:example",
        registryDependencies: ["accordion"],
        files: [{ path: prefix + "examples/accordion-demo.tsx", type: "registry:example", content: `import { Accordion } from "@/${prefix}ui/accordion"; export default function Demo() { return <Accordion />; }` }],
      },
      {
        name: "sidebar-rsc",
        type: "registry:internal",
        files: [{ path: prefix + "internal/sidebar-rsc.tsx", type: "registry:component", content: "export default function SidebarSample() { return <aside>Sidebar sample</aside>; }" }],
      },
      {
        name: "dashboard-01",
        type: "registry:block",
        files: [
          { path: prefix + "blocks/dashboard-01/page.tsx", target: "app/dashboard/page.tsx", type: "registry:page", content: 'import data from "./data.json"; import { Panel } from "./components/panel"; export default function Page() { return <Panel title={data.title} />; }' },
          { path: prefix + "blocks/dashboard-01/data.json", target: "app/dashboard/data.json", type: "registry:file", content: '{"title":"Dashboard data"}' },
          { path: prefix + "blocks/dashboard-01/components/panel.tsx", type: "registry:component", content: "export function Panel({ title }: { title: string }) { return <h1>{title}</h1>; }" },
        ],
      },
    ];
    const manifest = items.map((item) => ({ ...item, files: item.files.map(({ content, ...file }) => file) }));
    const registry = "https://ui.shadcn.com/r/styles/new-york-v4";
    const responses = {
      [`${registry}/registry.json`]: { items: manifest },
      ...Object.fromEntries(items.map((item) => [`${registry}/${item.name}.json`, item])),
    };
    syncRegistryFixture(root, "shadcn", responses);

    const primitive = catalog.getComponentDetail("shadcn/accordion")!;
    expect(primitive.demoComponent?.id).toBe("shadcn/accordion-demo");
    const block = catalog.getComponentDetail("shadcn/dashboard-01")!;
    expect(block.files).toHaveLength(3);
    expect(block.files[0]).toMatchObject({ sourcePath: prefix + "blocks/dashboard-01/page.tsx", originalPath: "app/dashboard/page.tsx" });
    expect(catalog.getComponentRecord("shadcn/sidebar-rsc")?.kind).toBe("example");

    const compiler = new LivePreviewCompiler(catalog);
    for (const [detail, text] of [[primitive, "Official example body"], [block, "Dashboard data"]] as const) {
      const preview = await compiler.compileComponentPreview(detail, { mode: "auto", embed: true });
      expect(preview.compileError).toBeNull();
      expect(preview.warnings).toEqual([]);
      expect(preview.html).toContain(text);
    }
  } finally {
    catalog.reload();
    rmSync(root, { recursive: true, force: true });
  }
});

it("keeps shadcn style implementations, dependencies and authored palettes separate", async () => {
  const root = mkdtempSync(path.join(tmpdir(), "uiux-shadcn-style-test-"));
  const catalog = new StyleCatalogStore(root);
  try {
    const responses: Record<string, unknown> = {};
    const colors = { "base-vega": "#1548ad", "aria-vega": "#983819", default: "#495235", "new-york-v4": "#7952ad" };
    const sourceFor = (style: string) => style === "new-york-v4" ? "shadcn" : `shadcn-${style}`;
    for (const [style, primary] of Object.entries(colors)) {
      const registry = `https://ui.shadcn.com/r/styles/${style}`;
      const prefix = `registry/${style}`;
      const button = { path: `${prefix}/ui/button.tsx`, target: "components/ui/button.tsx", type: "registry:ui" };
      const demo = { path: `${prefix}/examples/button-demo.tsx`, type: "registry:example" };
      const block = { path: `${prefix}/blocks/settings/page.tsx`, type: "registry:block" };
      const role = style === "base-vega" ? "registry:ui" : "registry:component";
      const distinct = { path: `${prefix}/ui/field.tsx`, type: role };
      const styleName = style === "new-york-v4" ? "theme-neutral" : "style";
      const items = [
        { name: "button", type: "registry:ui", files: [button] },
        { name: "button-demo", type: "registry:example", registryDependencies: ["button"], files: [demo] },
        { name: "settings", type: "registry:block", files: [block] },
        { name: "field", type: role, files: [distinct] },
        { name: styleName, type: "registry:style", files: [] },
      ];
      responses[`${registry}/registry.json`] = { items };
      const bodyPath = (path: string) => style === "default" ? path.replace(/^registry\/default\//, "") : path;
      responses[`${registry}/button.json`] = { ...items[0], files: [{ ...button, path: bodyPath(button.path), content: `export function Button() { return <button className="bg-primary">${style} button</button>; }` }] };
      responses[`${registry}/button-demo.json`] = { ...items[1], files: [{ ...demo, path: bodyPath(demo.path), content: `import { Button } from "@/${prefix}/ui/button"; export default function Demo() { return <Button />; }` }] };
      responses[`${registry}/settings.json`] = { ...items[2], files: [{ ...block, path: bodyPath(block.path), content: "export default function Settings() { return <main>Settings</main>; }" }] };
      responses[`${registry}/field.json`] = { ...items[3], files: [{ ...distinct, path: bodyPath(distinct.path), content: "export function Field() { return <input />; }" }] };
      responses[`${registry}/${styleName}.json`] = { ...items[4], cssVars: { light: { primary }, dark: { primary: "#edf0fa" } } };
    }
    const unrelated = { name: "button", type: "registry:ui", files: [{ path: "ui/button.tsx", type: "registry:ui", content: "export function Button() { return <button>Independent lab</button>; }" }] };
    responses["https://coss.com/ui/r/registry.json"] = { items: [unrelated] };
    syncRegistryFixture(root, [...Object.keys(colors).map(sourceFor), "cossui"].join(","), responses);

    const browse = { galleryView: true };
    const page = catalog.searchComponents(browse);
    expect(page.total).toBe(6);
    expect(page.items).toEqual([
      ...catalog.searchComponents({ ...browse, limit: 2 }).items,
      ...catalog.searchComponents({ ...browse, limit: 10, offset: 2 }).items,
    ]);
    expect(catalog.getGalleryFacets()).toMatchObject({ total: 6, sources: { shadcn: 4, "shadcn-base-vega": 4, "shadcn-aria-vega": 4, cossui: 1 } });
    expect(page.items).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: "shadcn/button", variantCount: 4 }),
      expect.objectContaining({ id: "shadcn/button-demo", variantCount: 4 }),
      expect.objectContaining({ id: "shadcn/settings", variantCount: 4 }),
      expect.objectContaining({ id: "cossui/button" }),
    ]));
    expect(catalog.getComponentRecord("cossui/button")).toBeTruthy();
    expect(catalog.getGalleryVersions("cossui/button")).toEqual([]);
    expect(catalog.getGalleryVersions("shadcn-base-vega/field").map((version) => version.id)).not.toContain("shadcn/field");
    expect(catalog.getGalleryVersions("shadcn-aria-vega/style")).toEqual([]);
    const filter = { ...browse, source: "shadcn-aria-vega", q: "button", kind: "component" };
    expect(catalog.searchComponents(filter)).toMatchObject({ total: 1, items: [{ id: "shadcn-aria-vega/button", variantCount: 4 }] });
    expect(catalog.searchComponents({ ...browse, q: "shadcn-aria-vega/button", kind: "component" }).items[0]?.id).toBe("shadcn-aria-vega/button");
    expect(catalog.searchComponents({ q: "button", kind: "component" }).total).toBe(5);

    const studio = createStudioApp({ styleLibDir: root });
    try {
      const response = await studio.app.request("/api/components/shadcn-aria-vega/button?variants=1");
      expect(response.status).toBe(200);
      expect(await response.json()).toMatchObject({
        id: "shadcn-aria-vega/button",
        demoComponent: { id: "shadcn-aria-vega/button-demo" },
        versions: expect.arrayContaining([
          expect.objectContaining({ id: "shadcn-aria-vega/button", label: "Vega", group: "React Aria", sound: false }),
          expect.objectContaining({ id: "shadcn/button" }),
        ]),
      });
    } finally {
      studio.catalog.reload();
    }
    const compiler = new LivePreviewCompiler(catalog);
    for (const [style, primary] of Object.entries(colors)) {
      const id = sourceFor(style);
      const detail = catalog.getComponentDetail(`${id}/button`)!;
      expect(detail.demoComponent?.id).toBe(`${id}/button-demo`);
      expect(detail.files[0]?.originalPath).toBe("components/ui/button.tsx");
      const result = await compiler.compileComponentPreview(detail, { embed: true });
      expect(result.compileError).toBeNull();
      expect(result.warnings).toEqual([]);
      expect(result.html).toContain(`${style} button`);
      expect(result.html).toContain(`--primary: ${primary}`);
    }
  } finally {
    catalog.reload();
    rmSync(root, { recursive: true, force: true });
  }
});

it("groups only matching goopUI framework editions and keeps each source filter usable", () => {
  const root = mkdtempSync(path.join(tmpdir(), "uiux-goop-family-test-"));
  const catalog = new StyleCatalogStore(root);
  try {
    const responses: Record<string, unknown> = {};
    for (const framework of ["react", "vue"]) {
      const file = (name: string, directory: string) => ({
        name, type: "registry:ui", files: [{
          path: `${directory}/${name}.${framework === "react" ? "tsx" : "vue"}`,
          type: "registry:ui",
          content: framework === "react" ? "export default function Button() { return <button />; }" : "<template><button>Vue</button></template>",
        }],
      });
      responses[`https://goop.timmcmasters.work/r/${framework}/registry.json`] = { items: [
        file("button", "registry/goopui/ui/goop-button"),
        file("badge", framework === "react" ? "registry/goopui/ui/goop-badge" : "registry/goopui/ui/unrelated-badge"),
      ] };
    }
    syncRegistryFixture(root, "goopui-react,goopui-vue", responses);
    const browse = { galleryView: true };
    expect(catalog.searchComponents(browse)).toMatchObject({
      total: 3,
      items: expect.arrayContaining([expect.objectContaining({ id: "goopui-react/button", variantCount: 2 })]),
    });
    expect(catalog.searchComponents({ ...browse, source: "goopui-vue", framework: "vue" })).toMatchObject({
      total: 2,
      items: expect.arrayContaining([expect.objectContaining({ id: "goopui-vue/button", variantCount: 2 })]),
    });
    expect(catalog.getGalleryVersions("goopui-vue/button")).toMatchObject([
      { id: "goopui-react/button", label: "React" }, { id: "goopui-vue/button", label: "Vue" },
    ]);
    expect(catalog.searchComponents({ ...browse, q: "badge" }).total).toBe(2);
    expect(catalog.getGalleryFacets()).toMatchObject({ total: 3, sources: { "goopui-react": 2, "goopui-vue": 2 } });
  } finally {
    catalog.reload();
    rmSync(root, { recursive: true, force: true });
  }
});

it("keeps style CSS and dependency-only install bundles as nonvisual source records", () => {
  const root = mkdtempSync(path.join(tmpdir(), "uiux-install-record-test-"));
  const catalog = new StyleCatalogStore(root);
  try {
    const registry = "https://coss.com/ui/r";
    const css = { "@layer base": { body: { "font-family": "var(--font-sans)" } } };
    const style = { name: "style", type: "registry:style", css };
    const ui = { name: "ui", type: "registry:ui", registryDependencies: ["@coss/button"] };
    const empty = { name: "empty", type: "registry:ui" };
    syncRegistryFixture(root, "cossui", {
      [`${registry}/registry.json`]: { items: [{ name: "style", type: "registry:style" }, ui, empty] },
      [`${registry}/style.json`]: style,
      [`${registry}/ui.json`]: ui,
      [`${registry}/empty.json`]: empty,
    });
    for (const entry of [style, ui]) {
      const detail = catalog.getComponentDetail(`cossui/${entry.name}`)!;
      expect(detail).toMatchObject({ kind: "lib", sourceOnly: true });
      expect(JSON.parse(detail.sourceFiles[0]!.content)).toMatchObject(entry);
    }
    expect(catalog.getComponentRecord("cossui/empty")).toBeNull();
  } finally {
    catalog.reload();
    rmSync(root, { recursive: true, force: true });
  }
});

it("compiles registry Vue files with nested styles and imported runtime prop types", async () => {
  const root = mkdtempSync(path.join(tmpdir(), "uiux-vue-registry-test-"));
  const catalog = new StyleCatalogStore(root);
  try {
    const registry = "https://goop.timmcmasters.work/r/vue";
    const declarations = [
      { path: "registry/goopui/ui/panel/Panel.vue", target: "components/ui/Panel.vue", type: "registry:ui" },
      { path: "registry/goopui/ui/panel/Counter.vue", target: "components/ui/Counter.vue", type: "registry:ui" },
      { path: "registry/goopui/ui/panel/props.ts", target: "components/ui/props.ts", type: "registry:file" },
    ] as const;
    const panel = { name: "panel", type: "registry:ui", files: declarations };
    const style = { name: "goop-css", type: "registry:style", css: { "@keyframes goop-settle": { to: { opacity: 1 } } } };
    const aliasFile = { path: "registry/goopui/lib/goop/goop-props.ts", type: "registry:lib" };
    const lib = { name: "goop-lib", type: "registry:lib", files: [aliasFile] };
    syncRegistryFixture(root, "goopui-vue", {
      [`${registry}/registry.json`]: { items: [panel, style, lib] },
      [`${registry}/goop-css.json`]: style,
      [`${registry}/goop-lib.json`]: { ...lib, files: [{ ...aliasFile, content: 'export interface GoopProps { quiet?: boolean }' }] },
      [`${registry}/panel.json`]: {
        ...panel,
        files: [
          { ...declarations[0], content: '<script setup lang="ts">import Counter from "./Counter.vue"; import type { CounterProps } from "./props"; defineProps<CounterProps>();</script><template><Counter /></template>' },
          { ...declarations[1], content: '<script setup lang="ts">import { ref } from "vue"; import type { PrimitiveProps } from "reka-ui"; import type { GoopProps } from "@/lib/goop/goop-props"; defineProps<PrimitiveProps & GoopProps>(); const count = ref(0);</script><template><button @click="count++">Nested counter {{ count }}</button></template><style scoped>button { color: navy; }</style>' },
          { ...declarations[2], content: 'export interface CounterProps { start?: number }' },
        ],
      },
    });
    const compiler = new LivePreviewCompiler(catalog);
    const result = await compiler.compileComponentPreview(catalog.getComponentDetail("goopui-vue/panel")!, { embed: true });
    expect(result.compileError).toBeNull();
    expect(result.warnings).toEqual([]);
    expect(result.html).toContain("Nested counter");
    expect(result.html).toMatch(/quiet:\s*\{\s*type:\s*Boolean/);
    expect(result.html).toMatch(/asChild:\s*\{\s*type:\s*Boolean/);
    expect(result.html).toContain("color: navy");
    expect(result.html).toContain("@keyframes goop-settle");
  } finally {
    catalog.reload();
    rmSync(root, { recursive: true, force: true });
  }
});
