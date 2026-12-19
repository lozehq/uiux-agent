import { createHash } from "node:crypto";
import { existsSync, readFileSync, realpathSync } from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import {
  type EmbeddingProvider,
  NoopEmbeddingProvider,
  type RegistryStore,
} from "@uiux-agent/core";
import {
  type ComponentExample,
  type ComponentFramework,
  type ComponentTier,
  DesignTokenSystemSchema,
  type DualPlaneComponentAsset,
  type SidecarMetadata,
  type SourceFile,
  projectPublicContract,
} from "@uiux-agent/schema";
import {
  type ComponentEnricher,
  HeuristicComponentEnricher,
} from "./enricher.js";
import { parseComponentSource } from "./multi-parser.js";
import { readSourceLicenseText } from "./license-text.js";
import {
  type LibraryFileRef,
  type SourceFileIndex,
  buildSourceIndex,
  resolveLibraryClosure,
} from "./style-library-closure.js";
import { type LibraryTheme, findLibraryThemes, themeFilesFor } from "./style-library-theme.js";
import {
  isLicenseAllowed,
  readSafeTextFile,
  resolveSafeAssetDir,
} from "./style-library-guard.js";

export { isLicenseAllowed } from "./style-library-guard.js";

// v2: library-internal files a component imports are stored with it (see style-library-closure).
// v3: the library's foundation sheet (design tokens on :root) is stored with each component that reads it.
// v4: scoped installation targets, dependency admission and TUFFUI JSON themes.
const STYLE_LIBRARY_INGEST_VERSION = "style-library-v4";
const EMBEDDING_BATCH_SIZE = 128;
const DEFAULT_KINDS = ["component", "block"] as const;

const FRAMEWORK_MAP: Record<string, ComponentFramework> = {
  react: "react-tsx",
  vue: "vue-sfc",
  "html-css": "html-css-js",
};

const FRAMEWORK_ENTRY_EXTS: Record<ComponentFramework, string[]> = {
  "react-tsx": [".tsx", ".jsx", ".ts", ".js"],
  "vue-sfc": [".vue"],
  "html-css-js": [".html", ".htm"],
  "web-component": [".ts", ".js", ".html"],
};

const FALLBACK_ENTRY_EXTS = [".tsx", ".jsx", ".vue", ".html", ".htm"];
const STYLE_EXTENSIONS = new Set([".css", ".scss"]);
const HELPER_EXTENSIONS = new Set([".ts", ".tsx", ".js", ".jsx", ".json"]);

export interface IngestStyleLibraryOptions {
  styleLibraryDir: string;
  store: RegistryStore;
  namespace?: string;
  tokensFile?: string;
  sources?: string[];
  /** Exact output allowlist. An empty array selects nothing; dependency indexing stays source-wide. */
  componentIds?: string[];
  /** Libraries to leave out, e.g. `uiux-native` (the demo fixtures' catalog copies) for a production registry. */
  excludeSources?: string[];
  kinds?: string[];
  allowedLicenses?: string[];
  includeSourceOnly?: boolean;
  limit?: number;
  dryRun?: boolean;
  force?: boolean;
  enricher?: ComponentEnricher;
  embeddings?: EmbeddingProvider;
}

export interface StyleLibraryIngestSummary {
  namespace: string;
  dryRun: boolean;
  scannedTotal: number;
  ingestedComponents: string[];
  skippedUnchanged: string[];
  skippedByLicense: Record<string, number>;
  skippedUnsupportedFramework: Record<string, number>;
  skippedSourceOnly: number;
  skippedByKind: Record<string, number>;
  skippedInvalidFiles: number;
  skippedExcludedSources: number;
  /** Components whose library-internal imports were pulled in from other rows of their library. */
  libraryFilesLinked: number;
  /** Components stored with their library's foundation sheet (see style-library-theme). */
  libraryThemesLinked: number;
  tokensUpdated: boolean;
  warnings: string[];
}

