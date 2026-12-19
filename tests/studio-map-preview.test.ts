import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { StyleCatalogStore } from "../packages/studio/src/catalog.js";
import { LivePreviewCompiler } from "../packages/studio/src/preview-compiler.js";
import { getReactPreviewFixture } from "../packages/studio/src/preview-fixtures.js";

const catalog = new StyleCatalogStore(fileURLToPath(new URL("../style-library/", import.meta.url)));
const compiler = new LivePreviewCompiler(catalog);

const affected = {
  spectrumui: [
    "ask-docs-footer", "careers-footer", "dark-matrix", "diff-view", "link-search-footer",
    "mega-sitemap-footer", "minimal-footer", "neural-grid-footer", "newsletter-footer",
    "region-picker-footer", "release-feed-footer", "sales-cta-footer", "social-proof-footer",
    "token-stream-footer", "trust-center-footer", "wordmark-spotlight-footer",
  ],
  "assistant-ui": [
    "elements-comparison-card", "elements-cost-meter", "elements-elicitation-form",
    "elements-feedback-dialog", "elements-launcher-bubble", "elements-map-answer",
    "elements-model-picker", "elements-permission-grant", "elements-question-flow",
    "elements-schedule-card", "elements-settings-panel", "elements-speaker-identity",
    "elements-subagent-list", "elements-thread-list",
  ],
  beui: ["candlestick-chart", "knockout-bracket", "table", "table-async", "table-editable"],
  devl: ["docs-layout", "filter-bar", "intake-survey", "mega-footer", "pricing-table", "triage-desk"],
  "cult-ui": ["bg-animated-gradient", "collab-toolbar"],
  prestigeui: ["footer-wordmark", "marquee-rows"],
  aceternity: ["floating-navbar"],
  chanhdai: ["work-experience"],
  crucibleui: ["semaphore"],
  tuffui: ["agent-console", "chart-card", "data-table", "delivery-heatmap", "form-card", "slot-picker", "source-list", "usage-summary"],
};

const ids = Object.entries(affected).flatMap(([source, slugs]) => slugs.map(slug => `${source}/${slug}`));
function fixtureFor(id: string) {
  const detail = catalog.getComponentDetail(id, false)!;
  expect(detail, id).toBeTruthy();
  const fixture = getReactPreviewFixture(detail);
  expect(fixture, id).toBeDefined();
  return fixture!;
}

describe("Studio raw collection data regressions", () => {
  it.each(ids)("mounts the selected native export for %s without a paired demo", async id => {
    const detail = catalog.getComponentDetail(id, true)!;
    const fixture = fixtureFor(id);
    expect(fixture.exportName, id).toBeTruthy();
    expect(getReactPreviewFixture({ ...detail, sourceId: "unrelated", id: `unrelated/${detail.slug}` })).toBeUndefined();
    const result = await compiler.compileComponentPreview(detail, { mode: "raw", embed: true });
    expect(result.compileError, id).toBeNull();
    expect(result.usedComponentId).toBe(id);
    expect(result.usedDemo).toBe(false);
    expect(result.html).toContain(`FIXTURE_EXPORT = ${JSON.stringify(fixture.exportName)}`);
    expect(result.html).not.toContain("FIXTURE_PROPS = null;");
  });

  it("supplies nested links instead of generic flat menu entries", () => {
    for (const [id, key] of [
      ["spectrumui/minimal-footer", "clusters"],
      ["spectrumui/link-search-footer", "groups"],
      ["devl/mega-footer", "columns"],
    ] as const) {
      const groups = fixtureFor(id).props?.[key] as { title: string; links: { label: string; href: string }[] }[];
      expect(groups.length).toBeGreaterThan(0);
      for (const group of groups) {
        expect(group.title).toBeTruthy();
        expect(group.links.length).toBeGreaterThan(0);
        expect(group.links.every(link => link.label && link.href)).toBe(true);
      }
    }
    const columns = fixtureFor("spectrumui/mega-sitemap-footer").props?.columns as { groups: { links: unknown[] }[] }[];
    expect(columns.length).toBeGreaterThan(0);
    expect(columns.every(c => c.groups.length && c.groups.every(g => g.links.length))).toBe(true);
  });

  it("matches each table column to a real sample row field", () => {
    for (const slug of ["table", "table-async", "table-editable"]) {
      const props = fixtureFor(`beui/${slug}`).props as { columns: { key: string }[]; data: Record<string, unknown>[] };
      expect(props.columns.length).toBeGreaterThan(0);
      expect(props.data.length).toBeGreaterThan(0);
      for (const row of props.data) {
        expect(row.id).toBeTruthy();
        for (const column of props.columns) expect(row).toHaveProperty(column.key);
      }
    }
  });

  it("provides valid MM.YYYY employment periods for current and completed roles", () => {
    const props = fixtureFor("chanhdai/work-experience").props as {
      experiences: { positions: { employmentPeriod: { start: string; end?: string } }[] }[];
    };
    const periods = props.experiences.flatMap(company => company.positions.map(position => position.employmentPeriod));
    expect(periods.some(period => !period.end)).toBe(true);
    expect(periods.some(period => period.end)).toBe(true);
    const monthIndex = (value: string) => {
      expect(value).toMatch(/^(0[1-9]|1[0-2])\.[0-9]{4}$/);
      const [month, year] = value.split(".").map(Number);
      return year! * 12 + month! - 1;
    };
    for (const period of periods) {
      const start = monthIndex(period.start);
      if (period.end) expect(monthIndex(period.end)).toBeGreaterThanOrEqual(start);
    }
  });

  it("keeps nested experience, survey, pricing and triage data usable", () => {
    for (const [id, key, nested] of [
      ["chanhdai/work-experience", "experiences", "positions"],
      ["devl/intake-survey", "questions", "options"],
      ["devl/pricing-table", "plans", "highlights"],
      ["devl/triage-desk", "items", "body"],
    ] as const) {
      const list = fixtureFor(id).props?.[key] as Record<string, unknown[]>[];
      expect(list.length, id).toBeGreaterThan(0);
      expect(list.every(item => Array.isArray(item[nested]) && item[nested]!.length > 0), id).toBe(true);
    }
  });
});
