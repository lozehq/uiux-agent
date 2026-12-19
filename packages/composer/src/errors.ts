import type { DiagnosticCode, DiagnosticTargetRef } from "@uiux-agent/schema";

export type ComposerErrorCode = Extract<
  DiagnosticCode,
  | "ERR_PLAN_EMPTY_CATALOG"
  | "ERR_PLAN_INVALID_BLUEPRINT"
  | "ERR_PLAN_MODEL_UNAVAILABLE"
  | "ERR_PLAN_MODEL_REJECTED"
  | "ERR_PLAN_MODEL_PROTOCOL"
  | "ERR_SYNTH_ASSET_NOT_FOUND"
  | "ERR_SYNTH_COMPAT_CONFLICT"
  | "ERR_SYNTH_PATCH_INTEGRITY"
  | "ERR_SYNTH_HOST_MOUNT"
  | "ERR_SYNTH_NATIVE_REQUIRED"
  | "ERR_SYNTH_FAILED"
  | "ERR_SYNTH_MODEL_UNAVAILABLE"
  | "ERR_SYNTH_MODEL_REJECTED"
  | "ERR_SYNTH_MODEL_PROTOCOL"
  | "ERR_GATE_BUNDLE_LEAK"
  | "ERR_GATE_EXPORT_COMPILE"
  | "ERR_GATE_G1_DISALLOWED_IMPORT"
  | "ERR_GATE_G1_COMPILE_FAIL"
  | "ERR_GATE_G2_UNSAFE_SCRIPT"
  | "ERR_GATE_G2_VAULT_LEAK"
  | "ERR_GATE_G2_TOKEN_VIOLATION"
  | "ERR_GATE_MOTHER_INTEGRITY"
>;

export type ComposerOwnerModule = "PLAN" | "SYNTH" | "GATE";
export type ComposerFaultDomain = "planning" | "compatibility" | "synthesis" | "quality_gate";

export class ComposerError extends Error {
  readonly name = "ComposerError";
  constructor(
    readonly details: {
      code: ComposerErrorCode;
      ownerModule: ComposerOwnerModule;
      faultDomain: ComposerFaultDomain;
      httpStatus: 404 | 422 | 500 | 502 | 503;
      message: string;
      retryable?: boolean;
      targetRef?: DiagnosticTargetRef;
      suggestedAction?: string;
      issues?: unknown[];
    },
    /**
     * Internal cause (for example the raw compiler error). It is never part of
     * `details`, so it never reaches a tenant-facing diagnostic.
     */
    options?: { cause?: unknown },
  ) {
    super(details.message, options);
  }

  get code(): ComposerErrorCode { return this.details.code; }
  get ownerModule(): ComposerOwnerModule { return this.details.ownerModule; }
  get faultDomain(): ComposerFaultDomain { return this.details.faultDomain; }
  get httpStatus(): 404 | 422 | 500 | 502 | 503 { return this.details.httpStatus; }
  get targetRef(): DiagnosticTargetRef | undefined { return this.details.targetRef; }
  get suggestedAction(): string | undefined { return this.details.suggestedAction; }
}
