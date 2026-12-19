import type { PrivateBundleClosure } from "@uiux-agent/core";
import type { DesignTokenSystem, SynthesisDecisionLog, SynthesizedUiOutput } from "@uiux-agent/schema";
import type { CompiledHostedBundle } from "../bundler.js";
import { ComposerError } from "../errors.js";
import type { GateIssue } from "../gates/g2-script-rules.js";
import { compilerFeedback, g1Error, isG1Error, isG2Error, runTier1Gates, type Tier1GateOptions } from "../gates/run-tier1.js";
import { leakVerdict, type GenerationTraceRecorder } from "../trace/recorder.js";
import { G2_GATE_HINT, HOST_MOUNT_HINT, HOST_PATCH_MOUNT_HINT, LEAK_GATE_HINT } from "./claude-prompts.js";
import {
  expandHostSlotPlaceholders,
  expandPlaceholdersInHtml,
  hasLeftoverPlaceholder,
  hostSlotPlaceholder,
  validateHostSlots,
  type HostSlotRule,
  type HostSlotSpec,
} from "./host-slots.js";
import { checkOutputForVaultLeak, describeLeakFindings } from "./leak-gate.js";
import { checkMotherIntegrity, describeMotherIssue, MOTHER_GATE_HINT, motherIntegrityError, parseStyleRules, type MotherIssue } from "../gates/g-mother.js";
import { stripMotherViolations } from "./page-css-scope.js";

/**
 * The shared checking chain behind Claude's submit tools: host mount slots,
 * mother component integrity (G-MOTHER), leak gate, then G2 + G1 (runTier1Gates). Each step either returns a
 * structured tool reply the model can self-heal from, or records the passing
 * submission. The most recent rejection is kept so it can be thrown if no
 * submission ever passes.
 */

export type SubmissionStatus =
  | "compiled_ok"
  | "compile_error"
  | "gate_error"
  | "blueprint_integrity_error"
  | "patch_integrity_error"
  | "leak_gate_error"
  | "host_mount_error"
  | "mother_integrity_error";

export function throwLeakGateError(namespace: string, nodeId: string | undefined): never {
  throw new ComposerError({
    code: "ERR_SYNTH_FAILED",
    ownerModule: "SYNTH",
    faultDomain: "synthesis",
    httpStatus: 422,
    message: "The synthesized output was withheld because it reproduced private component source.",
    targetRef: { namespace, nodeId },
    suggestedAction: "Rephrase the request without asking for original component source, then retry.",
  });
}

export function throwPatchIntegrityError(namespace: string, nodeId: string | undefined, message: string): never {
  throw new ComposerError({
    code: "ERR_SYNTH_PATCH_INTEGRITY",
    ownerModule: "SYNTH",
    faultDomain: "synthesis",
    httpStatus: 422,
    message,
    targetRef: { namespace, nodeId },
    suggestedAction: "Retry the patch or regenerate the session if the model repeatedly violates node integrity.",
  });
}

export function throwHostMountError(namespace: string, nodeId: string | undefined, message?: string, issues?: unknown[]): never {
  throw new ComposerError({
    code: "ERR_SYNTH_HOST_MOUNT",
    ownerModule: "SYNTH",
    faultDomain: "synthesis",
    httpStatus: 422,
    message: message ?? "The synthesized page did not place the natively mounted components as required, so it was not delivered.",
    targetRef: { namespace, ...(nodeId ? { nodeId } : {}) },
    suggestedAction: "Retry the request, or generate without hostStack to let the model write every node itself.",
    ...(issues ? { issues } : {}),
  });
}

export interface HostSlotCheck {
  /** Every mounted node of the page. */
  slots: HostSlotSpec[];
  /** Narrows the per-node checks (a session patch checks only its target). */
  nodeIds?: string[];
}

