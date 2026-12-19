import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, describe, expect, it } from "vitest";
import { createStudioApp } from "../packages/studio/src/app.js";
import { StyleCatalogStore } from "../packages/studio/src/catalog.js";

interface Row {
  id: string;
  framework?: string;
  registryType?: string;
  name?: string;
  sourceUrl?: string | null;
  sourceOnly?: boolean;
  files: Array<{ fileName: string; originalPath: string; sourcePath?: string; content: string }>;
}
const roots: string[] = [];
const stores: StyleCatalogStore[] = [];
afterEach(() => {
  for (const store of stores.splice(0)) store.reload();
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});
function setup(rows: Row[]) {
  const root = mkdtempSync(path.join(tmpdir(), "uiux-preview-eligibility-"));
  roots.push(root);
  const db = new DatabaseSync(path.join(root, "catalog.sqlite"));
  db.exec(`CREATE TABLE components (
    id TEXT PRIMARY KEY, source_id TEXT, source_name TEXT, source_group TEXT, name TEXT, slug TEXT,
    title TEXT, description TEXT, registry_type TEXT, kind TEXT, category TEXT, framework TEXT,
    source_only INTEGER, source_url TEXT, tags_json TEXT, dependencies_json TEXT, registry_deps_json TEXT,
    files_json TEXT, demo_id TEXT, homepage TEXT, license TEXT, file_count INTEGER, total_bytes INTEGER,
    content_hash TEXT, pulled_at TEXT
  )`);
  const insert = db.prepare(`INSERT INTO components VALUES (${Array(25).fill("?").join(",")})`);
  for (const row of rows) {
    const [sourceId, slug] = row.id.split("/") as [string, string];
    const dir = path.join(root, "sources", sourceId, slug);
    mkdirSync(dir, { recursive: true });
    const files = row.files.map(({ content, ...file }) => {
      writeFileSync(path.join(dir, file.fileName), content);
      return { ...file, type: "registry:ui", bytes: Buffer.byteLength(content) };
    });
    insert.run(row.id, sourceId, sourceId, "core", row.name ?? slug, slug, slug, "Fixture", row.registryType ?? "registry:ui",
      "component", "ui-primitives", row.framework ?? "react", Number(row.sourceOnly ?? false), row.sourceUrl === undefined ? "" : row.sourceUrl,
      "[]", "[]", "[]", JSON.stringify(files), null, "", "MIT", files.length,
      files.reduce((sum, file) => sum + file.bytes, 0), row.id, "2026-01-01T00:00:00.000Z");
  }
  db.close();
  const studio = createStudioApp({ styleLibDir: root });
  stores.push(studio.catalog);
  return studio;
}
const tool: Row = { id: "fixture/tool", files: [{ fileName: "tool.ts", originalPath: "lib/tool.ts", content: "export const token = 1;" }] };
const visual: Row = { id: "fixture/widget", files: [{ fileName: "widget.tsx", originalPath: "widget.tsx", content: "export function Widget() { return <button>Example</button>; }" }] };
const sound: Row = { id: "reactbits/soundzap-js", name: "SoundZap-JS", sourceUrl: "https://reactbits.dev/r/SoundZap-JS.json",
  files: [{ fileName: "sound.js", originalPath: "sounds/zap.js", content: "export default function SoundZap() {}" }] };

