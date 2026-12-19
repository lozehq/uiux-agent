/**
 * Deterministic component catalog coding (`<CATEGORY>-<SOURCE>-<NNNN>`)
 * and component source bundle resolution with dependency diagnostics for OCULI Studio.
 */

import path from "node:path";
import ts from "typescript";
import type {
  StyleCatalogStore,
  StyleComponentDetail,
  StyleComponentFile,
} from "./catalog.js";
import { isRegistryImport, normalizeRegistryPath, registryImportCandidates } from "./preview-paths.js";

/** Collision-free uppercase prefixes for all 18 canonical semantic categories. */
export const CATEGORY_CODE_PREFIXES: Record<string, string> = {
  "ui-primitives": "UI",
  "buttons-controls": "BTN",
  "overlays-feedback": "OVL",
  "forms-inputs": "FRM",
  "cards-showcase": "CRD",
  "blocks-layouts": "BLK",
  "motion-micro": "MOT",
  "backgrounds-fx": "BG",
  "icons-graphics": "ICO",
  "ai-agent": "AI",
  "navigation-dock": "NAV",
  "data-charts": "DAT",
  "text-motion": "TXT",
  "commerce-pricing": "PRC",
  "feature-showcase": "FTR",
  "hero-landing": "HRO",
  "navigation-command": "CMD",
  "workspace-workflow": "WRK",
};

const COMPONENT_CODE_RE = /^[A-Z0-9]{2,6}-[A-Z0-9]+-\d{4,}$/;

export function getCategoryCodePrefix(category: string): string {
  const mapped = CATEGORY_CODE_PREFIXES[category];
  if (mapped) return mapped;
  const fallback = category
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, "")
    .slice(0, 4);
  return fallback.length >= 2 ? fallback : "CMP";
}

export function normalizeSourceCode(sourceId: string): string {
  const normalized = sourceId.toUpperCase().replace(/[^A-Z0-9]+/g, "");
  return normalized || "SRC";
}

export function formatComponentCode(
  category: string,
  sourceId: string,
  sequence: number,
): string {
  const cat = getCategoryCodePrefix(category);
  const src = normalizeSourceCode(sourceId);
  const seq = String(Math.max(1, Math.trunc(sequence))).padStart(4, "0");
  return `${cat}-${src}-${seq}`;
}

export function normalizeComponentCodeInput(input: string): string {
  return input.trim().toUpperCase();
}

export function isComponentCode(input: string): boolean {
  return COMPONENT_CODE_RE.test(normalizeComponentCodeInput(input));
}

export interface ResolvedDependencyFile {
  fromId: string;
  fromCode: string | null;
  sourceId: string;
  fileName: string;
  originalPath: string;
  sourcePath?: string;
  bytes: number;
  content: string;
}

export interface CodeDependencyIssue {
  sourceId: string;
  file: string;
  specifier: string;
  kind: "module" | "registry" | "source-file";
}

/** Source collection only; does not certify installation, theme setup or runtime behavior. */
export interface CodeDependencyClosure {
  status: "complete" | "incomplete" | "not-requested";
  unresolved: CodeDependencyIssue[];
}

export interface CompleteComponentCodeBundle {
  code: string;
  id: string;
  title: string;
  description: string;
  category: string;
  categoryLabel: string;
  sourceId: string;
  sourceName: string;
  kind: string;
  framework: string;
  tags: string[];
  license: string;
  homepage: string;
  sourceUrl?: string;
  sourceOnly: boolean;
  entryFile: string | null;
  dependencies: string[];
  registryDependencies: string[];
  installCommand: string | null;
  sourceFiles: StyleComponentFile[];
  dependencyFiles: ResolvedDependencyFile[];
  dependencyClosure: CodeDependencyClosure;
  demoId: string | null;
  demoCode: string | null;
  demoFiles: StyleComponentFile[];
  totalFiles: number;
  totalBytes: number;
  previewUrl: string | null;
}