interface CatalogRow {
  id: string;
  source_id: string;
  source_name: string;
  name: string;
  slug: string;
  title: string;
  description: string;
  registry_type: string;
  kind: string;
  category: string;
  framework: string;
  source_only: number;
  source_url: string;
  tags_json: string;
  dependencies_json: string;
  files_json: string;
  demo_id: string | null;
  homepage: string;
  license: string;
  content_hash: string;
}

interface DemoLookupRow {
  id: string;
  source_id: string;
  slug: string;
  title: string;
  license: string;
  source_only: number;
  files_json: string;
}

interface CatalogFileEntry {
  fileName?: string;
  originalPath?: string;
  sourcePath?: string;
  type?: string;
  target?: string;
}

interface DependencyRow {
  slug: string;
  files_json: string;
  license: string;
  source_only: number;
  dependencies_json: string;
  source_url: string;
}

/** `*` explicitly means unknown/unconstrained, never an invented upstream version. */
function declaredPackages(raw: string): Record<string, string> {
  const packages: Record<string, string> = {};
  for (const declaration of parseJsonStringArray(raw)) {
    const match = /^(@[a-z0-9._-]+\/[a-z0-9._-]+|[a-z0-9][a-z0-9._-]*)(?:@([^:\s/\\]+))?$/.exec(declaration);
    if (match) packages[match[1]!] = match[2] ?? "*";
  }
  return packages;
}

/** `@/lib` style specifiers are library-internal paths, not npm packages. */
function isAliasSpecifier(name: string): boolean {
  return name.startsWith("@/") || name.startsWith("~/");
}

function sha256(parts: string[]): string {
  const hash = createHash("sha256");
  for (const part of parts) {
    hash.update(part);
    hash.update("\0");
  }
  return hash.digest("hex");
}

function incrementCount(counts: Record<string, number>, key: string): void {
  const label = key.trim() || "unknown";
  counts[label] = (counts[label] ?? 0) + 1;
}

function parseJsonStringArray(raw: string): string[] {
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((item): item is string => typeof item === "string")
      .map((item) => item.trim())
      .filter((item) => item.length > 0);
  } catch {
    return [];
  }
}

function parseFilesMeta(raw: string): CatalogFileEntry[] {
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is CatalogFileEntry =>
        typeof item === "object" && item !== null,
    );
  } catch {
    return [];
  }
}

function detectLanguage(fileName: string): SourceFile["language"] {
  const ext = path.posix.extname(fileName).slice(1).toLowerCase();
  if (
    ext === "tsx" ||
    ext === "ts" ||
    ext === "jsx" ||
    ext === "js" ||
    ext === "vue" ||
    ext === "html" ||
    ext === "css" ||
    ext === "scss" ||
    ext === "json"
  ) {
    return ext;
  }
  if (ext === "htm") return "html";
  return "ts";
}

function selectEntryIndex(
  files: Array<{ posixRel: string; content: string }>,
  framework: ComponentFramework,
): number {
  const preferredExts = FRAMEWORK_ENTRY_EXTS[framework];
  for (const ext of preferredExts) {
    const idx = files.findIndex((f) => f.posixRel.toLowerCase().endsWith(ext));
    if (idx !== -1) return idx;
  }
  for (const ext of FALLBACK_ENTRY_EXTS) {
    const idx = files.findIndex((f) => f.posixRel.toLowerCase().endsWith(ext));
    if (idx !== -1) return idx;
  }
  return -1;
}

function mapTierFromKind(kind: string): ComponentTier | undefined {
  if (kind === "block") return "block";
  if (kind === "template") return "template";
  return undefined;
}

function buildEmbeddingText(
  asset: Omit<DualPlaneComponentAsset, "embeddingText">,
): string {
  const c = asset.publicContract;
  return [
    `${c.displayName} (${c.name})`,
    `Category: ${c.category} | Tier: ${c.tier} | Framework: ${c.framework}`,
    c.summary,
    `Use cases: ${c.useCases.join("; ")}`,
    `Visual style: ${c.visualTags.join(", ")}`,
    `Interactions: ${c.interactionPrimitives.join(", ")}`,
    `Variants: ${c.variants.join(", ")}`,
    `Customizable: ${c.customizableDimensions.map((d) => `${d.label}: ${d.description}`).join("; ")}`,
  ].join("\n");
}

