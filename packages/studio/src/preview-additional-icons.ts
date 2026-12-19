import path from "node:path";
import * as esbuild from "esbuild";
import type { VendorAsset } from "./vendor-bundler.js";

export const additionalIconEntries = [
  { packageName: "@remixicon/react", version: "4.9.0", name: "remixicon-react" },
  { packageName: "@aliimam/icons", version: "1.1.3", name: "aliimam-icons" },
  { packageName: "@aliimam/logos", version: "1.0.3", name: "aliimam-logos" },
].map(entry => ({ ...entry, moduleId: entry.packageName, versionedId: `${entry.packageName}@${entry.version}` }));

/** Keep all original icon exports; React comes from the existing shared import map. */
export async function buildAdditionalIcons(resolveDir: string): Promise<Map<string, VendorAsset>> {
  const entries = Object.fromEntries(additionalIconEntries.map(entry => [entry.name,
    `export * from ${JSON.stringify(entry.moduleId)};`,
  ]));
  const result = await esbuild.build({
    entryPoints: Object.fromEntries(Object.keys(entries).map(name => [name, `icon-entry:${name}`])),
    bundle: true, splitting: true, write: false, format: "esm", platform: "browser",
    target: ["es2022"], minify: true, outdir: "additional-icon-out", entryNames: "[name]",
    chunkNames: "chunk-[hash]", outExtension: { ".js": ".mjs" },
    define: { "process.env.NODE_ENV": '"production"' },
    external: ["react", "react/jsx-runtime", "react/jsx-dev-runtime"],
    plugins: [{ name: "studio-additional-icons", setup(build) {
      build.onResolve({ filter: /^icon-entry:/ }, args => ({ path: args.path.slice("icon-entry:".length), namespace: "icon-entry" }));
      build.onLoad({ filter: /.*/, namespace: "icon-entry" }, args => ({ contents: entries[args.path]!, loader: "js", resolveDir }));
    } }],
  });
  return new Map(result.outputFiles.map(file => [path.basename(file.path), {
    code: file.text, contentType: "application/javascript; charset=utf-8",
  }]));
}
