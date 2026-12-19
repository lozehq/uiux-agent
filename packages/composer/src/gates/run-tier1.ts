import type { PrivateBundleClosure } from "@uiux-agent/core";
import type { DesignTokenSystem, SynthesizedUiOutput } from "@uiux-agent/schema";
import {
  compileHostedPreviewBundle,
  type CompileHostedPreviewOptions,
  type CompiledHostedBundle,
} from "../bundler.js";
import { ComposerError } from "../errors.js";
import { HOST_RUNTIME_MODULE } from "../host-bundle.js";
import { collectPrivatePaths } from "../plane-b/leak-gate.js";
import { scanGeneratedCss } from "./g2-css-token.js";
import { scanGeneratedScript, type G2Code, type G2Finding, type GateIssue } from "./g2-script-rules.js";

/**
 * Tier-1 quality gates for every generated output, in order:
 *
 * - G2: static scan of the code we generated (appModuleTs, specializedPageTsx,
 *   css and, in host-stack mode, the generated mount runtime). Vendor runtimes
 *   and vault mother source are not scanned here; they are admitted at ingest.
 * - G1: the existing virtual-filesystem, allowlisted esbuild compile.
 *
 * Failures throw ComposerError owned by GATE (HTTP 422). Issues carry only a
 * gate id, rule id, field and fixed guidance, never source, paths or vault text.
 */

export type GateCode = G2Code | "ERR_GATE_G1_DISALLOWED_IMPORT" | "ERR_GATE_G1_COMPILE_FAIL";

export interface Tier1GateOptions extends CompileHostedPreviewOptions {
  namespace?: string;
  nodeId?: string;
  /** Private closure of this generation, so exact vault paths are caught too. */
  closure?: PrivateBundleClosure | null;
}

export interface G2ScanResult {
  passed: boolean;
  findings: G2Finding[];
}

const G2_PRIORITY: G2Code[] = ["ERR_GATE_G2_UNSAFE_SCRIPT", "ERR_GATE_G2_VAULT_LEAK", "ERR_GATE_G2_TOKEN_VIOLATION"];

const G2_MESSAGES: Record<G2Code, { message: string; suggestedAction: string }> = {
  ERR_GATE_G2_UNSAFE_SCRIPT: {
    message: "The generated UI was blocked by the static security gate because it contains unsafe script, network, storage or CSS behavior.",
    suggestedAction: "Regenerate; if it repeats, simplify the request or remove asks for live data, storage or external scripts.",
  },
  ERR_GATE_G2_VAULT_LEAK: {
    message: "The generated UI was blocked because it contains private vault markers or file paths.",
    suggestedAction: "Regenerate without asking for original component source or internal notes.",
  },
  ERR_GATE_G2_TOKEN_VIOLATION: {
    message: "The generated UI was blocked because its CSS references design tokens that are not defined.",
    suggestedAction: "Regenerate, or add the missing tokens to the namespace design token system.",
  },
};

/** Run only the G2 scan. Used by the gate and by tools that want the findings. */
export function scanTier1G2(
  output: SynthesizedUiOutput,
  tokens: DesignTokenSystem | null,
  options: Tier1GateOptions = {},
): G2ScanResult {
  const privatePaths = options.closure ? collectPrivatePaths(options.closure) : [];
  const scripts = [output.appModuleTs, ...(output.specializedPageTsx ? [output.specializedPageTsx] : [])];
  const findings: G2Finding[] = [
    ...scanGeneratedScript("appModuleTs", output.appModuleTs, "ts", { privatePaths }),
    ...(output.specializedPageTsx?.trim()
      ? scanGeneratedScript("specializedPageTsx", output.specializedPageTsx, "tsx", { privatePaths })
      : []),
    ...scanGeneratedCss({
      field: "css",
      css: output.css,
      tokens,
      ...(options.host?.css ? { extraCss: [options.host.css] } : {}),
      scripts,
      privatePaths,
    }),
  ];
  const runtime = options.host?.modules.get(HOST_RUNTIME_MODULE);
  if (runtime) {
    // The runtime imports vault modules by key, so exact vault paths are expected there.
    findings.push(...scanGeneratedScript("hostRuntime", runtime.contents, "js"));
  }
  return { passed: findings.length === 0, findings };
}

export function g2CodeFor(findings: G2Finding[]): G2Code {
  return G2_PRIORITY.find((code) => findings.some((finding) => finding.code === code)) ?? "ERR_GATE_G2_UNSAFE_SCRIPT";
}

