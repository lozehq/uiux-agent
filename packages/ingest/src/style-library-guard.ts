import { existsSync, readFileSync, realpathSync, statSync } from "node:fs";
import path from "node:path";

/**
 * Explicit fail-closed allowlist of commercial-safe licenses and audited
 * scoped MIT annotations observed in `style-library/catalog.sqlite`.
 */
const SAFE_EXACT_LICENSES = new Set([
  "internal",
  "mit",
  "apache-2.0",
  "apache 2.0",
  "bsd-2-clause",
  "bsd-3-clause",
  "isc",
  "unlicense",
  "cc0-1.0",
  "mit (core source)",
  "mit (free component source)",
  "mit (react package)",
  "mit (public source)",
  "mit (public react source)",
  "mit (component source)",
  "mit (community code)",
]);

/**
 * Defense-in-depth blocklist for restrictive license keywords.
 */
const RESTRICTIVE_LICENSE_PATTERNS = [
  /commons\s*clause/i,
  /free\s*tier/i,
  /non-?commercial/i,
  /open\s*registry/i,
  /snippet\s*license/i,
  /proprietary/i,
  /\bcommercial\b/i,
  /\bpro\b/i,
  /\bpaid\b/i,
  /\btrial\b/i,
  /\bpersonal\b/i,
  /\brestricted\b/i,
  /\blimited\b/i,
  /\ba?l?gpl/i,
  /\bbsl\b/i,
  /\bsspl\b/i,
  /cc-by-nc/i,
  /all\s*rights\s*reserved/i,
  /\+/,
  /\//,
];

const WINDOWS_DRIVE_PREFIX_RE = /^[a-zA-Z]:/;

/**
 * Commercial-safe license gate for offline style-library ingestion (fail-closed).
 *
 * When `allowedLicenses` is not provided, only explicitly audited permissive
 * licenses (Internal, MIT, Apache-2.0, BSD-2/3-Clause, ISC, Unlicense, CC0-1.0,
 * and audited scoped MIT source annotations) are allowed.
 */
export function isLicenseAllowed(
  license: string,
  allowedLicenses?: string[],
): boolean {
  const normalized = license.trim();
  if (!normalized) return false;

  if (allowedLicenses && allowedLicenses.length > 0) {
    const allowedSet = new Set(
      allowedLicenses.map((item) => item.trim().toLowerCase()).filter(Boolean),
    );
    return allowedSet.has(normalized.toLowerCase());
  }

  for (const pattern of RESTRICTIVE_LICENSE_PATTERNS) {
    if (pattern.test(normalized)) {
      return false;
    }
  }

  const normalizedSpace = normalized.toLowerCase().replace(/\s+/g, " ");
  return SAFE_EXACT_LICENSES.has(normalizedSpace);
}

/**
 * Validates a single directory name segment (`source_id` or `slug`).
 * Rejects path separators, traversal tokens, NUL bytes, and Windows drive colons.
 */
export function isSafeSegment(segment: string): boolean {
  if (!segment || segment === "." || segment === "..") return false;
  if (
    segment.includes("/") ||
    segment.includes("\\") ||
    segment.includes("\0") ||
    segment.includes(":")
  ) {
    return false;
  }
  return true;
}

function isRelativeEscape(rel: string): boolean {
  return (
    rel === ".." ||
    rel.startsWith(`..${path.sep}`) ||
    rel.startsWith("../") ||
    rel.startsWith("..\\") ||
    path.isAbsolute(rel)
  );
}

export function isPathStrictlyInside(
  rootRealPath: string,
  targetRealPath: string,
): boolean {
  const rel = path.relative(rootRealPath, targetRealPath);
  if (!rel || isRelativeEscape(rel)) {
    return false;
  }
  return true;
}

export type SafeAssetDirResult =
  | { ok: true; realDir: string }
  | { ok: false; reason: "traversal" | "not_found" | "not_directory"; detail: string };

