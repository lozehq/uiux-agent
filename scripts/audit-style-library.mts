import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import ts from "typescript";
import { isRegistryImport, normalizeRegistryPath, registryImportCandidates } from "../packages/studio/src/preview-paths.js";

interface FileRef {
  fileName: string;
  originalPath: string;
  sourcePath?: string;
  bytes: number;
  sha256?: string;
}

interface CatalogRow {
  id: string;
  source_id: string;
  slug: string;
  files_json: string;
  registry_deps_json: string;
  dependencies_json: string;
  file_count: number;
  total_bytes: number;
  content_hash: string;
}

interface EntryMetadata {
  id: string;
  files: FileRef[];
  contentHash: string;
  sourceUrl?: string;
  upstreamRevision?: string;
}

interface Snapshot {
  sourceId: string;
  revision: string;
  licenseText: string;
  items: Array<{ name: string; files: Array<{ path: string; content: string }> }>;
}

interface SelectedRegistryItem {
  name: string;
  files: Array<{ path?: string; target?: string }>;
  publishedFiles?: Array<{ path: string; target?: string; sha256: string }>;
  metadataOnly?: boolean;
}

interface SyncReport {
  sources: Array<{
    id: string;
    manifestUrl?: string;
    revision?: string;
    indexCount?: number;
    selectedItems?: SelectedRegistryItem[];
  }>;
}

interface Reference {
  id: string;
  source: string;
  file: string;
  installationPath?: string;
  specifier: string;
  kind: "module" | "asset" | "registry";
}

const { values } = parseArgs({ options: {
  source: { type: "string" },
  baseline: { type: "string" },
  snapshot: { type: "string", multiple: true },
  "registry-report": { type: "string" },
  json: { type: "string" },
} });
const root = path.resolve(process.env.UIUX_STYLE_LIBRARY_DIR || fileURLToPath(new URL("../style-library/", import.meta.url)));
const database = new DatabaseSync(path.join(root, "catalog.sqlite"), { readOnly: true });
const fileIssues: Array<{ id: string; file?: string; reason: string }> = [];
const references: Reference[] = [];
const sourcePaths = new Map<string, Set<string>>();
const sourceUrls = new Set<string>();
const packageImports = new Map<string, Set<string>>();
const externalAssets = new Map<string, Set<string>>();
const stats = new Map<string, { entries: number; files: number; bytes: number; hashedFiles: number; legacyFiles: number }>();
const diskEntries = new Map<string, { revision?: string; hashes: Map<string, Set<string>>; fileCount: number; files: FileRef[] }>();
const sha256 = (value: string | Buffer) => createHash("sha256").update(value).digest("hex");

function addToIndex(index: Map<string, Set<string>>, key: string, value: string) {
  const set = index.get(key) ?? new Set<string>();
  set.add(value);
  index.set(key, set);
}

