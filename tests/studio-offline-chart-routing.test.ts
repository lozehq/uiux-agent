import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { StyleCatalogStore } from "../packages/studio/src/catalog.js";
import { LivePreviewCompiler } from "../packages/studio/src/preview-compiler.js";
import { getLocalPreviewVendorUrl } from "../packages/studio/src/vendor-bundler.js";

const catalog = new StyleCatalogStore(fileURLToPath(new URL("../style-library/", import.meta.url)));
const compiler = new LivePreviewCompiler(catalog);

const versions = [
  ["recharts@2.15.4", "recharts-2-15-4"],
  ["recharts@3.8.0", "recharts-3-8-0"],
  ["recharts@3.11.0", "recharts-3-11-0"],
  ["@tanstack/react-table@8.21.3", "tanstack-react-table-8"],
  ["@tanstack/react-table@9.3.1", "tanstack-react-table-9"],
  ["@tanstack/react-virtual@3.14.28", "tanstack-react-virtual"],
] as const;

async function preview(id: string) {
  const detail = catalog.getComponentDetail(id, false);
  expect(detail, id).toBeTruthy();
  const result = await compiler.compileComponentPreview(detail!, {
    mode: "raw", embed: true, useLocalTailwind: true,
  });
  expect(result.compileError, id).toBeNull();
  expect(result.usedDemo).toBe(false);
  expect(result.usedComponentId).toBe(id);
  expect(result.html).not.toContain("allow-same-origin");
  return result.html;
}

describe("Studio chart and table version routing", () => {
  it.each(versions)("links the reviewed %s entry", (specifier, filename) => {
    expect(getLocalPreviewVendorUrl(specifier)).toContain(`/vendor/${filename}.mjs?v=`);
  });

  it("keeps all three chart versions distinct", () => {
    const urls = versions.slice(0, 3).map(([specifier]) => getLocalPreviewVendorUrl(specifier));
    expect(urls.every(Boolean)).toBe(true);
    expect(new Set(urls).size).toBe(3);
    expect(getLocalPreviewVendorUrl("recharts")).toBe(urls[2]);
    expect(getLocalPreviewVendorUrl("recharts@3.9.0")).toBeUndefined();
    expect(getLocalPreviewVendorUrl("recharts", ["recharts@2.15.4"])).not.toBe(urls[2]);
    expect(getLocalPreviewVendorUrl("@tanstack/react-table@7.0.0")).toBeUndefined();
    expect(getLocalPreviewVendorUrl("@tanstack/react-table/private")).toBeUndefined();
  });

  it.each(["dashboard-01", "stats-07", "stats-08", "stats-10", "stats-12"])(
    "uses the Shadcn chart runtime throughout blocks-so/%s",
    async slug => {
      const html = await preview(`blocks-so/${slug}`);
      expect(html).toContain("/vault/shadcn/chart/chart.tsx");
      expect(html).toContain("/vendor/recharts-3-8-0.mjs");
      expect(html).not.toContain("/vendor/recharts-3-11-0.mjs");
      expect(html).not.toContain("/vendor/recharts-2-15-4.mjs");
      expect(html).not.toMatch(/\/vendor\/npm-v\d+\/recharts(?:@[^/]+)?\/\+esm/);
    },
  );

  it.each([
    "blocks-so/table-05",
    "kibo-ui/table",
    "shadcn-default/dashboard-01",
    "shadcn-default/data-table-demo",
    "shadcn-new-york/dashboard-01",
    "shadcn-new-york/data-table-demo",
  ])("preserves the v8 API for %s", async id => {
    const html = await preview(id);
    expect(html).toContain("/vendor/tanstack-react-table-8.mjs");
    expect(html).not.toContain("/vendor/tanstack-react-table-9.mjs");
    expect(html).toContain("useReactTable");
    expect(html).not.toMatch(/\/vendor\/npm-v\d+\/@tanstack\/react-table(?:@[^/]+)?\/\+esm/);
  });

  it.each([
    "cossui/p-table-3",
    "cossui/p-table-4",
    "originui/comp-477",
    "originui/comp-485",
    "hextaui/data-table",
    "shadcn/dashboard-01",
    "shadcn-base-luma/dashboard-01",
    "shadcn-radix-maia/dashboard-01",
    "shadcn-aria-lyra/dashboard-01",
  ])("retains v9 APIs even when flexRender is imported by %s", async id => {
    const html = await preview(id);
    expect(html).toContain("/vendor/tanstack-react-table-9.mjs");
    expect(html).not.toContain("/vendor/tanstack-react-table-8.mjs");
    expect(html).not.toMatch(/\/vendor\/npm-v\d+\/@tanstack\/react-table(?:@[^/]+)?\/\+esm/);
  });

  it.each([
    ["shadcn-default/chart", "2-15-4"],
    ["shadcn-new-york/chart", "2-15-4"],
    ["shadcn/chart", "3-8-0"],
    ["hextaui/chart", "3-11-0"],
  ])("respects the reviewed registry version for %s", async (id, version) => {
    const html = await preview(id!);
    expect(html).toContain(`/vendor/recharts-${version}.mjs`);
    expect(html).not.toMatch(/\/vendor\/npm-v\d+\/recharts(?:@[^/]+)?\/\+esm/);
  });
});
