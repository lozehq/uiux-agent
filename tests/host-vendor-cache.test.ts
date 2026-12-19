import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import { runInNewContext } from "node:vm";
import { compileHostedPreviewBundle } from "@uiux-agent/composer";
import { describe, expect, it, vi } from "vitest";
import { createHostStackPlugin, type HostBundleInput } from "../packages/composer/src/host-bundle.js";
import { InstalledVendorGraph, installedVendorGraph, type VendorEdges } from "../packages/composer/src/host-vendor-cache.js";

const resolveInstalled = createRequire(new URL("../packages/composer/package.json", import.meta.url)).resolve;
const reactFile = resolveInstalled("react");
const host = (): HostBundleInput => ({ modules: new Map(), css: "", inlineScripts: [] });

// Count real resolver handoffs, not milliseconds: a warm build must not walk the same vendor edge again.
function resolver(cache: VendorEdges) {
  const resolve = vi.fn(async () => ({ path: reactFile, namespace: "file", sideEffects: true, errors: [] as { text: string }[] }));
  let invoke!: (args: Record<string, unknown>) => Promise<{ path?: string; errors?: unknown[] }>;
  createHostStackPlugin(host(), "virtual:/entry.ts", cache).setup({
    resolve, onResolve(_filter: unknown, callback: typeof invoke) { invoke = callback; }, onLoad() {},
  } as never);
  return { resolve, invoke };
}

const vendorEdge = { path: "./index.js", importer: reactFile, namespace: "file", kind: "import-statement", resolveDir: path.dirname(reactFile) };

describe("shared host vendor resolution graph", () => {
  it("reuses a verified installed dependency edge across two different page builds", async () => {
    const cache = new Map();
    const first = resolver(cache);
    const second = resolver(cache);
    const verified = await first.invoke(vendorEdge);
    expect(verified.path).toBe(reactFile);
    expect(await second.invoke(vendorEdge)).toEqual(verified);
    expect(first.resolve).toHaveBeenCalledTimes(1);
    expect(second.resolve).not.toHaveBeenCalled();
    await second.invoke({ ...vendorEdge, kind: "require-call" });
    expect(second.resolve).toHaveBeenCalledTimes(1);
  });

  it("never caches page or vault imports, failed vendor lookups, or paths outside node_modules", async () => {
    const cache = new Map();
    const a = resolver(cache);
    await a.invoke({ ...vendorEdge, namespace: "uiux-host", importer: "uiux-vault:/a.tsx", path: "react" });
    expect(cache.size).toBe(0);
    a.resolve.mockResolvedValueOnce({ path: "", namespace: "file", sideEffects: true, errors: [{ text: "not installed" }] });
    expect((await a.invoke(vendorEdge)).errors).toHaveLength(1);
    expect(cache.size).toBe(0);
    a.resolve.mockResolvedValueOnce({ path: process.execPath, namespace: "file", sideEffects: true, errors: [] });
    expect((await a.invoke(vendorEdge)).errors).toBeTruthy();
    expect(cache.size).toBe(0);
    await a.invoke(vendorEdge);
    expect((await a.invoke({ ...vendorEdge, namespace: "uiux-host", importer: "uiux-vault:/b.tsx", path: "unlisted-package" })).errors).toBeTruthy();
  });

  it("re-resolves a cached vendor target that no longer exists", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "uiux-vendor-path-"));
    try {
      const file = path.join(dir, "node_modules", "cached.js");
      mkdirSync(path.dirname(file));
      writeFileSync(file, "export {};");
      const cache = new Map();
      const first = resolver(cache);
      first.resolve.mockResolvedValueOnce({ path: file, namespace: "file", sideEffects: false, errors: [] });
      await first.invoke(vendorEdge);
      rmSync(file);
      const next = resolver(cache);
      expect((await next.invoke(vendorEdge)).path).toBe(reactFile);
      expect(next.resolve).toHaveBeenCalledTimes(1);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("bounds the graph and drops it on an install or build-setting change (including for in-flight builds)", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "uiux-vendor-graph-"));
    const lockfile = path.join(dir, "lock.yaml");
    try {
      const graph = new InstalledVendorGraph(lockfile, 2);
      expect(graph.forBuild("browser")).toBeUndefined();
      writeFileSync(lockfile, "dep: 1");
      const first = graph.forBuild("browser")!;
      const value = { path: reactFile, namespace: "file", sideEffects: true };
      for (const key of ["a", "b", "c"]) first.set(key, value);
      expect(first.size).toBe(2);
      expect(first.has("a")).toBe(false);
      expect(graph.forBuild("browser")).toBe(first);
      writeFileSync(lockfile, "dep: 2.0");
      const updated = graph.forBuild("browser")!;
      expect(updated.size).toBe(0);
      first.set("late", value);
      expect(updated.has("late")).toBe(false);
      expect(graph.forBuild("another target")).not.toBe(updated);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("compiles each page and its own virtual modules afresh, including changed named exports", async () => {
    const edges: VendorEdges = new Map();
    const graph = vi.spyOn(installedVendorGraph, "forBuild").mockReturnValue(edges);
    const writes = vi.spyOn(edges, "set");
    try {
      for (const [label, method] of [["PAGE_ALPHA", "createElement"], ["PAGE_BETA", "useState"]] as const) {
        const h = host();
        h.modules.set("uiux-host:runtime", { loader: "js", contents: `import { ${method} as selected } from 'react'; export const output = '${label}:' + typeof selected;` });
        const bundle = await compileHostedPreviewBundle({ appModuleTs: `import { output } from 'uiux-host:runtime'; export function mountApp(root){root.textContent = output;}`,
          title: label, css: "", designRationale: "", usedCapabilities: [] }, null, { host: h });
        const root = { textContent: "" };
        runInNewContext(bundle.js, { document: { getElementById: () => root } });
        expect(root.textContent).toBe(`${label}:function`);
        expect(bundle.js).not.toContain(label === "PAGE_ALPHA" ? "PAGE_BETA" : "PAGE_ALPHA");
        if (label === "PAGE_ALPHA") expect(writes).toHaveBeenCalled();
        else expect(writes).not.toHaveBeenCalled();
        writes.mockClear();
      }
      expect(graph).toHaveBeenCalledTimes(2);
    } finally {
      graph.mockRestore();
    }
  });
});
