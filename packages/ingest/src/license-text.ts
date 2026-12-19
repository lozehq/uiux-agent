import { existsSync, realpathSync, statSync } from "node:fs";
import path from "node:path";
import { isPathStrictlyInside, isSafeSegment, readSafeTextFile } from "./style-library-guard.js";

/** License file names looked up next to a source or component, in order. */
export const LICENSE_FILE_NAMES = ["LICENSE.upstream.txt", "LICENSE", "LICENSE.md", "LICENSE.txt"] as const;

/** Matches the vault schema limit for `provenance.licenseText`. */
export const MAX_LICENSE_TEXT_CHARS = 40_000;

/** Normalize line endings and trim; drop empty or oversized texts (never truncate a license). */
export function normalizeLicenseText(raw: string): string | undefined {
  const text = raw.replace(/^﻿/, "").replace(/\r\n?/g, "\n").trim();
  return text.length > 0 && text.length <= MAX_LICENSE_TEXT_CHARS ? text : undefined;
}

/** First readable license file directly inside `realDir`, read with the safe text reader. */
export function readLicenseTextInDir(realDir: string): string | undefined {
  for (const name of LICENSE_FILE_NAMES) {
    const result = readSafeTextFile(realDir, name);
    if (!result.ok) continue;
    const text = normalizeLicenseText(result.content);
    if (text) return text;
  }
  return undefined;
}

/**
 * License text of one style-library source (`<sources>/<sourceId>/LICENSE…`),
 * with the same segment, containment and symlink checks as asset directories.
 */
export function readSourceLicenseText(sourcesRealRoot: string, sourceId: string): string | undefined {
  if (!isSafeSegment(sourceId)) return undefined;
  const candidate = path.resolve(sourcesRealRoot, sourceId);
  if (!isPathStrictlyInside(sourcesRealRoot, candidate) || !existsSync(candidate)) return undefined;
  try {
    const realDir = realpathSync(candidate);
    if (!isPathStrictlyInside(sourcesRealRoot, realDir) || !statSync(realDir).isDirectory()) return undefined;
    return readLicenseTextInDir(realDir);
  } catch {
    return undefined;
  }
}
