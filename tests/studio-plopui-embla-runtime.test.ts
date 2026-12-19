import { mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { describe, expect, it } from "vitest";
import { StyleCatalogStore } from "../packages/studio/src/catalog.js";
import { LivePreviewCompiler } from "../packages/studio/src/preview-compiler.js";
import { getLocalPreviewVendorUrl, VendorBundleManager } from "../packages/studio/src/vendor-bundler.js";

const studioDir = fileURLToPath(new URL("../packages/studio/", import.meta.url));
const catalog = new StyleCatalogStore(fileURLToPath(new URL("../style-library/", import.meta.url)));
const compiler = new LivePreviewCompiler(catalog);

const plopIds = [
  "plopui/empty-state",
  "plopui/avatar-example",
  "plopui/button-example",
  "plopui/checkbox-example",
  "plopui/loading-example",
  "plopui/pagination-example",
  "plopui/select-example",
  "plopui/switch-example",
  "plopui/tag-example",
];

const emblaIds = [
  "cult-ui/loading-carousel",
  "cult-ui/loading-carousel-demo",
  "watermelon/testimonials-4",
  "intentui/carousel-autoplay-example",
  "shadcn/carousel-plugin",
  "shadcn-default/carousel-plugin",
  "shadcn-new-york/carousel-plugin",
];

describe("Studio native PlopUI and Embla Autoplay offline runtimes", () => {
  it.each([
    ["@plop-ui/react", "0.15.1", "plop-ui-react", "0.14.0"],
    ["embla-carousel-autoplay", "8.6.0", "embla-carousel-autoplay", "8.0.0"],
  ])("maps %s only at the reviewed %s version and root entry", (pkg, version, asset, foreign) => {
    const url = getLocalPreviewVendorUrl(pkg);
    expect(url).toContain(`/vendor/${asset}.mjs?v=`);
    expect(getLocalPreviewVendorUrl(`${pkg}@${version}`)).toBe(url);
    expect(getLocalPreviewVendorUrl(pkg, [`${pkg}@^${version}`])).toBe(url);
    expect(getLocalPreviewVendorUrl(pkg, [`${pkg}@~${version}`])).toBe(url);
    expect(getLocalPreviewVendorUrl(pkg, [`${pkg}@${foreign}`])).toBeUndefined();
    expect(getLocalPreviewVendorUrl(`${pkg}/private`)).toBeUndefined();
    expect(getLocalPreviewVendorUrl(`${pkg}/package.json`)).toBeUndefined();
  });

  it("rejects local Embla peers when either embla-carousel-react or autoplay declares an incompatible version", () => {
    expect(getLocalPreviewVendorUrl("embla-carousel-autoplay", ["embla-carousel-react@8.0.0"])).toBeUndefined();
    expect(getLocalPreviewVendorUrl("embla-carousel-react", ["embla-carousel-autoplay@8.0.0"])).toBeUndefined();
  });

  it.each(plopIds)("compiles %s offline with local @plop-ui/react and PlopProvider stage", async (id) => {
    const detail = catalog.getComponentDetail(id, false)!;
    expect(detail, id).toBeTruthy();
    const original = detail.sourceFiles.map((file) => file.content);
    for (const embed of [true, false]) {
      const result = await compiler.compileComponentPreview(detail, { mode: "raw", embed, useLocalTailwind: true });
      expect(result.compileError, id).toBeNull();
      expect(result.usedComponentId).toBe(id);
      expect(result.usedDemo).toBe(false);
      expect(result.html).toContain("/vendor/plop-ui-react.mjs");
      expect(result.html).toContain("PlopProvider");
      expect(result.html).not.toContain("/vendor/npm-v5/");
      expect(result.html).not.toContain("allow-same-origin");
      expect(result.html).not.toContain("allow-forms");
    }
    expect(detail.sourceFiles.map((file) => file.content)).toEqual(original);
  });

  it.each(emblaIds)("compiles %s offline with local embla-carousel-autoplay", async (id) => {
    const detail = catalog.getComponentDetail(id, false)!;
    expect(detail, id).toBeTruthy();
    const original = detail.sourceFiles.map((file) => file.content);
    for (const embed of [true, false]) {
      const result = await compiler.compileComponentPreview(detail, { mode: "raw", embed, useLocalTailwind: true });
      expect(result.compileError, id).toBeNull();
      expect(result.usedComponentId).toBe(id);
      expect(result.usedDemo).toBe(false);
      expect(result.html).toContain("/vendor/embla-carousel-autoplay.mjs");
      expect(result.html).not.toContain("/vendor/npm-v5/");
      expect(result.html).not.toContain("allow-same-origin");
      expect(result.html).not.toContain("allow-forms");
    }
    expect(detail.sourceFiles.map((file) => file.content)).toEqual(original);
  });

  it.each([
    [
      'import core from "embla-carousel-react@8.0.0"; import Autoplay from "embla-carousel-autoplay";',
      "/vendor/npm-v5/embla-carousel-react@8.0.0/+esm",
    ],
    [
      'import core from "embla-carousel-react"; import Autoplay from "embla-carousel-autoplay@8.0.0";',
      "/vendor/npm-v5/embla-carousel-autoplay@8.0.0/+esm",
    ],
    [
      'import core from "embla-carousel@7.1.0"; import Autoplay from "embla-carousel-autoplay";',
      "/vendor/npm-v5/embla-carousel@7.1.0/+esm",
    ],
  ])("does not mix incompatible Embla core/autoplay peer versions: %s", async (imports, expectedProxy) => {
    const result = await compiler.compileCustomCodePreview({
      framework: "react",
      code: `${imports}
        export default function Custom() { return <span>{typeof core + typeof Autoplay}</span>; }`,
    });
    expect(result.compileError).toBeNull();
    expect(result.html).toContain(expectedProxy);
    expect(result.html).not.toMatch(/\/vendor\/embla-carousel-(?:react|autoplay)\.mjs/);
  });

  it("ignores erased type-only Embla declarations and keeps foreign @plop-ui/react versions off the local provider", async () => {
    const erasedEmbla = await compiler.compileCustomCodePreview({
      framework: "react",
      code: `import type { AutoplayType } from "embla-carousel-autoplay@8.0.0";
        import useEmblaCarousel from "embla-carousel-react";
        import Autoplay from "embla-carousel-autoplay";
        export default function Custom() { return <span>{typeof useEmblaCarousel + typeof Autoplay}</span>; }`,
    });
    expect(erasedEmbla.compileError).toBeNull();
    expect(erasedEmbla.html).toContain("/vendor/embla-carousel-react.mjs");
    expect(erasedEmbla.html).toContain("/vendor/embla-carousel-autoplay.mjs");
    expect(erasedEmbla.html).not.toContain("/vendor/npm-v5/");

    const foreignPlop = await compiler.compileCustomCodePreview({
      framework: "react",
      code: `import { Button } from "@plop-ui/react@0.14.0";
        export default function Custom() { return <Button>Hi</Button>; }`,
    });
    expect(foreignPlop.compileError).toBeNull();
    expect(foreignPlop.html).toContain("/vendor/npm-v5/@plop-ui/react@0.14.0/+esm");
    expect(foreignPlop.html).not.toContain("/vendor/plop-ui-react.mjs");

    const previewSource = catalog.getComponentDetail("plopui/button-example", false)!;
    const editedForeignPlop = await compiler.compileCustomCodePreview({
      framework: "react",
      previewSource,
      code: `import { Button } from "@plop-ui/react@0.14.0";
        export function ButtonExample() { return <Button>Edited</Button>; }`,
    });
    expect(editedForeignPlop.compileError).toBeNull();
    expect(editedForeignPlop.html).toContain("/vendor/npm-v5/@plop-ui/react@0.14.0/+esm");
    expect(editedForeignPlop.html).not.toContain("/vendor/plop-ui-react.mjs");
  });

  it("emits plop-ui-react.mjs (with bundled styles.css) and embla-carousel-autoplay.mjs with full export parity", async () => {
    const manager = new VendorBundleManager(fileURLToPath(new URL("../style-library/", import.meta.url)), studioDir);
    await manager.ensureReady();
    const plopAsset = manager.getAsset("plop-ui-react.mjs");
    const autoplayAsset = manager.getAsset("embla-carousel-autoplay.mjs");
    expect(plopAsset).not.toBeNull();
    expect(autoplayAsset).not.toBeNull();
    expect(plopAsset!.code).toContain("studio-plop-ui-styles");
    expect(plopAsset!.code).toContain("plop-surface");

    const dir = await mkdtemp(path.join(tmpdir(), "studio-plop-embla-"));
    try {
      await symlink(path.join(studioDir, "node_modules"), path.join(dir, "node_modules"), "junction");
      for (const name of manager.listAssetNames().filter(
        (n) =>
          n.startsWith("chunk-") ||
          n === "plop-ui-react.mjs" ||
          n === "embla-carousel-autoplay.mjs" ||
          n === "react.mjs" ||
          n === "react-dom.mjs" ||
          n === "react-jsx-runtime.mjs",
      )) {
        const code = manager.getAsset(name)!.code;
        for (const match of code.matchAll(/["']\.\/(chunk-[\w-]+\.mjs)["']/g)) {
          expect(manager.getAsset(match[1]!), `${name} -> ${match[1]}`).not.toBeNull();
        }
        await writeFile(path.join(dir, name), code);
      }

      const upstreamPlop = await import(pathToFileURL(path.join(studioDir, "node_modules/@plop-ui/react/dist/index.js")).href);
      const emittedPlop = await import(pathToFileURL(path.join(dir, "plop-ui-react.mjs")).href);
      expect(Object.keys(emittedPlop).sort()).toEqual(Object.keys(upstreamPlop).sort());

      const emittedAutoplay = await import(pathToFileURL(path.join(dir, "embla-carousel-autoplay.mjs")).href);
      expect(emittedAutoplay.default).toBeTypeOf("function");
      const plugin = emittedAutoplay.default({ delay: 1500, stopOnInteraction: true });
      expect(plugin.name).toBe("autoplay");
      expect(plugin.options.delay).toBe(1500);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  }, 120_000);
});
