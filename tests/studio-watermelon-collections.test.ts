import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { StyleCatalogStore } from "../packages/studio/src/catalog.js";
import { LivePreviewCompiler } from "../packages/studio/src/preview-compiler.js";
import { getReactPreviewFixture } from "../packages/studio/src/preview-fixtures.js";

const catalog = new StyleCatalogStore(fileURLToPath(new URL("../style-library/", import.meta.url)));
const compiler = new LivePreviewCompiler(catalog);

const authored = [
  ["blog-4", "default", "defaultBlog4Data"],
  ["footer-12", "Footer12", "columnsDefault"],
  ["footer-13", "Footer13", "defaultColumns"],
  ["footer-14", "Footer14", "defaultColumns"],
  ["footer-15", "Footer15", "defaultColumns"],
  ["footer-16", "Footer16", "defaultColumns"],
  ["footer-23", "default", "defaultColumns"],
  ["footer-31", "Footer31", "defaultColumns"],
  ["pricing-4", "default", "defaultTabs"],
  ["team-3", "default", "defaultTeam3Data"],
] as const;

const supplied = [
  ["cta-4", "PerformanceOverview", "periods"],
  ["faq-5", "Faq5", "categories"],
  ["footer-1", "Footer1", "linkGroups"],
  ["footer-2", "Footer2", "linkGroups"],
  ["footer-29", "Footer29", "linkGroups"],
  ["footer-30", "Footer30", "columns"],
  ["integration-card", "IntegrationsCard", "items"],
  ["integration-card-base", "IntegrationsCard", "items"],
  ["motion-carousel", "MotionCarousel", "slides"],
  ["trade-summary", "TradeSummary", "trades"],
  ["trade-summary-base", "TradeSummary", "trades"],
] as const;

async function raw(slug: string) {
  const id = `watermelon/${slug}`;
  const detail = catalog.getComponentDetail(id, false)!;
  expect(detail, id).toBeTruthy();
  const fixture = getReactPreviewFixture(detail);
  expect(fixture, id).toBeDefined();
  expect(getReactPreviewFixture({ ...detail, id: `unrelated/${slug}`, sourceId: "unrelated" })).toBeUndefined();
  const result = await compiler.compileComponentPreview(detail, { mode: "raw", embed: true });
  expect(result.compileError, id).toBeNull();
  expect(result.usedComponentId).toBe(id);
  expect(result.usedDemo).toBe(false);
  expect(result.html).not.toContain(`/vault/${id}/demo.tsx`);
  expect(result.html).not.toContain("allow-same-origin");
  expect(result.html).toContain(`FIXTURE_EXPORT = ${JSON.stringify(fixture!.exportName)}`);
  return { fixture: fixture!, result, detail };
}