export function toGateIssues(findings: G2Finding[]): GateIssue[] {
  return findings.map(({ gateId, ruleId, field, message, suggestion }) => ({ gateId, ruleId, field, message, suggestion }));
}

export function g2Error(findings: G2Finding[], options: Pick<Tier1GateOptions, "namespace" | "nodeId"> = {}): ComposerError {
  const code = g2CodeFor(findings);
  const first = findings.find((finding) => finding.code === code);
  return new ComposerError({
    code,
    ownerModule: "GATE",
    faultDomain: "quality_gate",
    httpStatus: 422,
    message: G2_MESSAGES[code].message,
    retryable: true,
    targetRef: {
      ...(options.namespace ? { namespace: options.namespace } : {}),
      ...(options.nodeId ? { nodeId: options.nodeId } : {}),
      gateId: "G2",
      ...(first ? { ruleId: first.ruleId, field: first.field } : {}),
    },
    suggestedAction: G2_MESSAGES[code].suggestedAction,
    issues: toGateIssues(findings),
  });
}

const BLOCKED_IMPORT = /UIUX (?:virtual|host) sandbox (?:blocked|has no registered)/;

export function isDisallowedImportError(error: unknown): boolean {
  const texts: string[] = [];
  if (error instanceof Error) texts.push(error.message);
  const errors = (error as { errors?: Array<{ text?: string }> } | null)?.errors;
  if (Array.isArray(errors)) for (const entry of errors) if (entry?.text) texts.push(entry.text);
  return texts.some((text) => BLOCKED_IMPORT.test(text));
}

/** Map a compile failure to a G1 gate error; the raw compiler error stays in `cause` only. */
export function g1Error(error: unknown, options: Pick<Tier1GateOptions, "namespace" | "nodeId"> = {}): ComposerError {
  const disallowed = isDisallowedImportError(error);
  const ruleId = disallowed ? "disallowed-import" : "compile-fail";
  return new ComposerError(
    {
      code: disallowed ? "ERR_GATE_G1_DISALLOWED_IMPORT" : "ERR_GATE_G1_COMPILE_FAIL",
      ownerModule: "GATE",
      faultDomain: "quality_gate",
      httpStatus: 422,
      message: disallowed
        ? "The generated UI imported a module outside the preview sandbox allowlist, so it was not compiled."
        : "The generated UI did not compile, so it was not delivered.",
      retryable: true,
      targetRef: {
        ...(options.namespace ? { namespace: options.namespace } : {}),
        ...(options.nodeId ? { nodeId: options.nodeId } : {}),
        gateId: "G1",
        ruleId,
      },
      suggestedAction: disallowed
        ? "Regenerate; generated modules must be self-contained and import nothing outside the allowlist."
        : "Regenerate the UI; if it repeats, simplify the request.",
      issues: [{
        gateId: "G1",
        ruleId,
        field: "bundle",
        message: disallowed ? "An import is not on the sandbox allowlist." : "TypeScript or CSS compilation failed.",
        suggestion: disallowed ? "Remove the import and inline the code." : "Fix the syntax error and resubmit.",
      }],
    },
    { cause: error },
  );
}

/** Raw compiler text for the synthesis model only (its own code); never for tenants. */
export function compilerFeedback(error: ComposerError): string {
  const cause = (error as Error & { cause?: unknown }).cause;
  return cause instanceof Error ? cause.message : error.message;
}

export function isG2Error(error: unknown): error is ComposerError {
  return error instanceof ComposerError && error.code.startsWith("ERR_GATE_G2_");
}

export function isG1Error(error: unknown): error is ComposerError {
  return error instanceof ComposerError && error.code.startsWith("ERR_GATE_G1_");
}

/** G2 scan, then G1 compile. Returns the compiled bundle or throws a GATE ComposerError. */
export async function runTier1Gates(
  output: SynthesizedUiOutput,
  tokens: DesignTokenSystem | null,
  options: Tier1GateOptions = {},
): Promise<CompiledHostedBundle> {
  const scan = scanTier1G2(output, tokens, options);
  if (!scan.passed) throw g2Error(scan.findings, options);
  const { namespace: _namespace, nodeId: _nodeId, closure: _closure, ...compileOptions } = options;
  try {
    return await compileHostedPreviewBundle(output, tokens, compileOptions);
  } catch (error) {
    throw g1Error(error, options);
  }
}
