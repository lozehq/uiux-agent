import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { StyleCatalogStore } from "../packages/studio/src/catalog.js";
import { LivePreviewCompiler } from "../packages/studio/src/preview-compiler.js";
import { getReactPreviewFixture } from "../packages/studio/src/preview-fixtures.js";

const catalog = new StyleCatalogStore(fileURLToPath(new URL("../style-library/", import.meta.url)));
const compiler = new LivePreviewCompiler(catalog);
const pages = [
  ["business-management", "timelineView.tsx"],
  ["business-operations-dashboard", "invoicesPageView.tsx"],
  ["capitalio-dashboard", "dashboard-page.tsx"],
  ["e-commerce-dashboard", "dashboardView.tsx"],
  ["incident-management", "activeStreamViews.tsx"],
  ["invoice-generator-dashboard", "invoicePageView.tsx"],
  ["invoice-manager-dashboard", "invoiceManagerView.tsx"],
  ["issue-tracking", "queue-view.tsx"],
  ["lead-dashboard", "kanbanBoardView.tsx"],
  ["mail-dashboard", "inboxView.tsx"],
  ["payment-operations-dashboard", "dashboardView.tsx"],
  ["project-management-dashboard", "settingsView.tsx"],
  ["task-management-dashboard", "tasksPageView.tsx"],
  ["workflow-management-dashboard", "dashboardView.tsx"],
] as const;

async function preview(slug: string) {
  const id = `watermelon/${slug}`;
  const detail = catalog.getComponentDetail(id, false)!;
  expect(detail, id).toBeTruthy();
  const fixture = getReactPreviewFixture(detail);
  expect(fixture?.render, id).toBeTruthy();
  expect(getReactPreviewFixture({ ...detail, id: `unrelated/${slug}`, sourceId: "unrelated" })).toBeUndefined();
  const result = await compiler.compileComponentPreview(detail, { embed: true, mode: "raw" });
  expect(result.compileError, id).toBeNull();
  expect(result.usedComponentId).toBe(id);
  expect(result.usedDemo).toBe(false);
  expect(result.html).toContain("function PreviewFixture(");
  expect(result.html).not.toContain(`/vault/${id}/demo.tsx`);
  expect(result.html).not.toContain("allow-same-origin");
  expect(result.html).not.toContain("document.cookie = `${SIDEBAR_COOKIE_NAME}");
  return { detail, fixture: fixture!, html: result.html };
}

describe("Watermelon raw preview composition", () => {
  it.each(pages)("mounts the original %s layout and its business view", async (slug, view) => {
    const { fixture, html } = await preview(slug);
    expect(fixture.entryFile).toMatch(/^dashboard(?:Layout|-layout)\.tsx$/);
    expect(html).toContain(`/vault/watermelon/${slug}/${fixture.entryFile}`);
    expect(html).toContain(`/vault/watermelon/${slug}/${view}`);
    expect(html).toContain("SidebarProvider");
    expect(html).toContain('data-preview-layout="scroll"');
    if (slug === "business-management" || slug === "incident-management") {
      expect(fixture.setup).toContain("MemoryRouter");
    }
    if (slug === "capitalio-dashboard") {
      expect(html).toContain("DashboardNavigationProvider");
      expect(html).toContain("/vault/watermelon/capitalio-dashboard/analytics-page.tsx");
    }
    if (slug === "mail-dashboard") expect(html).toContain("/vault/watermelon/mail-dashboard/inboxLayout.tsx");
    if (slug === "invoice-generator-dashboard") expect(html).toContain("onTogglePreview");
  }, 30000);

  it("resolves the invoice manager's compound pagination and header popover without replacing native Watermelon entries", async () => {
    const { detail, html } = await preview("invoice-manager-dashboard");
    expect(html).toContain("/vault/shadcn/pagination/pagination.tsx");
    expect(html).toContain("/vault/shadcn/popover/popover.tsx");
    expect(html).toContain("PaginationContent");
    expect(html).toContain("PopoverDescription");
    expect(html).toContain("Invoice Manager");
    expect(detail.sourceFiles.find(f => f.fileName === "invoiceManagerView.tsx")?.content)
      .toContain("@/components/ui/pagination");
    expect(detail.sourceFiles.find(f => f.fileName === "site-header.tsx")?.content)
      .toContain("@/components/ui/popover");
    for (const slug of ["pagination", "popover"]) {
      const original = catalog.getComponentDetail(`watermelon/${slug}`, false)!;
      const result = await compiler.compileComponentPreview(original, { mode: "raw" });
      expect(result.compileError, slug).toBeNull();
      expect(result.usedComponentId).toBe(original.id);
      expect(result.html).toContain(`/vault/watermelon/${slug}/${slug}.tsx`);
      expect(result.html).not.toContain(`/vault/shadcn/${slug}/${slug}.tsx`);
    }
  });

  it.each([
    ["business-management", ["/avatars/sophie.jpg", "/avatars/ryan.jpg", "/avatars/mina.jpg", "/avatars/david.jpg", "/avatars/james.jpg"]],
    ["business-operations-dashboard", ["/avatars/lily.jpg"]],
    ["incident-management", ["/logo.png", "/avatars/stephen.jpg"]],
    ["mail-dashboard", ["/avatars/shadcn.jpg"]],
    ["payment-operations-dashboard", ["/avatars/vansh.jpg"]],
  ] as const)("supplies local images for %s without modifying the catalog", async (slug, paths) => {
    const { detail, html } = await preview(slug);
    for (const path of paths) {
      expect(detail.sourceFiles.some(file => file.content.includes(path)), path).toBe(true);
      expect(html.includes(path), path).toBe(false);
    }
    expect(html.includes("data:image/svg+xml,"), slug).toBe(true);
  });

  it("does not replace unrelated image URLs in custom source", async () => {
    const result = await compiler.compileCustomCodePreview({
      framework: "react",
      code: 'export default function Sample(){return <div><img src="/avatars/sophie.jpg"/><img src="/logo.png"/></div>}',
    });
    expect(result.compileError).toBeNull();
    expect(result.html).toContain("/avatars/sophie.jpg");
    expect(result.html).toContain("/logo.png");
  });

  it("keeps the original sidebar source intact and state local to the preview", async () => {
    const { fixture, detail, html } = await preview("sidebar");
    expect(fixture.exportName).toBe("Sidebar");
    expect(fixture.render).toContain("TargetMod.SidebarProvider");
    expect(fixture.render).toContain("TargetMod.SidebarTrigger");
    expect(html).toContain("setOpenMobile");
    expect(detail.sourceFiles.some(f => f.content.includes("document.cookie = `${SIDEBAR_COOKIE_NAME}"))).toBe(true);
  });

  it("provides a local router to the native link badge", async () => {
    const { fixture, html } = await preview("badge-03");
    expect(fixture.setup).toContain("MemoryRouter");
    expect(html).toContain("aliimam.in");
    expect(html).not.toContain('data-preview-layout="scroll"');
  });

  it("mounts native single-select theme toggles", async () => {
    const { fixture } = await preview("theme-toggler");
    expect(fixture.exportName).toBe("ToggleGroup");
    expect(fixture.props?.type).toBe("single");
    expect(fixture.setup).toContain("TargetMod.ToggleGroupItem");
    expect(fixture.setup).toContain("onValueChange");
  });
});
