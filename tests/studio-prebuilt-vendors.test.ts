import { createHash } from "node:crypto";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { VENDOR_CACHE_TAG, VendorBundleManager } from "../packages/studio/src/vendor-bundler.js";

const required = [
  "react.mjs", "react-dom.mjs", "react-dom-client.mjs", "react-jsx-runtime.mjs",
  "lucide-react.mjs", "motion-react.mjs", "tailwindcss-browser.js",
  "vue.mjs", "three.mjs", "three-globe.mjs", "assistant-ui-react.mjs",
  "use-gesture-react.mjs", "base-ui-menu.mjs", "base-ui-toggle.mjs",
  "base-ui-toggle-group.mjs", "clsx.mjs", "tailwind-merge.mjs", "cva.mjs",
];

async function fixture(
  mutate: (entries: Record<string, string>) => void = () => {},
  tag = VENDOR_CACHE_TAG,
) {
  const dir = await mkdtemp(path.join(tmpdir(), "studio-prebuilt-vendors-"));
  const entries = Object.fromEntries(required.map(name => [name, "export const ready = true;"]));
  entries["chunk-EMPTY123.mjs"] = "";
  entries["react.mjs"] = 'import "./chunk-EMPTY123.mjs"; export const ready = true;';
  mutate(entries);
  const raw = JSON.stringify({ tag, entries });
  const digest = createHash("sha256").update(raw).digest("hex");
  await writeFile(path.join(dir, "vendors.json"), raw);
  return { dir, digest, entries };
}

describe("Studio prebuilt vendor loading", () => {
  it("loads a verified graph without resolving installed browser dependencies", async () => {
    const { dir, digest, entries } = await fixture();
    try {
      const manager = new VendorBundleManager(dir, dir, digest);
      await Promise.all([manager.ensureReady(), manager.ensureReady()]);
      expect(manager.listAssetNames().sort()).toEqual(Object.keys(entries).sort());
      expect(manager.getAsset("react.mjs")?.code).toBe(entries["react.mjs"]);
      expect(manager.getAsset("chunk-EMPTY123.mjs")?.code).toBe("");
      expect(manager.getAsset("tailwindcss-browser.js")?.contentType).toContain("javascript");
      expect(manager.getAsset("../vendors.json")).toBeNull();
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("rejects a corrupted artifact without retrying an expensive server build", async () => {
    const { dir, digest } = await fixture();
    try {
      await writeFile(path.join(dir, "vendors.json"), "{}");
      const manager = new VendorBundleManager(dir, dir, digest);
      await expect(manager.ensureReady()).rejects.toThrow(/digest|integrity/i);
      expect(manager.listAssetNames()).toHaveLength(0);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("rejects a missing prebuilt artifact when configured", async () => {
    const { dir, digest } = await fixture();
    try {
      await rm(path.join(dir, "vendors.json"));
      const manager = new VendorBundleManager(dir, dir, digest);
      await expect(manager.ensureReady()).rejects.toThrow(/ENOENT|missing/i);
      expect(manager.listAssetNames()).toHaveLength(0);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("rejects a stale vendor graph version", async () => {
    const { dir, digest } = await fixture(undefined, "v4");
    try {
      const manager = new VendorBundleManager(dir, dir, digest);
      await expect(manager.ensureReady()).rejects.toThrow(/version|tag/i);
      expect(manager.listAssetNames()).toHaveLength(0);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it.each(["../escape.mjs", "/outside.js", "nested/file.js", "invalid.html", "__proto__.json"])(
    "rejects an unexpected asset name: %s",
    async name => {
      const { dir, digest } = await fixture(entries => {
        entries[name] = "export const unexpected = true;";
      });
      try {
        const manager = new VendorBundleManager(dir, dir, digest);
        await expect(manager.ensureReady()).rejects.toThrow(/invalid|unexpected/i);
        expect(manager.listAssetNames()).toHaveLength(0);
      } finally {
        await rm(dir, { recursive: true, force: true });
      }
    },
  );

  it("rejects an absent required entry rather than serving a partial graph", async () => {
    const { dir, digest } = await fixture(entries => {
      delete entries["react-dom-client.mjs"];
    });
    try {
      const manager = new VendorBundleManager(dir, dir, digest);
      await expect(manager.ensureReady()).rejects.toThrow(/missing|required/i);
      expect(manager.listAssetNames()).toHaveLength(0);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("rejects unresolved chunk references", async () => {
    const { dir, digest } = await fixture(entries => {
      entries["react.mjs"] = 'import "./chunk-MISSING1.mjs";';
    });
    try {
      const manager = new VendorBundleManager(dir, dir, digest);
      await expect(manager.ensureReady()).rejects.toThrow(/missing|unresolved/i);
      expect(manager.listAssetNames()).toHaveLength(0);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
