import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { VendorBundleManager, VENDOR_CACHE_TAG } from "../packages/studio/dist/vendor-bundler.js";

const root = fileURLToPath(new URL("../", import.meta.url));
const output = process.argv[2];
if (!output) {
  throw new Error("Usage: node scripts/prebuild-studio-vendors.mjs <new-output-directory>");
}

const dir = path.resolve(output);
const studio = path.join(root, "packages/studio");
const manager = new VendorBundleManager(path.join(root, "style-library"), studio);
await manager.ensureReady();

const names = manager.listAssetNames().sort();
const entries = Object.fromEntries(names.map(name => {
  const asset = manager.getAsset(name);
  if (!asset) throw new Error(`Missing generated vendor asset: ${name}`);
  return [name, asset.code];
}));

const raw = JSON.stringify({ tag: VENDOR_CACHE_TAG, entries });
const digest = createHash("sha256").update(raw).digest("hex");
await mkdir(dir, { recursive: true });
const file = path.join(dir, "vendors.json");
await writeFile(file, raw, { flag: "wx" });

const restored = new VendorBundleManager(dir, dir, digest);
await restored.ensureReady();
if (restored.listAssetNames().length !== names.length ||
    names.some(name => restored.getAsset(name)?.code !== entries[name])) {
  throw new Error("Prebuilt graph round-trip verification failed");
}

const bytes = (await readFile(file)).byteLength;
await writeFile(path.join(dir, "vendors.sha256"), `${digest}  vendors.json\n`, { flag: "wx" });
console.log(JSON.stringify({ file, tag: VENDOR_CACHE_TAG, assets: names.length, bytes, sha256: digest }, null, 2));
