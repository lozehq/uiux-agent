import { createHash } from "node:crypto";
import ts from "typescript";
import { parse } from "vue/compiler-sfc";
import type { PrivateBundleClosure } from "@uiux-agent/core";
import type { HostExportFile, HostExportManifest } from "@uiux-agent/schema";
import { HostExportManifestSchema } from "@uiux-agent/schema";
import {
  SpecializedExportSanitizationError,
  containsVaultMetadata,
  sanitizeCss,
  sanitizeTypeScript,
  watermarkIdFor,
} from "../export-sanitizer.js";
import { collectPrivatePaths, findVaultMarkers } from "../plane-b/leak-gate.js";
import { compileVueSfc } from "../plane-b/vue-sfc.js";
import { EXPORT_ROOT, EXPORT_WATERMARK_TOKEN, type HostExportPackage } from "./export-types.js";

/**
 * EXP: sanitize every file of a Level-2 host export the way Step 3 sanitizes
 * the single-file export (AST comment removal for scripts, CSS comment
 * removal, HTML comments dropped), rescan the whole package for vault
 * markers, vault metadata words, private source paths and private repo names,
 * then add the watermark and hash every file. Any finding fails closed.
 */
export interface SanitizedHostExport {
  watermarkId: string;
  /** Page file, for callers that only read the single-file fields. */
  code: string;
  /** Page stylesheet. */
  css: string;
  files: HostExportFile[];
  manifest: HostExportManifest;
  strippedVaultMetadata: true;
}

const MANIFEST_PATH = `${EXPORT_ROOT}/uiux-export.json`;
const stripHtmlComments = (text: string): string => text.replace(/<!--[\s\S]*?-->/g, "");

function scriptKindFor(path: string): ts.ScriptKind {
  if (path.endsWith(".tsx")) return ts.ScriptKind.TSX;
  if (path.endsWith(".jsx")) return ts.ScriptKind.JSX;
  if (/\.(m|c)?js$/.test(path)) return ts.ScriptKind.JS;
  return ts.ScriptKind.TS;
}

function sanitizeVue(contents: string, path: string): string {
  const { descriptor, errors } = parse(contents, { filename: path });
  if (errors.length > 0) throw new SpecializedExportSanitizationError("A Vue file in the export could not be parsed safely.");
  const blocks = [descriptor.template, descriptor.script, descriptor.scriptSetup, ...descriptor.styles]
    .filter((block): block is NonNullable<typeof block> => Boolean(block))
    .sort((a, b) => a.loc.start.offset - b.loc.start.offset);
  let result = "";
  let cursor = 0;
  for (const block of blocks) {
    result += stripHtmlComments(contents.slice(cursor, block.loc.start.offset));
    const body = contents.slice(block.loc.start.offset, block.loc.end.offset);
    if (block.type === "template") result += stripHtmlComments(body);
    else if (block.type === "style") result += `\n${sanitizeCss(body)}\n`;
    else result += `\n${sanitizeTypeScript(body, block.lang === "tsx" ? ts.ScriptKind.TSX : ts.ScriptKind.TS)}\n`;
    cursor = block.loc.end.offset;
  }
  result += stripHtmlComments(contents.slice(cursor));
  try {
    compileVueSfc(result, path);
  } catch {
    throw new SpecializedExportSanitizationError("A Vue file in the export no longer compiles after sanitization.");
  }
  return result.trim();
}

function sanitizeFile(path: string, contents: string): string {
  if (/\.(tsx|ts|jsx|js|mjs|cjs)$/.test(path)) return sanitizeTypeScript(contents, scriptKindFor(path));
  if (path.endsWith(".vue")) return sanitizeVue(contents, path);
  if (path.endsWith(".css")) return sanitizeCss(contents);
  if (path.endsWith(".html")) return stripHtmlComments(contents).trim();
  // Server-written text (notices).
  return contents.trim();
}

function header(path: string, watermarkId: string): string {
  const text = `UIUX Cloud Specialized Export | Ref: ${watermarkId}`;
  return /\.(html|vue|md)$/.test(path) ? `<!-- ${text} -->\n` : `/* ${text} */\n`;
}