describe("catalog preview eligibility", () => {
  it("does not advertise pure TypeScript tools as visual components", async () => {
    const studio = setup([tool]);
    expect(studio.catalog.getComponentRecord(tool.id)?.sourceOnly).toBe(true);
    const index = studio.catalog.listComponentIndex({ all: true });
    expect(index.items).toHaveLength(1);
    expect(index.items[0]).toMatchObject({ sourceOnly: true, previewUrl: null });
    const meta = await (await studio.app.request(`/api/v1/components/${tool.id}`)).json();
    expect(meta).toMatchObject({ sourceOnly: true, previewUrl: null });
    const bundle = await (await studio.app.request(`/api/v1/components/${tool.id}/code`)).json();
    expect(bundle).toMatchObject({ sourceOnly: true, previewUrl: null });
    expect(bundle.sourceFiles[0].content).toBe("export const token = 1;");
    expect((await studio.app.request(`/preview/${tool.id}`)).status).toBe(422);
    expect((await studio.app.request("/api/preview/custom", { method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ componentId: tool.id, code: "export const token = 2;", framework: "react" }) })).status).toBe(422);
  });

  it("marks verified sound publications source-only outside gallery mode", () => {
    const studio = setup([sound]);
    expect(studio.catalog.getComponentRecord(sound.id)?.sourceOnly).toBe(true);
    expect(studio.catalog.listComponentIndex({ all: true }).items[0]).toMatchObject({ sourceOnly: true, previewUrl: null });
    expect(studio.catalog.searchComponents({ galleryView: true }).items[0]).toMatchObject({ id: sound.id, sourceOnly: true });
    expect(studio.catalog.getGalleryFacets().total).toBe(1);
    expect(studio.catalog.searchComponents({ webOnly: true, includeSupport: true }).total).toBe(0);
  });

  it("keeps real TSX and JSX visual entries previewable", () => {
    const jsx = { ...visual, id: "fixture/jsx", files: [{ ...visual.files[0]!, fileName: "widget.jsx", originalPath: "widget.jsx" }] };
    const studio = setup([visual, jsx]);
    expect(studio.catalog.listComponentIndex({ all: true }).items.every(item => !item.sourceOnly && item.previewUrl)).toBe(true);
    expect(studio.catalog.listComponentIndex({ webOnly: true }).total).toBe(2);
  });

  it("recognizes extensionless install targets from their original source paths", () => {
    const studio = setup([{ ...visual, files: [{ ...visual.files[0]!, fileName: "widget", originalPath: "components/widget", sourcePath: "registry/widget.tsx" }] }]);
    expect(studio.catalog.getComponentRecord(visual.id)?.sourceOnly).toBe(false);
    expect(studio.catalog.listComponentIndex({ webOnly: true, includeSupport: true }).total).toBe(1);
  });

  it("uses the framework's visual extension rather than any JSX companion", () => {
    const rows: Row[] = [
      { id: "fixture/vue", framework: "vue", files: [{ fileName: "view.vue", originalPath: "view.vue", content: "<template><p>Example</p></template>" }] },
      { id: "fixture/html", framework: "html-css", files: [{ fileName: "view.htm", originalPath: "view.htm", content: "<p>Example</p>" }] },
      { id: "fixture/wrong", framework: "vue", files: visual.files },
      { id: "fixture/native", framework: "react-native", files: visual.files },
    ];
    const studio = setup(rows);
    expect(studio.catalog.getComponentRecord("fixture/vue")?.sourceOnly).toBe(false);
    expect(studio.catalog.getComponentRecord("fixture/html")?.sourceOnly).toBe(false);
    expect(studio.catalog.getComponentRecord("fixture/wrong")?.sourceOnly).toBe(true);
    expect(studio.catalog.getComponentRecord("fixture/native")?.sourceOnly).toBe(true);
    expect(studio.catalog.listComponentIndex({ webOnly: true, includeSupport: true }).items.map(item => item.id).sort()).toEqual(["fixture/html", "fixture/vue"]);
  });

  it.each(["file", "lib", "hook", "style", "theme", "font"])("does not make registry:%s previewable when support records are requested", kind => {
    const row = { ...visual, registryType: `registry:${kind}` };
    const studio = setup([row]);
    expect(studio.catalog.getComponentRecord(row.id)?.sourceOnly).toBe(true);
    expect(studio.catalog.listComponentIndex({ webOnly: true, includeSupport: true }).total).toBe(0);
    expect(studio.catalog.listComponentIndex({ all: true }).total).toBe(1);
  });

  it("retains explicitly source-only visual records in the gallery without granting preview", () => {
    const studio = setup([{ ...visual, sourceOnly: true }]);
    expect(studio.catalog.searchComponents({ galleryView: true }).total).toBe(1);
    expect(studio.catalog.getGalleryFacets().total).toBe(1);
    expect(studio.catalog.listComponentIndex({ all: true }).items[0]).toMatchObject({ sourceOnly: true, previewUrl: null });
    expect(studio.catalog.listComponentIndex({ webOnly: true }).total).toBe(0);
  });

  it("does not remove a visual record when its optional source URL is null", () => {
    const studio = setup([{ ...visual, id: "reactbits/soundzap-js", name: "SoundZap-JS", sourceUrl: null }]);
    expect(studio.catalog.getComponentRecord("reactbits/soundzap-js")?.sourceOnly).toBe(false);
    expect(studio.catalog.listComponentIndex({ webOnly: true, includeSupport: true }).total).toBe(1);
  });

  it("does not infer sound status from an arbitrary component title", () => {
    const studio = setup([{ ...visual, id: "other/soundzap-js", name: "SoundZap-JS", sourceUrl: "https://example.org/SoundZap-JS.json" }]);
    expect(studio.catalog.getComponentRecord("other/soundzap-js")?.sourceOnly).toBe(false);
  });
});
