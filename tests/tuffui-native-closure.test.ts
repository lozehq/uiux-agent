import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { backup, DatabaseSync } from "node:sqlite";
import { createHash } from "node:crypto";
import { afterEach, describe, expect, it } from "vitest";
import { SqliteRegistryStore } from "@uiux-agent/core";
import { ingestStyleLibrary } from "@uiux-agent/ingest";
import { buildSourceIndex, resolveLibraryClosure } from "../packages/ingest/src/style-library-closure.js";
import { findLibraryThemes } from "../packages/ingest/src/style-library-theme.js";

type Row = { slug: string; source?: string; content?: string; type?: string; license?: string; sourceOnly?: boolean; target?: string; deps?: string[] };
const syntheticDirectories: string[] = [];
afterEach(() => {
  for (const directory of syntheticDirectories.splice(0)) rmSync(directory, { recursive: true, force: true });
});
const names = ["action-button", "agent-avatar", "agent-composer", "chat-thread", "context-window-meter", "conversation-list", "key-hint", "prompt-suggestions", "status-pill", "tooltip-hint", "rolling-number", "motion-tokens"];
const meta = (slug: string, type = "registry:ui") => ({
  fileName: `${slug}.${type === "registry:lib" ? "ts" : "tsx"}`,
  sourcePath: `registry/${slug}/${slug}.${type === "registry:lib" ? "ts" : "tsx"}`, type,
});
const theme = (value = "oklch(0.9 0 0)") => JSON.stringify({ type: "registry:theme", cssVars: { light: { surface: value }, dark: { surface: "#111" } } });
function catalog(rows: Row[]) {
  const root = mkdtempSync(path.join(tmpdir(), "uiux-tuffui-test-"));
  syntheticDirectories.push(root);
  const db = new DatabaseSync(path.join(root, "catalog.sqlite"));
  db.exec(`CREATE TABLE components (
    id TEXT PRIMARY KEY, source_id TEXT, source_name TEXT, name TEXT, slug TEXT, title TEXT, description TEXT,
    registry_type TEXT, kind TEXT, category TEXT, framework TEXT, source_only INTEGER, source_url TEXT,
    tags_json TEXT, dependencies_json TEXT, files_json TEXT, demo_id TEXT, homepage TEXT, license TEXT, content_hash TEXT)`);
  const insert = db.prepare("INSERT INTO components VALUES (?,?,?,?,?,?,'',? ,?,'ui','react',?,'','[]',?,?,NULL,'',?,'original')");
  for (const r of rows) {
    const source = r.source ?? "tuffui";
    const f = r.slug === "theme" ? { fileName: "registry-item.json", sourcePath: "registry-item.json", type: "registry:lib" } : meta(r.slug, r.type);
    const dir = path.join(root, "sources", source, r.slug);
    mkdirSync(dir, { recursive: true });
    writeFileSync(path.join(dir, f.fileName), r.content ?? "export const Part = () => null;");
    insert.run(`${source}/${r.slug}`, source, source, r.slug, r.slug, r.slug, f.type, r.slug === "theme" || r.type === "registry:lib" ? "lib" : "component", Number(r.sourceOnly ?? false), JSON.stringify(r.deps ?? []), JSON.stringify([{ ...f, ...(r.target ? { target: r.target } : {}) }]), r.license ?? "MIT");
  }
  db.close();
  return root;
}