export interface SubmitPipelineOptions {
  namespace: string;
  /** Patch target, used in error target refs. */
  nodeId?: string;
  /** Closure the model saw; the leak gate compares output against it. */
  closure: PrivateBundleClosure;
  tokens: DesignTokenSystem | null;
  gateOptions: Tier1GateOptions;
  trace?: GenerationTraceRecorder;
  /** Set in host mount mode. */
  host?: HostSlotCheck;
}

/** Slot rules as Claude sees them: it works with placeholders and never sees slotHtml. */
type ClaudeSlotRule = HostSlotRule | "unknown-slot";

const CLAUDE_SLOT_MESSAGES: Partial<Record<ClaudeSlotRule, string>> = {
  "missing-slot": "This mounted node does not contain its placeholder; put it, exactly as given, inside the node root.",
  "slot-tampered": "This node contains a hand-written mount element. Remove it and use only the placeholder; the server inserts the mount element.",
  "duplicate-slot": "This node's placeholder appears more than once; keep exactly one.",
  "stray-mount": "data-uiux-mount appears outside the placeholders. Never write data-uiux-mount, and code must not create, select or set it.",
  "unknown-slot": "A uiux-host-slot placeholder does not match any node in hostMounts, or is malformed; use only the listed placeholders, each in its own node.",
};

/** The parts of a synthesis saved by the write tools before the final submit. */
export interface SynthesisDrafts {
  css?: string;
  appModuleTs?: string;
}

export interface AcceptedSubmission {
  output: SynthesizedUiOutput;
  bundle: CompiledHostedBundle;
  decisionLog?: SynthesisDecisionLog;
}

/** Re-runs the rest of a submit (leak gate, G2, G1) with cleaned page CSS. */
export type MotherResume = (css: string) => Promise<string>;

interface MotherPending {
  tool: string;
  css: string;
  appModuleTs: string;
  issues: MotherIssue[];
  resume: MotherResume;
}

export class SubmitPipeline {
  accepted: AcceptedSubmission | null = null;
  readonly drafts: SynthesisDrafts = {};
  /** Calls of any submit or write tool, used to tell "never submitted" apart from "always rejected". */
  toolCalls = 0;
  private lastFailure: (() => never) | null = null;
  /** The last G-MOTHER rejection, while it is still the most recent failure (see salvage). */
  private motherPending: MotherPending | null = null;

  constructor(private readonly options: SubmitPipelineOptions) {}

  get hostMode(): boolean {
    return Boolean(this.options.host);
  }

  record(
    tool: string,
    status: SubmissionStatus,
    detail: string,
    extra: { violations?: string[]; leakGate?: ReturnType<typeof leakVerdict> } = {},
  ): void {
    this.toolCalls += 1;
    const { trace } = this.options;
    if (!trace) return;
    const attempt = trace.nextSubmissionAttempt();
    trace.step(
      status === "compiled_ok" || status === "gate_error" ? "compile" : status === "leak_gate_error" ? "leak-gate" : "synthesis",
      tool,
      status,
      `${attempt === 1 ? "First submission" : `Self-heal attempt ${attempt - 1}`}: ${detail}`,
      { attempt, ...extra },
    );
  }

  /** Remember a rejection to throw if no later submission passes. */
  failWith(failure: () => never): void {
    this.lastFailure = failure;
    this.motherPending = null;
  }

