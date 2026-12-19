import { randomUUID } from "node:crypto";
import type { PrivateBundleClosure, RegistryStore } from "@uiux-agent/core";
import {
  TRACE_VERSION,
  type CapabilitySearchResponse,
  type CompatibilityResolution,
  type GenerateUiRequest,
  type GenerationTrace,
  type GenerationUsage,
  type PublicComponentContract,
  type SynthesisDecisionLog,
  type SynthesizedUiOutput,
  type TraceDesignChoice,
  type TraceLeakGateVerdict,
  type TracePickedComponent,
  type TraceRejectedComponent,
  type TraceRetrieval,
  type TraceStep,
  type UiBlueprint,
} from "@uiux-agent/schema";
import type { CompiledHostedBundle } from "../bundler.js";
import { describeLeakFindings, type LeakGateResult } from "../plane-b/leak-gate.js";

export interface TraceRecorderStart {
  tenantId: string;
  namespace: string;
  kind: "generate" | "patch";
  composerMode: "claude" | "deterministic";
  request: GenerateUiRequest;
  patchTargetNodeId?: string;
  traceId?: string;
  now?: () => Date;
  /**
   * Called with the stage of every recorded step, for live progress (SSE).
   * Only the stage name is passed: step details never leave the recorder.
   */
  onStep?: (stage: TraceStep["stage"]) => void;
}

/** Maximum characters kept from any single free-text field the model writes. */
const MAX_TEXT = 4000;

function clip(text: string, max = MAX_TEXT): string {
  return text.length > max ? `${text.slice(0, max)}…` : text;
}

export function leakVerdict(result: LeakGateResult): TraceLeakGateVerdict {
  return {
    passed: result.passed,
    totalCopiedChars: result.totalCopiedChars,
    findings: describeLeakFindings(result.findings),
  };
}

/**
 * Collects one generation's decision trace while the pipeline runs.
 *
 * Every write is additive and best effort: a recorder must never change what
 * the pipeline produces, so its methods do not throw on odd input and callers
 * may pass `undefined` wherever tracing is off.
 */
export class GenerationTraceRecorder {
  readonly traceId: string;
  private readonly now: () => Date;
  private readonly startedAtMs: number;
  private readonly trace: GenerationTrace;
  private readonly retrievalByQuery = new Map<string, TraceRetrieval>();
  private readonly nodeReasons = new Map<string, string[]>();
  private submissionAttempts = 0;
  private readonly onStep?: (stage: TraceStep["stage"]) => void;

  constructor(start: TraceRecorderStart) {
    this.now = start.now ?? (() => new Date());
    this.onStep = start.onStep;
    this.traceId = start.traceId ?? `trc_${randomUUID().replaceAll("-", "").slice(0, 16)}`;
    const startedAt = this.now();
    this.startedAtMs = startedAt.getTime();
    const request = start.request;
    this.trace = {
      traceVersion: TRACE_VERSION,
      traceId: this.traceId,
      tenantId: start.tenantId,
      namespace: start.namespace,
      kind: start.kind,
      composerMode: start.composerMode,
      status: "running",
      startedAt: startedAt.toISOString(),
      request: {
        prompt: clip(request.prompt),
        deliveryMode: request.deliveryMode,
        ...(request.targetTitle ? { targetTitle: request.targetTitle } : {}),
        requestedComponentIds: [...(request.componentIds ?? [])],
        nodeOverrideIds: Object.keys(request.nodeOverrides ?? {}),
        customizations: { ...(request.customizations ?? {}) } as Record<string, unknown>,
        ...(start.patchTargetNodeId ? { patchTargetNodeId: start.patchTargetNodeId } : {}),
      },
      retrieval: [],
      components: [],
      rejected: [],
      design: [],
      steps: [],
      qualityNotes: [],
    };
    this.step("request", "accepted", "ok", `${start.kind} request in namespace "${start.namespace}" (${request.deliveryMode}).`);
  }

  // ---- low-level --------------------------------------------------------

