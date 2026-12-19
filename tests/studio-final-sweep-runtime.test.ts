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

const cases: ReadonlyArray<readonly [string, string]> = [
  ["reactbits/modelviewer-js-css", "/vendor/react-three-fiber.mjs"],
  ["reactbits/modelviewer-js-tw", "/vendor/react-three-fiber.mjs"],
  ["reactbits/modelviewer-ts-css", "/vendor/react-three-fiber.mjs"],
  ["reactbits/modelviewer-ts-tw", "/vendor/react-three-fiber.mjs"],
  ["magicui/icon-cloud", "/vendor/react-dom-server.mjs"],
  ["magicui/icon-cloud-demo", "/vendor/react-dom-server.mjs"],
  ["magicui/icon-cloud-demo-2", "/vendor/react-dom-server.mjs"],
  ["magicui/icon-cloud-demo-3", "/vendor/react-dom-server.mjs"],
  ["cult-ui/globe", "/vendor/cobe.mjs"],
  ["cult-ui/globe-demo", "/vendor/cobe.mjs"],
  ["magicui/globe", "/vendor/cobe-0-6-5.mjs"],
  ["magicui/globe-demo", "/vendor/cobe-0-6-5.mjs"],
  ["aceternity/features-section-demo-3", "/vendor/cobe-0-6-5.mjs"],
  ["watermelon/badge-03", "/vendor/react-router-dom.mjs"],
  ["watermelon/business-management", "/vendor/react-router-dom.mjs"],
  ["watermelon/incident-management", "/vendor/react-router-dom.mjs"],
  ["watermelon/landing-01", "/vendor/react-router-dom.mjs"],
  ["watermelon/hero-40", "/vendor/hugeicons-react-legacy.mjs"],
  ["watermelon/hero-41", "/vendor/hugeicons-react-legacy.mjs"],
  ["watermelon/hero-42", "/vendor/hugeicons-react-legacy.mjs"],
  ["assistant-ui/elements-mermaid-diagram", "/vendor/beautiful-mermaid.mjs"],
  ["assistant-ui/mermaid-diagram", "/vendor/beautiful-mermaid.mjs"],
  ["ai-canvas/peel-corner-reveal", "/vendor/qrcode-react.mjs"],
  ["watermelon/show-qr", "/vendor/qrcode-react.mjs"],
  ["watermelon/show-qr-base", "/vendor/qrcode-react.mjs"],
  ["aceternity/file-upload", "/vendor/react-dropzone.mjs"],
  ["kibo-ui/dropzone", "/vendor/react-dropzone.mjs"],
  ["blocks-so/file-upload-03", "/vendor/react-dropzone.mjs"],
  ["watermelon/availability", "/vendor/tunnel-rat.mjs"],
  ["watermelon/timeline", "/vendor/tunnel-rat.mjs"],
  ["kibo-ui/kanban", "/vendor/tunnel-rat.mjs"],
];