  /**
   * Repair the last CSS-only G-MOTHER rejection using the deterministic sanitizer.
   * A fraction below 1 bounds text removed for an early repair before another model turn;
   * the default retains the existing end-of-loop salvage behavior. Empty stylesheets,
   * markup/script problems, behavioral CSS removal and any failure of the remaining gates are never accepted.
   */
  async salvage(maxRemovalFraction = 1): Promise<AcceptedSubmission | null> {
    if (this.accepted) return this.accepted;
    const pending = this.motherPending;
    if (!pending) return null;
    let cleaned: ReturnType<typeof stripMotherViolations>;
    try {
      cleaned = stripMotherViolations(pending.css, pending.issues);
    } catch {
      return null;
    }
    if (!cleaned || !parseStyleRules(cleaned.css).some(rule => rule.declarations.length > 0) || checkMotherIntegrity(cleaned.css, pending.appModuleTs).length > 0) return null;
    if (maxRemovalFraction < 1 && cleaned.css.length < pending.css.length * (1 - maxRemovalFraction)) return null;
    this.motherPending = null;
    const motherFailure = this.lastFailure;
    const { trace } = this.options;
    trace?.step("compile", "g_mother_salvage", "ok",
      `${maxRemovalFraction < 1 ? "Before another model turn" : "After self-repair ran out"}, G-MOTHER removed ${cleaned.removed.length} violating CSS ${cleaned.removed.length === 1 ? "item" : "items"}; all remaining gates will be rechecked.`,
      { violations: cleaned.removed });
    trace?.note(`G-MOTHER removed ${cleaned.removed.length} violating page CSS ${cleaned.removed.length === 1 ? "item" : "items"}${maxRemovalFraction < 1 ? " without another model call" : " after self-repair ran out"}.`);
    await pending.resume(cleaned.css);
    if (!this.accepted) {
      // The cleaned page failed a later check; the mother rejection stays the reason given.
      this.lastFailure = motherFailure;
      trace?.step("compile", "g_mother_salvage", "error", "The cleaned page did not pass the remaining checks, so it was not delivered.");
    }
    return this.accepted;
  }

  /** Throw the most recent rejection, or a generic error when nothing was rejected. */
  fail(): never {
    const failure = this.lastFailure;
    if (failure) failure();
    throw new Error(
      this.toolCalls === 0
        ? "Cloud UI synthesis finished without a compile-verified bundle: the model never called the submit tools."
        : "Cloud UI synthesis finished without a compile-verified bundle.",
    );
  }

  /** Save one part of a synthesis for the final submit. */
  saveDraft(tool: string, part: keyof SynthesisDrafts, text: string): void {
    this.toolCalls += 1;
    this.drafts[part] = text;
    this.options.trace?.step("synthesis", tool, "ok", `Model saved its ${part === "css" ? "CSS" : "app module"} draft (${text.length} characters).`);
  }

  /** Swap the model's slot placeholders in an app module for the issued slots (no-op outside host mode). */
  expandModule(appModuleTs: string): string {
    return this.options.host ? expandHostSlotPlaceholders(appModuleTs, this.options.host.slots) : appModuleTs;
  }

  /** Swap the model's slot placeholders in one node's markup (a session patch). */
  expandNodeHtml(html: string): string {
    return this.options.host ? expandPlaceholdersInHtml(html, this.options.host.slots) : html;
  }

  /** Host mount slot rules; returns a tool reply when the module breaks them. */
  checkHostSlots(tool: string, appModuleTs: string): string | null {
    const host = this.options.host;
    if (!host) return null;
    const issues: Array<{ ruleId: ClaudeSlotRule; nodeId?: string; message: string }> = validateHostSlots(appModuleTs, host.slots, host.nodeIds);
    if (hasLeftoverPlaceholder(appModuleTs)) issues.push({ ruleId: "unknown-slot", message: "" });
    if (issues.length === 0) return null;
    const known = new Set(host.slots.map((slot) => slot.nodeId));
    const replyIssues = issues.map((item) => ({
      ...item,
      message: CLAUDE_SLOT_MESSAGES[item.ruleId] ?? item.message,
      ...(item.nodeId && known.has(item.nodeId) ? { placeholder: hostSlotPlaceholder(item.nodeId) } : {}),
    }));
    const firstNode = issues.find((item) => item.nodeId)?.nodeId ?? this.options.nodeId;
    const traceIssues = issues.map((item) => `${item.nodeId ?? "page"}: ${item.ruleId}`);
    this.failWith(() => throwHostMountError(this.options.namespace, firstNode, undefined, traceIssues));
    this.record(tool, "host_mount_error", `Mount slots were not placed as issued (${[...new Set(issues.map((item) => item.ruleId))].join(", ")}).`, {
      violations: traceIssues,
    });
    return JSON.stringify({ status: "host_mount_error", issues: replyIssues, hint: this.options.nodeId ? HOST_PATCH_MOUNT_HINT : HOST_MOUNT_HINT });
  }

