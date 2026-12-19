import { mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";
import { describe, expect, it } from "vitest";
import { StyleCatalogStore } from "../packages/studio/src/catalog.js";
import { LivePreviewCompiler } from "../packages/studio/src/preview-compiler.js";
import { getLocalPreviewVendorUrl, VendorBundleManager } from "../packages/studio/src/vendor-bundler.js";

const studioDir = fileURLToPath(new URL("../packages/studio/", import.meta.url));
const catalog = new StyleCatalogStore(fileURLToPath(new URL("../style-library/", import.meta.url)));
const compiler = new LivePreviewCompiler(catalog);
const entries = [
  ["@remixicon/react", "4.9.0", "remixicon-react"],
  ["@aliimam/icons", "1.1.3", "aliimam-icons"],
  ["@aliimam/logos", "1.0.3", "aliimam-logos"],
] as const;

// Missing version maps, truncated exports, and lost SVG props must each fail this suite.
describe("Studio original Remixicon and Aliimam offline graph", () => {
  it.each(entries)("maps the complete reviewed %s root without replacing other versions", (specifier, version, filename) => {
    const url = getLocalPreviewVendorUrl(specifier);
    expect(url).toContain(`/vendor/${filename}.mjs?v=`);
    expect(getLocalPreviewVendorUrl(`${specifier}@${version}`)).toBe(url);
    expect(getLocalPreviewVendorUrl(specifier, [`${specifier}@^${version}`])).toBe(url);
    expect(getLocalPreviewVendorUrl(specifier, [`${specifier}@0.0.1`])).toBeUndefined();
    expect(getLocalPreviewVendorUrl(`${specifier}@0.0.1`)).toBeUndefined();
    expect(getLocalPreviewVendorUrl(`${specifier}/private`)).toBeUndefined();
    expect(getLocalPreviewVendorUrl(`${specifier}/package.json`)).toBeUndefined();
  });

  it.each([
    "watermelon/alert-01", "watermelon/button-04", "watermelon/button-05",
    "boardui/theme-toggle", "cossui/p-button-24", "originui/comp-157",
    "originui/comp-575",
  ])("keeps the original %s and its authored icon imports", async id => {
    const detail = catalog.getComponentDetail(id, false)!;
    expect(detail, id).toBeTruthy();
    const original = detail.sourceFiles.map(file => file.content);
    for (const embed of [true, false]) {
      const result = await compiler.compileComponentPreview(detail, { mode: "raw", embed, useLocalTailwind: true });
      expect(result.compileError, id).toBeNull();
      expect(result.usedComponentId).toBe(id);
      expect(result.usedDemo).toBe(false);
      expect(result.html).not.toMatch(/\/vendor\/npm-v5\/(?:@remixicon\/react|@aliimam\/(?:icons|logos))/);
      expect(result.html).not.toContain("allow-same-origin");
      expect(result.html).not.toContain("allow-forms");
    }
    expect(detail.sourceFiles.map(file => file.content)).toEqual(original);
  });

  it("keeps an explicitly requested different icon version external", async () => {
    const result = await compiler.compileCustomCodePreview({ framework: "react", code: `
      import { RiHeartFill } from "@remixicon/react@4.8.0";
      export default function Custom() { return <RiHeartFill size={24} />; }
    ` });
    expect(result.compileError).toBeNull();
    expect(result.html).toContain("/vendor/npm-v5/@remixicon/react@4.8.0/+esm");
    expect(result.html).not.toContain("/vendor/remixicon-react.mjs");
  });

  it("preserves every package export and native SVG props in the emitted modules", async () => {
    const manager = new VendorBundleManager(fileURLToPath(new URL("../style-library/", import.meta.url)), studioDir);
    await manager.ensureReady();
    for (const [, , filename] of entries) expect(manager.getAsset(`${filename}.mjs`), filename).not.toBeNull();
    const dir = await mkdtemp(path.join(tmpdir(), "studio-icon-runtime-"));
    const require = createRequire(path.join(studioDir, "package.json"));
    try {
      await symlink(path.join(studioDir, "node_modules"), path.join(dir, "node_modules"), "junction");
      for (const name of manager.listAssetNames()) {
        const asset = manager.getAsset(name)!;
        for (const match of asset.code.matchAll(/["']\.\/(chunk-[\w-]+\.mjs)["']/g)) {
          expect(manager.getAsset(match[1]!), `${name} -> ${match[1]}`).not.toBeNull();
        }
        if (name.startsWith("chunk-") || entries.some(([, , filename]) => name === `${filename}.mjs`)) {
          await writeFile(path.join(dir, name), asset.code);
        }
      }
      const react = require("react");
      const { renderToStaticMarkup } = require("react-dom/server");
      for (const [specifier, , filename] of entries) {
        const root = path.join(studioDir, "node_modules", specifier);
        const upstream = await import(pathToFileURL(path.join(root, specifier === "@remixicon/react" ? "index.mjs" : "dist/index.mjs")).href);
        const emitted = await import(pathToFileURL(path.join(dir, `${filename}.mjs`)).href);
        expect(Object.keys(emitted).sort()).toEqual(Object.keys(upstream).sort());
        const name = specifier === "@remixicon/react" ? "RiCalendarLine" : specifier === "@aliimam/icons" ? "Info" : "Github";
        const props = { size: 30, color: "#123456", className: "native-icon", "aria-label": "Original icon" };
        const original = renderToStaticMarkup(react.createElement(upstream[name], props));
        const html = renderToStaticMarkup(react.createElement(emitted[name], props));
        expect(html).toBe(original);
        expect(html).toContain("<svg");
        expect(html).toMatch(/<(?:path|circle|rect|line|polygon|polyline)\b/);
        expect(html).toContain("native-icon");
        expect(html).toContain('aria-label="Original icon"');
      }
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  }, 120_000);
});
