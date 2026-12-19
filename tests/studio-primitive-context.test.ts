import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { StyleCatalogStore } from "../packages/studio/src/catalog.js";
import { LivePreviewCompiler } from "../packages/studio/src/preview-compiler.js";
import { getReactPreviewFixture } from "../packages/studio/src/preview-fixtures.js";

const catalog = new StyleCatalogStore(fileURLToPath(new URL("../style-library/", import.meta.url)));
const compiler = new LivePreviewCompiler(catalog);
const styles = ["luma", "lyra", "maia", "mira", "nova", "rhea", "sera", "vega"];
const classic = ["shadcn", "shadcn-default", "shadcn-new-york"];
const toggleSources = [...classic, "obsidianui", "originui", ...styles.map(s => `shadcn-radix-${s}`)];
const consumers = [
  ...styles.flatMap(s => ["button-group-example", "input-group-example", "kbd-example", "preview"]
    .map(slug => `shadcn-radix-${s}/${slug}`)),
  ...["button-group-input-group", "input-group-demo", "input-group-label", "input-group-tooltip",
    "kbd-tooltip", "tooltip-demo"].map(slug => `shadcn/${slug}`),
];

async function raw(id: string) {
  const detail = catalog.getComponentDetail(id, false)!;
  expect(detail, id).toBeTruthy();
  const fixture = getReactPreviewFixture(detail);
  expect(fixture?.render, id).toBeTruthy();
  expect(getReactPreviewFixture({ ...detail, id: `unrelated/${detail.slug}`, sourceId: "unrelated" })).toBeUndefined();
  const result = await compiler.compileComponentPreview(detail, { mode: "raw", embed: true });
  expect(result.compileError, id).toBeNull();
  expect(result.usedComponentId).toBe(id);
  expect(result.usedDemo).toBe(false);
  expect(result.html).toContain("function PreviewFixture(");
  expect(result.html).not.toContain("allow-same-origin");
  return fixture!;
}

