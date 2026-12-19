import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { StyleCatalogStore } from "../packages/studio/src/catalog.js";
import { LivePreviewCompiler } from "../packages/studio/src/preview-compiler.js";
import { getReactPreviewFixture } from "../packages/studio/src/preview-fixtures.js";

const catalog = new StyleCatalogStore(fileURLToPath(new URL("../style-library/", import.meta.url)));
const compiler = new LivePreviewCompiler(catalog);
const styles = ["luma", "lyra", "maia", "mira", "nova", "rhea", "sera", "vega"];
const slugs = [
  "dashboard-01", "sidebar", "sidebar-07", "sidebar-08", "sidebar-09", "sidebar-16",
  "sidebar-icon-example", "sidebar-inset-example", "tooltip", "tooltip-example",
];

describe("Studio raw Radix preview contexts", () => {
  it.each(styles)("provides native contexts for the ten affected %s entries without loading paired demos", async style => {
    for (const slug of slugs) {
      const id = `shadcn-radix-${style}/${slug}`;
      const detail = catalog.getComponentDetail(id, false)!;
      expect(detail, id).toBeTruthy();
      const fixture = getReactPreviewFixture(detail);
      expect(fixture?.render, id).toBeTruthy();
      if (detail.kind === "example") expect(fixture?.runInDemo, id).toBe(true);
      if (slug === "sidebar") {
        expect(fixture?.render).toContain("TargetMod.SidebarProvider");
        expect(fixture?.render).toContain("TargetMod.SidebarTrigger");
      } else if (slug === "tooltip") {
        expect(fixture?.render).toContain("TargetMod.TooltipProvider");
        expect(fixture?.render).toContain("TargetMod.TooltipTrigger");
        expect(fixture?.render).toContain("TargetMod.TooltipContent");
      } else {
        expect(fixture?.setup).toContain("radix-ui");
        expect(fixture?.render).toContain(".Provider");
        expect(fixture?.render).not.toContain("SidebarProvider");
      }
      expect(fixture?.render, id).toContain("<Component");
      const preview = await compiler.compileComponentPreview(detail, { mode: "raw", embed: true });
      expect(preview.compileError, id).toBeNull();
      expect(preview.usedComponentId).toBe(id);
      expect(preview.usedDemo).toBe(false);
      expect(preview.html, id).toContain("function PreviewFixture(");
      expect(preview.warnings.filter(w => w.includes("fallback stub")), id).toEqual([]);
    }
  }, 30000);

  it.each(["shadcn-base-maia/sidebar-09", "shadcn-aria-maia/sidebar-09", "shadcn-radix-maia/sidebar-01", "shadcn-radix-maia/button"])("does not inject the Radix adapter into %s", id => {
    const record = catalog.getComponentRecord(id)!;
    expect(record).toBeTruthy();
    expect(getReactPreviewFixture(record)?.render ?? "").not.toMatch(/TooltipProvider|SidebarProvider|RadixTooltip/);
  });

  it.each(styles)("keeps %s sidebar state local to the sandbox without writing cookies", async style => {
    for (const slug of ["sidebar", "sidebar-07", "sidebar-09", "dashboard-01"]) {
      const detail = catalog.getComponentDetail(`shadcn-radix-${style}/${slug}`, false)!;
      const preview = await compiler.compileComponentPreview(detail, { mode: "raw" });
      expect(preview.compileError).toBeNull();
      expect(preview.html).not.toContain("document.cookie = `${SIDEBAR_COOKIE_NAME}");
      expect(preview.html).toContain("toggleSidebar");
      expect(preview.html).toContain("setOpenMobile");
      expect(preview.html).not.toContain("allow-same-origin");
    }
    const original = catalog.getComponentDetail(`shadcn-radix-${style}/sidebar`, false)!;
    expect(original.sourceFiles[0]!.content).toContain("document.cookie = `${SIDEBAR_COOKIE_NAME}");
  });

  it.each(styles)("provides local sample avatars for %s without changing catalog files", async style => {
    for (const slug of ["dashboard-01", "sidebar-07", "sidebar-08", "sidebar-09", "sidebar-12", "sidebar-15", "sidebar-16", "sidebar-icon-example"]) {
      const detail = catalog.getComponentDetail(`shadcn-radix-${style}/${slug}`, false)!;
      const preview = await compiler.compileComponentPreview(detail, { embed: true });
      expect(preview.compileError, detail.id).toBeNull();
      expect(preview.html, detail.id).not.toContain('"/avatars/shadcn.jpg"');
      expect(preview.html, detail.id).toContain("data:image/svg+xml,");
      expect(detail.sourceFiles.some(file => file.content.includes('/avatars/shadcn.jpg')), detail.id).toBe(true);
    }
  });

  it.each(styles)("gives long %s gallery previews a top-aligned scrollable stage only when embedded", async style => {
    for (const slug of ["dashboard-01", "sidebar-07", "sidebar-08", "sidebar-inset-example", "tooltip-example"]) {
      const detail = catalog.getComponentDetail(`shadcn-radix-${style}/${slug}`, false)!;
      const embedded = await compiler.compileComponentPreview(detail, { embed: true });
      const desktop = await compiler.compileComponentPreview(detail, { embed: false });
      expect(embedded.compileError).toBeNull();
      expect(embedded.html).toContain('data-preview-layout="scroll"');
      expect(embedded.html).toContain("overflow-y: auto");
      expect(embedded.html).not.toContain('id="root" class="w-full h-full flex items-center justify-center overflow-hidden"');
      expect(desktop.html).not.toContain('data-preview-layout="scroll"');
    }
  });

  it("keeps non-Radix source edits and unrelated gallery previews untouched", async () => {
    const detail = catalog.getComponentDetail("shadcn-base-maia/sidebar-09", false)!;
    const preview = await compiler.compileComponentPreview(detail, { embed: true });
    expect(preview.html).not.toContain('data-preview-layout="scroll"');
    const tooltip = catalog.getComponentDetail("shadcn-radix-maia/tooltip", false)!;
    const simple = await compiler.compileComponentPreview(tooltip, { embed: true });
    expect(simple.html).not.toContain('data-preview-layout="scroll"');
    const custom = await compiler.compileCustomCodePreview({
      framework: "react", code: 'export default function Sample(){return <img src="/avatars/shadcn.jpg" alt="Unrelated" />}',
    });
    expect(custom.html).toContain("/avatars/shadcn.jpg");
  });

  it("keeps the same context in the bound raw code sandbox", async () => {
    const detail = catalog.getComponentDetail("shadcn-radix-maia/tooltip", false)!;
    const file = detail.sourceFiles[0]!;
    const preview = await compiler.compileCustomCodePreview({
      previewSource: detail, fileName: file.fileName, code: file.content, framework: "react", mode: "raw",
    });
    expect(preview.compileError).toBeNull();
    expect(preview.usedDemo).toBe(false);
    expect(preview.html).toContain("function PreviewFixture(");
    expect(preview.html).toContain("TooltipTrigger");
  });
});
