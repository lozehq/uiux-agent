import Anthropic from "@anthropic-ai/sdk";
import { resolveHostStackProfile } from "@uiux-agent/core";
import {
  MAX_CAPABILITY_SEARCH_LIMIT,
  type HostStackProfile,
  type PreferredStack,
  type UiBlueprint,
} from "@uiux-agent/schema";
import { ComposerError } from "./errors.js";
import {
  ClaudePlanner,
  DeterministicPlanner,
  explainLayout,
  explainRegion,
  type PlaneAReadOnlyCatalog,
} from "./plane-a/planner.js";
import { resolveBlueprintCompatibility, type SolvedBlueprint } from "./plane-b/compat-solver.js";
import { synthesizeDeterministic } from "./plane-b/deterministic-synth.js";
import { canMountOnHost } from "./plane-b/host-runtime.js";
import { synthesizeWithClaude } from "./plane-b/claude-synth.js";
import { validatePatchIntegrity } from "./plane-b/patch-guard.js";
import { blueprintFromPatch } from "./plane-b/synth-engine.js";
import { assertRequiredNative, preflightRequiredNative, previousNativeIds, requiredNativeIds } from "./plane-b/native-policy.js";
import type {
  ComposeInput,
  ComposeResult,
  PatchNodeInput,
  UiComposerEngine,
} from "./types.js";

export type { ComposeInput, ComposeResult, PatchNodeInput, UiComposerEngine } from "./types.js";

/** DISC: resolve the request's host summary once and record the decision. */
function resolveHostStack(input: ComposeInput): HostStackProfile | undefined {
  const profile = resolveHostStackProfile(input.request.hostStack);
  if (profile && input.trace) {
    input.trace.design({
      aspect: "host stack",
      value: [profile.framework, profile.styleSystem, profile.metaFramework !== "none" ? profile.metaFramework : ""].filter(Boolean).join(" + "),
      source: "host-stack",
      reason: [profile.evidence, ...profile.warnings].join(" "),
    });
  }
  return profile;
}

function preferredStackFor(hostStack: HostStackProfile | undefined): { preferredStack: PreferredStack } | Record<string, never> {
  if (!hostStack) return {};
  return {
    preferredStack: {
      framework: hostStack.framework,
      ...(hostStack.styleSystem ? { styleSystem: hostStack.styleSystem } : {}),
      allowedExternalPackages: hostStack.allowedExternalPackages,
    },
  };
}

function createPlaneACatalog(
  input: ComposeInput,
  requestedBy: "deterministic-planner" | "claude-planner",
  hostStack?: HostStackProfile,
): PlaneAReadOnlyCatalog {
  const { request, store, retriever, trace } = input;
  const preferred = preferredStackFor(hostStack);
  const mountable = new Map<string, boolean>();
  return {
    async searchCapabilities(query, limit) {
      const result = await retriever.search({
        namespace: request.namespace,
        query,
        limit,
        maxTokens: 3000,
        ...preferred,
      });
      if (trace) {
        // A second, wider search only for the trace: it shows what ranked just
        // below the cutoff. The planner still sees exactly `result`.
        let wide: typeof result | undefined;
        if (limit < MAX_CAPABILITY_SEARCH_LIMIT) {
          try {
            wide = await retriever.search({
              namespace: request.namespace,
              query,
              limit: MAX_CAPABILITY_SEARCH_LIMIT,
              maxTokens: 12_000,
              ...preferred,
            });
          } catch {
            wide = undefined;
          }
        }
        trace.recordRetrieval({ requestedBy, query, limit, returned: result, ...(wide ? { wide } : {}) });
      }
      return result.cards.map((card) => card.contract);
    },
    getPublicContractsByIds(ids) {
      return store.getPublicContractsByIds(request.namespace, ids);
    },
    getDesignTokens() {
      return store.getDesignTokens(request.namespace);
    },
    usageExampleIds(ids) {
      // A yes/no per component for ranking (spec 16); the demo itself stays in Plane B.
      const withDemo = new Set<string>();
      for (const id of ids) {
        try {
          if ((store.getPrivateVault(request.namespace, id)?.examples.length ?? 0) > 0) withDemo.add(id);
        } catch {
          // An unreadable vault record simply earns no ranking bonus.
        }
      }
      return withDemo;
    },
    ...(hostStack
      ? {
          mountableIds(ids: string[]) {
            // A yes/no per component (spec 16): would it mount natively with all its files?
            const ready = new Set<string>();
            for (const id of ids) {
              let ok = mountable.get(id);
              if (ok === undefined) {
                try {
                  const contract = store.getPublicContract(request.namespace, id);
                  const closure = store.getPrivateBundleClosure(request.namespace, [id]);
                  const vault = closure.components.find((component) => component.id === id);
                  ok = Boolean(contract && vault && canMountOnHost(contract, vault, closure, { forExport: request.deliveryMode === "specialized-export" }));
                } catch {
                  ok = false;
                }
                mountable.set(id, ok);
              }
              if (ok) ready.add(id);
            }
            return ready;
          },
        }
      : {}),
  };
}

