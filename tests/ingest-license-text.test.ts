import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { DatabaseSync } from "node:sqlite";
import { afterEach, describe, expect, it } from "vitest";
import { SqliteRegistryStore } from "@uiux-agent/core";
import { ingestComponentDirectory, ingestStyleLibrary } from "@uiux-agent/ingest";

const here = path.dirname(fileURLToPath(import.meta.url));
const fixturesComponentsDir = path.resolve(here, "..", "fixtures", "components");
const tempDirs: string[] = [];

afterEach(() => {
  while (tempDirs.length > 0) rmSync(tempDirs.pop()!, { recursive: true, force: true });
});

const MIT_TEXT = "MIT License\r\n\r\nCopyright (c) 2024 Example Authors\r\n\r\nPermission is hereby granted, free of charge...\r\n";

function styleLibrary(rows: Array<{ id: string; sourceId: string; slug: string; license: string }>): string {
  const root = mkdtempSync(path.join(tmpdir(), "uiux-license-text-"));
  tempDirs.push(root);
  const db = new DatabaseSync(path.join(root, "catalog.sqlite"));
  db.exec(`CREATE TABLE components (
    id TEXT PRIMARY KEY, source_id TEXT, source_name TEXT, name TEXT, slug TEXT, title TEXT, description TEXT,
    registry_type TEXT, kind TEXT, category TEXT, framework TEXT, source_only INTEGER DEFAULT 0, source_url TEXT DEFAULT '',
    tags_json TEXT, dependencies_json TEXT, files_json TEXT, demo_id TEXT, homepage TEXT, license TEXT, content_hash TEXT
  );`);
  const insert = db.prepare(`INSERT INTO components VALUES (?, ?, ?, ?, ?, ?, ?, 'registry:ui', 'component', 'ui', 'react', 0, '', '[]', '[]', ?, NULL, ?, ?, ?)`);
  for (const row of rows) {
    const dir = path.join(root, "sources", row.sourceId, row.slug);
    mkdirSync(dir, { recursive: true });
    const fileName = `${row.slug}.tsx`;
    writeFileSync(path.join(dir, fileName), `export function C() { return <div>${row.slug}</div>; }`, "utf8");
    insert.run(
      row.id, row.sourceId, row.sourceId, row.slug, row.slug, row.slug, `${row.slug} fixture`,
      JSON.stringify([{ fileName, originalPath: fileName, type: "registry:ui", bytes: 10 }]),
      `https://example.com/${row.sourceId}`, row.license, `hash-${row.id}`,
    );
  }
  db.close();
  return root;
}

describe("ingest keeps upstream license text for export notices", () => {
  it("stores the source's LICENSE.upstream.txt text with copyright lines in Plane B only", async () => {
    const lib = styleLibrary([
      { id: "acme/card", sourceId: "acme", slug: "card", license: "MIT" },
      { id: "bare/card", sourceId: "bare", slug: "card", license: "MIT" },
    ]);
    writeFileSync(path.join(lib, "sources", "acme", "LICENSE.upstream.txt"), MIT_TEXT, "utf8");
    const store = new SqliteRegistryStore(":memory:");
    try {
      await ingestStyleLibrary({ styleLibraryDir: lib, store, namespace: "default" });
      const vault = store.getPrivateVault("default", "acme/card");
      expect(vault?.provenance.licenseText).toBe("MIT License\n\nCopyright (c) 2024 Example Authors\n\nPermission is hereby granted, free of charge...");
      expect(store.getPrivateVault("default", "bare/card")?.provenance.licenseText).toBeUndefined();
      expect(JSON.stringify(store.getPublicContract("default", "acme/card"))).not.toContain("Copyright");
    } finally {
      store.close();
    }
  });

  it("re-ingests a component when its source license text changes", async () => {
    const lib = styleLibrary([{ id: "acme/card", sourceId: "acme", slug: "card", license: "MIT" }]);
    const store = new SqliteRegistryStore(":memory:");
    try {
      const first = await ingestStyleLibrary({ styleLibraryDir: lib, store, namespace: "default" });
      expect(first.ingestedComponents).toEqual(["acme/card"]);
      writeFileSync(path.join(lib, "sources", "acme", "LICENSE"), MIT_TEXT, "utf8");
      const second = await ingestStyleLibrary({ styleLibraryDir: lib, store, namespace: "default" });
      expect(second.ingestedComponents).toEqual(["acme/card"]);
      expect(store.getPrivateVault("default", "acme/card")?.provenance.licenseText).toContain("Copyright (c) 2024 Example Authors");
    } finally {
      store.close();
    }
  });

  it("stores the fixture directory LICENSE text for directory ingestion", async () => {
    const store = new SqliteRegistryStore(":memory:");
    try {
      await ingestComponentDirectory({ sourceDir: fixturesComponentsDir, store, namespace: "default" });
      const vault = store.getPrivateVault("default", "spotlight-bento");
      expect(vault?.provenance.license).toBe("MIT");
      expect(vault?.provenance.licenseText).toMatch(/^MIT License\n\nCopyright \(c\) \d{4} /);
    } finally {
      store.close();
    }
  });
});
