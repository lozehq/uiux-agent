import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, describe, expect, it } from "vitest";
import { canMountOnHost, planSections, privateSourceNames } from "@uiux-agent/composer";
import { SqliteRegistryStore } from "@uiux-agent/core";
import { CN_SHIM_PATH, buildSourceIndex, ingestStyleLibrary, parseIngestCliArgs, resolveLibraryClosure } from "@uiux-agent/ingest";

const tempDirs: string[] = [];
afterEach(() => {
  while (tempDirs.length > 0) rmSync(tempDirs.pop()!, { recursive: true, force: true });
});

interface Row {
  id: string;
  slug: string;
  kind?: string;
  files: Array<{ fileName: string; originalPath: string; content: string }>;
}

function catalog(rows: Row[]): string {
  const root = mkdtempSync(path.join(tmpdir(), "uiux-closure-"));
  tempDirs.push(root);
  const db = new DatabaseSync(path.join(root, "catalog.sqlite"));
  db.exec(`CREATE TABLE components (
    id TEXT PRIMARY KEY, source_id TEXT, source_name TEXT, name TEXT, slug TEXT, title TEXT, description TEXT,
    registry_type TEXT, kind TEXT, category TEXT, framework TEXT, source_only INTEGER, source_url TEXT,
    tags_json TEXT, dependencies_json TEXT, files_json TEXT, demo_id TEXT, homepage TEXT, license TEXT, content_hash TEXT)`);
  const insert = db.prepare("INSERT INTO components VALUES (?, ?, ?, ?, ?, ?, '', 'registry:ui', ?, 'ui', 'react', 0, '', '[]', '[]', ?, NULL, '', 'MIT', ?)");
  for (const row of rows) {
    const [sourceId] = row.id.split("/");
    const dir = path.join(root, "sources", sourceId!, row.slug);
    mkdirSync(dir, { recursive: true });
    for (const file of row.files) writeFileSync(path.join(dir, file.fileName), file.content, "utf8");
    const meta = row.files.map(({ fileName, originalPath }) => ({ fileName, originalPath, sourcePath: originalPath }));
    insert.run(row.id, sourceId!, sourceId!, row.slug, row.slug, row.slug, row.kind ?? "component", JSON.stringify(meta), `hash-${row.id}`);
  }
  db.close();
  return root;
}

const BUTTON = `import { cn } from "@/lib/utils";
export function Button({ label }: { label: string }) {
  return <button className={cn("rounded px-3")}>{label}</button>;
}
`;
const CTA = `import { Button } from "../../button/button";
import { useGlow } from "@/hooks/use-glow";
export function CtaSection({ title }: { title: string }) {
  useGlow();
  return <section><h2>{title}</h2><Button label="Start" /></section>;
}
`;