describe("Watermelon original collection inputs", () => {
  it.each(authored)("preserves the original %s default collections", async (slug, exportName, marker) => {
    const { fixture, result } = await raw(slug);
    expect(fixture.exportName).toBe(exportName);
    for (const key of ["columns", "articles", "data", "tabs", "features", "socialLinks", "members"]) {
      expect(fixture.props?.[key], `${slug}: ${key}`).toBeUndefined();
    }
    expect(result.html.includes(marker), marker).toBe(true);
    expect(result.html).toContain('data-preview-layout="scroll"');
  });

  it.each(supplied)("passes nonempty native inputs to %s", async (slug, exportName, key) => {
    const { fixture } = await raw(slug);
    expect(fixture.exportName).toBe(exportName);
    const values = fixture.props?.[key];
    expect(Array.isArray(values), key).toBe(true);
    expect((values as unknown[]).length).toBeGreaterThan(0);
    if (key === "linkGroups" || key === "columns") {
      const groups = values as { title: string; links: { label: string; href: string }[] }[];
      expect(groups.every(group => group.title && group.links.length > 0 &&
        group.links.every(link => link.label && link.href))).toBe(true);
    }
    if (key === "periods") {
      const periods = values as { metrics: unknown[]; activities: unknown[] }[];
      expect(periods.every(period => period.metrics.length && period.activities.length)).toBe(true);
    }
    if (key === "categories") {
      const categories = values as { items: { question: string; answer: string }[] }[];
      expect(categories.every(category => category.items.length &&
        category.items.every(item => item.question && item.answer))).toBe(true);
    }
    if (key === "items") {
      const items = values as { tags: string[]; name: string; entities: string; description: string }[];
      expect(items.length).toBeGreaterThan(6);
      expect(items.every(item => item.tags.length && item.name && item.entities && item.description)).toBe(true);
    }
    if (key === "slides") {
      expect((values as number[]).every((slide, index) => slide === index)).toBe(true);
      expect((values as number[]).length).toBeGreaterThan(1);
    }
    if (key === "trades") {
      const trades = values as { tags: string[]; pnl: number; sparklineData: number[] }[];
      expect(trades.every(trade => Number.isFinite(trade.pnl) && trade.tags.length &&
        trade.sparklineData.length > 1 && new Set(trade.sparklineData).size > 1)).toBe(true);
    }
  });

  it.each(["task-widget-disclosure", "task-widget-disclosure-base"])("provides coherent task data for %s", async slug => {
    const { fixture } = await raw(slug);
    expect(fixture.exportName).toBe("TaskWidget");
    const data = fixture.props?.data as {
      assignees: { name: string; avatar: string }[];
      subtasks: { completed: boolean }[];
      totalCount: number;
      completedCount: number;
      progress: number;
    };
    expect(data.assignees.length).toBeGreaterThan(0);
    expect(data.assignees.every(person => person.name && person.avatar.startsWith("data:image/"))).toBe(true);
    expect(data.subtasks.length).toBeGreaterThan(1);
    expect(data.totalCount).toBe(data.subtasks.length);
    expect(data.completedCount).toBe(data.subtasks.filter(task => task.completed).length);
    expect(data.progress).toBe(Math.round(100 * data.completedCount / data.totalCount));
  });

  it("passes an array of actual avatar children to the native avatar group", async () => {
    const { fixture } = await raw("avatar-group");
    expect(fixture.exportName).toBe("AvatarGroup");
    expect(fixture.render).toContain("<Component");
    expect(fixture.render).toContain("TargetMod.AvatarGroupTooltip");
    expect(fixture.render).toContain(".map(");
    expect(fixture.render).toContain("<img");
  });

  it("binds the compatible pagination hook only to the reviewed Watermelon table", async () => {
    const { watermelonPreviewPrimitive } = await import("../packages/studio/src/preview-watermelon-fixtures.js");
    const importer = "/vault/watermelon/data-table-11/data-table-11.tsx";
    const spec = "@/hooks/use-pagination";
    expect(watermelonPreviewPrimitive(importer, spec)).toEqual({
      sourceId: "originui", specifier: "@/registry/default/hooks/use-pagination",
    });
    expect(watermelonPreviewPrimitive(importer.replace("watermelon", "other"), spec)).toBeUndefined();
    expect(watermelonPreviewPrimitive(importer.replace("data-table-11.tsx", "other.tsx"), spec)).toBeUndefined();
    expect(watermelonPreviewPrimitive(importer, "@/hooks/use-other")).toBeUndefined();
  });

  it("retains the authored product rows and pagination for data-table-11", async () => {
    const { result, fixture } = await raw("data-table-11");
    expect(fixture.exportName).toBe("default");
    expect(fixture.props?.data).toBeUndefined();
    expect(result.html).toContain("Atlas Phone X");
    expect(result.html).toContain("Core Laptop Stand");
    expect(result.html).toContain("usePagination");
    expect(result.html.includes("/vault/originui/use-pagination/use-pagination.ts")).toBe(true);
    expect(result.html.includes("/vault/hextaui/use-pagination/use-pagination.ts")).toBe(false);
    expect(result.html).toContain("calculatePaginationRange");
    expect(result.warnings.filter(w => w.includes("use-pagination") && w.includes("stub"))).toEqual([]);
  });
});
