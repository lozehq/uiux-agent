import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DeterministicTemplateComposer, PreviewArtifactStore } from "@uiux-agent/composer";
import { HybridRetriever, SqliteDesignSessionStore, SqliteRegistryStore } from "@uiux-agent/core";
import { ingestStyleLibrary, isLicenseAllowed, parseIngestCliArgs } from "@uiux-agent/ingest";
import {
  CapabilitySearchResponseSchema,
  DesignSessionSchema,
  SessionGenerationResponseSchema,
  TaxonomyResponseSchema,
  projectPublicContract,
  type DualPlaneComponentAsset,
  type TenantPolicy,
} from "@uiux-agent/schema";
import { UiuxApiError, UiuxCloudClient, createUiuxAgentTools } from "@uiux-agent/sdk";
import { createUiuxApp } from "@uiux-agent/server";

const tempDirs: string[] = [];

function createTempDir(prefix: string): string {
  const dir = mkdtempSync(path.join(tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

interface FixtureRow {
  id: string;
  sourceId: string;
  sourceName?: string;
  name: string;
  slug: string;
  title?: string;
  description?: string;
  kind?: string;
  registryType?: string;
  category?: string;
  framework?: string;
  sourceOnly?: number;
  sourceUrl?: string;
  tags?: string[];
  dependencies?: string[];
  demoId?: string | null;
  homepage?: string;
  license: string;
  files: Array<{ fileName: string; originalPath?: string; content?: string; skipWrite?: boolean }>;
}

function createStyleLibraryFixture(rows: FixtureRow[]): string {
  const root = createTempDir("uiux-style-lib-fixture-");
  const dbPath = path.join(root, "catalog.sqlite");
  const db = new DatabaseSync(dbPath);
  db.exec(`
    CREATE TABLE sources (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      source_group TEXT NOT NULL,
      group_label TEXT NOT NULL,
      homepage TEXT NOT NULL,
      license TEXT NOT NULL,
      synced_count INTEGER NOT NULL,
      total_bytes INTEGER NOT NULL
    );
    CREATE TABLE components (
      id TEXT PRIMARY KEY,
      source_id TEXT NOT NULL,
      source_name TEXT NOT NULL,
      source_group TEXT NOT NULL,
      name TEXT NOT NULL,
      slug TEXT NOT NULL,
      title TEXT NOT NULL,
      description TEXT NOT NULL,
      registry_type TEXT NOT NULL,
      kind TEXT NOT NULL,
      category TEXT NOT NULL,
      framework TEXT NOT NULL,
      source_only INTEGER NOT NULL DEFAULT 0,
      source_url TEXT NOT NULL DEFAULT '',
      tags_json TEXT NOT NULL,
      dependencies_json TEXT NOT NULL,
      registry_deps_json TEXT NOT NULL,
      files_json TEXT NOT NULL,
      demo_id TEXT,
      homepage TEXT NOT NULL,
      license TEXT NOT NULL,
      file_count INTEGER NOT NULL,
      total_bytes INTEGER NOT NULL,
      content_hash TEXT NOT NULL,
      pulled_at TEXT NOT NULL
    );
  `);

  const seenSources = new Set<string>();
  const insertSource = db.prepare(`
    INSERT INTO sources (id, name, source_group, group_label, homepage, license, synced_count, total_bytes)
    VALUES (?, ?, 'base-ui', 'Fixture Group', ?, ?, 1, 100)
  `);
  const insertComponent = db.prepare(`
    INSERT INTO components (
      id, source_id, source_name, source_group, name, slug, title, description,
      registry_type, kind, category, framework, source_only, source_url,
      tags_json, dependencies_json, registry_deps_json, files_json,
      demo_id, homepage, license, file_count, total_bytes, content_hash, pulled_at
    ) VALUES (?, ?, ?, 'base-ui', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '[]', ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  for (const row of rows) {
    if (!seenSources.has(row.sourceId)) {
      seenSources.add(row.sourceId);
      insertSource.run(
        row.sourceId,
        row.sourceName ?? row.sourceId,
        row.homepage ?? `https://example.com/${row.sourceId}`,
        row.license,
      );
    }

    mkdirSync(path.join(root, "sources"), { recursive: true });
    const dir = path.join(root, "sources", row.sourceId, row.slug);
    if (row.files.some((file) => !file.skipWrite)) {
      mkdirSync(dir, { recursive: true });
    }
    const filesMeta = row.files.map((file) => {
      const content = file.content ?? "";
      if (!file.skipWrite) {
        const target = path.join(dir, file.fileName);
        mkdirSync(path.dirname(target), { recursive: true });
        writeFileSync(target, content, "utf8");
      }
      return {
        fileName: file.fileName,
        originalPath: file.originalPath ?? file.fileName,
        type: "registry:ui",
        bytes: Buffer.byteLength(content, "utf8"),
      };
    });

    insertComponent.run(
      row.id,
      row.sourceId,
      row.sourceName ?? row.sourceId,
      row.name,
      row.slug,
      row.title ?? row.name,
      row.description ?? `${row.name} fixture component`,
      row.registryType ?? "registry:ui",
      row.kind ?? "component",
      row.category ?? "ui-primitives",
      row.framework ?? "react",
      row.sourceOnly ?? 0,
      row.sourceUrl ?? `https://example.com/r/${row.slug}.json`,
      JSON.stringify(row.tags ?? ["fixture"]),
      JSON.stringify(row.dependencies ?? []),
      JSON.stringify(filesMeta),
      row.demoId ?? null,
      row.homepage ?? `https://example.com/${row.sourceId}`,
      row.license,
      filesMeta.length,
      filesMeta.reduce((sum, f) => sum + f.bytes, 0),
      `hash-${row.id}`,
      "2026-11-24T00:00:00.000Z",
    );
  }

  db.close();
  return root;
}

const TENANT_KEY = "step6-tenant-key";
const ADMIN_KEY = "step6-admin-key";
const SIGNING_SECRET = "step6-signing-secret-must-be-long-enough-123456";
const TENANTS: TenantPolicy[] = [
  {
    tenantId: "step6-tenant",
    apiKey: TENANT_KEY,
    namespaces: ["default", "unified"],
    maxRequestsPerMinute: 120,
    maxCapabilitiesPerSession: 50,
    allowSpecializedExport: false,
  },
];

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    rmSync(dir, { recursive: true, force: true });
  }
});