  step(
    stage: TraceStep["stage"],
    name: string,
    status: TraceStep["status"],
    detail: string,
    extra: Partial<Pick<TraceStep, "attempt" | "violations" | "leakGate">> = {},
  ): void {
    this.trace.steps.push({
      index: this.trace.steps.length,
      at: this.now().toISOString(),
      stage,
      name,
      status,
      detail: clip(detail, 1200),
      ...(extra.attempt !== undefined ? { attempt: extra.attempt } : {}),
      ...(extra.violations?.length ? { violations: extra.violations.map((v) => clip(v, 400)).slice(0, 20) } : {}),
      ...(extra.leakGate ? { leakGate: extra.leakGate } : {}),
    });
    try {
      this.onStep?.(stage);
    } catch {
      // Progress listeners are best effort and must never change the pipeline.
    }
  }

  design(choice: TraceDesignChoice): void {
    this.trace.design.push({ ...choice, value: clip(choice.value, 400), reason: clip(choice.reason, 600) });
  }

  note(message: string): void {
    if (!this.trace.qualityNotes.includes(message)) this.trace.qualityNotes.push(clip(message, 400));
  }

  /** Counts submissions so each one is labelled first try or self-heal attempt N. */
  nextSubmissionAttempt(): number {
    this.submissionAttempts += 1;
    return this.submissionAttempts;
  }

  // ---- pipeline stages --------------------------------------------------

  /**
   * Records one capability search. `returned` is exactly what the planner saw;
   * `wide` is an optional second, wider search used only to show what ranked
   * just below the cutoff.
   */
  recordRetrieval(input: {
    requestedBy: TraceRetrieval["requestedBy"];
    query: string;
    limit: number;
    returned: CapabilitySearchResponse;
    wide?: CapabilitySearchResponse;
  }): void {
    const returnedIds = input.returned.cards.map((card) => card.contract.id);
    const returnedSet = new Set(returnedIds);
    const cards = [...input.returned.cards];
    for (const card of input.wide?.cards ?? []) {
      if (!returnedSet.has(card.contract.id)) cards.push(card);
    }
    const retrieval: TraceRetrieval = {
      requestedBy: input.requestedBy,
      query: clip(input.query, 500),
      limit: input.limit,
      returnedIds,
      candidates: cards.map((card, index) => ({
        rank: index + 1,
        componentId: card.contract.id,
        displayName: card.contract.displayName,
        category: card.contract.category,
        framework: card.contract.framework,
        styleSystem: card.contract.styleSystem,
        qualityScore: card.contract.qualityScore,
        score: card.score,
        matchReasons: card.matchReasons,
        outcome: returnedSet.has(card.contract.id) ? "returned" : "below-cutoff",
      })),
      truncatedByTokenBudget: input.returned.truncatedByTokenBudget,
      latencyMs: input.returned.latencyMs,
    };
    this.trace.retrieval.push(retrieval);
    this.retrievalByQuery.set(retrieval.query, retrieval);
    const top = retrieval.candidates.slice(0, 3).map((c) => `${c.componentId} (${c.score})`).join(", ");
    this.step(
      "retrieval",
      input.requestedBy === "claude-planner" ? "plan_search_capabilities" : "search_capabilities",
      "ok",
      `Query "${clip(input.query, 120)}" returned ${returnedIds.length}/${input.limit}; top: ${top || "none"}.`,
    );
    if (returnedIds.length === 0) {
      this.note(`Search "${clip(input.query, 80)}" found no capabilities.`);
    }
    if (input.returned.truncatedByTokenBudget) {
      this.note("Retrieval was cut by its token budget, so the planner saw fewer candidates than asked for.");
    }
  }