function readDemoExample(params: {
  db: DatabaseSync;
  sourcesRealRoot: string;
  demoId: string;
  hasSourceOnly: boolean;
  allowedLicenses?: string[];
  includeSourceOnly?: boolean;
  preferredFramework: ComponentFramework;
  warnings: string[];
}): ComponentExample | null {
  const {
    db,
    sourcesRealRoot,
    demoId,
    hasSourceOnly,
    allowedLicenses,
    includeSourceOnly,
    preferredFramework,
    warnings,
  } = params;

  const demo = db
    .prepare(
      `SELECT id, source_id, slug, title, license, ${
        hasSourceOnly ? "source_only" : "0 AS source_only"
      }, files_json FROM components WHERE id = ?`,
    )
    .get(demoId) as DemoLookupRow | undefined;
  if (!demo) return null;

  if (!includeSourceOnly && Number(demo.source_only) !== 0) {
    warnings.push(
      `Skipped paired demo "${demo.id}": marked as source_only`,
    );
    return null;
  }

  if (!isLicenseAllowed(demo.license ?? "", allowedLicenses)) {
    warnings.push(
      `Skipped paired demo "${demo.id}": license "${demo.license ?? ""}" is not allowed`,
    );
    return null;
  }

  const dirCheck = resolveSafeAssetDir(
    sourcesRealRoot,
    demo.source_id,
    demo.slug,
  );
  if (!dirCheck.ok) {
    if (dirCheck.reason === "traversal" || dirCheck.reason === "not_directory") {
      warnings.push(
        `Blocked path traversal in paired demo "${demo.id}": ${dirCheck.detail}`,
      );
    }
    return null;
  }

  const meta = parseFilesMeta(demo.files_json);
  const candidates: Array<{ posixRel: string; content: string }> = [];
  for (const entry of meta) {
    const fileName = entry.fileName?.trim();
    if (!fileName) continue;
    const fileResult = readSafeTextFile(dirCheck.realDir, fileName);
    if (!fileResult.ok) {
      if (fileResult.reason === "traversal") {
        warnings.push(
          `Blocked path traversal in paired demo "${demo.id}": file "${fileName}" (${fileResult.detail})`,
        );
        return null;
      }
      if (fileResult.reason === "not_file" || fileResult.reason === "read_error") {
        warnings.push(
          `Skipped unreadable file "${fileName}" in paired demo "${demo.id}": ${fileResult.detail}`,
        );
      }
      continue;
    }
    candidates.push({
      posixRel: fileResult.posixRel,
      content: fileResult.content,
    });
  }
  if (candidates.length === 0) return null;

  const entryIdx = selectEntryIndex(candidates, preferredFramework);
  const picked = candidates[entryIdx !== -1 ? entryIdx : 0];
  if (!picked || !picked.content.trim()) return null;

  return {
    title: demo.title.trim() || `${demo.slug} Demo`,
    code: picked.content,
  };
}

/**
 * Offline ingestion pipeline bridging `style-library/catalog.sqlite` into the
 * dual-plane cloud registry (`RegistryStore`) with strict license, framework,
 * kind, path-traversal/symlink, and zero-source Plane A projection gates.
 */