function solve(input: ComposeInput, blueprint: UiBlueprint, strictExplicit = true, hostStack?: HostStackProfile): SolvedBlueprint {
  const solved = resolveBlueprintCompatibility({
    blueprint,
    namespace: input.request.namespace,
    deliveryMode: input.request.deliveryMode,
    explicitComponentIds: strictExplicit ? new Set(input.request.componentIds ?? []) : new Set(),
    store: input.store,
    ...(hostStack ? { hostStack } : {}),
  });
  input.trace?.recordCompatibility(blueprint, solved.blueprint, solved.resolution);
  return solved;
}

function traceDeterministicPlan(input: ComposeInput, blueprint: UiBlueprint, hostStack?: HostStackProfile): void {
  if (!input.trace) return;
  const nodeReasons: Record<string, string> = {};
  blueprint.nodes.forEach((node, index) => {
    const contract = input.store.getPublicContract(input.request.namespace, node.componentId) ?? undefined;
    // Section-planned nodes (spec 16) carry their own reason; others are explained by region rules.
    nodeReasons[node.nodeId] = node.rationale.startsWith("Section ") ? node.rationale : explainRegion(contract, index).reason;
  });
  input.trace.recordPlan("deterministic", blueprint, {
    layoutReason: explainLayout(input.request.prompt).reason,
    frameworkReason: hostStack
      ? `Taken from the host stack (${hostStack.source}): ${hostStack.evidence}`
      : "First non-HTML framework among the selected assets (or the first asset's, or react-tsx when none).",
    nodeReasons,
  });
}

function exportOptions(input: ComposeInput): { hostSourceExport?: boolean } {
  return input.hostSourceExport ? { hostSourceExport: true } : {};
}

function tracePatchPlan(input: PatchNodeInput, blueprint: UiBlueprint): void {
  input.trace?.recordPlan("patch", blueprint, {
    layoutReason: "Kept from the previous UI IR revision; only the target node changes.",
  });
}

async function patchDeterministic(input: PatchNodeInput): Promise<ComposeResult> {
  const blueprint = blueprintFromPatch(
    input.previousUiIr,
    input.request,
    input.targetNodeId,
    input.changes,
    input.previousOutput,
  );
  tracePatchPlan(input, blueprint);
  const hostStack = resolveHostStack(input);
  const solved = solve(input, blueprint, false, hostStack);
  const result = await synthesizeDeterministic(input.request, input.store, solved, input.trace, hostStack, {
    ...exportOptions(input), isPatch: true,
    nativeRequiredIds: previousNativeIds(input.previousOutput, input.previousUiIr.nodes),
  });
  const integrity = validatePatchIntegrity({
    previousUiIr: input.previousUiIr,
    previousOutput: input.previousOutput,
    targetNodeId: input.targetNodeId,
    changes: input.changes,
    candidate: result.output,
  });
  if (!integrity.valid) {
    throw new ComposerError({
      code: "ERR_SYNTH_PATCH_INTEGRITY",
      ownerModule: "SYNTH",
      faultDomain: "synthesis",
      httpStatus: 422,
      message: "The deterministic local patch failed node-integrity validation.",
      targetRef: { namespace: input.request.namespace, nodeId: input.targetNodeId },
      suggestedAction: "Inspect the deterministic renderer and preserve every UI IR node anchor.",
    });
  }
  return result;
}

export class DeterministicTemplateComposer implements UiComposerEngine {
  readonly mode = "deterministic" as const;

