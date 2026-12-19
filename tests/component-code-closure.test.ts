import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, describe, expect, it } from "vitest";
import { StyleCatalogStore } from "../packages/studio/src/catalog.js";
import { createStudioApp } from "../packages/studio/src/app.js";

interface FileInput { path: string; content: string; missing?: boolean }
interface RowInput {
  id: string;
  files: FileInput[];
  registryDependencies?: string[];
  demoId?: string;
  dependencies?: string[];
}
interface ClosureReport {
  status: "complete" | "incomplete" | "not-requested";
  unresolved: Array<{ sourceId: string; file: string; specifier: string; kind: "module" | "registry" | "source-file" }>;
}
const stores: StyleCatalogStore[] = [];
const roots: string[] = [];
afterEach(() => {
  for (const store of stores.splice(0)) store.reload();
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

function fixture(rows: RowInput[]) {
  const root = mkdtempSync(path.join(tmpdir(), "uiux-code-closure-"));
  roots.push(root);
  const db = new DatabaseSync(path.join(root, "catalog.sqlite"));
  db.exec(`CREATE TABLE components (
    id TEXT PRIMARY KEY, source_id TEXT, source_name TEXT, source_group TEXT, name TEXT, slug TEXT,
    title TEXT, description TEXT, registry_type TEXT, kind TEXT, category TEXT, framework TEXT,
    source_only INTEGER, source_url TEXT, tags_json TEXT, dependencies_json TEXT, registry_deps_json TEXT,
    files_json TEXT, demo_id TEXT, homepage TEXT, license TEXT, file_count INTEGER, total_bytes INTEGER,
    content_hash TEXT, pulled_at TEXT
  )`);
  const insert = db.prepare(`INSERT INTO components VALUES (${Array(25).fill("?").join(",")})`);
  for (const row of rows) {
    const [sourceId, slug] = row.id.split("/") as [string, string];
    const directory = path.join(root, "sources", sourceId, slug);
    mkdirSync(directory, { recursive: true });
    const files = row.files.map((file, index) => {
      const fileName = `file-${index}${path.extname(file.path)}`;
      if (!file.missing) writeFileSync(path.join(directory, fileName), file.content);
      return { fileName, originalPath: file.path, sourcePath: file.path, type: "registry:file", bytes: Buffer.byteLength(file.content) };
    });
    insert.run(row.id, sourceId, sourceId, "core", slug, slug, slug, "Fixture", "registry:ui", "component",
      "ui-primitives", "react", 0, "", "[]", JSON.stringify(row.dependencies ?? []),
      JSON.stringify(row.registryDependencies ?? []), JSON.stringify(files), row.demoId ?? null,
      "", "MIT", files.length, files.reduce((sum, file) => sum + file.bytes, 0), row.id, "2026-01-01T00:00:00.000Z");
  }
  db.close();
  const catalog = new StyleCatalogStore(root);
  stores.push(catalog);
  return { root, catalog };
}
function report(bundle: unknown): ClosureReport {
  return (bundle as { dependencyClosure: ClosureReport }).dependencyClosure;
}

describe("component code dependency closure", () => {
  it("returns every dependency when a component reaches more than thirty files", () => {
    const imports = Array.from({ length: 36 }, (_, index) => `import { v${index} } from "./dep-${index}";`).join("\n");
    const { catalog } = fixture([
      { id: "fixture/root", files: [{ path: "src/root.ts", content: imports }] },
      ...Array.from({ length: 36 }, (_, index) => ({ id: `fixture/dep-${index}`, files: [{ path: `src/dep-${index}.ts`, content: `export const v${index} = ${index};` }] })),
    ]);
    const bundle = catalog.getCompleteComponentCode("fixture/root")!;
    expect(bundle.dependencyFiles).toHaveLength(36);
    expect(bundle.dependencyFiles.some(file => file.originalPath === "src/dep-35.ts")).toBe(true);
    expect(report(bundle)).toEqual({ status: "complete", unresolved: [] });
  });

  it("follows a dependency chain beyond four levels", () => {
    const { catalog } = fixture(Array.from({ length: 8 }, (_, index) => ({
      id: `fixture/dep-${index}`,
      files: [{ path: `src/dep-${index}.ts`, content: index === 7 ? "export const end = 7;" : `export * from "./dep-${index + 1}";` }],
    })));
    const bundle = catalog.getCompleteComponentCode("fixture/dep-0")!;
    expect(bundle.dependencyFiles.map(file => file.originalPath)).toEqual(Array.from({ length: 7 }, (_, index) => `src/dep-${index + 1}.ts`));
    expect(report(bundle)).toEqual({ status: "complete", unresolved: [] });
  });

  it("terminates cycles and includes repeated paths only once", () => {
    const { catalog } = fixture([
      { id: "fixture/root", files: [{ path: "src/root.ts", content: 'import "./a";\nimport "./b";' }] },
      { id: "fixture/a", files: [{ path: "src/a.ts", content: 'import "./b";\nimport "./root";' }] },
      { id: "fixture/b", files: [{ path: "src/b.ts", content: 'import "./a";' }] },
    ]);
    const bundle = catalog.getCompleteComponentCode("fixture/root")!;
    expect(bundle.dependencyFiles.map(file => file.originalPath).sort()).toEqual(["src/a.ts", "src/b.ts"]);
    expect(report(bundle)).toEqual({ status: "complete", unresolved: [] });
  });

  it("reports unresolved imports instead of returning an apparently complete closure", () => {
    const { catalog } = fixture([{ id: "fixture/root", files: [{ path: "src/root.ts", content: 'import "./missing";\nimport "./missing";\nimport React from "react";' }] }]);
    const bundle = catalog.getCompleteComponentCode("fixture/root")!;
    expect(report(bundle)).toEqual({ status: "incomplete", unresolved: [
      { sourceId: "fixture", file: "src/root.ts", specifier: "./missing", kind: "module" },
    ] });
  });

  it("follows registry-only dependencies recursively and reports missing records", () => {
    const { catalog } = fixture([
      { id: "fixture/root", files: [{ path: "root.ts", content: "export const root = 1;" }], registryDependencies: ["a"] },
      { id: "fixture/a", files: [{ path: "a.ts", content: "export const a = 1;" }], registryDependencies: ["b", "missing"] },
      { id: "fixture/b", files: [{ path: "b.ts", content: "export const b = 1;" }], registryDependencies: ["a"] },
    ]);
    const bundle = catalog.getCompleteComponentCode("fixture/root")!;
    expect(bundle.dependencyFiles.map(file => file.originalPath).sort()).toEqual(["a.ts", "b.ts"]);
    expect(report(bundle)).toEqual({ status: "incomplete", unresolved: [
      { sourceId: "fixture", file: "fixture/a", specifier: "missing", kind: "registry" },
    ] });
  });

  it("marks intentionally omitted dependencies as not requested", () => {
    const { catalog } = fixture([{ id: "fixture/root", files: [{ path: "root.ts", content: 'import "./missing";' }], dependencies: ["react"] }]);
    const bundle = catalog.getCompleteComponentCode("fixture/root", { includeDeps: false })!;
    expect(bundle.dependencyFiles).toEqual([]);
    expect(bundle.dependencies).toEqual(["react"]);
    expect(report(bundle)).toEqual({ status: "not-requested", unresolved: [] });
  });

  it("reports a declared source file missing on disk", () => {
    const { catalog } = fixture([{ id: "fixture/root", files: [
      { path: "root.ts", content: "export const root = 1;" },
      { path: "settings.ts", content: "export const config = 1;", missing: true },
    ] }]);
    expect(report(catalog.getCompleteComponentCode("fixture/root"))).toEqual({ status: "incomplete", unresolved: [
      { sourceId: "fixture", file: "fixture/root", specifier: "settings.ts", kind: "source-file" },
    ] });
  });

  it("uses the paired demo's own source when resolving registry references", () => {
    const { catalog } = fixture([
      { id: "fixture/root", demoId: "demo/example", files: [{ path: "root.ts", content: "export const root = 1;" }] },
      { id: "demo/example", registryDependencies: ["helper"], files: [{ path: "example.ts", content: "export const sample = 1;" }] },
      { id: "demo/helper", files: [{ path: "helper.ts", content: "export const helper = 1;" }] },
    ]);
    const bundle = catalog.getCompleteComponentCode("fixture/root")!;
    expect(bundle.dependencyFiles.map(file => file.fromId)).toEqual(["demo/helper"]);
    expect(report(bundle)).toEqual({ status: "complete", unresolved: [] });
    expect(catalog.getCompleteComponentCode("fixture/root", { includeDemo: false })!.dependencyFiles).toEqual([]);
  });

  it("finds supported aliases, multiline re-exports and Vue script imports", () => {
    const { catalog } = fixture([
      { id: "fixture/root", files: [{ path: "src/root.ts", content: 'export {\n helper\n} from "@lib/helper";\nimport "./view.vue";' }] },
      { id: "fixture/helper", files: [{ path: "lib/helper.ts", content: "export const helper = 1;" }] },
      { id: "fixture/view", files: [{ path: "src/view.vue", content: '<template><p>Example</p></template><script setup lang="ts">import "./deep";</script>' }] },
      { id: "fixture/deep", files: [{ path: "src/deep.ts", content: "export const deep = 1;" }] },
    ]);
    const bundle = catalog.getCompleteComponentCode("fixture/root")!;
    expect(bundle.dependencyFiles.map(file => file.originalPath).sort()).toEqual(["lib/helper.ts", "src/deep.ts", "src/view.vue"]);
    expect(report(bundle)).toEqual({ status: "complete", unresolved: [] });
  });

  it("does not drop a foreign dependency that shares an owned path", () => {
    const { catalog } = fixture([
      { id: "fixture/root", files: [{ path: "lib/root.ts", content: "export const root = 1;" }], registryDependencies: ["foreign"] },
      { id: "shadcn/foreign", files: [{ path: "lib/root.ts", content: "export const foreign = 1;" }] },
    ]);
    const bundle = catalog.getCompleteComponentCode("fixture/root")!;
    expect(bundle.dependencyFiles).toHaveLength(1);
    expect(bundle.dependencyFiles[0]!.sourceId).toBe("shadcn");
    expect(report(bundle)).toEqual({ status: "complete", unresolved: [] });
  });

  it("returns closure diagnostics consistently through single and batch code routes", async () => {
    const { root } = fixture([{ id: "fixture/root", files: [{ path: "root.ts", content: 'import "./missing";' }] }]);
    const studio = createStudioApp({ styleLibDir: root });
    stores.push(studio.catalog);
    const single = await studio.app.request("/api/v1/components/fixture/root/code");
    expect(single.status).toBe(200);
    const bundle = await single.json();
    expect(report(bundle).status).toBe("incomplete");
    const batch = await studio.app.request("/api/v1/components/code/batch", {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ codes: ["fixture/root"] }),
    });
    expect(batch.status).toBe(200);
    const result = await batch.json() as { found: number; missing: string[]; items: unknown[] };
    expect(result.found).toBe(1);
    expect(result.missing).toEqual([]);
    expect(report(result.items[0])).toEqual(report(bundle));
  });
});
