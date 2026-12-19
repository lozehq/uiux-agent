import type {
  CompatibilityResolution,
  GenerateUiRequest,
  GenerationUsage,
  GenerationRendering,
  SessionPatchChanges,
  SynthesizedUiOutput,
  UiBlueprint,
  UiIr,
} from "@uiux-agent/schema";
import type { HybridRetriever, RegistryStore } from "@uiux-agent/core";
import type { CompiledHostedBundle } from "./bundler.js";
import type { HostExportPackage } from "./export/export-types.js";
import type { GenerationTraceRecorder } from "./trace/recorder.js";

export interface ComposeInput {
  request: GenerateUiRequest;
  store: RegistryStore;
  retriever: HybridRetriever;
  /** Optional decision-trace recorder. Recording never changes the output. */
  trace?: GenerationTraceRecorder;
  /**
   * Set by the server for tenants with `allowHostSourceExport`: a Level-2
   * request with a host stack then mounts only components the export may ship
   * and returns the multi-file host export package.
   */
  hostSourceExport?: boolean;
}

export interface ComposeResult {
  output: SynthesizedUiOutput;
  bundle: CompiledHostedBundle;
  usage?: GenerationUsage;
  blueprint?: UiBlueprint;
  compatibility?: CompatibilityResolution;
  rendering?: GenerationRendering;
  /** Level-2 host export package, before sanitization, compile check and watermark. */
  hostExport?: HostExportPackage;
}

export interface PatchNodeInput extends ComposeInput {
  targetNodeId: string;
  changes: SessionPatchChanges;
  previousUiIr: UiIr;
  previousOutput: SynthesizedUiOutput | null;
}

export interface UiComposerEngine {
  readonly mode: "claude" | "deterministic";
  compose(input: ComposeInput): Promise<ComposeResult>;
  patchNode?(input: PatchNodeInput): Promise<ComposeResult>;
}