function inspectReferences(row: CatalogRow, file: FileRef, text: string) {
  const original = file.sourcePath ?? file.originalPath;
  const base = { id: row.id, source: row.source_id, file: original, installationPath: file.originalPath };
  const found = new Map<string, Reference["kind"]>();

  if (/\.(?:[cm]?[jt]sx?|vue|html?)$/i.test(original)) {
    const sourceCode = /\.(?:vue|html?)$/i.test(original)
      ? Array.from(text.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script\s*>/gi), (match) => match[1]).join("\n")
      : text;
    for (const { fileName } of ts.preProcessFile(sourceCode, true, true).importedFiles) found.set(fileName, "module");
  }
  if (/\.(?:css|scss|sass|less|vue|html?)$/i.test(original)) {
    for (const match of text.matchAll(/@import\s+["']([^"']+)["']/gi)) found.set(match[1]!, "module");
    for (const match of text.matchAll(/\burl\(\s*["']?([^\s"')]+)["']?\s*\)/gi)) found.set(match[1]!, "asset");
  }
  if (/\.(?:vue|html?)$/i.test(original)) {
    const tags = text.matchAll(/<(?:script|link|img|source|video|audio|image|iframe|object)\b([^>]+)>/gi);
    for (const tag of tags) {
      for (const match of tag[1]!.matchAll(/\s(?:src|href|poster|data)\s*=\s*["']([^"']+)["']/gi)) found.set(match[1]!, "asset");
    }
  }
  for (const [specifier, kind] of found) {
    if (!specifier || /^(?:#|data:|blob:|\{)/i.test(specifier)) continue;
    if (/^(?:https?:)?\/\//i.test(specifier)) {
      addToIndex(externalAssets, row.source_id, specifier);
    } else if (kind === "asset" || isRegistryImport(specifier)) {
      references.push({ ...base, specifier, kind });
    } else {
      addToIndex(packageImports, row.source_id, specifier);
    }
  }
}

const integrity = database.prepare("PRAGMA quick_check").all().map(({ quick_check }) => String(quick_check));
const allRows = database.prepare("SELECT * FROM components ORDER BY id").all() as unknown as CatalogRow[];
const selected = allRows.filter((row) => !values.source || row.source_id === values.source);
const currentIds = new Set(allRows.map(({ id }) => id));
const baselineIds = values.baseline ? (() => {
  const baseline = new DatabaseSync(values.baseline, { readOnly: true });
  try {
    return baseline.prepare("SELECT id FROM components ORDER BY id").all().map(({ id }) => String(id));
  } finally {
    baseline.close();
  }
})() : [];
const missingBaseline = baselineIds.filter((id) => !currentIds.has(id));

for (const row of allRows) {
  const files: FileRef[] = JSON.parse(row.files_json);
  const inScope = !values.source || row.source_id === values.source;
  const dir = path.join(root, "sources", row.source_id, row.slug);
  let meta: EntryMetadata | undefined;
  try {
    meta = JSON.parse(readFileSync(path.join(dir, "meta.json"), "utf8")) as EntryMetadata;
    if (meta.sourceUrl) sourceUrls.add(meta.sourceUrl);
  } catch {
    if (inScope) fileIssues.push({ id: row.id, reason: "missing or invalid meta.json" });
  }
  for (const file of files) {
    for (const filePath of [file.sourcePath, file.originalPath]) {
      if (filePath && existsSync(path.join(dir, file.fileName))) {
        addToIndex(sourcePaths, row.source_id, normalizeRegistryPath(filePath));
      }
    }
  }
  if (!inScope) continue;

  const totals = stats.get(row.source_id) ?? { entries: 0, files: 0, bytes: 0, hashedFiles: 0, legacyFiles: 0 };
  stats.set(row.source_id, totals);
  totals.entries++;
  totals.files += files.length;
  totals.bytes += row.total_bytes;
  if (row.file_count !== files.length || row.total_bytes !== files.reduce((size, file) => size + file.bytes, 0)) {
    fileIssues.push({ id: row.id, reason: "indexed file count or byte total differs from file list" });
  }
  if (meta && (meta.id !== row.id || meta.contentHash !== row.content_hash || JSON.stringify(meta.files) !== JSON.stringify(files))) {
    fileIssues.push({ id: row.id, reason: "meta.json differs from SQLite index" });
  }
  const hashes = new Map<string, Set<string>>();
  diskEntries.set(row.id, { revision: meta?.upstreamRevision, hashes, fileCount: files.length, files });
  const names = new Set<string>();
  for (const file of files) {
    const folded = file.fileName.toLowerCase();
    if (!file.fileName || /[\\/:]/.test(file.fileName) || folded === "." || folded === ".." || names.has(folded)) {
      fileIssues.push({ id: row.id, file: file.fileName, reason: "unsafe or duplicate stored filename" });
      continue;
    }
    names.add(folded);
    let content: Buffer;
    try {
      content = readFileSync(path.join(dir, file.fileName));
    } catch {
      fileIssues.push({ id: row.id, file: file.fileName, reason: "missing or unreadable file" });
      continue;
    }
    const hash = sha256(content);
    if (file.sha256) totals.hashedFiles++;
    else totals.legacyFiles++;
    if (file.bytes !== content.length || (file.sha256 && file.sha256 !== hash)) {
      fileIssues.push({ id: row.id, file: file.fileName, reason: "byte length or SHA-256 mismatch" });
    }
    addToIndex(hashes, file.sourcePath ?? file.originalPath, hash);
    inspectReferences(row, file, content.toString("utf8"));
  }
  for (const dependency of JSON.parse(row.registry_deps_json) as string[]) {
    if (typeof dependency === "string" && dependency.trim()) {
      references.push({ id: row.id, source: row.source_id, file: "registryDependencies", specifier: dependency, kind: "registry" });
    }
  }
  for (const dependency of JSON.parse(row.dependencies_json) as string[]) {
    if (typeof dependency === "string" && dependency.trim()) addToIndex(packageImports, row.source_id, dependency);
  }
}

database.close();

const unresolved = references.filter(({ source, file, installationPath, specifier, kind }) => {
  if (kind === "registry") {
    if (/^https?:\/\//i.test(specifier)) return !sourceUrls.has(specifier);
    return !currentIds.has(`${source}/${specifier.toLowerCase()}`);
  }
  const clean = specifier.split(/[?#]/)[0]!;
  if (!clean) return false;
  const pathSet = sourcePaths.get(source);
  const candidates = registryImportCandidates(clean, file);
  if (installationPath && installationPath !== file) candidates.push(...registryImportCandidates(clean, installationPath));
  if (kind === "asset" && !isRegistryImport(clean)) candidates.push(...registryImportCandidates(`./${clean}`, file));
  if (clean.startsWith("/")) candidates.push(`public${clean}`);
  return !candidates.some((candidate) => pathSet?.has(candidate));
});

function registrySlug(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9._-]+/g, "-").slice(0, 110).replace(/^[.-]+|[.-]+$/g, "");
}

const snapshotCoverage = (values.snapshot ?? []).map((file) => {
  const snapshot: Snapshot = JSON.parse(readFileSync(file, "utf8"));
  const issues: string[] = [];
  let checkedFiles = 0;
  for (const item of snapshot.items) {
    const slug = registrySlug(item.name);
    const entry = diskEntries.get(`${snapshot.sourceId}/${slug}`);
    if (!entry || entry.revision !== snapshot.revision || entry.fileCount !== item.files.length) {
      issues.push(`${item.name}: missing entry, revision mismatch, or unexpected file count`);
      continue;
    }
    for (const upstream of item.files) {
      if (entry.hashes.get(upstream.path)?.has(sha256(upstream.content))) checkedFiles++;
      else issues.push(`${item.name}: missing or changed source file ${upstream.path}`);
    }
  }
  try {
    const notice = readFileSync(path.join(root, "sources", snapshot.sourceId, "LICENSE.upstream.txt"), "utf8");
    if (notice !== snapshot.licenseText) issues.push("upstream notice differs from snapshot");
  } catch {
    issues.push("upstream notice missing");
  }
  return { source: snapshot.sourceId, revision: snapshot.revision, entries: snapshot.items.length, checkedFiles, issues };
});

const syncReport = values["registry-report"]
  ? JSON.parse(readFileSync(values["registry-report"], "utf8")) as SyncReport
  : undefined;
const registryCoverage = (syncReport?.sources ?? []).flatMap((source) => {
  if (!source.manifestUrl || source.revision || !source.selectedItems || (values.source && values.source !== source.id)) return [];
  const issues: string[] = [];
  let advertisedFiles = 0;
  let matchedPaths = 0;
  let verifiedItems = 0;
  let verifiedBodies = 0;
  let metadataItems = 0;
  for (const item of source.selectedItems) {
    const entry = diskEntries.get(`${source.id}/${registrySlug(item.name)}`);
    if (!entry) {
      issues.push(`${item.name}: advertised item is missing from the catalog`);
      continue;
    }
    if (item.metadataOnly || entry.files.some((file) => file.sourcePath === "registry-item.json")) metadataItems++;
    for (const advertised of item.files) {
      advertisedFiles++;
      const match = entry.files.some((file) =>
        (advertised.path && (file.sourcePath ?? file.originalPath) === advertised.path) ||
        (advertised.target && file.originalPath === advertised.target),
      );
      if (match) matchedPaths++;
      else issues.push(`${item.name}: missing advertised path ${advertised.path ?? advertised.target ?? "(empty)"}`);
    }
    if (!item.publishedFiles) continue;
    const issueCount = issues.length;
    if (entry.fileCount !== item.publishedFiles.length) issues.push(`${item.name}: stored and published file counts differ`);
    for (const published of item.publishedFiles) {
      const sameTarget = !published.target || entry.files.some((file) =>
        file.sourcePath === published.path && file.originalPath === published.target,
      );
      if (sameTarget && entry.hashes.get(published.path)?.has(published.sha256)) verifiedBodies++;
      else issues.push(`${item.name}: published file body or install target differs for ${published.path}`);
    }
    if (issues.length === issueCount) verifiedItems++;
  }
  return [{
    source: source.id, manifestUrl: source.manifestUrl, manifestItems: source.indexCount,
    selected: source.selectedItems.length, advertisedFiles, matchedPaths, verifiedItems, verifiedBodies, metadataItems, issues,
  }];
});

const bySource = [...stats.entries()].map(([id, summary]) => {
  const issues = unresolved.filter((ref) => ref.source === id);
  return {
    id, ...summary,
    unresolvedReferences: issues.length,
    entriesWithUnresolvedReferences: new Set(issues.map((ref) => ref.id)).size,
    externalPackages: [...(packageImports.get(id) ?? [])].sort(),
    externalAssetCount: externalAssets.get(id)?.size ?? 0,
  };
});
const report = {
  sqlite: integrity,
  entries: selected.length,
  files: bySource.reduce((sum, source) => sum + source.files, 0),
  baselineEntries: baselineIds.length,
  missingBaseline,
  fileIssues,
  snapshotCoverage,
  registryCoverage,
  bySource,
  unresolved,
};

console.log(`SQLite ${integrity.join(", ")} · ${report.entries} 条资产 · ${report.files} 个文件 · ${fileIssues.length} 项文件问题`);
if (values.baseline) console.log(`基线 ${baselineIds.length} 条 · 缺失 ${missingBaseline.length} 条`);
for (const coverage of snapshotCoverage) {
  console.log(`${coverage.source} · ${coverage.entries} 条 · ${coverage.checkedFiles} 个文件与快照内容一致 · ${coverage.issues.length} 项差异`);
}
for (const coverage of registryCoverage) {
  console.log(`${coverage.source} · 选中 ${coverage.selected}/${coverage.manifestItems ?? "?"} 条 · ${coverage.matchedPaths}/${coverage.advertisedFiles} 个声明路径 · ${coverage.verifiedBodies} 个文件内容核对 · ${coverage.issues.length} 项差异`);
}
console.log(`静态检查发现 ${unresolved.length} 条未在原路径匹配的引用，详见 JSON。`);
if (values.json) writeFileSync(values.json, JSON.stringify(report, null, 2), { flag: "wx" });
if (!selected.length || integrity.join("") !== "ok" || fileIssues.length || missingBaseline.length ||
    snapshotCoverage.some(({ issues }) => issues.length) || registryCoverage.some(({ issues }) => issues.length)) {
  process.exitCode = 1;
}
