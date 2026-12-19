import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { buildAnimateVendors } from "../packages/studio/src/preview-animate-runtime.js";
import { describe, expect, it } from "vitest";
import { StyleCatalogStore } from "../packages/studio/src/catalog.js";
import { LivePreviewCompiler } from "../packages/studio/src/preview-compiler.js";
import { getLocalPreviewVendorUrl, PREVIEW_IMPORT_MAP, VendorBundleManager } from "../packages/studio/src/vendor-bundler.js";

const catalog = new StyleCatalogStore(fileURLToPath(new URL("../style-library/", import.meta.url)));
const compiler = new LivePreviewCompiler(catalog);
const entries = [
  ["icons", "animate-icons"],
  ["utils/motion", "animate-utils-motion"],
  ["utils/use-page-visible", "animate-utils-use-page-visible"],
  ["utils/strict-context", "animate-utils-strict-context"],
  ["primitives/slot", "animate-primitives-slot"],
  ["primitives/buttons/button", "animate-primitives-buttons-button"],
  ["primitives/github-stars", "animate-primitives-github-stars"],
] as const;

function moduleSource(html: string): string {
  return html.split('<script type="module"').at(-1)!.split("</script>")[0]!;
}

describe("Studio dedicated Animate UI browser runtime", () => {
  it("applies the install hook only to the reviewed Animate UI release", () => {
    const require = createRequire(import.meta.url);
    const { hooks } = require("../.pnpmfile.cjs");
    const manifest = {
      name: "@animate-ui/react", version: "2.4.6",
      dependencies: { existing: "1.0.0" },
      peerDependencies: { motion: "^14.0.0", react: "^19.0.0" },
    };
    expect(hooks.readPackage(manifest)).toEqual({
      name: "@animate-ui/react", version: "2.4.6",
      dependencies: { existing: "1.0.0", motion: "14.14.0" },
      peerDependencies: { react: "^19.0.0" },
    });
    for (const [name, version] of [["@animate-ui/react", "2.4.5"], ["unrelated", "2.4.6"]]) {
      const other = { name, version, peerDependencies: { motion: "^12.0.0" } };
      expect(hooks.readPackage(other)).toEqual({ name, version, peerDependencies: { motion: "^12.0.0" } });
    }
  });

  it("binds Animate UI to Motion 14 without upgrading Studio's default Motion", () => {
    const require = createRequire(new URL("../packages/studio/package.json", import.meta.url));
    const animateRequire = createRequire(require.resolve("@animate-ui/react/icons"));
    expect(require("motion/package.json").version).toMatch(/^12\./);
    expect(require("motion-v14/package.json").version).toBe("14.14.0");
    expect(animateRequire("motion/package.json").version).toBe("14.14.0");
  });

  it("keeps React external in the dedicated subgraph", async () => {
    const assets = await buildAnimateVendors(fileURLToPath(new URL("../packages/studio/", import.meta.url)));
    const code = [...assets.values()].map(asset => asset.code).join("\n");
    expect(code).toMatch(/from["']react["']/);
    expect(code).toMatch(/from["']react\/jsx-runtime["']/);
    expect(code).not.toMatch(/react(?:-dom)?\.production/);
  });

  it.each(entries)("maps reviewed %s imports to a pinned local entry", (subpath, filename) => {
    const spec = `@animate-ui/react/${subpath}`;
    const url = getLocalPreviewVendorUrl(spec);
    expect(url).toContain(`/vendor/${filename}.mjs?v=`);
    expect(getLocalPreviewVendorUrl(`@animate-ui/react@2.4.6/${subpath}`)).toBe(url);
    expect(getLocalPreviewVendorUrl(spec, ["@animate-ui/react@^2.4.6"])).toBe(url);
    expect(getLocalPreviewVendorUrl(spec, ["@animate-ui/react@1.0.0"])).toBeUndefined();
  });

  it("keeps Motion 14 versioned URLs separate from the default Motion runtime", () => {
    expect(getLocalPreviewVendorUrl("motion@14.14.0/react")).toContain("/vendor/motion-14-react.mjs?v=");
    expect(getLocalPreviewVendorUrl("motion@14.14.0/react-animate-view")).toContain("/vendor/motion-14-react-animate-view.mjs?v=");
    expect(getLocalPreviewVendorUrl("motion/react")).toBeUndefined();
    expect(getLocalPreviewVendorUrl("motion-v14/react")).toBeUndefined();
    expect(getLocalPreviewVendorUrl("motion@13.0.0/react")).toBeUndefined();
    expect(PREVIEW_IMPORT_MAP.imports["motion/react"]).toContain("/vendor/motion-react.mjs?v=");
    expect(getLocalPreviewVendorUrl("@animate-ui/react/private")).toBeUndefined();
  });

  it.each([
    "animate-ui/icons-lucide-accessibility",
    "animate-ui/backgrounds-bubble",
    "animate-ui/buttons-flip",
    "animate-ui/buttons-github-stars",
    "animate-ui/components-page-transition",
  ])("uses local Motion 14 throughout the original %s preview", async id => {
    const detail = catalog.getComponentDetail(id, false)!;
    expect(detail, id).toBeTruthy();
    const before = detail.sourceFiles.map(file => file.content);
    for (const embed of [true, false]) {
      const result = await compiler.compileComponentPreview(detail, { mode: "raw", embed, useLocalTailwind: true });
      expect(result.compileError, id).toBeNull();
      expect(result.usedComponentId).toBe(id);
      expect(result.usedDemo).toBe(false);
      const source = moduleSource(result.html);
      if (id.endsWith("buttons-github-stars")) expect(source).toContain("/vendor/animate-primitives-github-stars.mjs");
      else if (id.endsWith("components-page-transition")) expect(source).toContain("/vendor/motion-14-react-animate-view.mjs");
      else expect(source).toContain("/vendor/motion-14-react.mjs");
      expect(source).not.toMatch(/from\s+["']motion\/react["']/);
      expect(source).not.toContain("/vendor/npm-v5/@animate-ui/react");
      expect(source).not.toContain("/vendor/npm-v5/motion/");
      expect(result.html).not.toContain("allow-same-origin");
      if (id.endsWith("components-page-transition")) expect(source).toContain("/vendor/motion-14-react-animate-view.mjs");
    }
    expect(detail.sourceFiles.map(file => file.content)).toEqual(before);
  });

  it("does not change Motion imports in unrelated custom previews", async () => {
    const result = await compiler.compileCustomCodePreview({
      framework: "react",
      code: `import { motion } from "motion/react";
        export default function Example() { return <motion.div animate={{opacity: 1}}>Original</motion.div>; }`,
    });
    expect(result.compileError).toBeNull();
    expect(moduleSource(result.html)).toMatch(/from\s+["']motion\/react["']/);
    expect(result.html).not.toContain("motion-14-react");
  });

  it("builds the dedicated runtime entries alongside the existing React and Motion graph", async () => {
    const studioDir = fileURLToPath(new URL("../packages/studio/", import.meta.url));
    const manager = new VendorBundleManager(fileURLToPath(new URL("../style-library/", import.meta.url)), studioDir);
    await manager.ensureReady();
    for (const [, filename] of entries) expect(manager.getAsset(`${filename}.mjs`), filename).not.toBeNull();
    expect(manager.getAsset("motion-14-react.mjs")).not.toBeNull();
    expect(manager.getAsset("motion-14-react-animate-view.mjs")?.code).toContain("AnimateView");
    expect(manager.getAsset("motion-react.mjs")).not.toBeNull();
    expect(manager.getAsset("react.mjs")).not.toBeNull();
    for (const name of manager.listAssetNames()) {
      const code = manager.getAsset(name)!.code;
      expect(code, name).not.toContain("/vendor/npm-v5/");
      for (const match of code.matchAll(/["']\.\/(chunk-[\w-]+\.mjs)["']/g)) {
        expect(manager.getAsset(match[1]!), `${name} -> ${match[1]}`).not.toBeNull();
      }
    }
  }, 60_000);
});