const BARE_CN_IMPORT_RE =
  /(?:^|[\n;])\s*(?:import|export)\s+(?:type\s+)?[\s\S]*?\s+from\s+["']cn["']/;

const STANDARD_CN_HELPER = `import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}
`;

function extractLocalSpecifiers(code: string, file: string): string[] {
  const script = /\.(vue|html?)$/i.test(file)
    ? [...code.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script\s*>/gi)].map(match => match[1]).join("\n")
    : code;
  return [...new Set(ts.preProcessFile(script, true, true).importedFiles.map(ref => ref.fileName))]
    .filter(spec => isRegistryImport(spec) || /^(?:@repo\/|@goopui\/|components\/|lib\/|hooks\/|registry\/|styles\/)/.test(spec));
}

function normalizeRegistryDepName(sourceId: string, reference: string): string | null {
  const cleaned =
    sourceId === "originui"
      ? /^https:\/\/coss\.com\/origin\/r\/([\w.-]+)\.json$/.exec(reference)?.[1] ?? reference
      : /^https?:\/\/.+\/([\w.-]+)\.json$/i.exec(reference)?.[1] ?? reference;
  return /^[\w.-]+$/.test(cleaned) ? cleaned.toLowerCase() : null;
}

function pickEntryFile(files: StyleComponentFile[]): string | null {
  if (files.length === 0) return null;
  const preferred = files.find((f) =>
    /\.(tsx|jsx|vue|html)$/i.test(f.originalPath || f.fileName),
  );
  return (preferred ?? files[0])?.originalPath || (preferred ?? files[0])?.fileName || null;
}

/**
 * Collects a component's source package and reports its dependency closure:
 * - readable primary and paired demo files
 * - local imports and registry dependencies, traversed to completion with file/record deduplication
 * - unresolved references and declared files missing from disk
 * - npm metadata and an install command (not an independent runtime certification)
 */
