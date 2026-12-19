import path from "node:path";
import ts from "typescript";
import { parse } from "vue/compiler-sfc";
import type { PrivateBundleClosure } from "@uiux-agent/core";
import { VAULT_MODULE_PREFIX, packageRoot, resolveVaultImport } from "../host-bundle.js";
import type { HostPreparedComponent } from "../plane-b/host-runtime.js";
import { EXPORT_ROOT, exportCompileError, type ExportFile } from "./export-types.js";

/**
 * Lays the mounted mother components out under `uiux-export/`: each
 * component's reachable files go to `components/<id>/` (paths relative to the
 * component's own folder), shared modules to `shared/`, and every internal
 * import (relative or `@/`) is rewritten to the new layout. npm imports stay
 * exactly as written, so `framer-motion` keeps its name.
 */
export interface LaidOutComponent {
  componentId: string;
  /** Export path of the file the page imports. */
  entryPath: string;
  /** Export paths of this component's own CSS files (HTML components: imported by the page). */
  cssPaths: string[];
  /** Export paths of the component's library theme, scoped to its root (imported by the page). */
  themePaths: string[];
  files: string[];
}

export interface ExportLayout {
  files: ExportFile[];
  components: Map<string, LaidOutComponent>;
  /** Bare npm specifiers imported by the exported files, by package root. */
  packages: Set<string>;
}

const SCRIPT_EXT = /\.(tsx|ts|jsx|js|mjs|cjs)$/;

export function safeSegment(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9._-]+/g, "-").replace(/^[-.]+|[-.]+$/g, "") || "component";
}

function commonDir(paths: string[]): string {
  const dirs = paths.map((file) => path.posix.dirname(file).split("/").filter((part) => part && part !== "."));
  if (dirs.length === 0) return "";
  const first = dirs[0]!;
  let length = first.length;
  for (const dir of dirs.slice(1)) {
    let shared = 0;
    while (shared < length && dir[shared] === first[shared]) shared++;
    length = shared;
  }
  return first.slice(0, length).join("/");
}

function relativeTo(fromFile: string, toFile: string): string {
  const relative = path.posix.relative(path.posix.dirname(fromFile), toFile);
  return relative.startsWith(".") ? relative : `./${relative}`;
}

interface ImportRef {
  specifier: string;
  start: number;
  end: number;
}

function scriptImports(text: string, offset: number): ImportRef[] {
  const refs: ImportRef[] = [];
  for (const ref of ts.preProcessFile(text, true, true).importedFiles) {
    // A reference's range can include the quote or leading trivia, so locate the bare specifier text itself.
    const from = Math.max(0, ref.pos - 2);
    const at = text.indexOf(ref.fileName, from);
    if (at < 0 || at > ref.end + 1) continue;
    refs.push({ specifier: ref.fileName, start: offset + at, end: offset + at + ref.fileName.length });
  }
  return refs;
}

function importsOf(file: string, contents: string): ImportRef[] {
  if (file.endsWith(".css")) return [];
  if (!file.endsWith(".vue")) return scriptImports(contents, 0);
  const { descriptor, errors } = parse(contents, { filename: file });
  if (errors.length > 0) throw exportCompileError("A Vue component could not be parsed for export.");
  return [descriptor.script, descriptor.scriptSetup].flatMap((block) => (block ? scriptImports(block.content, block.loc.start.offset) : []));
}

/**
 * Rewrites one file's internal imports to export paths. `targets` maps the
 * vault paths this file may reach to their export paths.
 */