/**
 * Resolves `<sourcesRealRoot>/<sourceId>/<slug>` with lexical, Windows-drive,
 * symlink (`realpathSync`), and directory-type containment checks.
 */
export function resolveSafeAssetDir(
  sourcesRealRoot: string,
  sourceId: string,
  slug: string,
): SafeAssetDirResult {
  if (!isSafeSegment(sourceId) || !isSafeSegment(slug)) {
    return {
      ok: false,
      reason: "traversal",
      detail: "invalid source_id or slug",
    };
  }

  const candidateDir = path.resolve(sourcesRealRoot, sourceId, slug);
  if (!isPathStrictlyInside(sourcesRealRoot, candidateDir)) {
    return {
      ok: false,
      reason: "traversal",
      detail: "asset directory escapes sources root",
    };
  }

  if (!existsSync(candidateDir)) {
    return {
      ok: false,
      reason: "not_found",
      detail: "asset directory does not exist",
    };
  }

  try {
    const realDir = realpathSync(candidateDir);
    if (!isPathStrictlyInside(sourcesRealRoot, realDir)) {
      return {
        ok: false,
        reason: "traversal",
        detail: "symlink escapes sources root",
      };
    }
    if (!statSync(realDir).isDirectory()) {
      return {
        ok: false,
        reason: "not_directory",
        detail: "asset path is not a directory",
      };
    }
    return { ok: true, realDir };
  } catch (error) {
    return {
      ok: false,
      reason: "not_found",
      detail: error instanceof Error ? error.message : String(error),
    };
  }
}

export type SafeTextFileResult =
  | { ok: true; posixRel: string; content: string }
  | {
      ok: false;
      reason: "traversal" | "not_found" | "not_file" | "read_error";
      detail: string;
    };

/**
 * Safely reads a UTF-8 text file contained inside `realAssetDir`.
 * Rejects absolute paths, Windows drive-relative paths (`D:foo`), `..` escapes,
 * symlinks pointing outside `realAssetDir`, directories, and unreadable files.
 */
export function readSafeTextFile(
  realAssetDir: string,
  relativeFile: string,
): SafeTextFileResult {
  if (!relativeFile || relativeFile.includes("\0")) {
    return { ok: false, reason: "traversal", detail: "empty or NUL path" };
  }
  if (
    path.isAbsolute(relativeFile) ||
    path.win32.isAbsolute(relativeFile) ||
    WINDOWS_DRIVE_PREFIX_RE.test(relativeFile)
  ) {
    return {
      ok: false,
      reason: "traversal",
      detail: "absolute or drive-prefixed path is forbidden",
    };
  }

  const lexicalTarget = path.resolve(realAssetDir, relativeFile);
  const lexicalRel = path.relative(realAssetDir, lexicalTarget);
  if (!lexicalRel || isRelativeEscape(lexicalRel)) {
    return {
      ok: false,
      reason: "traversal",
      detail: "file escapes asset directory",
    };
  }

  if (!existsSync(lexicalTarget)) {
    return { ok: false, reason: "not_found", detail: "file does not exist" };
  }

  try {
    const realTarget = realpathSync(lexicalTarget);
    const realRel = path.relative(realAssetDir, realTarget);
    if (!realRel || isRelativeEscape(realRel)) {
      return {
        ok: false,
        reason: "traversal",
        detail: "symlink escapes asset directory",
      };
    }
    const stats = statSync(realTarget);
    if (!stats.isFile()) {
      return {
        ok: false,
        reason: "not_file",
        detail: "target path is not a regular file",
      };
    }
    const content = readFileSync(realTarget, "utf8");
    return {
      ok: true,
      posixRel: lexicalRel.replaceAll("\\", "/"),
      content,
    };
  } catch (error) {
    return {
      ok: false,
      reason: "read_error",
      detail: error instanceof Error ? error.message : String(error),
    };
  }
}
