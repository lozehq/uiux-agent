import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { StyleCatalogStore } from "../packages/studio/src/catalog.js";
import { LivePreviewCompiler } from "../packages/studio/src/preview-compiler.js";
import { getReactPreviewFixture } from "../packages/studio/src/preview-fixtures.js";

const catalog = new StyleCatalogStore(fileURLToPath(new URL("../style-library/", import.meta.url)));
const compiler = new LivePreviewCompiler(catalog);
const slugs = ["dashboard-01", "sidebar-01", "sidebar-02", "sidebar-03", "sidebar-05", "sidebar-06"];

async function preview(slug: string, embed = true) {
  const id = `blocks-so/${slug}`;
  const detail = catalog.getComponentDetail(id, false)!;
  expect(detail, id).toBeTruthy();
  const result = await compiler.compileComponentPreview(detail, { mode: "raw", embed });
  expect(result.compileError, id).toBeNull();
  expect(result.usedDemo).toBe(false);
  expect(result.usedComponentId).toBe(id);
  expect(result.warnings.filter(message => message.includes("fallback stub")), id).toEqual([]);
  expect(result.html).not.toContain("allow-same-origin");
  return { detail, result };
}

describe("Studio Blocks.so native preview compatibility", () => {
  it.each(slugs)("keeps the authored entry and native sidebar context for %s", async slug => {
    const { detail, result } = await preview(slug);
    const fixture = getReactPreviewFixture(detail)!;
    expect(fixture.entryFile).toBe(["sidebar-01", "sidebar-02", "sidebar-03"].includes(slug) ? "index.tsx" : "page.tsx");
    expect(result.html).toContain(`/vault/blocks-so/${slug}/${fixture.entryFile}`);
    expect(result.html).toContain("SidebarProvider");
    expect(result.html).not.toContain("document.cookie = `${SIDEBAR_COOKIE_NAME}");
  });

  it("uses the Base UI toggle group for the dashboard's array-valued period", async () => {
    const { detail, result } = await preview("dashboard-01");
    const header = detail.sourceFiles.find(file => file.fileName === "dashboard-header.tsx")!;
    expect(header.content).toContain("value={[period]}");
    expect(result.html).toContain("/vault/shadcn-base-maia/toggle-group/");
    expect(result.html).not.toContain("/vault/shadcn/toggle-group/");
    expect(result.html).toContain("Chart period");
    expect(result.html).toContain("New customers");
  });

  it("loads Toggle and ToggleGroup from the same local vendor graph", async () => {
    const { result } = await preview("dashboard-01", false);
    for (const name of ["toggle", "toggle-group"]) {
      expect(result.html).toContain(`/vendor/base-ui-${name}.mjs`);
      expect(result.html).not.toContain(`/@base-ui/react/${name}/+esm`);
    }
  });

  it.each(["sidebar-01", "sidebar-02", "sidebar-03", "sidebar-05", "sidebar-06"])("provides the native menu group for standalone labels in %s", async slug => {
    const { detail, result } = await preview(slug);
    expect(result.html).toContain("/vendor/base-ui-menu.mjs");
    expect(result.html).toContain("data-preview-menu-group");
    expect(detail.sourceFiles.every(file => !file.content.includes("data-preview-menu-group"))).toBe(true);
  });

  it("preserves the render-prop avatar trigger in the first sidebar", async () => {
    const { detail, result } = await preview("sidebar-01");
    const footer = detail.sourceFiles.find(file => file.fileName === "nav-footer.tsx")!;
    expect(footer.content).toContain("render={<Avatar");
    expect(result.html).toContain("/vault/shadcn-base-maia/dropdown-menu/");
    expect(result.html).toContain("/vault/shadcn-base-maia/avatar/");
    expect(result.html).not.toContain("/vault/shadcn/dropdown-menu/");
    expect(result.html).toContain("Open edit menu");
  });

  it.each(["sidebar-02", "sidebar-03"])("provides a reachable native mobile trigger for %s", async slug => {
    const { detail, result } = await preview(slug);
    const original = detail.sourceFiles.find(file => file.fileName === "index.tsx")!;
    expect(original.content).toContain("<DashboardSidebar");
    expect(original.content).not.toContain("data-preview-mobile-trigger");
    expect(result.html).toContain("data-preview-mobile-trigger");
    expect(result.html).toContain("SidebarTrigger");
    expect(result.html).not.toContain("dispatchEvent(new KeyboardEvent");
  });

  it.each(["sidebar-01", "sidebar-02", "sidebar-03", "sidebar-05", "sidebar-06", "dashboard-01"])("serves local preview portraits without changing %s source files", async slug => {
    const { detail, result } = await preview(slug);
    const original = detail.sourceFiles.map(file => file.content).join("\n");
    expect(original).toMatch(/avatar-01\.png|avatars\/0[123]\.png|i\.pravatar\.cc/);
    expect(result.html).not.toMatch(/["']\/avatar-01\.png["']|["']\/avatars\/0[123]\.png["']|https:\/\/i\.pravatar\.cc\/96\?img=47/);
    expect(result.html).toContain("data:image/svg+xml,");
    expect(catalog.getComponentDetail(detail.id, false)!.sourceFiles.map(file => file.content).join("\n")).toBe(original);
  });

  it.each(["sidebar-02", "sidebar-03"])("positions %s notifications within the mobile viewport while preserving desktop placement", async slug => {
    const { detail, result } = await preview(slug);
    const original = detail.sourceFiles.find(file => file.fileName === "nav-notifications.tsx")!;
    expect(original.content).toContain('side="right"');
    expect(result.html).toContain("data-preview-notifications");
    expect(result.html).toContain("max-w-[calc(100dvw-1rem)]");
    expect(result.html).toMatch(/side:\s*\w+\s*\?\s*"bottom"\s*:\s*"right"/);
    expect(result.html).toContain("data-preview-menu-group");
    expect(result.html).toContain("View all notifications");
    expect(original.content).not.toContain("data-preview-notifications");
  });

  it("keeps notification positioning isolated from team menus", async () => {
    for (const slug of ["sidebar-01", "sidebar-05", "sidebar-06", "dashboard-01"]) {
      const { result } = await preview(slug);
      expect(result.html).not.toContain("data-preview-notifications");
    }
  });

  it("keeps both native columns reachable in narrow double-sidebar previews", async () => {
    for (const embed of [true, false]) {
      const { result } = await preview("sidebar-05", embed);
      expect(result.html).toContain("data-preview-double-sidebar");
      expect(result.html).toContain("overflow-x-auto");
      expect(result.html).toContain("Overview");
      expect(result.html).toContain("Repositories");
    }
  });

  it("does not redirect unrelated shadcn primitives or inject Blocks.so layout adapters", async () => {
    const detail = catalog.getComponentDetail("shadcn-radix-maia/sidebar-09", false)!;
    const result = await compiler.compileComponentPreview(detail, { embed: true });
    expect(result.compileError).toBeNull();
    expect(result.html).not.toContain("/vault/shadcn-base-maia/");
    expect(result.html).not.toContain("data-preview-double-sidebar");
    expect(result.html).not.toContain("data-preview-mobile-trigger");
    const custom = await compiler.compileCustomCodePreview({
      framework: "react",
      code: 'export default function Example(){return <img src="/avatar-01.png" alt="Original" />}',
    });
    expect(custom.html).toContain("/avatar-01.png");
  });
});
