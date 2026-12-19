import path from "node:path";
import { ts } from "ts-morph";

/**
 * Library-internal files for one style-library component.
 *
 * The catalog stores each component in its own folder, but many components
 * import files that live with another row of the same library: arcui's CTA
 * reaches `../../button/button`, a chanhdai block reaches
 * `@/registry/components/logos-swap`, spectrumui reaches `@/lib/utils`. This
 * walks those imports through the library's own catalog paths
 * (`sourcePath` / `originalPath`), pulls the reached files in, and rewrites
 * every internal import to a relative path inside one vault layout, so the
 * hosted preview and the export can mount the component as written.
 */
export interface CatalogFileMeta {
  fileName?: string;
  originalPath?: string;
  sourcePath?: string;
  target?: string;
  type?: string;
}

export interface LibraryFileRef {
  slug: string;
  fileName: string;
  /** Path the file is stored at in the vault. */
  canonical: string;
  /** Every catalog path the file is known by (raw and normalised). */
  variants: string[];
  sourceId?: string;
}

export type SourceFileIndex = Map<string, LibraryFileRef> & { ambiguous?: Set<string> };

export interface OwnFile {
  fileName: string;
  content: string;
  meta?: CatalogFileMeta;
}

export interface LibraryClosure {
  /** True when the component needs the library layout (pulled files, a shim or a rewrite). */
  needsLibraryLayout: boolean;
  /** Files in the library layout, own files first; script imports already rewritten. */
  files: Array<{ relativePath: string; content: string; own: boolean; fileName?: string }>;
  /** Internal imports that could not be found in the library. */
  unresolved: string[];
  pulledFiles: number;
  synthesized: string[];
  /** npm packages the pulled-in files import (package roots), so the contract lists them too. */
  externalPackages: string[];
}

const SCRIPT_FILE = /\.(tsx|ts|jsx|js|mjs|cjs)$/;
const SCRIPT_EXT = /\.(tsx|ts|jsx|js|mjs|cjs)$/;
const MAX_PULLED_FILES = 40;
const MAX_PULLED_BYTES = 600_000;

/** The standard shadcn-style `cn` helper, used when a library's own `lib/utils` is not in the catalog. */
export const CN_SHIM_PATH = "lib/utils.ts";
export const CN_SHIM_SOURCE = `import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs));
}
`;

function toPosix(value: string): string {
  return value.replaceAll("\\", "/").replace(/^\.\/+/, "").replace(/^\/+/, "");
}

/** `@components/x` -> `components/x`, `src/x` -> `x`. */
function stripped(value: string): string {
  let out = toPosix(value);
  if (/^@[A-Za-z]/.test(out) && !out.startsWith("@/")) out = out.slice(1);
  if (out.startsWith("src/")) out = out.slice(4);
  return out;
}

function safeCatalogPath(value: string): string {
  if (typeof value !== "string" || !value || /[\0:]/.test(value) || path.posix.isAbsolute(value)
    || path.win32.isAbsolute(value) || value.replaceAll("\\", "/").split("/").includes("..")) {
    throw new Error("ERR_INGEST_UNSAFE_PATH: invalid library installation path");
  }
  return value;
}

export function fileVariants(meta: CatalogFileMeta | undefined, fileName: string, sourceId?: string): string[] {
  safeCatalogPath(fileName);
  const raw = [meta?.sourcePath, meta?.originalPath].filter((value): value is string => value !== undefined && value !== "");
  const out: string[] = [];
  for (const value of raw) {
    const posix = path.posix.normalize(toPosix(safeCatalogPath(value)));
    for (const candidate of [stripped(posix), posix]) if (!out.includes(candidate)) out.push(candidate);
  }
  if (out.length === 0) out.push(fileName);
  if (meta?.target !== undefined) {
    const target = safeCatalogPath(meta.target);
    const normalized = target.startsWith("@/") || target.startsWith("~/") ? target.slice(2) : target;
    for (const variant of [stripped(normalized), normalized]) if (!out.includes(variant)) out.push(variant);
  } else if (sourceId === "tuffui" && out.every(variant => /^registry\/[a-z0-9-]+\/[^/]+$/.test(variant))) {
    // TUFFUI publishes source paths, not installation targets. Do not infer this for other registries.
    const directory = meta?.type === "registry:lib" ? "lib"
      : ["registry:ui", "registry:component", "registry:block"].includes(meta?.type ?? "") ? "components/ui" : undefined;
    if (directory && SCRIPT_FILE.test(fileName)) out.push(`${directory}/${path.posix.basename(fileName)}`);
  }
  return out;
}

