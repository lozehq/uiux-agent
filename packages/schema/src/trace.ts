import { z } from "zod";
import {
  BlueprintRegionSchema,
  CompatibilityIssueSchema,
  LayoutArchetypeSchema,
  NodeRoutingStrategySchema,
} from "./blueprint.js";
import { ComponentFrameworkSchema } from "./contracts.js";

/**
 * Generation Decision Trace (INTERNAL / ADMIN ONLY).
 *
 * One trace explains a single generate or patch run: what was searched, which
 * candidates came back with which scores, which components were picked or
 * rejected and why, where each picked component came from (source library and
 * licence), the layout and token choices, and every synthesis step including
 * compile, self-heal and leak-gate verdicts.
 *
 * SECURITY INVARIANT: a trace never carries private source text, private file
 * paths or vault examples. It may name components and their source library,
 * so it is served only on the admin plane and in the internal Studio, never
 * in a tenant-facing response.
 */

export const TRACE_VERSION = "1.0" as const;

export const TraceCandidateSchema = z.object({
  rank: z.number().int().positive(),
  componentId: z.string(),
  displayName: z.string(),
  category: z.string(),
  framework: ComponentFrameworkSchema,
  styleSystem: z.string(),
  qualityScore: z.number(),
  score: z.number(),
  matchReasons: z.array(z.string()),
  /** returned: inside the top-K the planner saw; below-cutoff: ranked lower and never shown to the planner. */
  outcome: z.enum(["returned", "below-cutoff"]),
});
export type TraceCandidate = z.infer<typeof TraceCandidateSchema>;

export const TraceRetrievalSchema = z.object({
  /** Who issued the search: the deterministic planner or the model through a tool call. */
  requestedBy: z.enum(["deterministic-planner", "claude-planner"]),
  query: z.string(),
  limit: z.number().int().nonnegative(),
  returnedIds: z.array(z.string()),
  candidates: z.array(TraceCandidateSchema),
  truncatedByTokenBudget: z.boolean(),
  latencyMs: z.number().nonnegative(),
});
export type TraceRetrieval = z.infer<typeof TraceRetrievalSchema>;

export const TraceComponentSourceSchema = z.object({
  /** Source library the asset was ingested from, e.g. "magicui" or "uiux-native". */
  library: z.string().optional(),
  originType: z.enum(["open-source-curated", "adapted", "proprietary"]).optional(),
  license: z.string().optional(),
  upstreamUrl: z.string().optional(),
  contentHash: z.string().optional(),
  /** Number of private source files in the asset's closure. Counts only, never paths. */
  sourceFileCount: z.number().int().nonnegative().optional(),
});
export type TraceComponentSource = z.infer<typeof TraceComponentSourceSchema>;

export const TracePickedComponentSchema = z.object({
  nodeId: z.string(),
  componentId: z.string(),
  displayName: z.string(),
  region: BlueprintRegionSchema,
  strategy: NodeRoutingStrategySchema,
  variant: z.string().optional(),
  /** False for virtual create nodes that have no library asset behind them. */
  fromLibrary: z.boolean(),
  namespace: z.string(),
  category: z.string().optional(),
  tier: z.string().optional(),
  framework: ComponentFrameworkSchema.optional(),
  styleSystem: z.string().optional(),
  qualityScore: z.number().optional(),
  motion: z.string().optional(),
  interactionPrimitives: z.array(z.string()).optional(),
  source: TraceComponentSourceSchema.optional(),
  /** Retrieval evidence, when the asset came from a search rather than an explicit request. */
  retrieval: z
    .object({ query: z.string(), rank: z.number().int().positive(), score: z.number() })
    .optional(),
  /** Plain reasons for picking it, in the order they were decided. */
  why: z.array(z.string()),
});
export type TracePickedComponent = z.infer<typeof TracePickedComponentSchema>;

export const TraceRejectedComponentSchema = z.object({
  componentId: z.string(),
  displayName: z.string().optional(),
  stage: z.enum(["retrieval-cutoff", "planner-skipped", "compatibility"]),
  reason: z.string(),
  score: z.number().optional(),
  rank: z.number().int().positive().optional(),
});
export type TraceRejectedComponent = z.infer<typeof TraceRejectedComponentSchema>;

export const TraceDesignChoiceSchema = z.object({
  aspect: z.string(),
  value: z.string(),
  source: z.enum(["request", "default", "namespace-tokens", "planner", "model", "solver", "host-stack"]),
  reason: z.string(),
});
export type TraceDesignChoice = z.infer<typeof TraceDesignChoiceSchema>;

export const TraceLeakGateVerdictSchema = z.object({
  passed: z.boolean(),
  totalCopiedChars: z.number().int().nonnegative(),
  /** Safe descriptions only (no copied text, no file paths). */
  findings: z.array(z.string()),
});
export type TraceLeakGateVerdict = z.infer<typeof TraceLeakGateVerdictSchema>;

export const TraceStepStatusSchema = z.enum([
  "ok",
  "compiled_ok",
  "compile_error",
  "blueprint_integrity_error",
  "patch_integrity_error",
  "leak_gate_error",
  "gate_error",
  "host_mount_error",
  "mother_integrity_error",
  "mount_copy_error",
  "skipped",
  "error",
]);
export type TraceStepStatus = z.infer<typeof TraceStepStatusSchema>;