  recordPlan(planner: "deterministic" | "claude" | "patch", blueprint: UiBlueprint, reasons: {
    layoutReason?: string;
    frameworkReason?: string;
    /** Extra per-node reasons (e.g. why a region was chosen), keyed by nodeId. */
    nodeReasons?: Record<string, string>;
  } = {}): void {
    for (const [nodeId, reason] of Object.entries(reasons.nodeReasons ?? {})) {
      const list = this.nodeReasons.get(nodeId) ?? [];
      list.push(reason);
      this.nodeReasons.set(nodeId, list);
    }
    this.trace.plan = {
      planner,
      title: blueprint.title,
      layoutArchetype: blueprint.layoutArchetype,
      targetFramework: blueprint.targetFramework,
      nodes: blueprint.nodes.map((node) => ({
        nodeId: node.nodeId,
        region: node.region,
        strategy: node.strategy,
        componentId: node.componentId,
        ...(node.variant ? { variant: node.variant } : {}),
        rationale: node.rationale,
      })),
    };
    this.design({
      aspect: "layout",
      value: blueprint.layoutArchetype,
      source: planner === "claude" ? "model" : "planner",
      reason: reasons.layoutReason ?? "Chosen by the planner.",
    });
    if (reasons.frameworkReason) {
      this.design({ aspect: "planned framework", value: blueprint.targetFramework, source: "planner", reason: reasons.frameworkReason });
    }
    this.step(
      "plan",
      planner === "claude" ? "plan_submit_blueprint" : `${planner}-planner`,
      "ok",
      `${blueprint.layoutArchetype} layout with ${blueprint.nodes.length} node(s): ${blueprint.nodes.map((n) => `${n.componentId}→${n.region}/${n.strategy}`).join(", ")}.`,
    );
    if (blueprint.layoutArchetype === "custom") {
      this.note("No layout keyword matched the prompt, so the generic custom layout was used; naming the page type (landing, dashboard, workspace, form, catalog) gives a more specific layout.");
    }
  }

  recordCompatibility(
    planned: UiBlueprint,
    solved: UiBlueprint,
    resolution: CompatibilityResolution,
  ): void {
    this.trace.compatibility = {
      targetFramework: resolution.targetFramework,
      replacedNodes: resolution.replacedNodes,
      issues: resolution.issues,
    };
    if (planned.targetFramework !== resolution.targetFramework) {
      this.design({
        aspect: "target framework",
        value: resolution.targetFramework,
        source: "solver",
        reason: `Planner asked for ${planned.targetFramework}; the solver aligned to the selected assets' framework.`,
      });
    } else {
      this.design({ aspect: "target framework", value: resolution.targetFramework, source: "solver", reason: "Kept the planned framework." });
    }
    for (const replaced of resolution.replacedNodes) {
      this.reject({
        componentId: replaced.fromComponentId,
        stage: "compatibility",
        reason: `${replaced.reason} Replaced by ${replaced.toComponentId}.`,
      });
    }
    const plannedById = new Map(planned.nodes.map((node) => [node.nodeId, node]));
    for (const node of solved.nodes) {
      const before = plannedById.get(node.nodeId);
      if (before && before.strategy !== "create" && node.strategy === "create") {
        this.reject({
          componentId: before.componentId,
          stage: "compatibility",
          reason: `Dropped by the compatibility solver and replaced with a custom node: ${node.rationale}`,
        });
      }
    }
    const warnings = resolution.issues.filter((issue) => issue.severity === "warning");
    this.step(
      "compatibility",
      "resolve_compatibility",
      "ok",
      `Target ${resolution.targetFramework}; ${resolution.replacedNodes.length} replaced, ${warnings.length} warning(s)${warnings.length ? `: ${warnings.map((w) => w.code).join(", ")}` : ""}.`,
    );
    for (const issue of resolution.issues) {
      if (issue.code === "STYLE_CONFLICT") this.note("Selected components use different style systems; mixed styling is bridged by CSS tokens and can look inconsistent.");
      if (issue.code === "MOTION_CONFLICT") this.note("Several heavy motion runtimes were selected; secondary motion is reduced, so some components lose their signature animation.");
      if (issue.code === "MISSING_ASSET") this.note(`Planned asset ${issue.componentIds.join(", ")} was missing and became a custom node.`);
      if (issue.resolution === "hosted-adaptation") this.note(`HTML/CSS asset ${issue.componentIds.join(", ")} is adapted into the hosted runtime rather than reused as is.`);
    }
  }

  reject(entry: TraceRejectedComponent): void {
    if (this.trace.rejected.some((r) => r.componentId === entry.componentId && r.stage === entry.stage)) return;
    this.trace.rejected.push({ ...entry, reason: clip(entry.reason, 600) });
  }

