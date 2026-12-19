import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { getLocalPreviewVendorUrl, NPM_PROXY_PREFIX, VENDOR_CACHE_TAG, VendorBundleManager } from "../packages/studio/src/vendor-bundler.js";

describe("Studio preview vendor cache", () => {
  it.each(["v3", "v4"])("reuses %s disk entries without referencing the prior browser module graph", async (previousTag) => {
    const dir = await mkdtemp(path.join(tmpdir(), "studio-vendor-cache-"));
    try {
      const oldDir = path.join(dir, ".cache", `npm-${previousTag}`);
      await mkdir(oldDir, { recursive: true });
      const spec = "fixture-pkg/+esm";
      const oldFile = path.join(oldDir, createHash("sha256").update(spec).digest("hex") + ".mjs");
      const oldCode = `import React from "/vendor/react.mjs?v=${previousTag}"; export { x } from "/vendor/npm-${previousTag}/dep@1.0.0/+esm";`;
      await writeFile(oldFile, oldCode);

      const vendor = new VendorBundleManager(dir, dir);
      const asset = await vendor.fetchCachedNpmModule(spec);
      expect(asset?.code).toContain(`/vendor/react.mjs?v=${VENDOR_CACHE_TAG}`);
      expect(asset?.code).toContain(`${NPM_PROXY_PREFIX}dep@1.0.0/+esm`);
      expect(asset?.code).not.toContain(previousTag);
      expect(await readFile(oldFile, "utf8")).toBe(oldCode);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("does not replace Three peer versions that differ from the shared preview stack", () => {
    expect(getLocalPreviewVendorUrl("three", ["three@^0.180.0"])).toContain("/vendor/three.mjs?");
    expect(getLocalPreviewVendorUrl("three", ["three@^0.178.0"])).toBeUndefined();
    expect(getLocalPreviewVendorUrl("@react-three/drei", ["@react-three/fiber@alpha"])).toBeUndefined();
  });
});
