import { createHash } from "node:crypto";

type Guard = (value: unknown) => void;
const tools = new Set(["vault_read_design_tokens", "vault_write_css", "vault_write_app_module",
  "vault_write_mount_copy", "vault_submit_synthesized_ui"]);
const rejected = new Set(["compile_error", "gate_error", "blueprint_integrity_error", "patch_integrity_error",
  "leak_gate_error", "host_mount_error", "mother_integrity_error", "mount_copy_error", "tool_exception"]);
const digest = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex");
const object = (value: unknown): Record<string, unknown> =>
  value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
const parse = (value: unknown): Record<string, unknown> => {
  if (typeof value !== "string") return object(value);
  try { return object(JSON.parse(value)); } catch { return {}; }
};

export interface DiagnosticSummary {
  name: string;
  status: string;
  stage: string;
  repairedCss?: boolean;
  issues: Array<Record<string, string | string[]>>;
}
export interface ReplayCall {
  name: string;
  input: unknown;
  inputSha256: string;
  reply?: unknown;
}
export interface DiagnosticSnapshot {
  formatVersion: 1;
  request: unknown;
  calls: ReplayCall[];
  snapshotAvailable: boolean;
  rejection?: DiagnosticSummary;
}

/** Public evidence contains fixed stages and filtered fields, never raw compiler text or model blocks. */
export function summarizeReply(name: string, reply: unknown, guard: Guard): DiagnosticSummary {
  const value = parse(reply);
  const status = typeof value.status === "string" && (rejected.has(value.status) || ["saved", "compiled_ok"].includes(value.status))
    ? value.status : "returned";
  let stage = status === "mother_integrity_error" ? "G-MOTHER"
    : status === "gate_error" ? "GATE"
    : status === "host_mount_error" ? "host-slots"
    : status === "blueprint_integrity_error" ? "blueprint"
    : status === "leak_gate_error" ? "leak-gate"
    : status === "mount_copy_error" ? "mount-copy"
    : status === "tool_exception" ? "tool-execution" : "submission";
  if (status === "compile_error") {
    stage = value.error === "Output schema validation failed." ? "submission-schema"
      : typeof value.error === "string" && value.error.startsWith("Nothing to compile yet:") ? "submission-draft" : "compile-unclassified";
  }
  const safe = (v: unknown, max: number) => {
    if (typeof v !== "string" || v.length > max || /[\u0000-\u001f]/.test(v)) return undefined;
    try { guard(v); return v; } catch { return undefined; }
  };
  const issues = Array.isArray(value.issues) ? value.issues.slice(0, 100).map(raw => {
    const issue = object(raw);
    const result: Record<string, string | string[]> = {};
    for (const key of ["ruleId", "property", "selector", "field", "code"] as const) {
      const text = safe(issue[key], key === "selector" ? 240 : 100);
      if (text !== undefined) result[key] = text;
    }
    if (Array.isArray(issue.path)) {
      const path = issue.path.map(x => safe(typeof x === "number" ? String(x) : x, 60));
      if (path.every((x): x is string => x !== undefined)) result.path = path;
    }
    return result;
  }) : [];
  return { name: tools.has(name) ? name : "unknown-tool", status, stage, issues,
    ...(value.repairedCss === true ? { repairedCss: true } : {}) };
}

export class DiagnosticCapture {
  readonly controller = new AbortController();
  readonly signal = this.controller.signal;
  snapshotAvailable = true;
  rejection: DiagnosticSummary | undefined;
  private readonly calls: ReplayCall[] = [];
  private readonly options: {
    request: unknown; guard: Guard; persist(snapshot: DiagnosticSnapshot): void;
    onEvent(event: DiagnosticSummary & { version: number; inputSha256: string }): void;
  };

  constructor(options: DiagnosticCapture["options"]) {
    this.options = options;
    options.guard(options.request);
  }

  async run(name: string, input: unknown, execute: (input: unknown) => unknown): Promise<unknown> {
    if (this.signal.aborted) throw new Error("HARNESS:diagnostic_stopped");
    if (!tools.has(name)) throw new Error("HARNESS:unknown_diagnostic_tool");
    const inputSha256 = digest(input);
    let call: ReplayCall | undefined;
    try {
      this.options.guard(input);
      if (this.snapshotAvailable) {
        call = { name, input: structuredClone(input), inputSha256 };
        this.calls.push(call);
      }
    } catch { this.snapshotAvailable = false; }
    const version = this.calls.length;
    let reply: unknown;
    let thrown: unknown;
    let failed = false;
    try { reply = await execute(input); }
    catch (error) { failed = true; thrown = error; reply = { status: "tool_exception" }; }
    try {
      this.options.guard(reply);
      if (call) call.reply = structuredClone(reply);
    } catch { this.snapshotAvailable = false; }
    const summary = summarizeReply(name, reply, this.options.guard);
    if (rejected.has(summary.status) && !this.rejection) {
      this.rejection = summary;
      // Abort before any potentially failing persistence callback; no further model calls.
      this.controller.abort(new Error("HARNESS:diagnostic_stopped"));
    }
    const snapshot: DiagnosticSnapshot = { formatVersion: 1, request: this.options.request,
      calls: this.snapshotAvailable ? this.calls : [], snapshotAvailable: this.snapshotAvailable,
      ...(this.rejection ? { rejection: this.rejection } : {}) };
    this.options.guard(snapshot);
    this.options.persist(snapshot);
    this.options.onEvent({ ...summary, version, inputSha256 });
    if (failed) throw thrown;
    return reply;
  }
}

/** Replays only captured allowed tool calls, with real pipeline implementations supplied by the caller. */
export async function replayToolCalls(
  available: Array<{ name: string; run: (input: any) => unknown }>,
  calls: ReplayCall[],
  guard: Guard,
  onReply: (call: ReplayCall, reply: unknown) => void,
): Promise<void> {
  for (const call of calls) {
    if (!tools.has(call.name) || !available.some(t => t.name === call.name)) throw new Error("HARNESS:unknown_replay_tool");
    if (digest(call.input) !== call.inputSha256) throw new Error("HARNESS:snapshot_hash");
    guard(call.input);
  }
  for (const call of calls) {
    const tool = available.find(t => t.name === call.name)!;
    const reply = await tool.run(structuredClone(call.input));
    onReply(call, reply);
    if (rejected.has(parse(reply).status as string)) break;
  }
}