export function resolveCompleteComponentBundle(
  catalog: StyleCatalogStore,
  detail: StyleComponentDetail,
  categoryLabel: string,
  options: { includeDemo?: boolean; includeDeps?: boolean } = {},
): CompleteComponentCodeBundle {
  const includeDemo = options.includeDemo !== false;
  const includeDeps = options.includeDeps !== false;

  const sourceFiles = detail.sourceFiles;
  const demoComponent = includeDemo ? detail.demoComponent : null;
  const demoFiles = demoComponent?.sourceFiles ?? [];

  const fileKey = (sourceId: string, file: string) => `${sourceId}:${normalizeRegistryPath(file).toLowerCase()}`;
  const ownedPaths = new Set<string>();
  for (const owner of [detail, ...(demoComponent ? [demoComponent] : [])]) {
    for (const file of owner.sourceFiles) ownedPaths.add(fileKey(owner.sourceId, file.originalPath || file.fileName));
  }
  const unresolved = new Map<string, CodeDependencyIssue>();
  const missing = (issue: CodeDependencyIssue) => unresolved.set(JSON.stringify(issue), issue);

  const npmDeps = new Set<string>();
  const addDeps = (deps: string[] | undefined) => {
    for (const d of deps ?? []) {
      const trimmed = d.trim();
      if (trimmed && trimmed !== "cn" && !trimmed.startsWith(".")) {
        npmDeps.add(trimmed);
      }
    }
  };
  addDeps(detail.dependencies);
  addDeps(demoComponent?.dependencies);

  const dependencyFiles: ResolvedDependencyFile[] = [];
  const seenDepPaths = new Set<string>();

  if (includeDeps) {
    interface ScanTask {
      sourceId: string;
      content: string;
      importerPath: string;
      sourcePath?: string;
    }

    const registryOwners: Array<Pick<StyleComponentDetail, "id" | "sourceId" | "registryDependencies">> = [];
    const visitedOwners = new Set<string>();
    const recordOwner = (owner: Pick<StyleComponentDetail, "id" | "sourceId" | "registryDependencies" | "files">, files: StyleComponentFile[]) => {
      if (visitedOwners.has(owner.id)) return;
      visitedOwners.add(owner.id);
      registryOwners.push(owner);
      const loaded = new Set(files.map(file => file.fileName));
      for (const file of owner.files) {
        if (!loaded.has(file.fileName)) missing({ sourceId: owner.sourceId, file: owner.id, specifier: file.originalPath || file.fileName, kind: "source-file" });
      }
    };
    recordOwner(detail, sourceFiles);
    if (demoComponent) recordOwner(demoComponent, demoFiles);

    const queue: ScanTask[] = [];
    for (const f of sourceFiles) {
      queue.push({
        sourceId: detail.sourceId,
        content: f.content,
        importerPath: f.originalPath || f.fileName,
        sourcePath: f.sourcePath,
      });
    }
    if (demoComponent) {
      for (const f of demoFiles) {
        queue.push({
          sourceId: demoComponent.sourceId,
          content: f.content,
          importerPath: f.originalPath || f.fileName,
          sourcePath: f.sourcePath,
        });
      }
    }

    const recordDepFile = (
      fromId: string,
      fromCode: string | null,
      sourceId: string,
      fileName: string,
      originalPath: string,
      content: string,
      sourcePath?: string,
    ) => {
      const normKey = fileKey(sourceId, originalPath || fileName);
      if (seenDepPaths.has(normKey) || ownedPaths.has(normKey)) return;
      seenDepPaths.add(normKey);
      dependencyFiles.push({
        fromId, fromCode, sourceId, fileName,
        originalPath: originalPath || fileName,
        ...(sourcePath ? { sourcePath } : {}),
        bytes: Buffer.byteLength(content, "utf8"), content,
      });
      queue.push({ sourceId, content, importerPath: originalPath || fileName, sourcePath });
    };

    const lookupCache = new Map<string, ReturnType<StyleCatalogStore["findLocalComponentFile"]>>();
    const isAlreadyBundled = (sourceId: string, spec: string, importerPath: string, sourcePath?: string): boolean => {
      const candidates = registryImportCandidates(spec, importerPath);
      if (sourcePath && sourcePath !== importerPath) {
        candidates.push(...registryImportCandidates(spec, sourcePath));
      }
      for (const cand of candidates) {
        const key = fileKey(sourceId, cand);
        if (ownedPaths.has(key) || seenDepPaths.has(key)) return true;
      }
      return false;
    };

    // Drain both queues: files can discover new registry owners, and owners can add files.
    // Source-qualified file keys and visited owner IDs terminate cycles without truncation.
    let ownerCursor = 0;
    let cursor = 0;
    while (ownerCursor < registryOwners.length || cursor < queue.length) {
      while (ownerCursor < registryOwners.length) {
        const owner = registryOwners[ownerCursor++]!;
        for (const rawRef of owner.registryDependencies) {
          const slug = normalizeRegistryDepName(owner.sourceId, rawRef);
          const depRec = slug
            ? catalog.getComponentRecord(`${owner.sourceId}/${slug}`) ?? catalog.getComponentRecord(`shadcn/${slug}`)
            : null;
          if (!depRec) {
            missing({ sourceId: owner.sourceId, file: owner.id, specifier: rawRef, kind: "registry" });
            continue;
          }
          if (visitedOwners.has(depRec.id)) continue;
          const depFiles = catalog.readComponentFiles(depRec);
          recordOwner(depRec, depFiles);
          addDeps(depRec.dependencies);
          for (const file of depFiles) {
            recordDepFile(depRec.id, depRec.code, depRec.sourceId, file.fileName,
              file.originalPath || file.fileName, file.content, file.sourcePath);
          }
        }
      }
      if (cursor >= queue.length) continue;
      const task = queue[cursor++]!;
      for (const spec of extractLocalSpecifiers(task.content, task.importerPath)) {
        // Fast O(1) short-circuit when an intra-component import (e.g. 6,241 icon files
        // importing `../createIcon`) already lives in `ownedPaths` or `seenDepPaths`.
        if (isAlreadyBundled(task.sourceId, spec, task.importerPath, task.sourcePath)) {
          continue;
        }
        const cacheScope = spec.startsWith(".")
          ? path.posix.dirname(normalizeRegistryPath(task.importerPath))
          : "";
        const cacheKey = `${task.sourceId}\0${cacheScope}\0${spec}`;
        let resolved: ReturnType<StyleCatalogStore["findLocalComponentFile"]>;
        if (lookupCache.has(cacheKey)) {
          resolved = lookupCache.get(cacheKey) ?? null;
        } else {
          resolved = catalog.findLocalComponentFile(task.sourceId, spec, {
            importerPath: task.importerPath, sourcePath: task.sourcePath,
          });
          lookupCache.set(cacheKey, resolved);
        }
        if (!resolved) {
          missing({ sourceId: task.sourceId, file: task.importerPath, specifier: spec, kind: "module" });
          continue;
        }
        const virtualMatch = /^\/vault\/([^/]+)\/([^/]+)\/(.+)$/.exec(resolved.virtualPath);
        const fromId = virtualMatch ? `${virtualMatch[1]}/${virtualMatch[2]}` : resolved.sourceId;
        const fromRec = virtualMatch ? catalog.getComponentRecord(fromId) : null;
        if (fromRec && !visitedOwners.has(fromRec.id)) {
          // For mega asset libraries (e.g. 6,242 icons), only register their metadata without
          // re-reading thousands of unrelated files from disk.
          if (fromRec.kind === "lib" && fromRec.files.length > 24) {
            visitedOwners.add(fromRec.id);
            registryOwners.push(fromRec);
          } else {
            recordOwner(fromRec, catalog.readComponentFiles(fromRec));
          }
        }
        for (const file of [resolved, ...resolved.siblingFiles]) {
          addDeps(file.dependencies);
          recordDepFile(fromId, fromRec?.code ?? null, file.sourceId,
            path.posix.basename(file.originalPath || file.virtualPath), file.originalPath, file.content, file.sourcePath);
        }
      }
    }

    // 3. Provide standard `lib/cn.ts` helper whenever any bundled file imports bare `"cn"`
    const usesBareCn = [...sourceFiles, ...demoFiles, ...dependencyFiles].some((f) =>
      BARE_CN_IMPORT_RE.test(f.content),
    );
    if (usesBareCn && !seenDepPaths.has(fileKey(detail.sourceId, "lib/cn.ts")) && !ownedPaths.has(fileKey(detail.sourceId, "lib/cn.ts"))) {
      addDeps(["clsx", "tailwind-merge"]);
      dependencyFiles.push({
        fromId: "shared/cn",
        fromCode: null,
        sourceId: detail.sourceId,
        fileName: "cn.ts",
        originalPath: "lib/cn.ts",
        bytes: Buffer.byteLength(STANDARD_CN_HELPER, "utf8"),
        content: STANDARD_CN_HELPER,
      });
    }
  }

  const dependencies = [...npmDeps].sort((a, b) => a.localeCompare(b));
  const installCommand =
    detail.framework === "go" || dependencies.length === 0
      ? null
      : `pnpm add ${dependencies.join(" ")}`;

  const totalFiles = sourceFiles.length + dependencyFiles.length + demoFiles.length;
  const totalBytes =
    sourceFiles.reduce((s, f) => s + (f.bytes || Buffer.byteLength(f.content, "utf8")), 0) +
    dependencyFiles.reduce((s, f) => s + f.bytes, 0) +
    demoFiles.reduce((s, f) => s + (f.bytes || Buffer.byteLength(f.content, "utf8")), 0);

  return {
    code: detail.code,
    id: detail.id,
    title: detail.title,
    description: detail.description,
    category: detail.category,
    categoryLabel,
    sourceId: detail.sourceId,
    sourceName: detail.sourceName,
    kind: detail.kind,
    framework: detail.framework,
    tags: detail.tags,
    license: detail.license,
    homepage: detail.homepage,
    ...(detail.sourceUrl ? { sourceUrl: detail.sourceUrl } : {}),
    sourceOnly: Boolean(detail.sourceOnly),
    entryFile: pickEntryFile(sourceFiles),
    dependencies,
    registryDependencies: detail.registryDependencies,
    installCommand,
    sourceFiles,
    dependencyFiles,
    dependencyClosure: {
      status: !includeDeps ? "not-requested" : unresolved.size ? "incomplete" : "complete",
      unresolved: [...unresolved.values()],
    },
    demoId: demoComponent?.id ?? null,
    demoCode: demoComponent?.code ?? null,
    demoFiles,
    totalFiles,
    totalBytes,
    previewUrl: detail.sourceOnly ? null : `/preview/${detail.sourceId}/${detail.slug}`,
  };
}