describe("TUFFUI native offline closure", () => {
  it("reproduces twelve missing installation paths, then resolves them only in TUFFUI", () => {
    const rows = names.map(slug => ({ slug, files: [meta(slug, slug === "motion-tokens" ? "registry:lib" : "registry:ui")] }));
    const content = names.map(n => `import "@/components/ui/${n}";`).join("\n").replace("@/components/ui/motion-tokens", "@/lib/motion-tokens");
    const ownFiles = [{ fileName: "chat.tsx", content }];
    const readFile = () => 'import { cn } from "@/lib/utils"; export const Part = () => null;';
    expect(resolveLibraryClosure({ ownFiles, index: buildSourceIndex(rows), readFile }).unresolved).toHaveLength(12);
    const fixed = resolveLibraryClosure({ sourceId: "tuffui", ownFiles, index: buildSourceIndex(rows, "tuffui"), readFile });
    expect(fixed.unresolved).toEqual([]);
    expect(fixed.pulledFiles).toBe(12);
    expect(fixed.synthesized).toEqual(["lib/utils.ts"]);
  });

  it("uses explicit targets, rejects collisions and unsafe metadata", () => {
    const files = [{ ...meta("button"), target: "components/ui/custom.tsx" }];
    const index = buildSourceIndex([{ slug: "button", files }], "tuffui");
    expect(index.has("components/ui/custom.tsx")).toBe(true);
    expect(index.has("components/ui/button.tsx")).toBe(false);
    expect(() => buildSourceIndex([{ slug: "button", files }, { slug: "other", files: [{ ...meta("other"), target: "components/ui/custom.tsx" }] }], "tuffui")).toThrow(/ERR_INGEST/);
    for (const target of ["../outside.ts", "/absolute.ts", "C:\\outside.ts", "components/../outside.ts", "@/../../outside"]) {
      expect(() => buildSourceIndex([{ slug: "button", files: [{ ...meta("button"), target }] }], "tuffui")).toThrow(/ERR_INGEST/);
    }
  });

  it("respects originalPath installation metadata without inventing an alternate alias", () => {
    const index = buildSourceIndex([{ slug: "button", files: [{ ...meta("button"), originalPath: "components/ui/custom.tsx" }] }], "tuffui");
    expect(index.has("components/ui/custom.tsx")).toBe(true);
    expect(index.has("components/ui/button.tsx")).toBe(false);
  });

  it("does not synthesize helpers for traversal or bypass forbidden helpers", () => {
    const invalid = resolveLibraryClosure({
      ownFiles: [{ fileName: "entry.tsx", content: 'import "@/../lib/utils"; import "../../lib/utils";' }],
      index: new Map(), readFile: () => undefined,
    });
    expect(invalid.synthesized).toEqual([]);
    expect(invalid.unresolved).toHaveLength(2);
    const denied = resolveLibraryClosure({
      ownFiles: [{ fileName: "entry.tsx", content: 'import "@/lib/utils";' }],
      index: buildSourceIndex([{ slug: "utils", files: [{ fileName: "utils.ts", sourcePath: "lib/utils.ts" }] }]),
      readFile: () => undefined,
    });
    expect(denied.synthesized).toEqual([]);
    expect(denied.unresolved).toEqual(["@/lib/utils"]);
  });

  it("filters only outputs, walks recursive deps, preserves unrelated records, and invalidates changed dependencies", async () => {
    const root = catalog([
      { slug: "chat", content: 'import { Part } from "@/components/ui/button"; export function Chat() { return <Part/>; }' },
      { slug: "button", content: 'import "@/components/ui/nested"; export const Part = () => <div style={{color:"var(--surface)"}}/>;', deps: ["radix-ui@1.4.3"] },
      { slug: "nested", content: 'import "@/components/ui/button"; export const Nested = 1;' },
      { slug: "theme", content: theme() },
      { slug: "unrelated" },
    ]);
    const store = new SqliteRegistryStore(":memory:");
    try {
      store.upsertDesignTokens({
        namespace: "default", version: "1", cssRootVariables: { "--unchanged": "red" },
        domains: { color: {}, typography: {}, spacing: {}, radius: {}, shadow: {}, motion: {} },
        updatedAt: "2026-01-01T00:00:00.000Z",
      });
      const tokensBefore = store.getDesignTokens("default");
      await ingestStyleLibrary({ styleLibraryDir: root, store, componentIds: ["tuffui/unrelated"] });
      const before = store.getPrivateVault("default", "tuffui/unrelated");
      const options = { styleLibraryDir: root, store, componentIds: ["tuffui/chat"] };
      expect((await ingestStyleLibrary(options)).ingestedComponents).toEqual(["tuffui/chat"]);
      const vault = store.getPrivateVault("default", "tuffui/chat")!;
      expect(vault.internalDeps).toEqual([]);
      expect(vault.sourceFiles).toHaveLength(4);
      expect(vault.externalDeps["radix-ui"]).toBe("1.4.3");
      expect(vault.sourceFiles.find(f => f.role === "style")?.content).toContain(".dark");
      expect(store.getPrivateVault("default", "tuffui/button")).toBeNull();
      expect(store.getPrivateVault("default", "tuffui/unrelated")).toEqual(before);
      expect((await ingestStyleLibrary(options)).skippedUnchanged).toEqual(["tuffui/chat"]);
      const file = path.join(root, "sources/tuffui/nested/nested.tsx");
      writeFileSync(file, readFileSync(file, "utf8") + "\nexport const Changed = 2;");
      expect((await ingestStyleLibrary(options)).ingestedComponents).toEqual(["tuffui/chat"]);
      expect(store.getPrivateVault("default", "tuffui/chat")!.contentHash).not.toBe(vault.contentHash);
      expect((await ingestStyleLibrary({ ...options, componentIds: [] })).scannedTotal).toBe(0);
      expect(store.getDesignTokens("default")).toEqual(tokensBefore);
    } finally { store.close(); }
  });

  it.each([{ license: "GPL-3.0" }, { sourceOnly: true }, { content: theme("red;}body{display:none") }])("fails closed for unusable theme %j", async boundary => {
    const root = catalog([
      { slug: "chat", content: 'export const Chat = () => <div style={{ color: "var(--surface)" }}/>;' },
      { slug: "theme", content: theme(), ...boundary },
    ]);
    const store = new SqliteRegistryStore(":memory:");
    try {
      const result = await ingestStyleLibrary({ styleLibraryDir: root, store, componentIds: ["tuffui/chat"] });
      expect(result.ingestedComponents).toEqual([]);
      expect(result.warnings.join("\n")).toContain("ERR_INGEST_INVALID_THEME");
    } finally { store.close(); }
  });

  it.each([{ license: "GPL-3.0" }, { sourceOnly: true }, { source: "other" }])("does not pull unauthorized or cross-source dependencies: %j", async boundary => {
    const root = catalog([
      { slug: "chat", content: 'import "@/components/ui/button"; export const Chat = () => null;' },
      { slug: "button", ...boundary },
    ]);
    const store = new SqliteRegistryStore(":memory:");
    try {
      await ingestStyleLibrary({ styleLibraryDir: root, store, componentIds: ["tuffui/chat"] });
      const vault = store.getPrivateVault("default", "tuffui/chat")!;
      expect(vault.internalDeps).toContain("@/components/ui/button");
      expect(vault.sourceFiles).toHaveLength(1);
    } finally { store.close(); }
  });

  it("retains the Spectrum cn-only baseline", async () => {
    const root = catalog([{ source: "spectrumui", slug: "task-rows", content: 'import { cn } from "@/lib/utils"; export const TaskRows = () => <div className={cn("x")}/>;' }]);
    const store = new SqliteRegistryStore(":memory:");
    try {
      await ingestStyleLibrary({ styleLibraryDir: root, store, componentIds: ["spectrumui/task-rows"] });
      expect(store.getPrivateVault("default", "spectrumui/task-rows")!.sourceFiles).toHaveLength(2);
      expect(store.getPrivateVault("default", "spectrumui/task-rows")!.internalDeps).toEqual([]);
    } finally { store.close(); }
  });

  it("converts only scoped JSON themes and rejects malformed/unsafe cssVars", () => {
    const rows = [{ slug: "theme", files: [{ fileName: "registry-item.json" }] }];
    expect(findLibraryThemes(rows, () => theme(), "other")).toEqual([]);
    const result = findLibraryThemes(rows, () => theme(), "tuffui");
    expect(result[0]?.content).toContain("--surface: oklch(0.9 0 0)");
    expect(result[0]?.content).toContain("tuffui/theme/registry-item.json");
    for (const raw of ["{", "{}", theme("red;}body{display:none"), theme("url(https://bad.test)"), theme("\\75rl(x)"), theme("</style>"), theme("image-set(var(--remote))"), theme("x".repeat(513)), " ".repeat(64_001)]) {
      expect(() => findLibraryThemes(rows, () => raw, "tuffui")).toThrow(/ERR_INGEST/);
    }
  });

  it.runIf(process.env["UIUX_VALIDATE_TUFFUI_BACKUP"] === "1")("validates only the real three assets on a consistent NEW backup", async () => {
    const ids = ["tuffui/ai-chat", "tuffui/model-picker", "spectrumui/task-rows"];
    const root = mkdtempSync(path.join(tmpdir(), "uiux-phase-a-backup-"));
    const destination = path.join(root, "registry.sqlite");
    const original = new DatabaseSync(path.resolve("data/registry.sqlite"), { readOnly: true });
    try { await backup(original, destination); } finally { original.close(); }
    const fingerprint = () => {
      const db = new DatabaseSync(destination, { readOnly: true });
      try {
        const values = [];
        for (const table of ["public_contracts", "private_vault", "contract_embeddings", "private_shared_modules", "design_tokens", "audit_events", "design_sessions", "session_idempotency", "guard_requests", "guard_exposures"]) {
          const rows = db.prepare(`SELECT * FROM ${table}`).all().filter(row => !(row.namespace === "default" && ids.includes(String(row.id))));
          values.push([table, rows.map(row => JSON.stringify(row)).sort()]);
        }
        return createHash("sha256").update(JSON.stringify(values)).digest("hex");
      } finally { db.close(); }
    };
    const before = fingerprint();
    const store = new SqliteRegistryStore(destination);
    try {
      const options = { styleLibraryDir: path.resolve("style-library"), store, componentIds: ids };
      const result = await ingestStyleLibrary(options);
      expect(result.ingestedComponents.sort()).toEqual([...ids].sort());
      expect(result.warnings).toEqual([]);
      const evidence = ids.map(id => {
        const vault = store.getPrivateVault("default", id)!;
        expect(vault.internalDeps).toEqual([]);
        return { id, files: vault.sourceFiles.length, styles: vault.sourceFiles.filter(f => f.role === "style").length, hash: vault.contentHash, externalDeps: vault.externalDeps };
      });
      expect((await ingestStyleLibrary(options)).skippedUnchanged.sort()).toEqual([...ids].sort());
      expect(fingerprint()).toBe(before);
      console.log(JSON.stringify({ backup: destination, unaffectedFingerprintBefore: before, unaffectedFingerprintAfter: fingerprint(), evidence }));
    } finally { store.close(); }
  });
});