function rewriteImports(
  file: string,
  contents: string,
  target: string,
  targets: Map<string, string>,
  packages: Set<string>,
  componentId: string | undefined,
): string {
  const available = new Map<string, true>([...targets.keys()].map((key) => [`${VAULT_MODULE_PREFIX}${key}`, true] as [string, true]));
  const edits: Array<{ start: number; end: number; text: string }> = [];
  for (const ref of importsOf(file, contents)) {
    if (!ref.specifier.startsWith(".") && !ref.specifier.startsWith("@/")) {
      packages.add(packageRoot(ref.specifier));
      continue;
    }
    const key = resolveVaultImport(`${VAULT_MODULE_PREFIX}${file}`, ref.specifier, available);
    const resolved = key ? targets.get(key.slice(VAULT_MODULE_PREFIX.length)) : undefined;
    if (!resolved) throw exportCompileError("A component imports a file that is not part of the export.", componentId);
    let specifier = relativeTo(target, resolved);
    const hadExtension = /\.[A-Za-z0-9]+$/.test(path.posix.basename(ref.specifier));
    if (!hadExtension) {
      specifier = specifier.replace(SCRIPT_EXT, "");
      if (!/(^|\/)index$/.test(ref.specifier)) specifier = specifier.replace(/\/index$/, "");
    }
    if (specifier !== ref.specifier) edits.push({ start: ref.start, end: ref.end, text: specifier });
  }
  let rewritten = contents;
  for (const edit of edits.sort((a, b) => b.start - a.start)) rewritten = `${rewritten.slice(0, edit.start)}${edit.text}${rewritten.slice(edit.end)}`;
  return rewritten;
}

export function buildExportLayout(components: HostPreparedComponent[], closure: PrivateBundleClosure): ExportLayout {
  const sharedSources = new Map(closure.sharedModules.map((mod) => [mod.relativePath, mod.content] as [string, string]));
  const sharedTargets = new Map<string, string>();
  for (const component of components) {
    for (const file of component.files) {
      if (sharedSources.has(file) && !sharedTargets.has(file)) sharedTargets.set(file, `${EXPORT_ROOT}/shared/${file}`);
    }
  }

  // Vault paths are per component: two components of one style library both
  // carry that library's `lib/utils.ts` or `components/button/button.tsx`, so
  // each component's files are laid out and resolved inside its own folder.
  const laidOut = new Map<string, LaidOutComponent>();
  const usedNames = new Set<string>();
  const packages = new Set<string>();
  const files: ExportFile[] = [];
  for (const component of components) {
    const vault = closure.components.find((record) => record.id === component.componentId);
    if (!vault) throw exportCompileError("A mounted component is missing from the private closure.", component.componentId);
    const sources = new Map(vault.sourceFiles.map((file) => [file.relativePath, file.content] as [string, string]));
    // HTML components are inlined into the page; only their stylesheets travel.
    const own = component.files.filter((file) => !sharedSources.has(file) && !(component.kind === "html" && !file.endsWith(".css")));
    const base = commonDir(own.length > 0 ? own : [component.entryFile]);
    let folder = safeSegment(component.componentId);
    while (usedNames.has(folder)) folder = `${folder}-x`;
    usedNames.add(folder);
    const targets = new Map(sharedTargets);
    for (const file of own) {
      if (!sources.has(file)) throw exportCompileError("A component reaches a file of another component.", component.componentId);
      const relative = base ? path.posix.relative(base, file) : file;
      targets.set(file, `${EXPORT_ROOT}/components/${folder}/${relative}`);
    }
    for (const file of own) {
      const target = targets.get(file)!;
      const contents = rewriteImports(file, sources.get(file)!, target, targets, packages, component.componentId);
      files.push({ path: target, contents, kind: "component", componentId: component.componentId });
    }
    const themePaths = (component.themes ?? []).map((theme, index) => {
      const target = `${EXPORT_ROOT}/components/${folder}/library-theme${index > 0 ? `-${index + 1}` : ""}.css`;
      files.push({ path: target, contents: theme.css, kind: "component", componentId: component.componentId });
      return target;
    });
    laidOut.set(component.componentId, {
      componentId: component.componentId,
      entryPath: targets.get(component.entryFile) ?? "",
      cssPaths: own.filter((file) => file.endsWith(".css")).map((file) => targets.get(file)!),
      themePaths,
      files: [...own.map((file) => targets.get(file)!), ...themePaths],
    });
  }
  for (const [file, target] of sharedTargets) {
    const contents = rewriteImports(file, sharedSources.get(file)!, target, sharedTargets, packages, undefined);
    files.push({ path: target, contents, kind: "shared" });
  }
  return { files, components: laidOut, packages };
}

/** Import specifier from the page file to an exported file. */
export function pageImport(pagePath: string, filePath: string, keepExtension: boolean): string {
  const specifier = relativeTo(pagePath, filePath);
  return keepExtension ? specifier : specifier.replace(SCRIPT_EXT, "");
}