describe("Step 6: style-library offline ingestion, unified catalog & SDK session tools", () => {
  it("enforces the default commercial-safe license allowlist and rejects restricted licenses", async () => {
    expect(isLicenseAllowed("MIT")).toBe(true);
    expect(isLicenseAllowed("Apache-2.0")).toBe(true);
    expect(isLicenseAllowed("Internal")).toBe(true);
    expect(isLicenseAllowed("MIT (core source)")).toBe(true);
    expect(isLicenseAllowed("MIT (free component source)")).toBe(true);
    expect(isLicenseAllowed("MIT + Commons Clause")).toBe(false);
    expect(isLicenseAllowed("Open Registry")).toBe(false);
    expect(isLicenseAllowed("MIT / Free Tier")).toBe(false);
    expect(isLicenseAllowed("Transitions Snippet License")).toBe(false);
    expect(isLicenseAllowed("")).toBe(false);

    const tsx = `export function SampleCard({ title }: { title: string }) { return <section>{title}</section>; }`;
    const styleLibDir = createStyleLibraryFixture([
      {
        id: "shadcn/mit-card",
        sourceId: "shadcn",
        name: "mit-card",
        slug: "mit-card",
        license: "MIT",
        files: [{ fileName: "mit-card.tsx", content: tsx }],
      },
      {
        id: "spectrumui/apache-card",
        sourceId: "spectrumui",
        name: "apache-card",
        slug: "apache-card",
        license: "Apache-2.0",
        files: [{ fileName: "apache-card.tsx", content: tsx }],
      },
      {
        id: "uiux-native/internal-card",
        sourceId: "uiux-native",
        name: "internal-card",
        slug: "internal-card",
        license: "Internal",
        files: [{ fileName: "internal-card.tsx", content: tsx }],
      },
      {
        id: "goopui-react/scoped-mit",
        sourceId: "goopui-react",
        name: "scoped-mit",
        slug: "scoped-mit",
        license: "MIT (core source)",
        files: [{ fileName: "scoped-mit.tsx", content: tsx }],
      },
      {
        id: "reactbits/commons-clause-card",
        sourceId: "reactbits",
        name: "commons-clause-card",
        slug: "commons-clause-card",
        license: "MIT + Commons Clause",
        files: [{ fileName: "commons-clause-card.tsx", content: tsx }],
      },
      {
        id: "devl/open-registry-card",
        sourceId: "devl",
        name: "open-registry-card",
        slug: "open-registry-card",
        license: "Open Registry",
        files: [{ fileName: "open-registry-card.tsx", content: tsx }],
      },
      {
        id: "aceternity/free-tier-card",
        sourceId: "aceternity",
        name: "free-tier-card",
        slug: "free-tier-card",
        license: "MIT / Free Tier",
        files: [{ fileName: "free-tier-card.tsx", content: tsx }],
      },
      {
        id: "transitions/snippet-card",
        sourceId: "transitions",
        name: "snippet-card",
        slug: "snippet-card",
        license: "Transitions Snippet License",
        files: [{ fileName: "snippet-card.tsx", content: tsx }],
      },
    ]);

    const store = new SqliteRegistryStore(":memory:");
    try {
      const summary = await ingestStyleLibrary({
        styleLibraryDir: styleLibDir,
        store,
        namespace: "unified",
      });

      expect(summary.ingestedComponents.sort()).toEqual([
        "goopui-react/scoped-mit",
        "shadcn/mit-card",
        "spectrumui/apache-card",
        "uiux-native/internal-card",
      ]);
      expect(summary.skippedByLicense).toEqual({
        "MIT + Commons Clause": 1,
        "Open Registry": 1,
        "MIT / Free Tier": 1,
        "Transitions Snippet License": 1,
      });
      expect(store.getPublicContract("unified", "reactbits/commons-clause-card")).toBeNull();
      expect(store.getPrivateVault("unified", "reactbits/commons-clause-card")).toBeNull();
      expect(store.getPrivateVault("unified", "uiux-native/internal-card")?.provenance.originType).toBe("proprietary");
      expect(store.getPrivateVault("unified", "shadcn/mit-card")?.provenance.license).toBe("MIT");
    } finally {
      store.close();
    }
  });

  it("maps web frameworks cleanly and filters unsupported frameworks, source-only records, and lib helpers", async () => {
    const styleLibDir = createStyleLibraryFixture([
      {
        id: "shadcn/react-btn",
        sourceId: "shadcn",
        name: "react-btn",
        slug: "react-btn",
        framework: "react",
        kind: "component",
        license: "MIT",
        files: [{ fileName: "react-btn.tsx", content: "export function ReactBtn() { return <button>Go</button>; }" }],
      },
      {
        id: "goopui-vue/vue-btn",
        sourceId: "goopui-vue",
        name: "vue-btn",
        slug: "vue-btn",
        framework: "vue",
        kind: "component",
        license: "MIT",
        files: [{ fileName: "vue-btn.vue", content: "<script setup lang='ts'>defineProps<{ label: string }>();</script><template><button>{{ label }}</button></template>" }],
      },
      {
        id: "uiverse-css/html-badge",
        sourceId: "uiverse-css",
        name: "html-badge",
        slug: "html-badge",
        framework: "html-css",
        kind: "block",
        license: "MIT",
        files: [
          { fileName: "badge.html", content: "<div data-tone='accent'>Badge</div>" },
          { fileName: "badge.css", content: ".badge { color: var(--brand-primary); }" },
        ],
      },
      {
        id: "panelui-native/rn-btn",
        sourceId: "panelui-native",
        name: "rn-btn",
        slug: "rn-btn",
        framework: "react-native",
        kind: "component",
        license: "MIT",
        files: [{ fileName: "rn-btn.tsx", content: "export const RnBtn = () => null;" }],
      },
      {
        id: "go-ui/go-widget",
        sourceId: "go-ui",
        name: "go-widget",
        slug: "go-widget",
        framework: "go",
        kind: "component",
        license: "MIT",
        files: [{ fileName: "widget.go", content: "package ui" }],
      },
      {
        id: "shadcn/style-token-only",
        sourceId: "shadcn",
        name: "style-token-only",
        slug: "style-token-only",
        framework: "react",
        kind: "component",
        sourceOnly: 1,
        license: "MIT",
        files: [{ fileName: "tokens.tsx", content: "export const x = 1;" }],
      },
      {
        id: "shadcn/cn-helper",
        sourceId: "shadcn",
        name: "cn-helper",
        slug: "cn-helper",
        framework: "react",
        kind: "lib",
        license: "MIT",
        files: [{ fileName: "cn.ts", content: "export function cn(...a: string[]) { return a.join(' '); }" }],
      },
    ]);

    const store = new SqliteRegistryStore(":memory:");
    try {
      const summary = await ingestStyleLibrary({
        styleLibraryDir: styleLibDir,
        store,
        namespace: "unified",
      });

      expect(summary.ingestedComponents.sort()).toEqual([
        "goopui-vue/vue-btn",
        "shadcn/react-btn",
        "uiverse-css/html-badge",
      ]);
      expect(store.getPublicContract("unified", "shadcn/react-btn")?.framework).toBe("react-tsx");
      expect(store.getPublicContract("unified", "goopui-vue/vue-btn")?.framework).toBe("vue-sfc");
      expect(store.getPublicContract("unified", "uiverse-css/html-badge")?.framework).toBe("html-css-js");
      expect(store.getPublicContract("unified", "uiverse-css/html-badge")?.tier).toBe("block");
      expect(summary.skippedUnsupportedFramework).toEqual({ "react-native": 1, go: 1 });
      expect(summary.skippedSourceOnly).toBe(1);
      expect(summary.skippedByKind).toEqual({ lib: 1 });
    } finally {
      store.close();
    }
  });

  it("blocks path traversal in files_json without reading files outside the asset directory", async () => {
    const styleLibDir = createStyleLibraryFixture([
      {
        id: "evil/escape-card",
        sourceId: "evil",
        name: "escape-card",
        slug: "escape-card",
        license: "MIT",
        files: [{ fileName: "../../secret.tsx", skipWrite: true }],
      },
    ]);
    writeFileSync(
      path.join(styleLibDir, "sources", "secret.tsx"),
      "export const SECRET_SENTINEL = 'DO_NOT_READ_OUTSIDE_ASSET_DIR';",
      "utf8",
    );

    const store = new SqliteRegistryStore(":memory:");
    try {
      const summary = await ingestStyleLibrary({
        styleLibraryDir: styleLibDir,
        store,
        namespace: "unified",
      });

      expect(summary.ingestedComponents).toEqual([]);
      expect(summary.skippedInvalidFiles).toBe(1);
      expect(summary.warnings.some((w) => /path|traversal|escape/i.test(w))).toBe(true);
      expect(store.getPrivateVault("unified", "evil/escape-card")).toBeNull();
    } finally {
      store.close();
    }
  });

  it("attaches paired official demo to Plane B only and keeps Plane A strictly zero-source", async () => {
    const SOURCE_SENTINEL = "VAULT_ONLY_ACCORDION_IMPL_SENTINEL_9911";
    const DEMO_SENTINEL = "VAULT_ONLY_DEMO_SNIPPET_SENTINEL_8822";
    const styleLibDir = createStyleLibraryFixture([
      {
        id: "shadcn/accordion",
        sourceId: "shadcn",
        sourceName: "shadcn/ui",
        name: "accordion",
        slug: "accordion",
        title: "Accordion 折叠面板",
        description: "Accessible collapsible accordion sections for FAQs and settings.",
        category: "disclosure",
        tags: ["accordion", "折叠面板", "disclosure"],
        dependencies: ["radix-ui"],
        demoId: "shadcn/accordion-demo",
        sourceUrl: "https://ui.shadcn.com/r/styles/new-york-v4/accordion.json",
        license: "MIT",
        files: [
          {
            fileName: "accordion.tsx",
            content: `
              import * as AccordionPrimitive from "radix-ui";
              // ${SOURCE_SENTINEL}
              export interface AccordionProps { collapsible?: boolean; }
              export function Accordion({ collapsible = true }: AccordionProps) {
                return <div role="region" data-collapsible={collapsible} />;
              }
            `,
          },
        ],
      },
      {
        id: "shadcn/accordion-demo",
        sourceId: "shadcn",
        sourceName: "shadcn/ui",
        name: "accordion-demo",
        slug: "accordion-demo",
        title: "Accordion Official Demo",
        kind: "example",
        license: "MIT",
        files: [
          {
            fileName: "accordion-demo.tsx",
            content: `// ${DEMO_SENTINEL}\nexport default function AccordionDemo() { return <Accordion />; }`,
          },
        ],
      },
    ]);

    const store = new SqliteRegistryStore(":memory:");
    const sessions = new SqliteDesignSessionStore(":memory:");
    try {
      const summary = await ingestStyleLibrary({
        styleLibraryDir: styleLibDir,
        store,
        namespace: "unified",
      });
      expect(summary.ingestedComponents).toEqual(["shadcn/accordion"]);

      const vault = store.getPrivateVault("unified", "shadcn/accordion");
      expect(vault).not.toBeNull();
      expect(vault!.sourceFiles[0]?.content).toContain(SOURCE_SENTINEL);
      expect(vault!.examples).toHaveLength(1);
      expect(vault!.examples[0]?.code).toContain(DEMO_SENTINEL);

      const retriever = new HybridRetriever(store);
      const app = createUiuxApp({
        store,
        retriever,
        composer: new DeterministicTemplateComposer(),
        sessionStore: sessions,
        artifactStore: new PreviewArtifactStore(),
        tenants: TENANTS,
        adminKey: ADMIN_KEY,
        signingSecret: SIGNING_SECRET,
      });

      const searchRes = await app.request("/v1/capabilities/search", {
        method: "POST",
        headers: {
          authorization: `Bearer ${TENANT_KEY}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({ namespace: "unified", query: "accordion 折叠面板", limit: 5 }),
      });
      expect(searchRes.status).toBe(200);
      const rawSearch = await searchRes.text();
      expect(rawSearch).not.toContain(SOURCE_SENTINEL);
      expect(rawSearch).not.toContain(DEMO_SENTINEL);
      expect(rawSearch).not.toContain("sourceFiles");
      expect(rawSearch).not.toContain("extensionGuide");
      expect(rawSearch).not.toContain("ui.shadcn.com/r/styles");

      const parsedSearch = CapabilitySearchResponseSchema.parse(JSON.parse(rawSearch));
      expect(parsedSearch.cards[0]?.contract.id).toBe("shadcn/accordion");

      const taxRes = await app.request("/v1/taxonomy?namespace=unified", {
        headers: { authorization: `Bearer ${TENANT_KEY}` },
      });
      expect(taxRes.status).toBe(200);
      const tax = TaxonomyResponseSchema.parse(await taxRes.json());
      expect(tax.totalCapabilities).toBe(1);
    } finally {
      sessions.close();
      store.close();
    }
  });

  it("supports dryRun without mutating the store and incremental skip on unchanged re-runs", async () => {
    const styleLibDir = createStyleLibraryFixture([
      {
        id: "shadcn/badge",
        sourceId: "shadcn",
        name: "badge",
        slug: "badge",
        license: "MIT",
        files: [{ fileName: "badge.tsx", content: "export function Badge() { return <span>New</span>; }" }],
      },
    ]);

    const store = new SqliteRegistryStore(":memory:");
    try {
      const dry = await ingestStyleLibrary({
        styleLibraryDir: styleLibDir,
        store,
        namespace: "unified",
        dryRun: true,
      });
      expect(dry.dryRun).toBe(true);
      expect(dry.ingestedComponents).toEqual(["shadcn/badge"]);
      expect(store.getPublicContract("unified", "shadcn/badge")).toBeNull();

      const first = await ingestStyleLibrary({
        styleLibraryDir: styleLibDir,
        store,
        namespace: "unified",
      });
      expect(first.ingestedComponents).toEqual(["shadcn/badge"]);
      expect(first.skippedUnchanged).toEqual([]);

      const second = await ingestStyleLibrary({
        styleLibraryDir: styleLibDir,
        store,
        namespace: "unified",
      });
      expect(second.ingestedComponents).toEqual([]);
      expect(second.skippedUnchanged).toEqual(["shadcn/badge"]);

      const forced = await ingestStyleLibrary({
        styleLibraryDir: styleLibDir,
        store,
        namespace: "unified",
        force: true,
      });
      expect(forced.ingestedComponents).toEqual(["shadcn/badge"]);
    } finally {
      store.close();
    }
  });

  it("runs an end-to-end Search -> Session Generate -> Patch loop using real style-library assets", async () => {
    const realStyleLibDir = path.resolve(process.cwd(), "style-library");
    const store = new SqliteRegistryStore(":memory:");
    const sessions = new SqliteDesignSessionStore(":memory:");
    try {
      const summary = await ingestStyleLibrary({
        styleLibraryDir: realStyleLibDir,
        store,
        namespace: "unified",
        sources: ["uiux-native", "shadcn"],
        limit: 12,
      });
      expect(summary.ingestedComponents.length).toBeGreaterThan(0);

      const retriever = new HybridRetriever(store);
      const app = createUiuxApp({
        store,
        retriever,
        composer: new DeterministicTemplateComposer(),
        sessionStore: sessions,
        artifactStore: new PreviewArtifactStore(),
        tenants: TENANTS,
        adminKey: ADMIN_KEY,
        signingSecret: SIGNING_SECRET,
        publicBaseUrl: "http://uiux.unified",
      });

      const client = new UiuxCloudClient({
        baseUrl: "http://uiux.unified",
        apiKey: TENANT_KEY,
        defaultNamespace: "unified",
        fetchImpl: (input, init) => {
          const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
          const parsedUrl = new URL(url);
          return Promise.resolve(app.request(`${parsedUrl.pathname}${parsedUrl.search}`, init));
        },
      });

      const found = await client.searchCapabilities({ query: "accordion", limit: 3 });
      expect(found.cards.length).toBeGreaterThan(0);
      const chosenId = found.cards[0]!.contract.id;
      expect(chosenId).toContain("/");

      const session = await client.sessions.create({ namespace: "unified" });
      const generated = await client.sessions.generate(session.sessionId, {
        prompt: "Build a clean FAQ page with an accessible accordion",
        componentIds: [chosenId],
        deliveryMode: "hosted-bundle",
      });
      expect(generated.revision).toBe(1);
      expect(generated.uiIr.nodes).toHaveLength(1);
      const node = generated.uiIr.nodes[0]!;
      expect(node.componentId).toBe(chosenId);

      const patched = await client.sessions.patch(session.sessionId, {
        nodeId: node.nodeId,
        baseRevision: 1,
        changes: {
          title: "Patched Unified Accordion",
          summary: "Updated from style-library unified catalog",
        },
      });
      expect(patched.revision).toBe(2);
      expect(patched.uiIr.nodes[0]?.title).toBe("Patched Unified Accordion");
    } finally {
      sessions.close();
      store.close();
    }
  });

  it("retrieves accurately and quickly from a 1,000+ contract unified catalog via FTS-first narrowing", async () => {
    const store = new SqliteRegistryStore(":memory:");
    try {
      const now = "2026-11-24T00:00:00.000Z";
      for (let i = 0; i < 1050; i++) {
        const isTarget = i === 777;
        const id = isTarget ? "shadcn/quantum-command-dialog" : `bulk/widget-${i}`;
        const contract = projectPublicContract({
          id,
          namespace: "unified",
          name: isTarget ? "QuantumCommandDialog" : `Widget${i}`,
          displayName: isTarget ? "Quantum Command Dialog 量子命令面板" : `Bulk Widget ${i}`,
          version: "1.0.0",
          tier: isTarget ? "block" : "composite",
          category: isTarget ? "navigation" : "general-ui",
          framework: "react-tsx",
          styleSystem: "tailwind",
          summary: isTarget
            ? "Keyboard command palette dialog with fuzzy search and instant shortcuts."
            : `Generic bulk widget item ${i} for catalog scale verification.`,
          useCases: [isTarget ? "Quick command palette navigation" : `Use case ${i}`],
          antiPatterns: [],
          visualTags: isTarget ? ["tailwind", "command-palette", "量子面板"] : ["tailwind", "bulk"],
          interactionPrimitives: isTarget ? ["keyboard-navigation", "instant-filter"] : ["accessible-aria"],
          motionProfile: { library: "css", intensity: "subtle", supportsReducedMotion: true },
          propsContract: [],
          events: [],
          slots: [],
          customizableDimensions: [],
          variants: [],
          designTokenRefs: [],
          externalPackageNames: [],
          qualityScore: isTarget ? 92 : 70,
          updatedAt: now,
        });
        const asset: DualPlaneComponentAsset = {
          publicContract: contract,
          privateVault: {
            id,
            namespace: "unified",
            contentHash: `bulk-hash-${i}`,
            entryFile: `${id}.tsx`,
            exports: ["default"],
            sourceFiles: [{ relativePath: `${id}.tsx`, language: "tsx", role: "entry", content: "export default () => null;" }],
            internalDeps: [],
            externalDeps: {},
            extensionGuide: { safeMutationPoints: [], invariants: [], compositionTips: [], stateHooks: [] },
            examples: [],
            provenance: { originType: "open-source-curated", license: "MIT" },
            updatedAt: now,
          },
          embeddingText: contract.summary,
        };
        store.upsertDualPlaneAsset(asset);
      }

      const retriever = new HybridRetriever(store);
      const listSpy = vi.spyOn(store, "listPublicContractsByFilter");
      const byIdsSpy = vi.spyOn(store, "getPublicContractsByIds");

      const started = performance.now();
      const result = await retriever.search({
        namespace: "unified",
        query: "量子命令面板 command palette",
        limit: 5,
        maxTokens: 3000,
        filters: { category: "navigation" },
      });
      const elapsed = performance.now() - started;

      expect(result.cards[0]?.contract.id).toBe("shadcn/quantum-command-dialog");
      expect(elapsed).toBeLessThan(250);
      expect(byIdsSpy).toHaveBeenCalledTimes(1);
      expect(listSpy).not.toHaveBeenCalled();

      // Broad filter (matches all 1,050 rows) still avoids full-table deserialization
      const broadResult = await retriever.search({
        namespace: "unified",
        query: "量子命令面板 command palette",
        limit: 5,
        maxTokens: 3000,
        filters: { framework: "react-tsx" },
      });
      expect(broadResult.cards[0]?.contract.id).toBe("shadcn/quantum-command-dialog");
      expect(byIdsSpy).toHaveBeenCalledTimes(2);
      expect(listSpy).not.toHaveBeenCalled();

      expect(store.getTaxonomy("unified").totalCapabilities).toBe(1050);
      expect(listSpy).not.toHaveBeenCalled();
    } finally {
      store.close();
    }
  });

  it("exposes all 9 stateless and stateful session tools from createUiuxAgentTools without leaking source code", async () => {
    const SOURCE_SENTINEL = "SDK_TOOL_VAULT_SENTINEL_5544";
    const styleLibDir = createStyleLibraryFixture([
      {
        id: "shadcn/spotlight-hero",
        sourceId: "shadcn",
        name: "spotlight-hero",
        slug: "spotlight-hero",
        title: "Spotlight Hero",
        description: "Interactive hero card",
        license: "MIT",
        files: [
          {
            fileName: "spotlight-hero.tsx",
            content: `// ${SOURCE_SENTINEL}\nexport function SpotlightHero() { return <section>Hero</section>; }`,
          },
        ],
      },
    ]);

    const store = new SqliteRegistryStore(":memory:");
    const sessions = new SqliteDesignSessionStore(":memory:");
    try {
      await ingestStyleLibrary({ styleLibraryDir: styleLibDir, store, namespace: "unified" });
      const retriever = new HybridRetriever(store);
      const app = createUiuxApp({
        store,
        retriever,
        composer: new DeterministicTemplateComposer(),
        sessionStore: sessions,
        artifactStore: new PreviewArtifactStore(),
        tenants: TENANTS,
        adminKey: ADMIN_KEY,
        signingSecret: SIGNING_SECRET,
        publicBaseUrl: "http://uiux.tools",
      });

      const client = new UiuxCloudClient({
        baseUrl: "http://uiux.tools",
        apiKey: TENANT_KEY,
        defaultNamespace: "unified",
        fetchImpl: (input, init) => {
          const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
          const parsedUrl = new URL(url);
          return Promise.resolve(app.request(`${parsedUrl.pathname}${parsedUrl.search}`, init));
        },
      });

      const tools = createUiuxAgentTools(client);
      const byName = new Map(tools.map((tool) => [tool.name, tool]));
      expect(Array.from(byName.keys())).toEqual([
        "uiux_get_taxonomy",
        "uiux_search_capabilities",
        "uiux_get_design_tokens",
        "uiux_analyze_host_context",
        "uiux_generate_custom_ui",
        "uiux_create_session",
        "uiux_get_session",
        "uiux_session_generate",
        "uiux_session_patch",
      ]);

      const generateCustomTool = byName.get("uiux_generate_custom_ui")!;
      const createTool = byName.get("uiux_create_session")!;
      const getTool = byName.get("uiux_get_session")!;
      const genTool = byName.get("uiux_session_generate")!;
      const patchTool = byName.get("uiux_session_patch")!;

      // Stateless uiux_generate_custom_ui also enforces unique componentIds
      expect(() =>
        generateCustomTool.parse({
          prompt: "Duplicate IDs must be rejected on stateless generate",
          componentIds: ["shadcn/spotlight-hero", "shadcn/spotlight-hero"],
        }),
      ).toThrow();

      const createdRaw = await createTool.run({ namespace: "unified" } as never);
      const created = DesignSessionSchema.parse(JSON.parse(String(createdRaw)));
      expect(created.revision).toBe(0);

      // Duplicate componentIds should fail schema parsing before HTTP
      expect(() =>
        genTool.parse({
          sessionId: created.sessionId,
          prompt: "Duplicate IDs must be rejected",
          componentIds: ["shadcn/spotlight-hero", "shadcn/spotlight-hero"],
        }),
      ).toThrow();

      const genRaw = await genTool.run({
        sessionId: created.sessionId,
        prompt: "Build hero via SDK tool",
        componentIds: ["shadcn/spotlight-hero"],
        deliveryMode: "hosted-bundle",
        idempotencyKey: "tool-gen-key",
      } as never);
      expect(String(genRaw)).not.toContain(SOURCE_SENTINEL);
      const generated = SessionGenerationResponseSchema.parse(JSON.parse(String(genRaw)));
      expect(generated.revision).toBe(1);
      const targetNodeId = generated.uiIr.nodes[0]!.nodeId;

      // Same idempotencyKey replays without advancing revision
      const genReplayRaw = await genTool.run({
        sessionId: created.sessionId,
        prompt: "Build hero via SDK tool",
        componentIds: ["shadcn/spotlight-hero"],
        deliveryMode: "hosted-bundle",
        idempotencyKey: "tool-gen-key",
      } as never);
      const genReplay = SessionGenerationResponseSchema.parse(JSON.parse(String(genReplayRaw)));
      expect(genReplay.generation.artifactId).toBe(generated.generation.artifactId);

      const patchRaw = await patchTool.run({
        sessionId: created.sessionId,
        nodeId: targetNodeId,
        baseRevision: 1,
        changes: { title: "Tool Patched Hero", summary: "Updated by agent tool" },
        idempotencyKey: "tool-patch-key",
      } as never);
      expect(String(patchRaw)).not.toContain(SOURCE_SENTINEL);
      const patched = SessionGenerationResponseSchema.parse(JSON.parse(String(patchRaw)));
      expect(patched.revision).toBe(2);
      expect(patched.uiIr.nodes[0]?.title).toBe("Tool Patched Hero");

      const fetchedRaw = await getTool.run({ sessionId: created.sessionId } as never);
      const fetched = DesignSessionSchema.parse(JSON.parse(String(fetchedRaw)));
      expect(fetched.revision).toBe(2);

      // Stale baseRevision propagates structured UiuxApiError
      await expect(
        patchTool.run({
          sessionId: created.sessionId,
          nodeId: targetNodeId,
          baseRevision: 1,
          changes: { title: "Stale patch" },
          idempotencyKey: "tool-patch-stale",
        } as never),
      ).rejects.toMatchObject({
        name: "UiuxApiError",
        code: "ERR_IR_REVISION_CONFLICT",
        ownerModule: "IR",
      } satisfies Partial<UiuxApiError>);
    } finally {
      sessions.close();
      store.close();
    }
  });

  it("uses a fail-closed license allowlist and rejects restricted or source_only paired demos", async () => {
    // Unknown parenthetical MIT clauses and GPL variants must fail closed
    expect(isLicenseAllowed("MIT (AGPLv3)")).toBe(false);
    expect(isLicenseAllowed("MIT (no SaaS redistribution)")).toBe(false);
    expect(isLicenseAllowed("MIT (evaluation only)")).toBe(false);
    expect(isLicenseAllowed("MIT (source-available)")).toBe(false);
    expect(isLicenseAllowed("MIT (enterprise license required)")).toBe(false);
    expect(isLicenseAllowed("GPLv3")).toBe(false);
    expect(isLicenseAllowed("AGPLv3")).toBe(false);

    // Explicitly audited scoped MIT annotations remain allowed
    expect(isLicenseAllowed("MIT (React package)")).toBe(true);
    expect(isLicenseAllowed("MIT (public source)")).toBe(true);
    expect(isLicenseAllowed("MIT (public React source)")).toBe(true);
    expect(isLicenseAllowed("MIT (component source)")).toBe(true);
    expect(isLicenseAllowed("MIT (Community code)")).toBe(true);

    // Explicit allowedLicenses override
    expect(isLicenseAllowed("Open Registry", ["Open Registry"])).toBe(true);
    expect(isLicenseAllowed("MIT", ["Open Registry"])).toBe(false);

    const RESTRICTED_DEMO_SENTINEL = "RESTRICTED_DEMO_CODE_DO_NOT_INGEST";
    const SOURCE_ONLY_DEMO_SENTINEL = "SOURCE_ONLY_DEMO_DO_NOT_INGEST";
    const styleLibDir = createStyleLibraryFixture([
      {
        id: "shadcn/card-with-restricted-demo",
        sourceId: "shadcn",
        name: "card-with-restricted-demo",
        slug: "card-with-restricted-demo",
        license: "MIT",
        demoId: "reactbits/restricted-demo",
        files: [{ fileName: "card.tsx", content: "export function Card() { return <div />; }" }],
      },
      {
        id: "reactbits/restricted-demo",
        sourceId: "reactbits",
        name: "restricted-demo",
        slug: "restricted-demo",
        kind: "example",
        license: "MIT + Commons Clause",
        files: [{ fileName: "demo.tsx", content: `// ${RESTRICTED_DEMO_SENTINEL}\nexport default () => <div />;` }],
      },
      {
        id: "shadcn/card-with-source-only-demo",
        sourceId: "shadcn",
        name: "card-with-source-only-demo",
        slug: "card-with-source-only-demo",
        license: "MIT",
        demoId: "shadcn/source-only-demo",
        files: [{ fileName: "card2.tsx", content: "export function Card2() { return <div />; }" }],
      },
      {
        id: "shadcn/source-only-demo",
        sourceId: "shadcn",
        name: "source-only-demo",
        slug: "source-only-demo",
        kind: "example",
        sourceOnly: 1,
        license: "MIT",
        files: [{ fileName: "demo2.tsx", content: `// ${SOURCE_ONLY_DEMO_SENTINEL}\nexport default () => <div />;` }],
      },
    ]);

    const store = new SqliteRegistryStore(":memory:");
    try {
      const summary = await ingestStyleLibrary({
        styleLibraryDir: styleLibDir,
        store,
        namespace: "unified",
      });
      expect(summary.ingestedComponents.sort()).toEqual([
        "shadcn/card-with-restricted-demo",
        "shadcn/card-with-source-only-demo",
      ]);

      const vault1 = store.getPrivateVault("unified", "shadcn/card-with-restricted-demo");
      const vault2 = store.getPrivateVault("unified", "shadcn/card-with-source-only-demo");
      expect(vault1?.examples).toEqual([]);
      expect(vault2?.examples).toEqual([]);
      expect(JSON.stringify(vault1)).not.toContain(RESTRICTED_DEMO_SENTINEL);
      expect(JSON.stringify(vault2)).not.toContain(SOURCE_ONLY_DEMO_SENTINEL);
      expect(summary.warnings.some((w) => w.includes("reactbits/restricted-demo"))).toBe(true);
      expect(summary.warnings.some((w) => w.includes("shadcn/source-only-demo"))).toBe(true);
    } finally {
      store.close();
    }
  });

  it("blocks tainted components, Windows drive paths, symlink/junction escapes, demo traversal, and directory entries", async () => {
    const outsideDir = createTempDir("uiux-outside-secret-");
    writeFileSync(
      path.join(outsideDir, "escaped.tsx"),
      "export const ESCAPED_SECRET = 'MUST_NEVER_BE_READ';",
      "utf8",
    );

    const styleLibDir = createStyleLibraryFixture([
      {
        // Tainted: has a valid entry PLUS a traversal file -> whole component must be rejected
        id: "evil/tainted-card",
        sourceId: "evil",
        name: "tainted-card",
        slug: "tainted-card",
        license: "MIT",
        files: [
          { fileName: "ok.tsx", content: "export function Ok() { return <div />; }" },
          { fileName: "../../secret.tsx", skipWrite: true },
        ],
      },
      {
        // Windows drive-relative file path
        id: "evil/drive-file",
        sourceId: "evil",
        name: "drive-file",
        slug: "drive-file",
        license: "MIT",
        files: [{ fileName: "D:../secret.tsx", skipWrite: true }],
      },
      {
        // Windows drive colon in source_id segment
        id: "D:/drive-seg",
        sourceId: "D:",
        name: "drive-seg",
        slug: "drive-seg",
        license: "MIT",
        files: [{ fileName: "index.tsx", skipWrite: true }],
      },
      {
        // Symlink/junction directory pointing outside sources root
        id: "evil/linked-dir",
        sourceId: "evil",
        name: "linked-dir",
        slug: "linked-dir",
        license: "MIT",
        files: [{ fileName: "escaped.tsx", skipWrite: true }],
      },
      {
        // Entry points to a subdirectory (EISDIR hazard) -> must skip cleanly without crashing batch
        id: "evil/dir-as-file",
        sourceId: "evil",
        name: "dir-as-file",
        slug: "dir-as-file",
        license: "MIT",
        files: [{ fileName: "subdir", skipWrite: true }],
      },
      {
        // Valid component paired with a traversal demo -> component ingests, traversal demo blocked
        id: "shadcn/safe-after-errors",
        sourceId: "shadcn",
        name: "safe-after-errors",
        slug: "safe-after-errors",
        license: "MIT",
        demoId: "evil/traversal-demo",
        files: [{ fileName: "safe.tsx", content: "export function SafeAfter() { return <section>OK</section>; }" }],
      },
      {
        id: "evil/traversal-demo",
        sourceId: "evil",
        name: "traversal-demo",
        slug: "traversal-demo",
        kind: "example",
        license: "MIT",
        files: [{ fileName: "../../secret.tsx", skipWrite: true }],
      },
    ]);

    // Ensure directories exist so file-level drive/demo/EISDIR guards are exercised directly
    mkdirSync(path.join(styleLibDir, "sources", "evil", "drive-file"), { recursive: true });
    mkdirSync(path.join(styleLibDir, "sources", "evil", "traversal-demo"), { recursive: true });
    mkdirSync(path.join(styleLibDir, "sources", "evil", "dir-as-file", "subdir"), {
      recursive: true,
    });

    // Replace evil/linked-dir with a junction (Windows-friendly) / dir symlink to outsideDir
    const linkedPath = path.join(styleLibDir, "sources", "evil", "linked-dir");
    mkdirSync(path.dirname(linkedPath), { recursive: true });
    rmSync(linkedPath, { recursive: true, force: true });
    symlinkSync(outsideDir, linkedPath, process.platform === "win32" ? "junction" : "dir");

    const store = new SqliteRegistryStore(":memory:");
    try {
      const summary = await ingestStyleLibrary({
        styleLibraryDir: styleLibDir,
        store,
        namespace: "unified",
      });

      expect(summary.ingestedComponents).toEqual(["shadcn/safe-after-errors"]);
      expect(summary.skippedInvalidFiles).toBe(5);
      expect(store.getPrivateVault("unified", "evil/tainted-card")).toBeNull();
      expect(store.getPrivateVault("unified", "evil/drive-file")).toBeNull();
      expect(store.getPrivateVault("unified", "D:/drive-seg")).toBeNull();
      expect(store.getPrivateVault("unified", "evil/linked-dir")).toBeNull();
      expect(store.getPrivateVault("unified", "evil/dir-as-file")).toBeNull();

      const safeVault = store.getPrivateVault("unified", "shadcn/safe-after-errors");
      expect(safeVault).not.toBeNull();
      expect(safeVault?.examples).toEqual([]);
      expect(summary.warnings.some((w) => /symlink|escapes/i.test(w))).toBe(true);
      expect(summary.warnings.some((w) => w.includes("evil/traversal-demo"))).toBe(true);
    } finally {
      store.close();
    }
  });

  it("enforces strict CLI argument validation and never mutates tokens on dryRun", async () => {
    // Missing flag value must throw instead of falling back to directory mode
    expect(() => parseIngestCliArgs(["--style-library", "--dry-run"])).toThrow(/requires a value/i);
    expect(() => parseIngestCliArgs(["--style-library", "./style-library", "--limit", "0"])).toThrow(
      /positive integer/i,
    );
    expect(() => parseIngestCliArgs(["--style-library", "./style-library", "--limit", "-5"])).toThrow(
      /positive integer/i,
    );
    expect(() => parseIngestCliArgs(["--style-library", "./style-library", "--limit", "abc"])).toThrow(
      /positive integer/i,
    );
    // --dry-run in directory mode must be rejected explicitly
    expect(() => parseIngestCliArgs(["--source", "./fixtures/components", "--dry-run"])).toThrow(
      /--dry-run is only supported/i,
    );
    // Typos/unknown flags must fail loudly
    expect(() => parseIngestCliArgs(["--style-library", "./style-library", "--limt", "10"])).toThrow(
      /Unknown flag/i,
    );

    const parsed = parseIngestCliArgs([
      "--style-library",
      "./style-library",
      "--sources",
      "shadcn, uiux-native",
      "--kinds",
      "component,block",
      "--limit",
      "25",
      "--dry-run",
      "--no-llm",
    ]);
    expect(parsed.mode).toBe("style-library");
    expect(parsed.sources).toEqual(["shadcn", "uiux-native"]);
    expect(parsed.kinds).toEqual(["component", "block"]);
    expect(parsed.limit).toBe(25);
    expect(parsed.dryRun).toBe(true);
    expect(parsed.noLlm).toBe(true);

    // dryRun with tokensFile validates tokens without writing to store
    const styleLibDir = createStyleLibraryFixture([
      {
        id: "shadcn/dry-token-card",
        sourceId: "shadcn",
        name: "dry-token-card",
        slug: "dry-token-card",
        license: "MIT",
        files: [{ fileName: "card.tsx", content: "export function DryCard() { return <div />; }" }],
      },
    ]);
    const tokensFile = path.resolve(process.cwd(), "fixtures/tokens/design-tokens.json");
    const store = new SqliteRegistryStore(":memory:");
    try {
      const dry = await ingestStyleLibrary({
        styleLibraryDir: styleLibDir,
        tokensFile,
        store,
        namespace: "unified",
        dryRun: true,
      });
      expect(dry.tokensUpdated).toBe(false);
      expect(store.getDesignTokens("unified")).toBeNull();
    } finally {
      store.close();
    }
  });
});
