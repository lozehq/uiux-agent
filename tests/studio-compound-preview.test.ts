import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { StyleCatalogStore } from "../packages/studio/src/catalog.js";
import { LivePreviewCompiler } from "../packages/studio/src/preview-compiler.js";
import { getReactPreviewFixture } from "../packages/studio/src/preview-fixtures.js";

const catalog = new StyleCatalogStore(fileURLToPath(new URL("../style-library/", import.meta.url)));
const compiler = new LivePreviewCompiler(catalog);
const styles = ["luma", "lyra", "maia", "mira", "nova", "rhea", "sera", "vega"];
const sources = ["aria", "base", "radix"].flatMap(family =>
  styles.map(style => `shadcn-${family}-${style}`),
);

async function checkPreview(id: string) {
  const detail = catalog.getComponentDetail(id, false)!;
  expect(detail, id).toBeTruthy();
  const fixture = getReactPreviewFixture(detail);
  expect(fixture, id).toBeDefined();
  const result = await compiler.compileComponentPreview(detail, { embed: true, mode: "raw" });
  expect(result.compileError, id).toBeNull();
  expect(result.usedComponentId, id).toBe(id);
  expect(result.usedDemo, id).toBe(false);
  expect(result.html).not.toContain("allow-same-origin");
  return { detail, fixture: fixture!, result };
}

describe("Studio native compound component previews", () => {
  it.each([...sources, "goopui-react"])("mounts %s resizable panels with their own group", async source => {
    const { fixture, result } = await checkPreview(`${source}/resizable`);
    const prefix = source === "goopui-react" ? "Goop" : "";
    expect(fixture.exportName).toBe(`${prefix}ResizablePanelGroup`);
    expect(fixture.render).toContain("<Component");
    expect(fixture.render).toContain(`TargetMod.${prefix}ResizablePanel`);
    expect(fixture.render).toContain(`TargetMod.${prefix}ResizableHandle`);
    expect(result.html).toContain("function PreviewFixture(");
  });

  it.each(sources)("mounts %s message scrollers with native context and messages", async source => {
    const { fixture, result } = await checkPreview(`${source}/message-scroller`);
    expect(fixture.exportName).toBe("MessageScroller");
    expect(fixture.render).toContain("TargetMod.MessageScrollerProvider");
    expect(fixture.render).toContain("TargetMod.MessageScrollerViewport");
    expect(fixture.render).toContain("TargetMod.MessageScrollerContent");
    expect(fixture.render).toContain("TargetMod.MessageScrollerItem");
    expect(fixture.render).toContain("TargetMod.MessageScrollerButton");
    expect((fixture.props?.messages as string[]).length).toBeGreaterThan(1);
    expect(result.html).toContain("function PreviewFixture(");
  });

  it.each([...sources, "shadcn-default", "shadcn-new-york", "shadcn", "cossui", "goopui-react", "obsidianui"])("provides %s sidebar context with native controls and sandbox-local state", async source => {
    const { fixture, result, detail } = await checkPreview(`${source}/sidebar`);
    const prefix = source === "goopui-react" ? "Goop" : "";
    expect(fixture.exportName).toBe(`${prefix}Sidebar`);
    expect(fixture.render).toContain(`TargetMod.${prefix}SidebarProvider`);
    expect(fixture.render).toContain(`TargetMod.${prefix}SidebarTrigger`);
    expect(fixture.render).toContain("<Component");
    expect(result.html).not.toContain("document.cookie = `${SIDEBAR_COOKIE_NAME}");
    expect(result.html).not.toContain("await cookieStore.set({");
    expect(detail.sourceFiles.some(file => file.content.includes("SIDEBAR_COOKIE_NAME"))).toBe(true);
  });

  it.each([
    ["dashboard-01", "page.tsx"],
    ["sidebar-01", "index.tsx"],
    ["sidebar-02", "index.tsx"],
    ["sidebar-03", "index.tsx"],
    ["sidebar-05", "page.tsx"],
    ["sidebar-06", "page.tsx"],
  ] as const)("uses the authored blocks-so/%s entry, not an internal child", async (slug, fileName) => {
    const id = `blocks-so/${slug}`;
    const { detail, fixture, result } = await checkPreview(id);
    expect(fixture.entryFile).toBe(fileName);
    const entry = detail.sourceFiles.find(file => file.fileName === fileName);
    expect(entry?.content).toContain("<SidebarProvider");
    expect(result.html).toContain(`/vault/${id}/${fileName}`);
    expect(result.html).toContain("SidebarProvider");
    expect(result.warnings.filter(w => w.includes("fallback stub")), id).toEqual([]);
  });

  it("binds the Assistant UI thread sidebar to its native sidebar context", async () => {
    const { fixture, result } = await checkPreview("assistant-ui/threadlist-sidebar");
    expect(fixture.exportName).toBe("ThreadListSidebar");
    expect(fixture.setup).toContain("SidebarProvider");
    expect(fixture.render).toContain("<Component");
    expect(result.html).toContain("function PreviewFixture(");
  });

  it("does not match unrelated sources with identical slugs", () => {
    for (const slug of ["sidebar", "resizable", "message-scroller"]) {
      const source = catalog.getComponentRecord(`shadcn-base-maia/${slug}`)!;
      expect(getReactPreviewFixture({ ...source, id: `unrelated/${slug}`, sourceId: "unrelated" })).toBeUndefined();
    }
  });
});
