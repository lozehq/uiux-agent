import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, describe, expect, it } from "vitest";
import { createStudioApp } from "../packages/studio/src/app.js";
import { StyleCatalogStore } from "../packages/studio/src/catalog.js";

interface Row {
  id: string;
  category: string;
  tags: string[];
  code: string;
}
const reviewed: Row[] = [
  { id: "tuffui/action-button", category: "ai-agent", tags: ["AI 智能体", "对话交互", "按钮", "authored-tag"], code: "AI-TUFFUI-0001" },
  { id: "cult-ui/apple-iphone-17-pro", category: "navigation-dock", tags: ["导航栏", "命令面板", "authored-tag"], code: "NAV-CULTUI-0003" },
  { id: "magicui/iphone", category: "motion-micro", tags: ["微交互", "动效组件"], code: "MOT-MAGICUI-0044" },
  { id: "magicui/safari", category: "motion-micro", tags: ["微交互", "动效组件"], code: "MOT-MAGICUI-0060" },
];
const unrelated: Row[] = [
  { id: "tuffui/ai-chat", category: "ai-agent", tags: ["AI 智能体", "对话交互", "聊天框"], code: "AI-TUFFUI-0008" },
  { id: "tuffui/model-picker", category: "ai-agent", tags: ["AI 智能体", "对话交互"], code: "AI-TUFFUI-0054" },
  { id: "other/action-button", category: "ai-agent", tags: ["AI 智能体", "对话交互"], code: "AI-OTHER-0001" },
  { id: "other/device", category: "navigation-dock", tags: ["导航栏", "命令面板"], code: "NAV-OTHER-0001" },
];
const allRows = [...reviewed, ...unrelated];
const stores: StyleCatalogStore[] = [];
const roots: string[] = [];
afterEach(() => {
  for (const store of stores.splice(0)) store.reload();
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

function setup(rows = allRows, storedCodes = true) {
  const root = mkdtempSync(path.join(tmpdir(), "uiux-classification-"));
  roots.push(root);
  const dbPath = path.join(root, "catalog.sqlite");
  const db = new DatabaseSync(dbPath);
  db.exec(`CREATE TABLE components (
    id TEXT PRIMARY KEY, source_id TEXT, source_name TEXT, source_group TEXT, name TEXT, slug TEXT,
    title TEXT, description TEXT, registry_type TEXT, kind TEXT, category TEXT, framework TEXT,
    source_only INTEGER, source_url TEXT, tags_json TEXT, dependencies_json TEXT, registry_deps_json TEXT,
    files_json TEXT, demo_id TEXT, homepage TEXT, license TEXT, file_count INTEGER, total_bytes INTEGER,
    content_hash TEXT, pulled_at TEXT${storedCodes ? ", component_code TEXT" : ""}
  ); CREATE TABLE sources (
    id TEXT PRIMARY KEY, name TEXT, source_group TEXT, group_label TEXT, homepage TEXT, license TEXT,
    synced_count INTEGER, total_bytes INTEGER
  )`);
  const insert = db.prepare(`INSERT INTO components VALUES (${Array(storedCodes ? 26 : 25).fill("?").join(",")})`);
  const sourceIds = new Set<string>();
  for (const row of rows) {
    const [sourceId, slug] = row.id.split("/") as [string, string];
    sourceIds.add(sourceId);
    const directory = path.join(root, "sources", sourceId, slug);
    mkdirSync(directory, { recursive: true });
    const content = `export function Widget() { return <button>${slug}</button>; }`;
    writeFileSync(path.join(directory, "widget.tsx"), content);
    const files = [{ fileName: "widget.tsx", originalPath: `${slug}/widget.tsx`, type: "registry:ui", bytes: Buffer.byteLength(content) }];
    insert.run(row.id, sourceId, sourceId, "ai-agent", slug, slug, slug, "Fixture", "registry:ui",
      "component", row.category, "react", 0, "", JSON.stringify(row.tags), "[]", "[]", JSON.stringify(files),
      null, "", "MIT", 1, Buffer.byteLength(content), row.id, "2026-01-01T00:00:00.000Z", ...(storedCodes ? [row.code] : []));
  }
  const addSource = db.prepare("INSERT INTO sources VALUES (?, ?, 'core', 'Core', '', 'MIT', 1, 100)");
  for (const sourceId of sourceIds) addSource.run(sourceId, sourceId);
  db.close();
  const studio = createStudioApp({ styleLibDir: root });
  stores.push(studio.catalog);
  return { studio, dbPath };
}

const expectedCategories: Record<string, string> = {
  "tuffui/action-button": "buttons-controls",
  "cult-ui/apple-iphone-17-pro": "cards-showcase",
  "magicui/iphone": "cards-showcase",
  "magicui/safari": "cards-showcase",
};

describe("reviewed catalog classification", () => {
  it.each(reviewed)("corrects $id without changing its code or source affiliation", ({ id, code }) => {
    const { studio } = setup();
    const record = studio.catalog.getComponentRecord(id)!;
    expect(record.category).toBe(expectedCategories[id]);
    expect(record.code).toBe(code);
    expect(record.sourceGroup).toBe("ai-agent");
    expect(studio.catalog.getComponentByCode(code)?.id).toBe(id);
  });

  it("applies the corrected category before filtering and pagination", () => {
    const { studio } = setup();
    const catalog = studio.catalog;
    expect(catalog.listComponentIndex({ category: "buttons-controls", all: true }).items.map(item => item.id))
      .toEqual(["tuffui/action-button"]);
    const displays = catalog.listComponentIndex({ category: "cards-showcase", all: true });
    expect(displays.total).toBe(3);
    const first = catalog.listComponentIndex({ category: "cards-showcase", limit: 1 });
    const second = catalog.listComponentIndex({ category: "cards-showcase", limit: 1, offset: 1 });
    expect(first.total).toBe(3);
    expect(second.total).toBe(3);
    expect([first.items[0], second.items[0]]).toEqual(displays.items.slice(0, 2));
    expect(catalog.listComponentIndex({ category: "ai-agent", all: true }).items.map(item => item.id).sort())
      .toEqual(["other/action-button", "tuffui/ai-chat", "tuffui/model-picker"]);
    expect(catalog.listComponentIndex({ category: "navigation-dock", all: true }).items.map(item => item.id))
      .toEqual(["other/device"]);
  });

  it("keeps gallery category counts and associated samples aligned with corrected membership", () => {
    const { studio } = setup();
    const catalog = studio.catalog;
    const facets = catalog.getGalleryFacets();
    expect(facets.total).toBe(8);
    expect(facets.categories["buttons-controls"]).toBe(1);
    expect(facets.categories["cards-showcase"]).toBe(3);
    expect(facets.categoryDetails["cards-showcase"]?.sampleTitles).toContain("apple-iphone-17-pro");
    expect(facets.categoryDetails["cards-showcase"]?.topSources.map(source => source.id).sort()).toEqual(["cult-ui", "magicui"]);
    expect(catalog.searchComponents({ galleryView: true, category: "cards-showcase", limit: 100 }).total).toBe(3);
    expect(catalog.searchComponents({ galleryView: true, category: "ai-agent", limit: 100 }).total).toBe(3);
  });

  it("uses corrected categories in overview and the tag directory without changing total assets", () => {
    const { studio } = setup();
    for (const categories of [studio.catalog.getOverview().categories, studio.catalog.getTagCatalog().categories]) {
      const counts = Object.fromEntries(categories.map(category => [category.id, category.count]));
      expect(counts).toEqual({ "buttons-controls": 1, "cards-showcase": 3, "ai-agent": 3, "navigation-dock": 1 });
    }
    expect(studio.catalog.getOverview().totalComponents).toBe(8);
    expect(studio.catalog.getTagCatalog().totalComponents).toBe(8);
  });

  it("removes only reviewed misleading tags and preserves other authored tags", () => {
    const { studio } = setup();
    const button = studio.catalog.getComponentRecord("tuffui/action-button")!;
    expect(button.tags).toEqual(["按钮", "authored-tag", "开关控制"]);
    const phone = studio.catalog.getComponentRecord("cult-ui/apple-iphone-17-pro")!;
    expect(phone.tags).not.toContain("导航栏");
    expect(phone.tags).not.toContain("命令面板");
    expect(phone.tags).toEqual(expect.arrayContaining(["authored-tag", "设备外框", "卡片展示"]));
    const browser = studio.catalog.getComponentRecord("magicui/safari")!;
    expect(browser.tags).not.toContain("微交互");
    expect(browser.tags).not.toContain("动效组件");
    expect(browser.tags).toContain("浏览器外框");
  });

  it("filters and counts corrected tags using the same values returned on records", () => {
    const { studio } = setup();
    const catalog = studio.catalog;
    expect(catalog.listComponentIndex({ all: true, tag: "开关控制" }).items.map(item => item.id)).toEqual(["tuffui/action-button"]);
    expect(catalog.listComponentIndex({ all: true, tag: "AI 智能体" }).total).toBe(3);
    expect(catalog.listComponentIndex({ all: true, tag: ["设备外框", "authored-tag"] }).items.map(item => item.id))
      .toEqual(["cult-ui/apple-iphone-17-pro"]);
    expect(catalog.listComponentIndex({ all: true, tag: ["设备外框", "浏览器外框"], tagMode: "any" }).total).toBe(3);
    const tags = Object.fromEntries(catalog.getTagCatalog().tags.map(tag => [tag.tag, tag.count]));
    expect(tags["AI 智能体"]).toBe(3);
    expect(tags["导航栏"]).toBe(1);
    expect(tags["卡片展示"]).toBe(3);
    expect(tags["开关控制"]).toBe(1);
  });

  it("returns identical classification through metadata, original codes and source packages", async () => {
    const { studio } = setup();
    for (const row of reviewed) {
      for (const route of [`/api/v1/components/${row.id}`, `/api/v1/components/${row.code}`, `/api/v1/components/${row.id}/code`]) {
        const response = await studio.app.request(route);
        expect(response.status).toBe(200);
        const result = await response.json();
        expect(result.id).toBe(row.id);
        expect(result.code).toBe(row.code);
        expect(result.category).toBe(expectedCategories[row.id]);
        expect(result.tags).toEqual(studio.catalog.getComponentRecord(row.id)!.tags);
      }
    }
  });

  it("preserves unrelated entries and does not classify by title alone", () => {
    const { studio } = setup();
    for (const row of unrelated) {
      expect(studio.catalog.getComponentRecord(row.id)).toMatchObject({ category: row.category, tags: row.tags, code: row.code });
    }
  });

  it("keeps fallback codes based on stored classifications in older catalogs", () => {
    const { studio } = setup(allRows, false);
    expect(studio.catalog.getComponentRecord("tuffui/action-button")).toMatchObject({ category: "buttons-controls", code: "AI-TUFFUI-0001" });
    expect(studio.catalog.getComponentRecord("cult-ui/apple-iphone-17-pro")).toMatchObject({ category: "cards-showcase", code: "NAV-CULTUI-0001" });
    expect(studio.catalog.getComponentByCode("NAV-CULTUI-0001")?.id).toBe("cult-ui/apple-iphone-17-pro");
  });

  it("initializes corrections for tag-only requests and retains original database values", () => {
    const { studio, dbPath } = setup();
    const directory = studio.catalog.getTagCatalog();
    expect(directory.categories.some(category => category.id === "cards-showcase" && category.count === 3)).toBe(true);
    studio.catalog.reload();
    expect(studio.catalog.getComponentRecord("tuffui/action-button")?.category).toBe("buttons-controls");
    const raw = new DatabaseSync(dbPath, { readOnly: true });
    try {
      const rows = raw.prepare("SELECT id, category, tags_json, component_code FROM components ORDER BY id").all();
      expect(rows).toEqual([...allRows].sort((a, b) => a.id.localeCompare(b.id)).map(row => ({
        id: row.id, category: row.category, tags_json: JSON.stringify(row.tags), component_code: row.code,
      })));
    } finally {
      raw.close();
    }
  });
});