  /**
   * Explains every node of the solved blueprint: which library asset it uses,
   * where that asset came from, and why it was picked. Reads only public
   * contracts and provenance metadata (never source text or file paths).
   */
  recordComponents(input: {
    namespace: string;
    store: RegistryStore;
    solved: UiBlueprint;
    contracts: PublicComponentContract[];
    explicitIds: Set<string>;
    closure?: PrivateBundleClosure | null;
  }): void {
    const contractById = new Map(input.contracts.map((contract) => [contract.id, contract]));
    const issuesByNode = new Map<string, string[]>();
    for (const issue of this.trace.compatibility?.issues ?? []) {
      for (const nodeId of issue.nodeIds) {
        const list = issuesByNode.get(nodeId) ?? [];
        list.push(`${issue.code}: ${issue.message}`);
        issuesByNode.set(nodeId, list);
      }
    }
    const picked: TracePickedComponent[] = [];
    for (const node of input.solved.nodes) {
      const contract = contractById.get(node.componentId);
      const why: string[] = [];
      let retrievalEvidence: TracePickedComponent["retrieval"];
      if (input.explicitIds.has(node.componentId)) why.push("Requested explicitly by the caller (componentIds).");
      for (const retrieval of this.trace.retrieval) {
        const hit = retrieval.candidates.find((c) => c.componentId === node.componentId && c.outcome === "returned");
        if (hit) {
          retrievalEvidence = { query: retrieval.query, rank: hit.rank, score: hit.score };
          why.push(`Ranked #${hit.rank} (score ${hit.score}) for "${clip(retrieval.query, 80)}": ${hit.matchReasons.join("; ") || "no match reasons"}.`);
          break;
        }
      }
      why.push(`Planner: ${node.rationale}`);
      for (const reason of this.nodeReasons.get(node.nodeId) ?? []) why.push(`Placement: ${reason}`);
      for (const issue of issuesByNode.get(node.nodeId) ?? []) why.push(`Solver: ${issue}`);
      if (node.variant) why.push(`Variant "${node.variant}" from node overrides.`);

      let source: TracePickedComponent["source"];
      if (contract) {
        const vault = input.store.getPrivateVault(input.namespace, contract.id);
        const closureRecord = input.closure?.components.find((component) => component.id === contract.id);
        if (vault) {
          source = {
            ...(vault.provenance.sourceRepo ? { library: vault.provenance.sourceRepo } : {}),
            originType: vault.provenance.originType,
            ...(vault.provenance.license ? { license: vault.provenance.license } : {}),
            ...(vault.provenance.upstreamUrl ? { upstreamUrl: vault.provenance.upstreamUrl } : {}),
            contentHash: vault.contentHash,
            sourceFileCount: (closureRecord ?? vault).sourceFiles.length,
          };
        }
      } else {
        why.push("No library asset: synthesized from design tokens only (create node).");
      }

      picked.push({
        nodeId: node.nodeId,
        componentId: node.componentId,
        displayName: contract?.displayName ?? node.title,
        region: node.region,
        strategy: node.strategy,
        ...(node.variant ? { variant: node.variant } : {}),
        fromLibrary: Boolean(contract),
        namespace: input.namespace,
        ...(contract
          ? {
              category: contract.category,
              tier: contract.tier,
              framework: contract.framework,
              styleSystem: contract.styleSystem,
              qualityScore: contract.qualityScore,
              motion: `${contract.motionProfile.library}/${contract.motionProfile.intensity}`,
              interactionPrimitives: contract.interactionPrimitives.slice(0, 8),
            }
          : {}),
        ...(source ? { source } : {}),
        ...(retrievalEvidence ? { retrieval: retrievalEvidence } : {}),
        why,
      });
      if (contract && contract.qualityScore < 60) {
        this.note(`${contract.id} has a low quality score (${contract.qualityScore}); consider curating a stronger asset for "${contract.category}".`);
      }
    }
    this.trace.components = picked;

    // Everything the planner saw but did not use.
    const pickedIds = new Set(picked.map((p) => p.componentId));
    const rejectedByCompat = new Set(this.trace.rejected.filter((r) => r.stage === "compatibility").map((r) => r.componentId));
    for (const retrieval of this.trace.retrieval) {
      for (const candidate of retrieval.candidates) {
        if (pickedIds.has(candidate.componentId) || rejectedByCompat.has(candidate.componentId)) continue;
        this.reject({
          componentId: candidate.componentId,
          displayName: candidate.displayName,
          stage: candidate.outcome === "returned" ? "planner-skipped" : "retrieval-cutoff",
          reason: candidate.outcome === "returned"
            ? `Shown to the planner (rank #${candidate.rank}, score ${candidate.score}) but not placed on the page.`
            : `Ranked #${candidate.rank} (score ${candidate.score}), below the top-${retrieval.limit} cutoff the planner sees.`,
          score: candidate.score,
          rank: candidate.rank,
        });
      }
    }
    const fromLibrary = picked.filter((p) => p.fromLibrary).length;
    if (fromLibrary === 0) {
      this.note("No library component made it onto the page; the result is generic token-styled markup.");
    }
    const libraries = [...new Set(picked.flatMap((p) => (p.source?.library ? [p.source.library] : [])))];
    this.step(
      "closure",
      "resolve_components",
      "ok",
      `${fromLibrary}/${picked.length} node(s) backed by library assets${libraries.length ? ` from ${libraries.join(", ")}` : ""}.`,
    );
  }