describe("Studio native primitive contexts", () => {
  it.each(toggleSources)("mounts selectable native toggle items for %s", async source => {
    const fixture = await raw(`${source}/toggle-group`);
    expect(fixture.exportName).toBe("ToggleGroup");
    expect(fixture.props?.type).toBe("single");
    expect(fixture.props?.defaultValue).toBeTruthy();
    expect(fixture.render).toContain("TargetMod.ToggleGroupItem");
  });

  it.each([...classic, "goopui-react"])("uses the tooltip exports from %s itself", async source => {
    const fixture = await raw(`${source}/tooltip`);
    const name = source === "goopui-react" ? "GoopTooltip" : "Tooltip";
    expect(fixture.exportName).toBe(name);
    for (const part of ["Provider", "Trigger", "Content"]) {
      expect(fixture.render).toContain(`TargetMod.${name}${part}`);
    }
  });

  it.each(consumers)("keeps the selected entry inside its own Radix context: %s", async id => {
    const fixture = await raw(id);
    expect(fixture.setup).toContain("radix-ui");
    expect(fixture.render).toContain(".Provider");
    expect(fixture.render).toContain("<Component");
    expect(fixture.runInDemo).toBe(true);
  });

  it.each(styles)("supplies the Base UI toaster and a repeatable notification for %s", async style => {
    const fixture = await raw(`shadcn-base-${style}/toast`);
    expect(fixture.exportName).toBe("Toaster");
    expect(fixture.render).toContain("<Component");
    expect(fixture.setup).toContain("TargetMod.useToastManager()");
    expect(fixture.setup).toContain("add({");
    expect(`${fixture.setup} ${fixture.render}`).toContain("onClick");
  });

  it("passes an actual repository and finite star count to the native GitHub link", async () => {
    const fixture = await raw("chanhdai/github-stars");
    expect(fixture.exportName).toBe("GitHubStars");
    expect(fixture.props?.repo).toMatch(/^[\w.-]+\/[\w.-]+$/);
    expect(Number.isFinite(fixture.props?.stargazersCount)).toBe(true);
    const detail = catalog.getComponentDetail("chanhdai/github-stars", false)!;
    const preview = await compiler.compileComponentPreview(detail, { mode: "raw" });
    expect(preview.html).toContain("/vault/shadcn-base-maia/tooltip/tooltip.tsx");
    expect(preview.html).not.toContain("/vault/shadcn/tooltip/tooltip.tsx");
    expect(detail.sourceFiles[0]!.content).toContain("@/components/ui/tooltip");
  });

  it.each(styles)("contains wide native button rows inside the %s example cards", async style => {
    const fixture = await raw(`shadcn-radix-${style}/button-group-example`);
    expect(fixture.render).toContain("data-preview-button-groups");
    expect(fixture.render).toContain("example-content");
    expect(fixture.render).toContain("overflow-x");
    expect(fixture.render).not.toContain("overflow-x-hidden");
    const unrelated = catalog.getComponentDetail(`shadcn-radix-${style}/kbd-example`, false)!;
    expect(getReactPreviewFixture(unrelated)?.render).not.toContain("data-preview-button-groups");
  });

  it("allows scrolling to the last input only in the embedded input-group entry", async () => {
    const detail = catalog.getComponentDetail("shadcn/input-group-demo", false)!;
    const embedded = await compiler.compileComponentPreview(detail, { mode: "raw", embed: true });
    const desktop = await compiler.compileComponentPreview(detail, { mode: "raw", embed: false });
    expect(embedded.compileError).toBeNull();
    expect(embedded.html).toContain('data-preview-layout="scroll"');
    expect(embedded.html).toContain("overflow-y: auto");
    expect(desktop.html).not.toContain('data-preview-layout="scroll"');
    const sibling = catalog.getComponentDetail("shadcn/input-group-tooltip", false)!;
    const other = await compiler.compileComponentPreview(sibling, { embed: true });
    expect(other.html).not.toContain('data-preview-layout="scroll"');
  });

  it("resolves the Kibo spinner default branch to the independent Shadcn primitive", async () => {
    const detail = catalog.getComponentDetail("kibo-ui/spinner", false)!;
    expect(detail.sourceFiles[0]!.content).toContain("@repo/shadcn-ui/components/ui/spinner");
    for (const embed of [true, false]) {
      const result = await compiler.compileComponentPreview(detail, { mode: "raw", embed });
      expect(result.compileError).toBeNull();
      expect(result.usedComponentId).toBe("kibo-ui/spinner");
      expect(result.usedDemo).toBe(false);
      expect(result.html).toContain("/vault/kibo-ui/spinner/index.tsx");
      expect(result.html).toContain("/vault/shadcn/spinner/spinner.tsx");
      expect(result.html).toContain('case "throbber"');
      expect(result.html).toContain('case "pinwheel"');
      expect(result.html).toContain('case "infinite"');
      expect(result.html).not.toContain("allow-same-origin");
    }
    expect(getReactPreviewFixture(detail)).toBeUndefined();
  });

  it("resolves the same independent spinner in the bound raw code sandbox", async () => {
    const detail = catalog.getComponentDetail("kibo-ui/spinner", false)!;
    const file = detail.sourceFiles[0]!;
    const result = await compiler.compileCustomCodePreview({
      framework: "react", previewSource: detail, mode: "raw", fileName: file.fileName, code: file.content,
    });
    expect(result.compileError).toBeNull();
    expect(result.html).toContain("/vault/shadcn/spinner/spinner.tsx");
    expect(result.usedDemo).toBe(false);
  });

  it("brings a keyboard-focused suggestion into the narrow scroll container", async () => {
    const fixture = await raw("assistant-ui/follow-up-suggestions");
    const source = `${fixture.setup} ${fixture.render}`;
    expect(source).toContain("onFocusCapture");
    expect(source).toMatch(/scrollIntoView|scrollBy|scrollTo/);
  });
});