/** Index every file of one library by each catalog path it is known by. */
export function buildSourceIndex(rows: Array<{ slug: string; files: CatalogFileMeta[] }>, sourceId?: string): SourceFileIndex {
  const index: SourceFileIndex = new Map();
  index.ambiguous = new Set();
  for (const row of rows) {
    for (const meta of row.files) {
      const fileName = meta.fileName?.trim();
      if (!fileName) continue;
      const variants = fileVariants(meta, fileName, sourceId);
      const ref: LibraryFileRef = { slug: row.slug, fileName, canonical: variants[0]!, variants, sourceId };
      for (const variant of variants) {
        const previous = index.get(variant);
        if (previous && (previous.slug !== row.slug || previous.fileName !== fileName)) {
          if (sourceId === "tuffui" || meta.target !== undefined) {
            throw new Error("ERR_INGEST_ALIAS_COLLISION: ambiguous library installation path");
          }
          // Existing catalogs repeat support files across items. Reject an ambiguous
          // lookup, not every unrelated component in that source.
          index.ambiguous.add(variant);
          continue;
        }
        index.set(variant, ref);
      }
    }
  }
  return index;
}

function probes(base: string): string[] {
  const name = path.posix.basename(base);
  return [
    base,
    ...[".tsx", ".ts", ".jsx", ".js", ".css", ".scss", ".json", ".vue"].map((ext) => `${base}${ext}`),
    ...["/index.tsx", "/index.ts", "/index.jsx", "/index.js"].map((suffix) => `${base}${suffix}`),
    `${base}/${name}.tsx`,
    `${base}/${name}.ts`,
  ];
}

function isInternal(specifier: string): boolean {
  return specifier.startsWith(".") || specifier.startsWith("@/") || specifier.startsWith("~/");
}

/** Candidate library paths an import can mean, given the importer's catalog paths. */
function bases(importerVariants: string[], specifier: string): string[] {
  if (specifier.startsWith("@/") || specifier.startsWith("~/")) {
    const rest = specifier.slice(2);
    if (/[\0:\\]/.test(rest) || rest.startsWith("/") || rest.split("/").includes("..")) return [];
    return [rest, `src/${rest}`];
  }
  const out: string[] = [];
  for (const variant of importerVariants) {
    const joined = path.posix.normalize(path.posix.join(path.posix.dirname(variant), specifier));
    if (!joined.startsWith("..") && !out.includes(joined)) out.push(joined);
  }
  return out;
}

interface ImportRef {
  specifier: string;
  start: number;
  end: number;
}

function scriptImports(text: string): ImportRef[] {
  const refs: ImportRef[] = [];
  for (const ref of ts.preProcessFile(text, true, true).importedFiles) {
    // A reference's range can include the quote, so locate the bare specifier text itself.
    const at = text.indexOf(ref.fileName, Math.max(0, ref.pos - 2));
    if (at < 0 || at > ref.end + 1) continue;
    refs.push({ specifier: ref.fileName, start: at, end: at + ref.fileName.length });
  }
  return refs;
}

function relativeSpecifier(fromFile: string, toFile: string, original: string): string {
  let specifier = path.posix.relative(path.posix.dirname(fromFile), toFile);
  if (!specifier.startsWith(".")) specifier = `./${specifier}`;
  const hadExtension = /\.[A-Za-z0-9]+$/.test(path.posix.basename(original));
  return hadExtension ? specifier : specifier.replace(SCRIPT_EXT, "");
}

function isCnHelper(specifier: string): boolean {
  return /(^|\/)lib\/utils(\.[jt]sx?)?$/.test(specifier);
}

interface Node {
  key: string;
  content: string;
  variants: string[];
  own: boolean;
  fileName?: string;
}

/**
 * Walk a component's internal imports through its library. `readFile` reads a
 * file of another row of the same library (undefined when it cannot be read).
 */
