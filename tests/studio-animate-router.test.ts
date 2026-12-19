import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { StyleCatalogStore } from "../packages/studio/src/catalog.js";
import { LivePreviewCompiler } from "../packages/studio/src/preview-compiler.js";
import { getReactPreviewFixture } from "../packages/studio/src/preview-fixtures.js";
import { getLocalPreviewVendorUrl, VendorBundleManager } from "../packages/studio/src/vendor-bundler.js";

const catalog = new StyleCatalogStore(fileURLToPath(new URL("../style-library/", import.meta.url)));
const compiler = new LivePreviewCompiler(catalog);
const routers = [
  { id: "animate-ui/components-page-transition-react-router", packageName: "react-router", version: "8.5.4", filename: "react-router" },
  { id: "animate-ui/components-page-transition-tanstack-router", packageName: "@tanstack/react-router", version: "1.171.0", filename: "tanstack-react-router" },
];

describe("Studio original Animate UI route transitions", () => {
  it.each(routers)("resolves only the reviewed $packageName browser entry", ({ packageName, version, filename }) => {
    const url = getLocalPreviewVendorUrl(packageName);
    expect(url).toContain(`/vendor/${filename}.mjs?v=`);
    expect(getLocalPreviewVendorUrl(`${packageName}@${version}`)).toBe(url);
    expect(getLocalPreviewVendorUrl(packageName, [`${packageName}@^${version}`])).toBe(url);
    expect(getLocalPreviewVendorUrl(packageName, [`${packageName}@0.0.1`])).toBeUndefined();
    expect(getLocalPreviewVendorUrl(`${packageName}/private`)).toBeUndefined();
  });

  it.each(routers)("assembles an in-memory native context for $id", ({ id }) => {
    const detail = catalog.getComponentDetail(id, false)!;
    expect(detail).toBeTruthy();
    const fixture = getReactPreviewFixture(detail);
    expect(fixture).toBeDefined();
    expect(fixture?.exportName).toBe("PageTransition");
    expect(fixture?.render).toContain("Component={Component}");
    expect(fixture?.setup).toContain("/overview");
    expect(fixture?.setup).toContain("/details");
    expect(getReactPreviewFixture({ ...detail, sourceId: "unrelated" })).toBeUndefined();
    expect(getReactPreviewFixture({ ...detail, id: `unrelated/${detail.slug}` })).toBeUndefined();
  });

  it.each(routers)("compiles the original $id with a local shared provider graph", async ({ id, filename }) => {
    const detail = catalog.getComponentDetail(id, false)!;
    const before = detail.sourceFiles.map(file => file.content);
    for (const embed of [true, false]) {
      const result = await compiler.compileComponentPreview(detail, { mode: "raw", embed, useLocalTailwind: true });
      expect(result.compileError, id).toBeNull();
      expect(result.usedComponentId).toBe(id);
      expect(result.usedDemo).toBe(false);
      const source = result.html.split('<script type="module"').at(-1)!.split("</script>")[0]!;
      expect(source).toContain(`/vendor/${filename}.mjs`);
      expect(source).toContain("function PreviewFixture(");
      expect(source).toContain("data-preview-route");
      expect(source).not.toContain("/vendor/npm-v5/");
      expect(source).not.toMatch(/from\s+["']motion\/react["']/);
      expect(source).not.toMatch(/(?:window|globalThis)\.fetch\s*=/);
      expect(result.html).not.toContain("allow-same-origin");
      expect(result.html).not.toContain("allow-forms");
    }
    expect(detail.sourceFiles.map(file => file.content)).toEqual(before);
  });

  it.each(routers)("preserves the complete $packageName contract in unrelated custom previews", async ({ packageName, version, filename }) => {
    for (const context of [
      {},
      { sourceId: "animate-ui" },
      { sourceId: "animate-ui", previewSource: catalog.getComponentDetail(
        packageName === "react-router" ? routers[0]!.id : routers[1]!.id, false,
      )!, fileName: "page-transition.tsx" },
    ]) {
      const result = await compiler.compileCustomCodePreview({
        framework: "react", ...context,
        code: `import { Link } from "${packageName}";
          export default function Custom() { return <Link to="/details">Details</Link>; }`,
      });
      expect(result.compileError).toBeNull();
      const specifier = "previewSource" in context ? `${packageName}@${version}` : packageName;
      expect(result.html).toContain(`/vendor/npm-v5/${specifier}/+esm`);
      expect(result.html).not.toContain(`/vendor/${filename}.mjs`);
    }
  });

  it.each(routers)("uses one pinned $packageName graph when editing the original component", async ({ id, packageName, version }) => {
    const detail = catalog.getComponentDetail(id, false)!;
    const file = detail.sourceFiles.find(file => file.fileName === "page-transition.tsx")!;
    const result = await compiler.compileCustomCodePreview({
      framework: "react", sourceId: "animate-ui", previewSource: detail,
      fileName: file.fileName, code: file.content + "\n",
    });
    expect(result.compileError).toBeNull();
    const source = result.html.split('<script type="module"').at(-1)!.split("</script>")[0]!;
    const imports = [...source.matchAll(/from\s*["']([^"']+)["']/g)]
      .map(match => match[1]!).filter(spec => spec.includes(packageName));
    const pinned = packageName === "react-router" ? `${packageName}@${version}` : `@tanstack/react-router@${version}`;
    expect([...new Set(imports)]).toEqual([`/vendor/npm-v5/${pinned}/+esm`]);
  });

  it("keeps router provider fixtures out of unrelated previews", () => {
    const icon = catalog.getComponentDetail("animate-ui/icons-lucide-accessibility", false)!;
    expect(getReactPreviewFixture(icon)?.setup).toBeUndefined();
    const next = catalog.getComponentDetail("animate-ui/components-page-transition", false)!;
    expect(getReactPreviewFixture(next)).toBeUndefined();
  });

  it("builds native router hooks and providers into the same browser entry", async () => {
    const manager = new VendorBundleManager(
      fileURLToPath(new URL("../style-library/", import.meta.url)),
      fileURLToPath(new URL("../packages/studio/", import.meta.url)),
    );
    await manager.ensureReady();
    const reactRouter = manager.getAsset("react-router.mjs");
    expect(reactRouter).not.toBeNull();
    for (const name of ["MemoryRouter", "useLocation", "useNavigate"]) expect(reactRouter?.code).toContain(name);
    const tanstack = manager.getAsset("tanstack-react-router.mjs");
    expect(tanstack).not.toBeNull();
    for (const name of ["RouterProvider", "createMemoryHistory", "createRootRoute", "createRoute", "createRouter", "useRouter", "useRouterState"]) {
      expect(tanstack?.code).toContain(name);
    }
  }, 60_000);
});
