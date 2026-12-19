import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { StyleCatalogStore } from "../packages/studio/src/catalog.js";
import { LivePreviewCompiler } from "../packages/studio/src/preview-compiler.js";
import { getReactPreviewFixture } from "../packages/studio/src/preview-fixtures.js";
import { getLocalPreviewVendorUrl } from "../packages/studio/src/vendor-bundler.js";

const catalog = new StyleCatalogStore(fileURLToPath(new URL("../style-library/", import.meta.url)));
const compiler = new LivePreviewCompiler(catalog);

const legacySources = ["shadcn-default", "shadcn-new-york", "obsidianui"];
const legacyConsumers = [
  ...legacySources.map(source => `${source}/resizable`),
  ...["shadcn-default", "shadcn-new-york"].flatMap(source =>
    ["resizable-demo", "resizable-demo-with-handle", "resizable-handle", "resizable-vertical"]
      .map(slug => `${source}/${slug}`)),
];

const modernConsumers = [
  "shadcn/resizable",
  "hextaui/resizable",
  "goopui-react/resizable",
  ...["aria", "base", "radix"].flatMap(family =>
    ["luma", "lyra", "maia", "mira", "nova", "rhea", "sera", "vega"]
      .map(style => `shadcn-${family}-${style}/resizable`)),
];

async function compile(id: string) {
  const detail = catalog.getComponentDetail(id, false)!;
  expect(detail, id).toBeTruthy();
  const original = detail.sourceFiles.map(file => file.content);
  const result = await compiler.compileComponentPreview(detail, {
    mode: "raw", embed: true, useLocalTailwind: true,
  });
  expect(result.compileError, id).toBeNull();
  expect(result.usedComponentId).toBe(id);
  expect(result.usedDemo).toBe(false);
  expect(result.html).not.toContain("allow-same-origin");
  expect(result.html).not.toContain("allow-forms");
  expect(result.html).not.toContain("/vendor/npm-v5/react-resizable-panels/");
  expect(detail.sourceFiles.map(file => file.content)).toEqual(original);
  return result.html;
}

describe("Studio independent resizable panel generations", () => {
  it("keeps legacy and modern runtime URLs distinct", () => {
    const modern = getLocalPreviewVendorUrl("react-resizable-panels");
    const legacy = getLocalPreviewVendorUrl("react-resizable-panels@3.0.6");
    expect(modern).toContain("/vendor/react-resizable-panels.mjs?v=");
    expect(legacy).toContain("/vendor/react-resizable-panels-3.mjs?v=");
    expect(legacy).not.toBe(modern);
    expect(getLocalPreviewVendorUrl("resizable-panels-legacy")).toBeUndefined();
    expect(getLocalPreviewVendorUrl("react-resizable-panels@2.0.0")).toBeUndefined();
    expect(getLocalPreviewVendorUrl("react-resizable-panels/internal")).toBeUndefined();
  });

  it.each(legacyConsumers)("uses the original PanelGroup API for %s", async id => {
    const html = await compile(id);
    expect(html).toContain("/vendor/react-resizable-panels-3.mjs");
    expect(html).not.toContain("/vendor/react-resizable-panels.mjs");
    expect(html).toContain("PanelGroup");
    expect(html).toContain("PanelResizeHandle");
  });

  it.each(modernConsumers)("preserves the current Group API for %s", async id => {
    const html = await compile(id);
    expect(html).toContain("/vendor/react-resizable-panels.mjs");
    expect(html).not.toContain("/vendor/react-resizable-panels-3.mjs");
  });

  it.each(legacySources)("assembles native legacy panel children for %s", source => {
    const detail = catalog.getComponentDetail(`${source}/resizable`, false)!;
    const fixture = getReactPreviewFixture(detail);
    expect(fixture?.exportName).toBe("ResizablePanelGroup");
    expect(fixture?.props?.direction).toBe("horizontal");
    expect(fixture?.render).toContain("TargetMod.ResizablePanel");
    expect(fixture?.render).toContain("TargetMod.ResizableHandle");
    expect(fixture?.render).toContain("defaultSize={36}");
    expect(fixture?.render).toContain("minSize={20}");
    expect(fixture?.render).not.toContain('defaultSize="36%"');
    expect(getReactPreviewFixture({
      ...detail, id: "unrelated/resizable", sourceId: "unrelated",
    })).toBeUndefined();
  });

  it("does not route unrelated custom code to the legacy panel runtime", async () => {
    const result = await compiler.compileCustomCodePreview({
      framework: "react",
      code: `import * as Panels from "react-resizable-panels";
        export default function Custom() {
          return <Panels.Group orientation="horizontal">
            <Panels.Panel>First</Panels.Panel>
            <Panels.Separator />
            <Panels.Panel>Second</Panels.Panel>
          </Panels.Group>;
        }`,
    });
    expect(result.compileError).toBeNull();
    expect(result.html).toContain("/vendor/react-resizable-panels.mjs");
    expect(result.html).not.toContain("/vendor/react-resizable-panels-3.mjs");
  });
});