export async function ingestStyleLibrary(
  options: IngestStyleLibraryOptions,
): Promise<StyleLibraryIngestSummary> {
  const namespace = options.namespace ?? "default";
  const dryRun = Boolean(options.dryRun);
  const enricher = options.enricher ?? new HeuristicComponentEnricher();
  const embeddings = options.embeddings ?? new NoopEmbeddingProvider();
  const allowedKinds = new Set(
    (options.kinds && options.kinds.length > 0
      ? options.kinds
      : [...DEFAULT_KINDS]
    ).map((k) => k.trim().toLowerCase()),
  );
  const maxEligible =
    options.limit !== undefined && options.limit > 0
      ? Math.floor(options.limit)
      : undefined;

  const catalogPath = path.resolve(options.styleLibraryDir, "catalog.sqlite");
  const sourcesRoot = path.resolve(options.styleLibraryDir, "sources");
  const sourcesRealRoot = existsSync(sourcesRoot)
    ? realpathSync(sourcesRoot)
    : sourcesRoot;

  const warnings: string[] = [];
  const ingestedComponents: string[] = [];
  const skippedUnchanged: string[] = [];
  const skippedByLicense: Record<string, number> = {};
  const skippedUnsupportedFramework: Record<string, number> = {};
  const skippedByKind: Record<string, number> = {};
  const licenseTextBySource = new Map<string, string | undefined>();
  const sourceLicenseText = (sourceId: string): string | undefined => {
    if (!licenseTextBySource.has(sourceId)) {
      licenseTextBySource.set(sourceId, readSourceLicenseText(sourcesRealRoot, sourceId));
    }
    return licenseTextBySource.get(sourceId);
  };
  let skippedSourceOnly = 0;
  let skippedInvalidFiles = 0;
  let skippedExcludedSources = 0;
  let libraryFilesLinked = 0;
  let libraryThemesLinked = 0;
  const excludedSources = new Set((options.excludeSources ?? []).map((s) => s.trim()).filter(Boolean));
  let scannedTotal = 0;
  let tokensUpdated = false;

  if (options.tokensFile && existsSync(options.tokensFile)) {
    const rawTokens = JSON.parse(readFileSync(options.tokensFile, "utf8"));
    const parsedTokens = DesignTokenSystemSchema.parse({
      ...rawTokens,
      namespace,
      updatedAt: rawTokens.updatedAt ?? new Date().toISOString(),
    });
    if (!dryRun) {
      options.store.upsertDesignTokens(parsedTokens);
      tokensUpdated = true;
    }
  }

  const db = new DatabaseSync(catalogPath, { readOnly: true, timeout: 5000 });
  const assetsToPersist: DualPlaneComponentAsset[] = [];

  try {
    const columns = db
      .prepare("PRAGMA table_info(components)")
      .all() as Array<{ name: string }>;
    const hasSourceOnly = columns.some((col) => col.name === "source_only");
    const hasSourceUrl = columns.some((col) => col.name === "source_url");

    const whereClauses: string[] = [];
    const params: string[] = [];
    if (options.componentIds !== undefined) {
      const ids = [...new Set(options.componentIds.map(id => id.trim()).filter(Boolean))];
      whereClauses.push(ids.length ? `id IN (${ids.map(() => "?").join(", ")})` : "0");
      params.push(...ids);
    }
    if (options.sources && options.sources.length > 0) {
      const uniqueSources = Array.from(
        new Set(options.sources.map((s) => s.trim()).filter(Boolean)),
      );
      if (uniqueSources.length > 0) {
        const placeholders = uniqueSources.map(() => "?").join(", ");
        whereClauses.push(`source_id IN (${placeholders})`);
        params.push(...uniqueSources);
      }
    }

    const whereSql =
      whereClauses.length > 0 ? `WHERE ${whereClauses.join(" AND ")}` : "";
    const selectSql = `
      SELECT
        id, source_id, source_name, name, slug, title, description,
        registry_type, kind, category, framework,
        ${hasSourceOnly ? "source_only" : "0 AS source_only"},
        ${hasSourceUrl ? "source_url" : "'' AS source_url"},
        tags_json, dependencies_json, files_json, demo_id, homepage, license, content_hash
      FROM components
      ${whereSql}
      ORDER BY id ASC
    `;

    const rows = db.prepare(selectSql).all(...params) as unknown as CatalogRow[];

    const indexStmt = db.prepare(`SELECT slug, files_json, license, dependencies_json,
      ${hasSourceOnly ? "source_only" : "0 AS source_only"},
      ${hasSourceUrl ? "source_url" : "'' AS source_url"} FROM components WHERE source_id = ? ORDER BY id`);
    const dependencyRows = new Map<string, DependencyRow[]>();
    const libraryRows = (sourceId: string): DependencyRow[] => {
      let result = dependencyRows.get(sourceId);
      if (!result) {
        result = indexStmt.all(sourceId) as unknown as DependencyRow[];
        dependencyRows.set(sourceId, result);
      }
      return result;
    };
    let selectedLicense = "";
    const reachedRows = new Map<string, DependencyRow>();
    const sourceIndexes = new Map<string, SourceFileIndex>();
    const sourceIndex = (sourceId: string): SourceFileIndex => {
      let index = sourceIndexes.get(sourceId);
      if (!index) {
        const indexRows = libraryRows(sourceId);
        index = buildSourceIndex(indexRows.map((r) => ({ slug: r.slug, files: parseFilesMeta(r.files_json) })), sourceId);
        sourceIndexes.set(sourceId, index);
      }
      return index;
    };
    const assetDirs = new Map<string, string | null>();
    const readLibraryFile = (sourceId: string, ref: LibraryFileRef): string | undefined => {
      const row = libraryRows(sourceId).find(r => r.slug === ref.slug);
      if (!row || (!options.includeSourceOnly && Number(row.source_only) !== 0)
        || !isLicenseAllowed(row.license ?? "", options.allowedLicenses)
        // The vault carries one library license. Mixed-license closure needs an explicit
        // provenance contract rather than silently attributing another license to the root.
        || row.license.trim().toLowerCase() !== selectedLicense) {
        warnings.push(`ERR_INGEST_DEPENDENCY_FORBIDDEN: dependency ${sourceId}/${ref.slug} is not authorized for this asset`);
        return undefined;
      }
      const dirKey = `${sourceId}\0${ref.slug}`;
      if (!assetDirs.has(dirKey)) {
        const dir = resolveSafeAssetDir(sourcesRealRoot, sourceId, ref.slug);
        assetDirs.set(dirKey, dir.ok ? dir.realDir : null);
      }
      const realDir = assetDirs.get(dirKey);
      if (!realDir) return undefined;
      const file = readSafeTextFile(realDir, ref.fileName);
      if (!file.ok) return undefined;
      reachedRows.set(row.slug, row);
      return file.content;
    };
    const libraryThemes = (sourceId: string): LibraryTheme[] => findLibraryThemes(
      libraryRows(sourceId).map((r) => ({ slug: r.slug, files: parseFilesMeta(r.files_json) })),
      (slug, fileName) => readLibraryFile(sourceId, { slug, fileName, canonical: fileName, variants: [fileName] }),
      sourceId,
    );

    for (const row of rows) {
      if (
        maxEligible !== undefined &&
        ingestedComponents.length +
          assetsToPersist.length +
          skippedUnchanged.length >=
          maxEligible
      ) {
        break;
      }
      scannedTotal += 1;

      if (excludedSources.has(row.source_id)) {
        skippedExcludedSources += 1;
        continue;
      }

      if (!options.includeSourceOnly && Number(row.source_only) !== 0) {
        skippedSourceOnly += 1;
        continue;
      }

      const normalizedKind = (row.kind ?? "").trim().toLowerCase();
      if (!allowedKinds.has(normalizedKind)) {
        incrementCount(skippedByKind, normalizedKind);
        continue;
      }

      if (!isLicenseAllowed(row.license ?? "", options.allowedLicenses)) {
        incrementCount(skippedByLicense, row.license ?? "");
        continue;
      }

      const normalizedFramework = (row.framework ?? "").trim().toLowerCase();
      const mappedFramework = FRAMEWORK_MAP[normalizedFramework];
      if (!mappedFramework) {
        incrementCount(skippedUnsupportedFramework, normalizedFramework);
        continue;
      }

      const dirCheck = resolveSafeAssetDir(
        sourcesRealRoot,
        row.source_id,
        row.slug,
      );
      if (!dirCheck.ok) {
        skippedInvalidFiles += 1;
        warnings.push(
          dirCheck.reason === "traversal"
            ? `Blocked path traversal in component "${row.id}": ${dirCheck.detail}`
            : `Skipped component "${row.id}": ${dirCheck.detail}`,
        );
        continue;
      }

      const filesMeta = parseFilesMeta(row.files_json);
      const loadedFiles: Array<{ posixRel: string; content: string; meta: CatalogFileEntry }> = [];
      let blockedTraversal = false;

      for (const fileEntry of filesMeta) {
        const fileName = fileEntry.fileName?.trim();
        if (!fileName) continue;
        const fileResult = readSafeTextFile(dirCheck.realDir, fileName);
        if (!fileResult.ok) {
          if (fileResult.reason === "traversal") {
            blockedTraversal = true;
            warnings.push(
              `Blocked path traversal in component "${row.id}": file "${fileName}" (${fileResult.detail})`,
            );
            break;
          }
          if (fileResult.reason === "not_file" || fileResult.reason === "read_error") {
            warnings.push(
              `Skipped invalid file "${fileName}" in component "${row.id}": ${fileResult.detail}`,
            );
          }
          continue;
        }
        loadedFiles.push({
          posixRel: fileResult.posixRel,
          content: fileResult.content,
          meta: fileEntry,
        });
      }

      // Reject the entire component if any declared file attempts traversal/symlink escape
      if (blockedTraversal) {
        skippedInvalidFiles += 1;
        continue;
      }

      const entryIdx = selectEntryIndex(loadedFiles, mappedFramework);
      if (entryIdx === -1) {
        skippedInvalidFiles += 1;
        warnings.push(
          `Skipped component "${row.id}": no readable entry file found for framework "${mappedFramework}"`,
        );
        continue;
      }

      // Library-internal imports (`../../button/button`, `@/lib/utils`) are pulled in from other
      // rows of the same library; when that happens every file moves to the library layout.
      try {
        selectedLicense = row.license.trim().toLowerCase();
        reachedRows.clear();
        const closure = resolveLibraryClosure({
          sourceId: row.source_id,
          ownFiles: loadedFiles.map((f) => ({ fileName: f.posixRel, content: f.content, meta: f.meta })),
          index: sourceIndex(row.source_id),
          readFile: (ref) => readLibraryFile(row.source_id, ref),
        });
        const layoutFiles = closure.needsLibraryLayout
          ? loadedFiles.map((f) => {
              const placed = closure.files.find((c) => c.own && c.fileName === f.posixRel)!;
              return { posixRel: placed.relativePath, content: placed.content, meta: f.meta };
            })
          : loadedFiles;
        if (closure.needsLibraryLayout) libraryFilesLinked += 1;

        const entryFile = layoutFiles[entryIdx]!;
        const sourceFiles: SourceFile[] = [
          {
            relativePath: entryFile.posixRel,
            language: detectLanguage(entryFile.posixRel),
            role: "entry",
            content: entryFile.content,
          },
        ];

        let companionCss = "";
        for (let i = 0; i < layoutFiles.length; i++) {
          if (i === entryIdx) continue;
          const f = layoutFiles[i]!;
          const ext = path.posix.extname(f.posixRel).toLowerCase();
          if (STYLE_EXTENSIONS.has(ext)) {
            companionCss += `\n${f.content}`;
            sourceFiles.push({
              relativePath: f.posixRel,
              language: detectLanguage(f.posixRel),
              role: "style",
              content: f.content,
            });
          } else if (HELPER_EXTENSIONS.has(ext)) {
            sourceFiles.push({
              relativePath: f.posixRel,
              language: detectLanguage(f.posixRel),
              role: "helper",
              content: f.content,
            });
          }
        }
        if (closure.needsLibraryLayout) {
          for (const f of closure.files) {
            if (f.own) continue;
            const ext = path.posix.extname(f.relativePath).toLowerCase();
            sourceFiles.push({
              relativePath: f.relativePath,
              language: detectLanguage(f.relativePath),
              role: STYLE_EXTENSIONS.has(ext) ? "style" : "helper",
              content: f.content,
            });
          }
        }

        const themeFiles = themeFilesFor(sourceFiles, libraryThemes(row.source_id));
        if (themeFiles.length > 0) {
          sourceFiles.push(...themeFiles);
          libraryThemesLinked += 1;
        }

        const examples: ComponentExample[] = [];
        if (row.demo_id && row.demo_id.trim()) {
          const demoExample = readDemoExample({
            db,
            sourcesRealRoot,
            demoId: row.demo_id.trim(),
            hasSourceOnly,
            allowedLicenses: options.allowedLicenses,
            includeSourceOnly: options.includeSourceOnly,
            preferredFramework: mappedFramework,
            warnings,
          });
          if (demoExample) {
            examples.push(demoExample);
          }
        }

        const licenseText = sourceLicenseText(row.source_id);
        const contentHash = sha256([
          STYLE_LIBRARY_INGEST_VERSION,
          row.content_hash ?? "",
          enricher.mode,
          ...sourceFiles.map((f) => `${f.relativePath}:${f.content}`),
          JSON.stringify(examples),
          row.title ?? "",
          row.description ?? "",
          row.kind ?? "",
          row.framework ?? "",
          row.category ?? "",
          row.tags_json ?? "",
          row.dependencies_json ?? "",
          row.license ?? "",
          row.source_url ?? "",
          row.homepage ?? "",
          licenseText ?? "",
          JSON.stringify(closure.unresolved),
          ...[...reachedRows.values()].sort((a, b) => a.slug.localeCompare(b.slug)).map(dep =>
            JSON.stringify([dep.slug, dep.license, dep.source_url, dep.dependencies_json, dep.files_json])),
        ]);

        if (!options.force) {
          const existingHash = options.store.getContentHash(namespace, row.id);
          if (existingHash === contentHash) {
            skippedUnchanged.push(row.id);
            continue;
          }
        }

        const knownFiles = new Set(sourceFiles.map((f) => f.relativePath));
        const ast = parseComponentSource({
          entryRelPath: entryFile.posixRel,
          content: entryFile.content,
          companionCss: companionCss || undefined,
          knownFiles,
        });

        const mergedExternalDeps: Record<string, string> = Object.fromEntries(
          Object.entries(ast.externalDeps).filter(([name]) => !isAliasSpecifier(name))
            .map(([name, version]) => [name, version === "latest" ? "*" : version]),
        );
        if (closure.needsLibraryLayout) {
          for (const pkg of closure.externalPackages) if (!(pkg in mergedExternalDeps)) mergedExternalDeps[pkg] = "*";
        }
        for (const declaration of [row.dependencies_json, ...[...reachedRows.values()].map(dep => dep.dependencies_json)]) {
          for (const [pkg, version] of Object.entries(declaredPackages(declaration))) {
            const existing = mergedExternalDeps[pkg];
            if (existing && existing !== "*" && version !== "*" && existing !== version) {
              throw new Error(`ERR_INGEST_DEPENDENCY_VERSION_CONFLICT: ${pkg}`);
            }
            if (!existing || existing === "*") mergedExternalDeps[pkg] = version;
          }
        }

        const tags = Array.from(
          new Set([...parseJsonStringArray(row.tags_json), row.source_id]),
        );

        const isInternal =
          row.license.trim().toLowerCase() === "internal" ||
          row.source_id === "uiux-native";

        const sidecar: SidecarMetadata = {
          id: row.id,
          displayName: (row.title || row.name || row.slug).trim() || row.id,
          tier: mapTierFromKind(normalizedKind),
          category: (row.category || "general-ui").trim() || "general-ui",
          framework: mappedFramework,
          summary: (row.description || "").trim() || undefined,
          visualTags: tags,
          examples,
          provenance: {
            originType: isInternal ? "proprietary" : "open-source-curated",
            sourceRepo: row.source_id,
            license: row.license.trim(),
            ...(licenseText ? { licenseText } : {}),
            ...(row.source_url?.trim() || row.homepage?.trim()
              ? { upstreamUrl: row.source_url?.trim() || row.homepage?.trim() }
              : {}),
          },
        };

        const enrichment = await enricher.enrich({
          id: row.id,
          ast,
          sourceCode: entryFile.content,
          companionCss: companionCss || undefined,
          sidecar,
        });

        const nowIso = new Date().toISOString();
        const publicContract = projectPublicContract({
          id: row.id,
          namespace,
          name: ast.componentName.trim() || row.name.trim() || row.slug,
          displayName: enrichment.displayName.trim() || row.title.trim() || row.slug,
          version: "1.0.0",
          tier: sidecar.tier ?? enrichment.tier,
          category: enrichment.category.trim() || "general-ui",
          framework: mappedFramework,
          styleSystem: ast.styleSystem,
          summary:
            enrichment.summary.trim() ||
            `${row.title || row.name} (${mappedFramework}) component`,
          useCases: enrichment.useCases,
          antiPatterns: enrichment.antiPatterns,
          visualTags: enrichment.visualTags,
          interactionPrimitives: enrichment.interactionPrimitives,
          motionProfile: enrichment.motionProfile,
          propsContract: ast.propsContract,
          events: ast.events,
          slots: ast.slots,
          customizableDimensions: enrichment.customizableDimensions,
          variants: enrichment.variants,
          designTokenRefs: ast.designTokenRefs,
          externalPackageNames: Object.keys(mergedExternalDeps).sort(),
          qualityScore: enrichment.qualityScore,
          updatedAt: nowIso,
        });

        const privateVault = {
          id: row.id,
          namespace,
          contentHash,
          entryFile: entryFile.posixRel,
          exports: ast.exports,
          sourceFiles,
          // Only imports the stored files cannot serve; own files are not "missing" modules.
          internalDeps: Array.from(
            new Set([...closure.unresolved, ...ast.internalDeps.filter((dep) => !knownFiles.has(dep))]),
          ),
          externalDeps: mergedExternalDeps,
          extensionGuide: enrichment.extensionGuide,
          examples,
          provenance: sidecar.provenance!,
          updatedAt: nowIso,
        };

        if (dryRun) {
          ingestedComponents.push(row.id);
        } else {
          const embeddingText = buildEmbeddingText({ publicContract, privateVault });
          assetsToPersist.push({
            publicContract,
            privateVault,
            embeddingText,
          });
        }
      } catch (error) {
        skippedInvalidFiles += 1;
        warnings.push(
          `Skipped component "${row.id}": ingestion failed (${error instanceof Error ? error.message : String(error)})`,
        );
      }
    }
  } finally {
    db.close();
  }

  if (!dryRun && assetsToPersist.length > 0) {
    for (let offset = 0; offset < assetsToPersist.length; offset += EMBEDDING_BATCH_SIZE) {
      const batch = assetsToPersist.slice(offset, offset + EMBEDDING_BATCH_SIZE);
      const vectors = await embeddings.embed(batch.map((asset) => asset.embeddingText));
      for (let i = 0; i < batch.length; i++) {
        const asset = batch[i]!;
        const vec = vectors[i];
        if (vec && vec.length > 0) {
          asset.embeddingVector = vec;
        }
        options.store.upsertDualPlaneAsset(asset);
        ingestedComponents.push(asset.publicContract.id);
      }
    }
  }

  return {
    namespace,
    dryRun,
    scannedTotal,
    ingestedComponents,
    skippedUnchanged,
    skippedByLicense,
    skippedUnsupportedFramework,
    skippedSourceOnly,
    skippedByKind,
    skippedInvalidFiles,
    skippedExcludedSources,
    libraryFilesLinked,
    libraryThemesLinked,
    tokensUpdated,
    warnings,
  };
}