  async compose(input: ComposeInput): Promise<ComposeResult> {
    const hostStack = resolveHostStack(input);
    const blueprint = await new DeterministicPlanner().plan({
      request: input.request,
      catalog: createPlaneACatalog(input, "deterministic-planner", hostStack),
      ...(hostStack ? { hostStack } : {}),
    });
    traceDeterministicPlan(input, blueprint, hostStack);
    return synthesizeDeterministic(input.request, input.store, solve(input, blueprint, true, hostStack), input.trace, hostStack, exportOptions(input));
  }

  async patchNode(input: PatchNodeInput): Promise<ComposeResult> {
    return patchDeterministic(input);
  }
}

export interface ClaudeUiComposerOptions {
  client?: Anthropic;
  model?: string;
  maxIterations?: number;
  /** Server opt-in: when assets are already selected, build their blueprint locally; synthesis still uses the model. */
  planningMode?: "model" | "selected-components";
}

export class ClaudeUiComposer implements UiComposerEngine {
  readonly mode = "claude" as const;
  private readonly client: Anthropic;
  private readonly model: string;
  private readonly maxIterations: number;
  private readonly planningMode: "model" | "selected-components";

  constructor(options: ClaudeUiComposerOptions = {}) {
    this.client = options.client ?? new Anthropic();
    this.model = options.model ?? "claude-opus-5-5";
    // A full page takes about six synthesis turns (read, mount copy, CSS, module, submit) before any
    // repair; each rejected submit costs two more (fix, resubmit), plus up to two delivery nudges.
    this.maxIterations = options.maxIterations ?? 14;
    this.planningMode = options.planningMode ?? "model";
  }

  async compose(input: ComposeInput): Promise<ComposeResult> {
    const selected = this.planningMode === "selected-components" && Boolean(input.request.componentIds?.length);
    const planner = selected ? new DeterministicPlanner() : new ClaudePlanner({
      client: this.client,
      model: this.model,
      // Room for searches, a blueprint_error resubmission and two delivery nudges.
      maxIterations: Math.min(8, this.maxIterations),
    });
    const hostStack = resolveHostStack(input);
    if (!hostStack && requiredNativeIds(input.request).length) assertRequiredNative(input.request, [], new Set());
    if (hostStack && requiredNativeIds(input.request).length) {
      const preflightPlan = await new DeterministicPlanner().plan({
        request: input.request, catalog: createPlaneACatalog(input, "deterministic-planner", hostStack), hostStack,
      });
      const preflightSolved = resolveBlueprintCompatibility({
        blueprint: preflightPlan, namespace: input.request.namespace, deliveryMode: input.request.deliveryMode,
        explicitComponentIds: new Set(input.request.componentIds), store: input.store, hostStack,
      });
      await preflightRequiredNative({ request: input.request, store: input.store, solved: preflightSolved, hostStack,
        ...exportOptions(input), ...(input.trace ? { trace: input.trace } : {}) });
    }
    const blueprint = await planner.plan({
      request: input.request,
      catalog: createPlaneACatalog(input, selected ? "deterministic-planner" : "claude-planner", hostStack),
      ...(hostStack ? { hostStack } : {}),
    });
    if (selected) traceDeterministicPlan(input, blueprint, hostStack);
    else input.trace?.recordPlan("claude", blueprint, {
      layoutReason: "Chosen by the planning model; see each node's rationale for its stated reasons.",
    });
    return synthesizeWithClaude(
      {
        request: input.request,
        store: input.store,
        solved: solve(input, blueprint, true, hostStack),
        ...(hostStack ? { hostStack } : {}),
        ...exportOptions(input),
        ...(input.trace ? { trace: input.trace } : {}),
      },
      { client: this.client, model: this.model, maxIterations: this.maxIterations },
    );
  }

  async patchNode(input: PatchNodeInput): Promise<ComposeResult> {
    const blueprint = blueprintFromPatch(
      input.previousUiIr,
      input.request,
      input.targetNodeId,
      input.changes,
      input.previousOutput,
    );
    tracePatchPlan(input, blueprint);
    const hostStack = resolveHostStack(input);
    return synthesizeWithClaude(
      {
        request: input.request,
        store: input.store,
        solved: solve(input, blueprint, false, hostStack),
        ...(hostStack ? { hostStack } : {}),
        ...exportOptions(input),
        ...(input.trace ? { trace: input.trace } : {}),
        patch: {
          targetNodeId: input.targetNodeId,
          changes: input.changes,
          previousUiIr: input.previousUiIr,
          previousOutput: input.previousOutput,
        },
      },
      { client: this.client, model: this.model, maxIterations: this.maxIterations },
    );
  }
}
