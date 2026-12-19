import type { PrivateBundleClosure } from "@uiux-agent/core";

/**
 * Output-side anti-leak gate for Plane B synthesis.
 *
 * The LLM synthesizer reads the full private closure, and the same model also
 * receives user-controlled text (prompt, customizations, node instructions).
 * Structural integrity checks cannot tell whether the model copied mother
 * component source into its output, so every string the model writes is
 * compared against the closure before anything leaves Plane B.
 *
 * Detection is whitespace-insensitive verbatim matching: closure sources are
 * fingerprinted in fixed windows, and output text is scanned at every offset.
 * Short shared fragments (a common CSS declaration, a class name) are allowed;
 * long contiguous copies, a large total amount of copied text, vault markers
 * and private file paths are not.
 */

export interface LeakGateOptions {
  /** Window size in normalized characters used for fingerprinting. */
  windowChars?: number;
  /** Longest contiguous copied run allowed in any one output field. */
  maxRunChars?: number;
  /** Total copied characters allowed across all output fields. */
  maxTotalChars?: number;
}

export interface LeakGateFinding {
  kind: "verbatim-source" | "vault-marker" | "private-path";
  /** JSON path of the offending output field, e.g. "appModuleTs" or "usedCapabilities[0].adaptations[1]". */
  field: string;
  /** Closure file the copied text came from, when known. */
  sourcePath?: string;
  /** Length of the longest copied run in this field, in normalized characters. */
  copiedChars?: number;
  detail: string;
}

export interface LeakGateResult {
  passed: boolean;
  findings: LeakGateFinding[];
  totalCopiedChars: number;
}

const DEFAULT_WINDOW = 64;
const DEFAULT_MAX_RUN = 480;
const DEFAULT_MAX_TOTAL = 1600;

const VAULT_MARKERS = [
  /@vault\b/i,
  /@provenance\b/i,
  /\bVAULT_PROPRIETARY_[A-Z0-9_]*/,
  /\bextensionGuide\b/,
  /\bsourceRepo\b/,
];

interface SourceText {
  path: string;
  text: string;
}

function normalize(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

function collectClosureSources(closure: PrivateBundleClosure): SourceText[] {
  const sources: SourceText[] = [];
  for (const component of closure.components) {
    for (const file of component.sourceFiles) {
      sources.push({ path: file.relativePath, text: normalize(file.content) });
    }
  }
  for (const mod of closure.sharedModules) {
    sources.push({ path: mod.relativePath, text: normalize(mod.content) });
  }
  return sources;
}

/** Vault marker patterns found in a text, by regex source. */
export function findVaultMarkers(text: string): string[] {
  return VAULT_MARKERS.filter((marker) => marker.test(text)).map((marker) => marker.source);
}

export function collectPrivatePaths(closure: PrivateBundleClosure): string[] {
  const paths = new Set<string>();
  for (const component of closure.components) {
    for (const file of component.sourceFiles) paths.add(file.relativePath);
    paths.add(component.entryFile);
  }
  for (const mod of closure.sharedModules) paths.add(mod.relativePath);
  // Only paths specific enough to be a real signal: a directory plus a file name.
  return [...paths].filter((p) => p.includes("/") && p.length >= 8);
}

/** Every string leaf of the output, with a readable JSON path. */
export function collectStringFields(
  value: unknown,
  path = "",
  out: Array<{ field: string; text: string }> = [],
): Array<{ field: string; text: string }> {
  if (typeof value === "string") {
    out.push({ field: path || "(root)", text: value });
  } else if (Array.isArray(value)) {
    value.forEach((item, index) => collectStringFields(item, `${path}[${index}]`, out));
  } else if (value && typeof value === "object") {
    for (const [key, child] of Object.entries(value)) {
      collectStringFields(child, path ? `${path}.${key}` : key, out);
    }
  }
  return out;
}

export function checkOutputForVaultLeak(
  output: unknown,
  closure: PrivateBundleClosure,
  options: LeakGateOptions = {},
): LeakGateResult {
  const windowChars = options.windowChars ?? DEFAULT_WINDOW;
  const maxRunChars = options.maxRunChars ?? DEFAULT_MAX_RUN;
  const maxTotalChars = options.maxTotalChars ?? DEFAULT_MAX_TOTAL;

  const findings: LeakGateFinding[] = [];
  const fields = collectStringFields(output);
  const privatePaths = collectPrivatePaths(closure);

  // Fingerprint closure sources in half-overlapping windows. Any verbatim copy
  // of at least 1.5 windows is guaranteed to contain one aligned window.
  const step = Math.max(1, Math.floor(windowChars / 2));
  const fingerprints = new Map<string, string>();
  for (const source of collectClosureSources(closure)) {
    for (let i = 0; i + windowChars <= source.text.length; i += step) {
      const window = source.text.slice(i, i + windowChars);
      if (!fingerprints.has(window)) fingerprints.set(window, source.path);
    }
  }

  let totalCopiedChars = 0;

  for (const { field, text } of fields) {
    for (const marker of VAULT_MARKERS) {
      if (marker.test(text)) {
        findings.push({ kind: "vault-marker", field, detail: `Output contains the vault marker ${marker.source}.` });
      }
    }
    for (const privatePath of privatePaths) {
      if (text.includes(privatePath)) {
        findings.push({ kind: "private-path", field, sourcePath: privatePath, detail: "Output names a private vault file path." });
      }
    }

    if (fingerprints.size === 0) continue;
    const normalized = normalize(text);
    if (normalized.length < windowChars) continue;

    // Mark every output character covered by a matching closure window.
    const covered = new Uint8Array(normalized.length);
    let firstSource: string | undefined;
    for (let i = 0; i + windowChars <= normalized.length; i++) {
      const sourcePath = fingerprints.get(normalized.slice(i, i + windowChars));
      if (sourcePath === undefined) continue;
      firstSource ??= sourcePath;
      covered.fill(1, i, i + windowChars);
    }

    let longestRun = 0;
    let run = 0;
    let fieldCopied = 0;
    for (const bit of covered) {
      if (bit) {
        run++;
        fieldCopied++;
        if (run > longestRun) longestRun = run;
      } else {
        run = 0;
      }
    }
    totalCopiedChars += fieldCopied;

    if (longestRun > maxRunChars) {
      findings.push({
        kind: "verbatim-source",
        field,
        ...(firstSource ? { sourcePath: firstSource } : {}),
        copiedChars: longestRun,
        detail: `Output copies ${longestRun} contiguous characters of private source (limit ${maxRunChars}).`,
      });
    }
  }

  if (totalCopiedChars > maxTotalChars && !findings.some((f) => f.kind === "verbatim-source")) {
    findings.push({
      kind: "verbatim-source",
      field: "(all fields)",
      copiedChars: totalCopiedChars,
      detail: `Output copies ${totalCopiedChars} characters of private source in total (limit ${maxTotalChars}).`,
    });
  }

  return { passed: findings.length === 0, findings, totalCopiedChars };
}

/** Findings safe to show the model or a tenant: no copied text, no file paths. */
export function describeLeakFindings(findings: LeakGateFinding[]): string[] {
  return findings.map((finding) => {
    switch (finding.kind) {
      case "vault-marker":
        return `${finding.field}: contains a private vault marker; remove it.`;
      case "private-path":
        return `${finding.field}: names a private source file path; remove it.`;
      default:
        return `${finding.field}: copies ${finding.copiedChars ?? 0} characters verbatim from private source; rewrite it in your own words and markup.`;
    }
  });
}
