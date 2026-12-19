import type { PrivateBundleClosure } from "@uiux-agent/core";
import { ComposerError } from "../errors.js";
import { collectPrivatePaths, findVaultMarkers } from "./leak-gate.js";

export interface BundleGateResult {
  passed: boolean;
  /** Safe descriptions: marker pattern names only, never copied text or paths. */
  findings: string[];
}

/**
 * GATE (G2-lite) for bundles that compile mother source: the shipped HTML may
 * contain minified component code, but never vault markers, vault metadata
 * keys or private file paths.
 */
export function checkBundleForVaultLeak(html: string, closure: PrivateBundleClosure): BundleGateResult {
  const findings = findVaultMarkers(html).map((marker) => `Compiled bundle contains the vault marker ${marker}.`);
  const paths = collectPrivatePaths(closure).filter((privatePath) => html.includes(privatePath));
  if (paths.length > 0) findings.push(`Compiled bundle names ${paths.length} private source path(s).`);
  return { passed: findings.length === 0, findings };
}

export function assertBundleClean(html: string, closure: PrivateBundleClosure, namespace: string): BundleGateResult {
  const result = checkBundleForVaultLeak(html, closure);
  if (!result.passed) {
    throw new ComposerError({
      code: "ERR_GATE_BUNDLE_LEAK",
      ownerModule: "GATE",
      faultDomain: "synthesis",
      httpStatus: 500,
      message: "The compiled preview still contained private vault metadata, so it was not delivered.",
      targetRef: { namespace },
      suggestedAction: "Re-ingest the affected component so its source carries no vault markers, or generate without it.",
      issues: result.findings,
    });
  }
  return result;
}
