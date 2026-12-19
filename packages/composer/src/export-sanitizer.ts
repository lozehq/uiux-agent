import { createHash } from "node:crypto";
import type { SynthesizedUiOutput } from "@uiux-agent/schema";
import ts from "typescript";

export interface SpecializedExportArtifact {
  watermarkId: string;
  code: string;
  css: string;
  strippedVaultMetadata: true;
}

export class SpecializedExportSanitizationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SpecializedExportSanitizationError";
  }
}

const VAULT_METADATA_PATTERN =
  /@(?:vault|internal|provenance|sourceRepo|extensionGuide)\b|VAULT_PROPRIETARY_[A-Z0-9_]+|\b(?:sourceRepo|extensionGuide)\b/i;

interface CommentRange {
  pos: number;
  end: number;
}

export function containsVaultMetadata(text: string): boolean {
  return VAULT_METADATA_PATTERN.test(text);
}

function markedCommentRanges(source: ts.SourceFile): CommentRange[] {
  const ranges = new Map<string, CommentRange>();
  const add = (range: CommentRange): void => {
    if (range.end <= range.pos) return;
    const text = source.text.slice(range.pos, range.end);
    if (containsVaultMetadata(text)) {
      ranges.set(`${range.pos}:${range.end}`, { pos: range.pos, end: range.end });
    }
  };

  const visit = (node: ts.Node): void => {
    // JSX comments are held by an empty JsxExpression and are not exposed by
    // the usual leading/trailing comment-range helpers.
    if (ts.isJsxExpression(node) && node.expression === undefined) {
      const start = node.getStart(source);
      add({ pos: start + 1, end: Math.max(start + 1, node.end - 1) });
    }
    for (const range of ts.getLeadingCommentRanges(source.text, node.pos) ?? []) {
      add(range);
    }
    for (const range of ts.getTrailingCommentRanges(source.text, node.end) ?? []) {
      add(range);
    }
    ts.forEachChild(node, visit);
  };
  visit(source);

  const merged: CommentRange[] = [];
  const ordered = [...ranges.values()].sort(
    (a, b) => a.pos - b.pos || b.end - a.end,
  );
  for (const range of ordered) {
    const previous = merged.at(-1);
    if (previous && range.pos < previous.end) {
      previous.end = Math.max(previous.end, range.end);
      previous.pos = Math.min(previous.pos, range.pos);
    } else {
      merged.push({ ...range });
    }
  }
  return merged.sort((a, b) => b.pos - a.pos);
}

export function sanitizeTypeScript(code: string, scriptKind: ts.ScriptKind = ts.ScriptKind.TSX): string {
  const source = ts.createSourceFile(
    scriptKind === ts.ScriptKind.TSX ? "specialized-export.tsx" : "specialized-export.ts",
    code,
    ts.ScriptTarget.Latest,
    true,
    scriptKind,
  );
  const parseDiagnostics = (
    source as ts.SourceFile & { parseDiagnostics?: readonly ts.Diagnostic[] }
  ).parseDiagnostics;
  if (parseDiagnostics && parseDiagnostics.length > 0) {
    throw new SpecializedExportSanitizationError(
      "Specialized export could not be parsed safely.",
    );
  }

  let sanitized = code;
  for (const range of markedCommentRanges(source)) {
    // Preserve every line terminator (and the original offsets) so ASI and
    // token boundaries cannot change when a marked comment is removed.
    const replacement = sanitized
      .slice(range.pos, range.end)
      .replace(/[^\r\n]/g, " ");
    sanitized =
      sanitized.slice(0, range.pos) + replacement + sanitized.slice(range.end);
  }
  return sanitized.trim();
}

export function sanitizeCss(css: string): string {
  let sanitized = "";
  let quote: string | undefined;
  let escaped = false;
  let index = 0;

  while (index < css.length) {
    const char = css[index];
    if (quote) {
      sanitized += char;
      if (escaped) {
        escaped = false;
      } else if (char === "\\") {
        escaped = true;
      } else if (char === quote) {
        quote = undefined;
      }
      index += 1;
      continue;
    }

    if (char === '"' || char === "'") {
      quote = char;
      sanitized += char;
      index += 1;
      continue;
    }

    if (char === "/" && css[index + 1] === "*") {
      const end = css.indexOf("*/", index + 2);
      if (end < 0) {
        if (containsVaultMetadata(css.slice(index))) {
          throw new SpecializedExportSanitizationError(
            "Specialized export contains an unterminated private CSS comment.",
          );
        }
        sanitized += css.slice(index);
        break;
      }
      const comment = css.slice(index, end + 2);
      if (!containsVaultMetadata(comment)) {
        sanitized += comment;
      }
      index = end + 2;
      continue;
    }

    sanitized += char;
    index += 1;
  }
  return sanitized.trim();
}

function assertNoResidualMetadata(code: string, css: string): void {
  if (containsVaultMetadata(code) || containsVaultMetadata(css)) {
    throw new SpecializedExportSanitizationError(
      "Specialized export still contains vault metadata after sanitization.",
    );
  }
}

/** Plain, removable trace mark: tenant and artifact, hashed. */
export function watermarkIdFor(tenantId: string, artifactId: string): string {
  return "uiux-wm-" + createHash("sha256").update(`${tenantId}:${artifactId}`).digest("hex").slice(0, 16);
}

/** Sanitize and verify the complete Level-2 export before adding its watermark. */
export function stripForSpecializedExport(
  output: SynthesizedUiOutput,
  tenantId: string,
  artifactId: string,
): SpecializedExportArtifact {
  try {
    const rawCode = output.specializedPageTsx?.trim() ? output.specializedPageTsx : output.appModuleTs;
    const code = sanitizeTypeScript(rawCode);
    const css = sanitizeCss(output.css);
    assertNoResidualMetadata(code, css);

    const watermarkId = watermarkIdFor(tenantId, artifactId);
    const header = `/* UIUX Cloud Specialized Export | Ref: ${watermarkId} */\n`;
    return {
      watermarkId,
      code: `${header}${code}\n`,
      css,
      strippedVaultMetadata: true,
    };
  } catch (error) {
    if (error instanceof SpecializedExportSanitizationError) {
      throw error;
    }
    throw new SpecializedExportSanitizationError(
      "Specialized export could not be verified as free of vault metadata.",
    );
  }
}