  recordClosure(closure: PrivateBundleClosure): void {
    const files = closure.components.reduce((sum, component) => sum + component.sourceFiles.length, 0);
    this.step(
      "closure",
      "read_private_closure",
      "ok",
      `Closure holds ${closure.components.length} component(s), ${files} source file(s), ${closure.sharedModules.length} shared module(s)${closure.missingInternalDeps.length ? `, ${closure.missingInternalDeps.length} missing internal dep(s)` : ""}.`,
    );
    if (closure.missingInternalDeps.length > 0) {
      this.note(`${closure.missingInternalDeps.length} internal dependency(ies) are missing from the vault, so some component behaviour cannot be reproduced.`);
    }
  }

  recordModelRationale(designRationale: string | undefined, decisionLog: SynthesisDecisionLog | undefined, withheld = false): void {
    this.trace.modelRationale = {
      ...(designRationale ? { designRationale: clip(designRationale) } : {}),
      ...(decisionLog ? { decisionLog } : {}),
      ...(withheld ? { decisionLogWithheld: true } : {}),
    };
  }

  recordOutput(output: SynthesizedUiOutput, bundle: CompiledHostedBundle, usage?: GenerationUsage): void {
    this.trace.output = {
      title: output.title,
      designRationale: clip(output.designRationale),
      usedCapabilities: output.usedCapabilities.map((capability) => ({
        id: capability.id,
        name: capability.name,
        adaptations: capability.adaptations.map((a) => clip(a, 300)),
      })),
      htmlBytes: bundle.htmlBytes,
      jsBytes: bundle.jsBytes,
      cssBytes: bundle.cssBytes,
    };
    if (usage) this.trace.usage = { ...usage };
    if (this.submissionAttempts > 1) {
      this.note(`The model needed ${this.submissionAttempts} submissions before a clean compile; the failed attempts above show which rule it kept breaking.`);
    }
  }

  // ---- end of run -------------------------------------------------------

  succeed(artifactId: string): GenerationTrace {
    this.trace.artifactId = artifactId;
    this.step("delivery", "store_artifact", "ok", `Stored preview artifact ${artifactId}.`);
    return this.finish("succeeded");
  }

  fail(code: string, message: string): GenerationTrace {
    this.trace.failure = { code, message: clip(message, 600) };
    this.step("delivery", "failed", "error", `${code}: ${clip(message, 400)}`);
    return this.finish("failed");
  }

  private finish(status: "succeeded" | "failed"): GenerationTrace {
    const finished = this.now();
    this.trace.status = status;
    this.trace.finishedAt = finished.toISOString();
    this.trace.durationMs = Math.max(0, finished.getTime() - this.startedAtMs);
    return this.snapshot();
  }

  snapshot(): GenerationTrace {
    return structuredClone(this.trace);
  }

  retrievalFor(query: string): TraceRetrieval | undefined {
    return this.retrievalByQuery.get(clip(query, 500));
  }
}
