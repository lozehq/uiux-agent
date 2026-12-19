import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
import type { VendorAsset } from "./vendor-bundler.js";

const requiredEntries = [
  "react.mjs", "react-dom.mjs", "react-dom-client.mjs", "react-jsx-runtime.mjs",
  "lucide-react.mjs", "motion-react.mjs", "tailwindcss-browser.js",
  "vue.mjs", "three.mjs", "three-globe.mjs", "assistant-ui-react.mjs",
  "use-gesture-react.mjs", "base-ui-menu.mjs", "base-ui-toggle.mjs",
  "base-ui-toggle-group.mjs", "clsx.mjs", "tailwind-merge.mjs", "cva.mjs",
] as const;

/**
 * Load a release-owned browser graph without invoking esbuild at startup.
 * The digest comes from the deployment configuration, never an HTTP request.
 * Validate the complete graph before publishing any entries to the live cache.
 */
export async function loadPrebuiltVendors(
  resolveDir: string,
  expectedDigest: string,
  expectedTag: string,
): Promise<Map<string, VendorAsset>> {
  if (!/^[a-f0-9]{64}$/.test(expectedDigest)) {
    throw new Error("Invalid prebuilt vendor SHA-256 digest");
  }

  const bytes = await readFile(path.join(resolveDir, "vendors.json"));
  const actualDigest = createHash("sha256").update(bytes).digest("hex");
  if (actualDigest !== expectedDigest) {
    throw new Error("Prebuilt vendor integrity check failed: digest mismatch");
  }

  const graph: unknown = JSON.parse(bytes.toString("utf8"));
  if (!graph || typeof graph !== "object" || !("tag" in graph) || graph.tag !== expectedTag) {
    throw new Error("Prebuilt vendor graph version tag mismatch");
  }
  if (!("entries" in graph) || !graph.entries ||
      typeof graph.entries !== "object" || Array.isArray(graph.entries)) {
    throw new Error("Invalid prebuilt vendor entries");
  }

  const assets = new Map<string, VendorAsset>();
  for (const [name, code] of Object.entries(graph.entries)) {
    if (!/^[a-zA-Z0-9_-]+[.]m?js$/.test(name) || typeof code !== "string") {
      throw new Error(`Invalid prebuilt vendor asset: ${name}`);
    }
    // esbuild may emit an empty, side-effect-only shared chunk. It must
    // remain addressable because other modules still import its URL.
    if (!code.trim() && !/^chunk-[A-Z0-9]+[.]mjs$/.test(name)) {
      throw new Error(`Invalid empty vendor entry: ${name}`);
    }
    assets.set(name, {
      code,
      contentType: "application/javascript; charset=utf-8",
    });
  }

  for (const name of requiredEntries) {
    if (!assets.has(name)) {
      throw new Error(`Missing required prebuilt vendor entry: ${name}`);
    }
  }

  for (const [name, { code }] of assets) {
    for (const match of code.matchAll(/["'][.][/]((?:chunk-)[a-zA-Z0-9_-]+[.]mjs)["']/g)) {
      const dependency = match[1]!;
      if (!assets.has(dependency)) {
        throw new Error(`Unresolved prebuilt vendor chunk: ${name} -> ${dependency}`);
      }
    }
  }

  return assets;
}