export const TraceStepSchema = z.object({
  index: z.number().int().nonnegative(),
  at: z.string(),
  stage: z.enum(["request", "retrieval", "plan", "compatibility", "closure", "synthesis", "compile", "leak-gate", "delivery"]),
  /** Tool name for model tool calls, or a short internal step name. */
  name: z.string(),
  status: TraceStepStatusSchema,
  detail: z.string(),
  /** Set on submissions: which attempt this was (1 = first try, 2+ = self-heal). */
  attempt: z.number().int().positive().optional(),
  violations: z.array(z.string()).optional(),
  leakGate: TraceLeakGateVerdictSchema.optional(),
});
export type TraceStep = z.infer<typeof TraceStepSchema>;

/** Structured rationale the synthesis model is asked to emit alongside its output. */
export const SynthesisDecisionLogSchema = z.object({
  layoutReasoning: z.string().max(1200).optional(),
  componentChoices: z
    .array(
      z.object({
        nodeId: z.string().max(200),
        componentId: z.string().max(200).optional(),
        why: z.string().max(800),
        adaptations: z.array(z.string().max(240)).max(12).optional(),
      }),
    )
    .max(12)
    .optional(),
  tokenChoices: z.string().max(1200).optional(),
  motionChoices: z.string().max(800).optional(),
  tradeoffs: z.array(z.string().max(400)).max(10).optional(),
  knownWeaknesses: z.array(z.string().max(400)).max(10).optional(),
});
export type SynthesisDecisionLog = z.infer<typeof SynthesisDecisionLogSchema>;

export const GenerationTraceSchema = z.object({
  traceVersion: z.literal(TRACE_VERSION),
  traceId: z.string(),
  artifactId: z.string().optional(),
  tenantId: z.string(),
  namespace: z.string(),
  kind: z.enum(["generate", "patch"]),
  composerMode: z.enum(["claude", "deterministic"]),
  status: z.enum(["running", "succeeded", "failed"]),
  failure: z.object({ code: z.string(), message: z.string() }).optional(),
  startedAt: z.string(),
  finishedAt: z.string().optional(),
  durationMs: z.number().nonnegative().optional(),
  request: z.object({
    prompt: z.string(),
    deliveryMode: z.string(),
    targetTitle: z.string().optional(),
    requestedComponentIds: z.array(z.string()),
    nodeOverrideIds: z.array(z.string()),
    customizations: z.record(z.string(), z.unknown()),
    patchTargetNodeId: z.string().optional(),
  }),
  retrieval: z.array(TraceRetrievalSchema),
  plan: z
    .object({
      planner: z.enum(["deterministic", "claude", "patch"]),
      title: z.string(),
      layoutArchetype: LayoutArchetypeSchema,
      targetFramework: ComponentFrameworkSchema,
      nodes: z.array(
        z.object({
          nodeId: z.string(),
          region: BlueprintRegionSchema,
          strategy: NodeRoutingStrategySchema,
          componentId: z.string(),
          variant: z.string().optional(),
          rationale: z.string(),
        }),
      ),
    })
    .optional(),
  compatibility: z
    .object({
      targetFramework: ComponentFrameworkSchema,
      replacedNodes: z.array(
        z.object({ nodeId: z.string(), fromComponentId: z.string(), toComponentId: z.string(), reason: z.string() }),
      ),
      issues: z.array(CompatibilityIssueSchema),
    })
    .optional(),
  components: z.array(TracePickedComponentSchema),
  rejected: z.array(TraceRejectedComponentSchema),
  design: z.array(TraceDesignChoiceSchema),
  steps: z.array(TraceStepSchema),
  modelRationale: z
    .object({
      designRationale: z.string().optional(),
      decisionLog: SynthesisDecisionLogSchema.optional(),
      /** Set when the model's decision log was dropped because it failed the leak gate. */
      decisionLogWithheld: z.boolean().optional(),
    })
    .optional(),
  output: z
    .object({
      title: z.string(),
      designRationale: z.string(),
      usedCapabilities: z.array(z.object({ id: z.string(), name: z.string(), adaptations: z.array(z.string()) })),
      htmlBytes: z.number().int().nonnegative(),
      jsBytes: z.number().int().nonnegative(),
      cssBytes: z.number().int().nonnegative(),
    })
    .optional(),
  usage: z
    .object({
      model: z.string(),
      inputTokens: z.number().int().nonnegative(),
      outputTokens: z.number().int().nonnegative(),
      cacheReadInputTokens: z.number().int().nonnegative(),
      fallbackUsed: z.boolean(),
    })
    .optional(),
  /** Short machine-made hints on where quality was likely lost, for whoever reviews the trace. */
  qualityNotes: z.array(z.string()),
});
export type GenerationTrace = z.infer<typeof GenerationTraceSchema>;

export const GenerationTraceSummarySchema = z.object({
  traceId: z.string(),
  artifactId: z.string().optional(),
  tenantId: z.string(),
  namespace: z.string(),
  kind: z.enum(["generate", "patch"]),
  composerMode: z.enum(["claude", "deterministic"]),
  status: z.enum(["running", "succeeded", "failed"]),
  startedAt: z.string(),
  durationMs: z.number().nonnegative().optional(),
  promptPreview: z.string(),
  title: z.string().optional(),
  componentIds: z.array(z.string()),
  stepCount: z.number().int().nonnegative(),
  selfHealAttempts: z.number().int().nonnegative(),
  qualityNoteCount: z.number().int().nonnegative(),
});
export type GenerationTraceSummary = z.infer<typeof GenerationTraceSummarySchema>;