export function resolveLibraryClosure(params: {
  sourceId?: string;
  ownFiles: OwnFile[];
  index: SourceFileIndex;
  readFile: (ref: LibraryFileRef) => string | undefined;
}): LibraryClosure {
  const nodes = new Map<string, Node>();
  const byVariant = new Map<string, string>();
  const own: Node[] = [];
  for (const file of params.ownFiles) {
    const variants = fileVariants(file.meta, file.fileName, params.sourceId);
    let key = variants[0]!;
    while (nodes.has(key)) key = `${path.posix.dirname(key)}/_${path.posix.basename(key)}`;
    const node: Node = { key, content: file.content, variants, own: true, fileName: file.fileName };
    nodes.set(key, node);
    own.push(node);
    for (const variant of variants) if (!byVariant.has(variant)) byVariant.set(variant, key);
  }
  const ownNames = new Set(params.ownFiles.map((file) => file.fileName));

  let pulledFiles = 0;
  let pulledBytes = 0;
  const unresolved = new Set<string>();
  const synthesized: string[] = [];
  let rewroteOwnImport = false;
  const edits = new Map<string, Array<{ start: number; end: number; text: string }>>();

  const lookup = (candidates: string[]): { key?: string; ref?: LibraryFileRef } => {
    for (const base of candidates) {
      for (const probe of probes(base)) {
        const ownKey = byVariant.get(probe);
        if (ownKey) return { key: ownKey };
        if (params.index.ambiguous?.has(probe)) {
          throw new Error("ERR_INGEST_ALIAS_COLLISION: ambiguous library installation path");
        }
        const ref = params.index.get(probe);
        if (ref && (!ref.sourceId || ref.sourceId === params.sourceId)) return { ref };
      }
    }
    return {};
  };

  const externalPackages = new Set<string>();
  const registerCnShim = (node: Node): void => {
    node.content = CN_SHIM_SOURCE;
    synthesized.push(node.key);
    externalPackages.add("clsx");
    externalPackages.add("tailwind-merge");
  };
  const queue = [...own].filter((node) => SCRIPT_FILE.test(node.key));
  while (queue.length > 0) {
    const node = queue.shift()!;
    // This exact upstream registry stub already resolves to the standard helper in Studio.
    // Replace it in the offline closure, never permit arbitrary bare `cn` imports at runtime.
    if (params.sourceId === "assistant-ui" && node.key === CN_SHIM_PATH
      && /^export\s+\{\s*cn\s*\}\s+from\s+(['"])cn\1\s*;?$/.test(node.content.trim())) {
      registerCnShim(node);
    }
    for (const ref of scriptImports(node.content)) {
      if (!isInternal(ref.specifier)) {
        if (!node.own && !ref.specifier.startsWith("/") && !ref.specifier.includes(":")) {
          const parts = ref.specifier.split("/");
          externalPackages.add(ref.specifier.startsWith("@") ? parts.slice(0, 2).join("/") : parts[0]!);
        }
        continue;
      }
      const candidates = bases(node.variants, ref.specifier);
      const found = lookup(candidates);
      let target = found.key;
      if (!target && found.ref) {
        const known = found.ref.variants.map((variant) => byVariant.get(variant)).find(Boolean);
        if (known) {
          target = known;
        } else if (pulledFiles < MAX_PULLED_FILES && !nodes.has(found.ref.canonical)) {
          const content = params.readFile(found.ref);
          if (content !== undefined && pulledBytes + content.length <= MAX_PULLED_BYTES) {
            const pulled: Node = { key: found.ref.canonical, content, variants: found.ref.variants, own: false };
            nodes.set(pulled.key, pulled);
            for (const variant of pulled.variants) if (!byVariant.has(variant)) byVariant.set(variant, pulled.key);
            pulledFiles++;
            pulledBytes += content.length;
            target = pulled.key;
            if (SCRIPT_FILE.test(pulled.key)) queue.push(pulled);
          }
        }
      }
      if (!target && !found.ref && candidates.length > 0 && isCnHelper(ref.specifier)) {
        if (!nodes.has(CN_SHIM_PATH)) {
          const shim: Node = { key: CN_SHIM_PATH, content: CN_SHIM_SOURCE, variants: [CN_SHIM_PATH], own: false };
          registerCnShim(shim);
          nodes.set(CN_SHIM_PATH, shim);
          byVariant.set(CN_SHIM_PATH, CN_SHIM_PATH);
        }
        target = CN_SHIM_PATH;
      }
      if (!target) {
        unresolved.add(ref.specifier.startsWith(".") ? bases(node.variants, ref.specifier)[0] ?? ref.specifier : ref.specifier);
        continue;
      }
      const text = relativeSpecifier(node.key, target, ref.specifier);
      if (text !== ref.specifier) {
        const list = edits.get(node.key) ?? [];
        list.push({ start: ref.start, end: ref.end, text });
        edits.set(node.key, list);
      }
      // The old flat layout keeps own files side by side; an import it cannot serve needs the library layout.
      const targetNode = nodes.get(target)!;
      const flatOk =
        node.own &&
        targetNode.own &&
        /^\.\/[^/]+$/.test(ref.specifier) &&
        targetNode.fileName !== undefined &&
        ownNames.has(targetNode.fileName) &&
        probes(ref.specifier.slice(2)).includes(targetNode.fileName);
      if (!flatOk) rewroteOwnImport = true;
    }
  }

  const files = [...nodes.values()].map((node) => {
    let content = node.content;
    for (const edit of (edits.get(node.key) ?? []).sort((a, b) => b.start - a.start)) {
      content = `${content.slice(0, edit.start)}${edit.text}${content.slice(edit.end)}`;
    }
    return { relativePath: node.key, content, own: node.own, ...(node.fileName ? { fileName: node.fileName } : {}) };
  });
  return {
    needsLibraryLayout: pulledFiles > 0 || synthesized.length > 0 || rewroteOwnImport,
    files,
    unresolved: [...unresolved].sort(),
    pulledFiles,
    synthesized,
    externalPackages: [...externalPackages].sort(),
  };
}