describe("library-internal files (spec 16 follow-up)", () => {
  it("pulls a file another row owns, adds the cn helper and rewrites imports to the library layout", () => {
    const index = buildSourceIndex([
      { slug: "button", files: [{ fileName: "button.tsx", originalPath: "@components/arc/button/button.tsx" }] },
    ]);
    const closure = resolveLibraryClosure({
      ownFiles: [{ fileName: "cta.tsx", content: CTA, meta: { originalPath: "@components/arc/blocks/cta/cta.tsx" } }],
      index,
      readFile: (ref) => (ref.fileName === "button.tsx" ? BUTTON : undefined),
    });
    expect(closure.needsLibraryLayout).toBe(true);
    expect(closure.pulledFiles).toBe(1);
    expect(closure.synthesized).toEqual([CN_SHIM_PATH]);
    expect(closure.unresolved).toEqual(["@/hooks/use-glow"]);
    const byPath = new Map(closure.files.map((file) => [file.relativePath, file]));
    expect([...byPath.keys()]).toEqual(["components/arc/blocks/cta/cta.tsx", "components/arc/button/button.tsx", CN_SHIM_PATH]);
    expect(byPath.get("components/arc/blocks/cta/cta.tsx")!.content).toContain('from "../../button/button"');
    expect(byPath.get("components/arc/button/button.tsx")!.content).toContain('from "../../../lib/utils"');
    expect(byPath.get(CN_SHIM_PATH)!.content).toContain("twMerge(clsx(inputs))");
  });

  it("keeps the flat layout when a component's own files already import each other side by side", () => {
    const closure = resolveLibraryClosure({
      ownFiles: [
        { fileName: "card.tsx", content: `import { items } from "./card-data";\nexport const Card = () => items.length;\n` },
        { fileName: "card-data.ts", content: "export const items = [1, 2];\n" },
      ],
      index: new Map(),
      readFile: () => undefined,
    });
    expect(closure.needsLibraryLayout).toBe(false);
    expect(closure.unresolved).toEqual([]);
  });

  it("ingests the library layout, skips excluded sources, and Plane B can tell which components mount", async () => {
    const dir = catalog([
      { id: "arcui/button", slug: "button", files: [{ fileName: "button.tsx", originalPath: "@components/arc/button/button.tsx", content: BUTTON }] },
      { id: "arcui/cta-section", slug: "cta-section", kind: "block", files: [{ fileName: "cta-section.tsx", originalPath: "@components/arc/blocks/cta-section/cta-section.tsx", content: CTA }] },
      { id: "uiux-native/demo-card", slug: "demo-card", files: [{ fileName: "demo-card.tsx", originalPath: "demo-card.tsx", content: "export const DemoCard = () => null;\n" }] },
    ]);
    const store = new SqliteRegistryStore(":memory:");
    try {
      const summary = await ingestStyleLibrary({ styleLibraryDir: dir, store, excludeSources: ["uiux-native"] });
      expect(summary.ingestedComponents.sort()).toEqual(["arcui/button", "arcui/cta-section"]);
      expect(summary.skippedExcludedSources).toBe(1);
      expect(summary.libraryFilesLinked).toBe(2);
      expect(store.getPublicContract("default", "uiux-native/demo-card")).toBeNull();

      const cta = store.getPrivateVault("default", "arcui/cta-section")!;
      expect(cta.entryFile).toBe("components/arc/blocks/cta-section/cta-section.tsx");
      expect(cta.sourceFiles.map((file) => file.relativePath)).toEqual([
        "components/arc/blocks/cta-section/cta-section.tsx",
        "components/arc/button/button.tsx",
        CN_SHIM_PATH,
      ]);
      // Only the import nothing in the library can serve is left as an internal dependency,
      // and `@/` aliases never show up as npm packages.
      expect(cta.internalDeps).toEqual(["@/hooks/use-glow"]);
      expect(Object.keys(cta.externalDeps).some((name) => name.startsWith("@/"))).toBe(false);
      expect(store.getPublicContract("default", "arcui/cta-section")!.externalPackageNames).toEqual(expect.arrayContaining(["clsx", "tailwind-merge"]));

      for (const [id, expected] of [["arcui/button", true], ["arcui/cta-section", false]] as const) {
        const closure = store.getPrivateBundleClosure("default", [id]);
        const vault = closure.components.find((component) => component.id === id)!;
        expect(canMountOnHost(store.getPublicContract("default", id)!, vault, closure, { forExport: true })).toBe(expected);
      }

      expect(store.removeComponents("default", ["arcui/button", "arcui/missing"])).toBe(1);
      expect(store.getPublicContract("default", "arcui/button")).toBeNull();
      expect(store.getPrivateVault("default", "arcui/button")).toBeNull();
      expect(store.searchFts("default", "button", 10).some((match) => match.id === "arcui/button")).toBe(false);
    } finally {
      store.close();
    }
  });

  it("resolves the assistant-ui registry's cn placeholder inside the offline closure", async () => {
    const id = "assistant-ui/elements-example";
    const entry = `import { cn } from "@/lib/utils";\nexport function Example({ title }: { title: string }) { return <p className={cn("p-2", "p-4")}>{title}</p>; }\n`;
    const dir = catalog([
      { id, slug: "elements-example", files: [{ fileName: "example.tsx", originalPath: "components/assistant-ui/elements/example.tsx", content: entry }] },
      { id: "assistant-ui/utils", slug: "utils", kind: "lib", files: [{ fileName: "utils.ts", originalPath: "lib/utils.ts", content: 'export { cn } from "cn";\n' }] },
    ]);
    const store = new SqliteRegistryStore(":memory:");
    try {
      await ingestStyleLibrary({ styleLibraryDir: dir, store });
      const contract = store.getPublicContract("default", id)!;
      const closure = store.getPrivateBundleClosure("default", [id]);
      const vault = closure.components[0]!;
      expect(vault.sourceFiles.find((file) => file.relativePath === CN_SHIM_PATH)?.content).toContain("twMerge(clsx(inputs))");
      expect(contract.externalPackageNames).toEqual(expect.arrayContaining(["clsx", "tailwind-merge"]));
      expect(contract.externalPackageNames).not.toContain("cn");
      expect(canMountOnHost(contract, vault, closure, { forExport: true })).toBe(true);
      expect((await ingestStyleLibrary({ styleLibraryDir: dir, store })).skippedUnchanged).toEqual([id]);
    } finally {
      store.close();
    }
  });

  it.each([
    ["other-library", 'export { cn } from "cn";'],
    ["assistant-ui", 'export { cn } from "cn"; export const more = 1;'],
    ["assistant-ui", 'export const cn = (...values: string[]) => values.join(" ");'],
  ])("does not replace genuine or unrecognized helpers (%s)", (sourceId, content) => {
    const closure = resolveLibraryClosure({
      sourceId,
      ownFiles: [{ fileName: "utils.ts", content, meta: { originalPath: "lib/utils.ts" } }],
      index: new Map(),
      readFile: () => undefined,
    });
    expect(closure.files[0]?.content).toBe(content);
    expect(closure.synthesized).toEqual([]);
  });

  it("parses --exclude-sources and --remove-ids", () => {
    expect(parseIngestCliArgs(["--style-library", "lib", "--exclude-sources", "uiux-native"]).excludeSources).toEqual(["uiux-native"]);
    const removal = parseIngestCliArgs(["--remove-ids", "a,b", "--db", "x.sqlite"]);
    expect(removal.mode).toBe("remove");
    expect(removal.removeIds).toEqual(["a", "b"]);
    expect(() => parseIngestCliArgs(["--remove-ids", "a", "--style-library", "lib"])).toThrow();
  });

  it("does not ban a library name that is part of the public component id", () => {
    const record = (id: string, sourceRepo: string) => ({
      id,
      entryFile: "a.tsx",
      sourceFiles: [],
      provenance: { originType: "open-source-curated", sourceRepo, license: "MIT" },
    });
    const names = privateSourceNames({
      components: [record("chanhdai/logos-swap", "chanhdai"), record("acme/card", "acme-private-repo")],
      sharedModules: [],
      mergedExternalDeps: {},
      missingInternalDeps: [],
    } as never);
    expect(names).not.toContain("chanhdai");
    expect(names).toContain("acme-private-repo");
  });

  it("passes over a section candidate that would not mount when another one would", async () => {
    const contract = (id: string, rank: string) => ({
      id,
      namespace: "default",
      name: rank,
      displayName: `Hero ${rank}`,
      category: "hero",
      framework: "react-tsx",
      styleSystem: "tailwind",
      summary: "hero banner",
      visualTags: [],
      motionProfile: { intensity: "medium" },
    });
    const first = contract("lib/hero-broken", "Broken");
    const second = contract("lib/hero-ready", "Ready");
    const result = await planSections({
      request: { prompt: "landing page", namespace: "default" } as never,
      layout: "landing",
      title: "Landing",
      catalog: {
        async searchCapabilities(query) {
          return (/hero/.test(query) ? [first, second] : []) as never;
        },
        mountableIds: (ids) => new Set(ids.filter((id) => id === "lib/hero-ready")),
      },
    });
    expect(result!.nodes.map((node) => node.componentId)).toContain("lib/hero-ready");
    expect(result!.nodes.map((node) => node.componentId)).not.toContain("lib/hero-broken");
  });
});