describe("Studio final offline sweep runtimes (Three ranges, react-dom/server, dual cobe, router-dom, hugeicons, mermaid, qrcode, dropzone, tunnel-rat)", () => {
  it.each([
    ["react-dom/server", "react-dom-server", "react-dom@19.3.1/server", "react-dom@18.0.0"],
    ["cobe", "cobe", "cobe@2.2.1", "cobe@1.0.0"],
    ["react-router-dom", "react-router-dom", "react-router-dom@7.18.8", "react-router-dom@6.0.0"],
    ["hugeicons-react", "hugeicons-react-legacy", "hugeicons-react@0.4.0", "hugeicons-react@0.3.0"],
    ["beautiful-mermaid", "beautiful-mermaid", "beautiful-mermaid@1.1.3", "beautiful-mermaid@0.5.0"],
    ["qrcode.react", "qrcode-react", "qrcode.react@4.2.0", "qrcode.react@3.0.0"],
    ["react-dropzone", "react-dropzone", "react-dropzone@20.2.3", "react-dropzone@14.0.0"],
    ["tunnel-rat", "tunnel-rat", "tunnel-rat@0.1.2", "tunnel-rat@0.1.0"],
  ])("maps %s only at its reviewed version", (spec, asset, versioned, foreignPin) => {
    const url = getLocalPreviewVendorUrl(spec);
    expect(url).toContain(`/vendor/${asset}.mjs?v=`);
    expect(getLocalPreviewVendorUrl(versioned)).toBe(url);
    expect(getLocalPreviewVendorUrl(spec, [foreignPin])).toBeUndefined();
  });

  it("maps legacy cobe@0.6.5 and ^0.6.4 separately from cobe@2.2.1 and accepts React Bits Three peer ranges", () => {
    expect(getLocalPreviewVendorUrl("cobe@0.6.5")).toContain("/vendor/cobe-0-6-5.mjs?v=");
    expect(getLocalPreviewVendorUrl("cobe@0.6.5", ["cobe@^0.6.4"])).toContain("/vendor/cobe-0-6-5.mjs?v=");
    expect(
      getLocalPreviewVendorUrl("@react-three/fiber", [
        "@react-three/fiber@^9.3.0",
        "@react-three/drei@^10.7.4",
        "three@^0.180.0",
      ]),
    ).toContain("/vendor/react-three-fiber.mjs?v=");
  });

  it.each(cases)("compiles %s offline without dynamic npm dependencies", async (id, expectedVendor) => {
    const detail = catalog.getComponentDetail(id, false)!;
    expect(detail, id).toBeTruthy();
    const original = detail.sourceFiles.map((file) => file.content);
    for (const embed of [true, false]) {
      const result = await compiler.compileComponentPreview(detail, { mode: "raw", embed, useLocalTailwind: true });
      expect(result.compileError, id).toBeNull();
      expect(result.usedComponentId).toBe(id);
      expect(result.usedDemo).toBe(false);
      expect(result.html).toContain(expectedVendor);
      expect(result.html).not.toContain("/vendor/npm-v5/");
      expect(result.html).not.toContain("allow-same-origin");
      expect(result.html).not.toContain("allow-forms");
    }
    expect(detail.sourceFiles.map((file) => file.content)).toEqual(original);
  });

  it("emits all nine new vendor modules with reachable chunks and working exports", async () => {
    const manager = new VendorBundleManager(fileURLToPath(new URL("../style-library/", import.meta.url)), studioDir);
    await manager.ensureReady();
    const assets = [
      "react-dom-server.mjs",
      "cobe.mjs",
      "cobe-0-6-5.mjs",
      "react-router-dom.mjs",
      "hugeicons-react-legacy.mjs",
      "beautiful-mermaid.mjs",
      "qrcode-react.mjs",
      "react-dropzone.mjs",
      "tunnel-rat.mjs",
    ] as const;
    for (const asset of assets) expect(manager.getAsset(asset), asset).not.toBeNull();

    const dir = await mkdtemp(path.join(tmpdir(), "studio-final-sweep-"));
    try {
      await symlink(path.join(studioDir, "node_modules"), path.join(dir, "node_modules"), "junction");
      for (const name of manager.listAssetNames().filter(
        (n) =>
          n.startsWith("chunk-") ||
          (assets as readonly string[]).includes(n) ||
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

      const rds = await import(pathToFileURL(path.join(dir, "react-dom-server.mjs")).href);
      expect(rds.renderToString).toBeTypeOf("function");

      const cobe2 = await import(pathToFileURL(path.join(dir, "cobe.mjs")).href);
      expect(cobe2.default).toBeTypeOf("function");
      const cobe0 = await import(pathToFileURL(path.join(dir, "cobe-0-6-5.mjs")).href);
      expect(cobe0.default).toBeTypeOf("function");

      const rrd = await import(pathToFileURL(path.join(dir, "react-router-dom.mjs")).href);
      expect(rrd.MemoryRouter).toBeDefined();
      expect(rrd.Link).toBeDefined();
      expect(rrd.useLocation).toBeTypeOf("function");

      const hi = await import(pathToFileURL(path.join(dir, "hugeicons-react-legacy.mjs")).href);
      expect(hi.GithubIcon).toBeDefined();
      expect(hi.StripeIcon).toBeDefined();

      const bm = await import(pathToFileURL(path.join(dir, "beautiful-mermaid.mjs")).href);
      expect(bm.renderMermaidSVG).toBeTypeOf("function");
      expect(bm.renderMermaidSVG("graph TD\nA-->B")).toContain("<svg");

      const qr = await import(pathToFileURL(path.join(dir, "qrcode-react.mjs")).href);
      expect(qr.QRCodeSVG).toBeDefined();

      const dz = await import(pathToFileURL(path.join(dir, "react-dropzone.mjs")).href);
      expect(dz.useDropzone).toBeTypeOf("function");

      const tr = await import(pathToFileURL(path.join(dir, "tunnel-rat.mjs")).href);
      expect(tr.default).toBeTypeOf("function");
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  }, 120_000);
});