const sha256 = (text: string): string => createHash("sha256").update(text, "utf8").digest("hex");

/** Vault paths and private repo names that must not appear in an export (kept inside the package object, never shipped). */
export function privateSourceNames(closure: PrivateBundleClosure): string[] {
  // A library name that is also a segment of a component id (`chanhdai/logos-swap`) is public
  // contract data, and it names the export folder, so only repo names beyond the ids count.
  const publicSegments = new Set(closure.components.flatMap((record) => record.id.toLowerCase().split("/")));
  const repos = closure.components
    .map((record) => record.provenance.sourceRepo?.trim() ?? "")
    .filter((name) => name.length >= 6 && !publicSegments.has(name.toLowerCase()));
  return [...new Set([...collectPrivatePaths(closure), ...repos])];
}

/** Findings as fixed text; never the matched content or a path. */
function rescan(path: string, contents: string, exportPaths: string[], banned: string[]): string[] {
  const findings: string[] = [];
  if (containsVaultMetadata(contents) || findVaultMarkers(contents).length > 0) findings.push("vault metadata");
  // An export path legitimately ends with the component's own file names; only other mentions count.
  let scrubbed = contents;
  for (const exportPath of exportPaths) scrubbed = scrubbed.replaceAll(exportPath, "").replaceAll(exportPath.slice(EXPORT_ROOT.length + 1), "");
  if (banned.some((name) => scrubbed.includes(name))) findings.push("private source name");
  return findings.length > 0 ? [`${path.startsWith(EXPORT_ROOT) ? "export file" : "file"}: ${findings.join(", ")}`] : [];
}

export function sanitizeHostExport(
  pkg: HostExportPackage,
  tenantId: string,
  artifactId: string,
): SanitizedHostExport {
  const watermarkId = watermarkIdFor(tenantId, artifactId);
  const banned = pkg.privateNames;
  const exportPaths = pkg.files.map((file) => file.path);
  try {
    const files: HostExportFile[] = [];
    let findings = 0;
    for (const file of pkg.files) {
      const clean = sanitizeFile(file.path, file.contents);
      if (rescan(file.path, clean, exportPaths, banned).length > 0) findings++;
      const marked = clean.replaceAll(EXPORT_WATERMARK_TOKEN, watermarkId);
      const contents = `${header(file.path, watermarkId)}${marked}\n`;
      files.push({ path: file.path, contents, sha256: sha256(contents) });
    }
    if (findings > 0) {
      throw new SpecializedExportSanitizationError("The host export still contains vault metadata or private source names after sanitization.");
    }
    const manifest = HostExportManifestSchema.parse({
      formatVersion: 1,
      watermarkId,
      framework: pkg.framework,
      ...(pkg.styleSystem ? { styleSystem: pkg.styleSystem } : {}),
      entry: pkg.entry,
      requiresTailwind: pkg.requiresTailwind,
      dependencies: pkg.dependencies,
      missingDependencies: pkg.missingDependencies,
      components: pkg.components,
      files: files.map(({ path, sha256: hash }) => ({ path, sha256: hash })),
    });
    const manifestText = `${JSON.stringify(manifest, null, 2)}\n`;
    if (rescan(MANIFEST_PATH, manifestText, exportPaths, banned).length > 0) {
      throw new SpecializedExportSanitizationError("The host export manifest names private source.");
    }
    files.push({ path: MANIFEST_PATH, contents: manifestText, sha256: sha256(manifestText) });
    const page = files.find((file) => file.path === pkg.entry);
    const css = files.find((file) => file.path === `${EXPORT_ROOT}/page.css`);
    if (!page || !css) throw new SpecializedExportSanitizationError("The host export has no page file.");
    return { watermarkId, code: page.contents, css: css.contents, files, manifest, strippedVaultMetadata: true };
  } catch (error) {
    if (error instanceof SpecializedExportSanitizationError) throw error;
    throw new SpecializedExportSanitizationError("The host export could not be verified as free of vault metadata.");
  }
}