  /** G-MOTHER (host mode): returns a tool reply when the page would restyle a mounted component. */
  checkMother(tool: string, css: string, appModuleTs: string, resume?: MotherResume): string | null {
    if (!this.options.host) return null;
    const issues = checkMotherIntegrity(css, appModuleTs);
    if (issues.length === 0) {
      this.options.trace?.step("compile", "g_mother", "ok", "The page places every mother component without restyling it (G-MOTHER).");
      return null;
    }
    const violations = issues.map(describeMotherIssue);
    this.failWith(() => { throw motherIntegrityError(this.options.namespace, issues, this.options.nodeId); });
    if (resume) this.motherPending = { tool, css, appModuleTs, issues, resume };
    this.record(tool, "mother_integrity_error", `G-MOTHER blocked the page (${[...new Set(issues.map((item) => item.ruleId))].join(", ")}).`, { violations });
    return JSON.stringify({ status: "mother_integrity_error", issues, hint: MOTHER_GATE_HINT });
  }

  /** Leak gate; returns the verdict, or a tool reply when the output copies private source. */
  checkLeak(tool: string, candidate: unknown, label: string): { reply: string } | { verdict: ReturnType<typeof leakVerdict> } {
    const leak = checkOutputForVaultLeak(candidate, this.options.closure);
    if (leak.passed) return { verdict: leakVerdict(leak) };
    this.failWith(() => throwLeakGateError(this.options.namespace, this.options.nodeId));
    this.record(tool, "leak_gate_error", `Leak gate rejected the ${label}.`, { leakGate: leakVerdict(leak) });
    return { reply: JSON.stringify({ status: "leak_gate_error", violations: describeLeakFindings(leak.findings), hint: LEAK_GATE_HINT }) };
  }

  /** G2 scan + G1 compile; on success the submission is accepted. */
  async compile(
    tool: string,
    candidate: SynthesizedUiOutput,
    decisionLog: SynthesisDecisionLog | undefined,
    verdict: ReturnType<typeof leakVerdict>,
    label: string,
    compileHint: string,
  ): Promise<string> {
    try {
      const bundle = await runTier1Gates(candidate, this.options.tokens, this.options.gateOptions);
      this.accepted = { output: candidate, bundle, ...(decisionLog ? { decisionLog } : {}) };
      this.record(tool, "compiled_ok", `${label} passed the G2 static scan and compiled (${bundle.htmlBytes} bytes HTML).`, { leakGate: verdict });
      return JSON.stringify({ status: "compiled_ok", htmlBytes: bundle.htmlBytes });
    } catch (error) {
      return this.gateFeedback(tool, error, compileHint);
    }
  }

  /**
   * Tool reply for a gate failure. G2 findings go back sanitized (rule ids and
   * guidance only); G1 compile errors keep the compiler text, since it is about
   * the model's own code and it needs it to self-heal.
   */
  private gateFeedback(tool: string, error: unknown, compileHint: string): string {
    if (isG2Error(error)) {
      this.failWith(() => { throw error; });
      const issues = (error.details.issues ?? []) as GateIssue[];
      this.record(tool, "gate_error", `G2 static scan blocked the output (${issues.map((issue) => issue.ruleId).join(", ")}).`, {
        violations: issues.map((issue) => `${issue.field}: ${issue.ruleId}`),
      });
      return JSON.stringify({ status: "gate_error", code: error.code, issues, hint: G2_GATE_HINT });
    }
    const gate = isG1Error(error)
      ? error
      : g1Error(error, { namespace: this.options.namespace, ...(this.options.nodeId ? { nodeId: this.options.nodeId } : {}) });
    this.failWith(() => { throw gate; });
    const message = compilerFeedback(gate);
    this.record(tool, "compile_error", message);
    return JSON.stringify({ status: "compile_error", error: message, hint: compileHint });
  }
}
