import Anthropic from "@anthropic-ai/sdk";
import { betaZodTool } from "@anthropic-ai/sdk/helpers/beta/zod";
import type { RegistryStore } from "@uiux-agent/core";
import type {
  GenerateUiRequest,
  HostStackProfile,
  SessionPatchChanges,
  SynthesizedUiOutput,
  UiIr,
} from "@uiux-agent/schema";
import { z } from "zod";
import { buildDesignBrief, resolveHtmlLang, resolveRequestTheme } from "../design-brief.js";
import { buildTracedHostExport, hostExportMode } from "../export/synth-export.js";
import { leakVerdict, type GenerationTraceRecorder } from "../trace/recorder.js";
import type { ComposeResult } from "../types.js";
import { assertBundleClean, checkBundleForVaultLeak } from "./bundle-gate.js";
import { modelRequestPolicy } from "../model-request-policy.js";
import { modelUpstreamError } from "../model-errors.js";
import { drainToolRunner } from "../tool-loop.js";
import { componentIdsToWrite, hostModePayload, prepareClaudeHostMode, traceClaudeRendering, type ClaudeHostMode } from "./claude-host-mode.js";
import {
  HOST_PATCH_PROMPT,
  HOST_SYNTH_PROMPT,
  PATCH_PROMPT,
  PATCH_SUBMIT_TOOL,
  SYNTH_PROMPT,
  SYNTH_SUBMIT_TOOL,
  SYNTH_WRITE_CSS_TOOL,
  SYNTH_WRITE_MODULE_TOOL,
  deliveryNudge,
} from "./claude-prompts.js";
import { requestScheme } from "./library-theme.js";
import { SubmitPipeline, throwHostMountError, throwLeakGateError, throwPatchIntegrityError } from "./claude-submit.js";
import { nodePatchSubmitTool, synthesisDraftTools, synthesisSubmitTool } from "./claude-submit-tools.js";
import type { SolvedBlueprint } from "./compat-solver.js";
import { hasHostRuntimeImport, collapseHostSlots, collapseNodeMounts, hostSlotPlaceholder } from "./host-slots.js";
import { adoptPreviousMountCopy, mountContent, mountCopyTool } from "./mount-copy.js";
import { checkOutputForVaultLeak, collectPrivatePaths } from "./leak-gate.js";
import { extractScopedNodeCss } from "./scoped-css.js";
import { extractJsxNodeFragments, extractStaticNodeFragments } from "./static-markup.js";
import { assertNativeClosure, assertRequiredNative, previousNativeIds, renderingReport } from "./native-policy.js";

export interface ClaudeSynthesisContext {
  request: GenerateUiRequest;
  store: RegistryStore;
  solved: SolvedBlueprint;
  /** Resolved host stack; turns on host mount mode for a new generation. */
  hostStack?: HostStackProfile;
  /** Server-set: the tenant may receive mother source in a Level-2 host export. */
  hostSourceExport?: boolean;
  patch?: {
    targetNodeId: string;
    changes: SessionPatchChanges;
    previousUiIr: UiIr;
    previousOutput: SynthesizedUiOutput | null;
  };
  /** Optional decision-trace recorder; recording never changes the output. */
  trace?: GenerationTraceRecorder;
}

export interface ClaudeSynthesizerOptions {
  client: Anthropic;
  model: string;
  maxIterations: number;
}

type BlueprintNode = SolvedBlueprint["blueprint"]["nodes"][number];

interface PatchContext {
  previousOutput: SynthesizedUiOutput;
  previousNodeHtml: string;
  previousNodeTsx?: string;
  previousNodeCss?: string;
  previousTargetCapability?: SynthesizedUiOutput["usedCapabilities"][number];
}

/** Read the target node's previous HTML, JSX and scoped CSS; refuse when isolation cannot be proven. */
function loadPatchContext(
  namespace: string,
  patch: NonNullable<ClaudeSynthesisContext["patch"]>,
  targetNode: BlueprintNode | undefined,
): PatchContext {
  const { targetNodeId, previousOutput } = patch;
  if (!previousOutput) {
    throwPatchIntegrityError(namespace, targetNodeId, "The previous synthesized output is unavailable, so non-target DOM preservation cannot be proven.");
  }
  const previousHtmlMatches = extractStaticNodeFragments(previousOutput.appModuleTs).get(targetNodeId) ?? [];
  if (previousHtmlMatches.length !== 1) {
    throwPatchIntegrityError(
      namespace,
      targetNodeId,
      `Cannot patch "${targetNodeId}": expected exactly one static rendered fragment in previous output, found ${previousHtmlMatches.length}.`,
    );
  }
  const previousSpecializedPageTsx = previousOutput.specializedPageTsx?.trim() ? previousOutput.specializedPageTsx : undefined;
  let previousNodeTsx: string | undefined;
  if (previousSpecializedPageTsx !== undefined) {
    const previousTsxMatches = extractJsxNodeFragments(previousSpecializedPageTsx).get(targetNodeId) ?? [];
    if (previousTsxMatches.length !== 1) {
      throwPatchIntegrityError(
        namespace,
        targetNodeId,
        `Cannot patch "${targetNodeId}": expected exactly one JSX fragment in previous specializedPageTsx, found ${previousTsxMatches.length}.`,
      );
    }
    previousNodeTsx = previousTsxMatches[0]!.text;
  }
  const previousTargetCapability = targetNode
    ? previousOutput.usedCapabilities.find((cap) => cap.id === targetNode.componentId)
    : undefined;
  const previousScopedCss = extractScopedNodeCss(previousOutput.css, targetNodeId);
  return {
    previousOutput,
    previousNodeHtml: previousHtmlMatches[0]!,
    ...(previousNodeTsx !== undefined ? { previousNodeTsx } : {}),
    ...(previousScopedCss.found && previousScopedCss.body ? { previousNodeCss: previousScopedCss.body } : {}),
    ...(previousTargetCapability ? { previousTargetCapability } : {}),
  };
}

export async function synthesizeWithClaude(
  context: ClaudeSynthesisContext,
  options: ClaudeSynthesizerOptions,
): Promise<ComposeResult> {
  const { request, store, solved, patch, trace, hostStack } = context;
  const namespace = request.namespace;
  const targetNode = patch ? solved.blueprint.nodes.find((node) => node.nodeId === patch.targetNodeId) : undefined;
  const patchContext = patch ? loadPatchContext(namespace, patch, targetNode) : undefined;

  const closureIds = patch
    ? targetNode && solved.resolution.selectedComponentIds.includes(targetNode.componentId)
      ? [targetNode.componentId]
      : []
    : solved.resolution.selectedComponentIds;
  const closure = closureIds.length > 0
    ? store.getPrivateBundleClosure(namespace, closureIds)
    : { components: [], sharedModules: [], mergedExternalDeps: {}, missingInternalDeps: [] };
  const tokens = resolveRequestTheme(request, store.getDesignTokens(namespace));
  const required = patch ? previousNativeIds(patch.previousOutput, patch.previousUiIr.nodes) : undefined;
  assertNativeClosure(request, closure.missingInternalDeps.length,
    patch ? required?.filter(id => id === targetNode?.componentId) : undefined);
  const designBrief = buildDesignBrief(request, tokens);

  if (trace) {
    trace.recordClosure(closure);
    const customizations = request.customizations ?? {};
    for (const [aspect, value] of [
      ["brand colors", customizations.brandColors ? JSON.stringify(customizations.brandColors) : undefined],
      ["tone", customizations.tone],
      ["layout preference", customizations.layoutPreference],
      ["motion intensity", customizations.motionIntensity],
    ] as const) {
      if (value) trace.design({ aspect, value, source: "request", reason: "Passed to the synthesis model as a customization." });
    }
    trace.design({
      aspect: "namespace design tokens",
      value: tokens ? "available to the model and injected as :root CSS variables" : "none configured",
      source: "namespace-tokens",
      reason: tokens ? "The model receives them directly in designTokens; the bundler also injects them." : "No token system for this namespace.",
    });
  }

  // Host mount mode: a new generation follows the host stack; a patch keeps the previous revision's mode.
  const wantsHost = patchContext ? hasHostRuntimeImport(patchContext.previousOutput.appModuleTs) : Boolean(hostStack);
  const exportMode = hostExportMode(request, hostStack, context.hostSourceExport);
  let host: ClaudeHostMode | null = null;
  if (wantsHost) {
    const preparation = await prepareClaudeHostMode({
      namespace,
      store,
      solved,
      pageTitle: request.targetTitle ?? solved.blueprint.title,
      lang: resolveHtmlLang(request),
      ...(request.nodeOverrides ? { nodeOverrides: request.nodeOverrides } : {}),
      scheme: requestScheme({}, tokens),
      ...(trace ? { trace } : {}),
      ...(exportMode ? { exportMode } : {}),
    });
    host = preparation.mode;
    if (host && patchContext) {
      // Keep the copy written in the previous revision, so untouched nodes still match their slots.
      const adopted = adoptPreviousMountCopy(host.slots, patchContext.previousOutput.appModuleTs, collectPrivatePaths(host.closure));
      if (adopted > 0) trace?.note(`Kept the model-written copy of ${adopted} mounted node(s) from the previous revision.`);
    }
    if (patch && !host) {
      throwHostMountError(
        namespace,
        patch.targetNodeId,
        "The previous revision mounts components natively, but they could not be prepared again, so the patch was not applied.",
      );
    }
    if (trace) traceClaudeRendering(trace, preparation, hostStack);
  }
  assertRequiredNative(request, solved.blueprint.nodes, new Set(host?.slots.map(slot => slot.nodeId)), required);

  const pipeline = new SubmitPipeline({
    namespace,
    ...(patch ? { nodeId: patch.targetNodeId } : {}),
    closure,
    tokens,
    gateOptions: {
      lang: designBrief.copyLanguage,
      namespace,
      ...(patch ? { nodeId: patch.targetNodeId } : {}),
      closure: host ? host.closure : closure,
      ...(host ? { host: host.bundle } : {}),
    },
    ...(trace ? { trace } : {}),
    ...(host ? { host: { slots: host.slots, ...(patch ? { nodeIds: [patch.targetNodeId] } : {}) } } : {}),
  });

  // Host mount mode: the model reads source only for the nodes it writes itself; the leak gates keep the full closure.
  const modelClosure = (() => {
    if (!host) return closure;
    const nodes = patch ? (targetNode ? [targetNode] : []) : solved.blueprint.nodes;
    const ids = componentIdsToWrite(nodes, host, closureIds);
    if (ids.length === closureIds.length) return closure;
    return ids.length > 0
      ? store.getPrivateBundleClosure(namespace, ids)
      : { components: [], sharedModules: [], mergedExternalDeps: {}, missingInternalDeps: [] };
  })();
  const readClosureTool = modelClosure.components.length > 0 || modelClosure.sharedModules.length > 0 ? betaZodTool({
    name: "vault_read_component_bundle",
    description: host
      ? "Read the private source of the components you write yourself (nodes without a hostMounts entry). Mounted components need no source and are not included."
      : "Read the allowlisted private dependency closure selected by the compatibility solver.",
    inputSchema: z.object({}),
    eager_input_streaming: true,
    run: async () => {
      trace?.step("closure", "vault_read_component_bundle", "ok", `Model read the private closure (${modelClosure.components.length} component(s), ${modelClosure.sharedModules.length} shared module(s)).`);
      return JSON.stringify(modelClosure);
    },
  }) : null;
  const readTokensTool = betaZodTool({
    name: "vault_read_design_tokens",
    description: "Compatibility read of designTokens already included in the request. Use the attached tokens; do not call just to retrieve them again.",
    inputSchema: z.object({}),
    eager_input_streaming: true,
    run: async () => {
      trace?.step("synthesis", "vault_read_design_tokens", "ok", tokens ? "Model read the namespace design tokens." : "Model asked for design tokens; none are configured.");
      return JSON.stringify(tokens ?? {});
    },
  });

  const submitTool = patch && patchContext
    ? nodePatchSubmitTool(pipeline, {
        namespace,
        targetNodeId: patch.targetNodeId,
        changes: patch.changes,
        previousUiIr: patch.previousUiIr,
        previousOutput: patchContext.previousOutput,
        requiresNodeTsx: patchContext.previousNodeTsx !== undefined,
      })
    : synthesisSubmitTool(pipeline, solved.blueprint);

  const targetSlot = patch ? host?.slots.find((slot) => slot.nodeId === patch.targetNodeId) : undefined;
  const userPayload = patch && patchContext
    ? {
        namespace,
        deliveryMode: request.deliveryMode,
        targetNodeId: patch.targetNodeId,
        targetNode,
        changes: patch.changes,
        customizations: request.customizations ?? {},
        designBrief,
        designTokens: tokens,
        previousNodeHtml: !host
          ? patchContext.previousNodeHtml
          : targetSlot
            ? collapseNodeMounts(collapseHostSlots(patchContext.previousNodeHtml, host.slots), targetSlot.nodeId)
            : collapseHostSlots(patchContext.previousNodeHtml, host.slots),
        ...(patchContext.previousNodeTsx !== undefined ? { previousNodeTsx: patchContext.previousNodeTsx } : {}),
        ...(patchContext.previousNodeCss !== undefined ? { previousNodeCss: patchContext.previousNodeCss } : {}),
        requiresNodeTsx: patchContext.previousNodeTsx !== undefined,
        ...(patchContext.previousTargetCapability ? { previousTargetCapability: patchContext.previousTargetCapability } : {}),
        ...(patchContext.previousOutput.css ? { sharedCssReference: patchContext.previousOutput.css } : {}),
        ...(targetSlot ? { targetHostSlot: hostSlotPlaceholder(targetSlot.nodeId) } : {}),
        ...(targetSlot?.mount && Object.keys(mountContent(targetSlot.mount)).length > 0
          ? { targetHostContent: mountContent(targetSlot.mount) }
          : {}),
      }
    : {
        namespace,
        deliveryMode: request.deliveryMode,
        blueprint: solved.blueprint,
        compatibility: solved.resolution,
        customizations: request.customizations ?? {},
        designBrief,
        designTokens: tokens,
        nodeOverrides: request.nodeOverrides ?? {},
        ...(host ? hostModePayload(host, hostStack) : {}),
      };

  const policy = modelRequestPolicy(options.model);
  const runner = options.client.beta.messages.toolRunner({
    model: options.model,
    max_tokens: 64000,
    max_iterations: options.maxIterations,
    ...policy.params,
    system: patch ? (host ? HOST_PATCH_PROMPT : PATCH_PROMPT) : host ? HOST_SYNTH_PROMPT : SYNTH_PROMPT,
    tools: [
      ...(readClosureTool ? [readClosureTool] : []),
      readTokensTool,
      ...(patch ? [] : synthesisDraftTools(pipeline)),
      ...(host
        ? [mountCopyTool({
            slots: host.slots,
            ...(patch ? { targetNodeId: patch.targetNodeId } : {}),
            privatePaths: collectPrivatePaths(host.closure),
            ...(trace ? { trace } : {}),
          })]
        : []),
      submitTool,
    ],
    messages: [{ role: "user", content: JSON.stringify(userPayload) }],
    stream: true,
  });

  const drained = await drainToolRunner(runner, {
    stopOnDelivery: true,
    forceFinalNudge: policy.forceFinalNudge,
    pendingTool: () => {
      if (pipeline.accepted) return null;
      if (patch) return PATCH_SUBMIT_TOOL;
      if (pipeline.drafts.css === undefined) return SYNTH_WRITE_CSS_TOOL;
      if (pipeline.drafts.appModuleTs === undefined) return SYNTH_WRITE_MODULE_TOOL;
      return SYNTH_SUBMIT_TOOL;
    },
    nudgeText: deliveryNudge,
    onNudge: (tool) => {
      trace?.step("synthesis", "delivery_nudge", "ok", `The model ended a turn without calling a tool, so it was asked once to call ${tool}.`);
    },
  }).catch((error: unknown) => {
    throw modelUpstreamError(error, "SYNTH", namespace) ?? error;
  });
  const { inputTokens, outputTokens, cacheReadInputTokens, fallbackUsed } = drained;
  const servedModel = drained.model ?? options.model;
  // Spec 17: a page that only failed G-MOTHER on its CSS is delivered with the violations removed.
  // Otherwise the last rejection decides the error the caller sees.
  const accepted = pipeline.accepted ?? (await pipeline.salvage()) ?? pipeline.fail();
  const { output: finalOutput, bundle: finalBundle, decisionLog } = accepted;

  // Defense in depth: re-check the exact output that is about to leave Plane B.
  const finalLeak = checkOutputForVaultLeak(finalOutput, closure);
  trace?.step("leak-gate", "final_leak_gate", finalLeak.passed ? "ok" : "leak_gate_error", finalLeak.passed ? "Final output re-checked clean before leaving Plane B." : "Final re-check blocked the output.", { leakGate: leakVerdict(finalLeak) });
  if (!finalLeak.passed) throwLeakGateError(namespace, patch?.targetNodeId);
  if (host) {
    // Blocking: this bundle contains compiled mother source.
    const gate = checkBundleForVaultLeak(finalBundle.html, host.closure);
    trace?.step(
      "leak-gate",
      "bundle_gate",
      gate.passed ? "ok" : "leak_gate_error",
      gate.passed
        ? "Compiled bundle carries no vault markers, vault metadata keys or private file paths."
        : `Compiled bundle was blocked: ${gate.findings.join(" ")}`,
    );
    assertBundleClean(finalBundle.html, host.closure, namespace);
  }

  const usage = { model: servedModel, inputTokens, outputTokens, cacheReadInputTokens, fallbackUsed };
  if (trace) {
    trace.recordComponents({
      namespace,
      store,
      solved: solved.blueprint,
      contracts: solved.contracts,
      explicitIds: new Set(request.componentIds ?? []),
      closure,
    });
    // The decision log is stored internally, so it gets the same leak check as output.
    const logLeak = decisionLog ? checkOutputForVaultLeak(decisionLog, closure) : undefined;
    trace.recordModelRationale(finalOutput.designRationale, logLeak?.passed ? decisionLog : undefined, Boolean(logLeak && !logLeak.passed));
    if (!decisionLog) trace.note("The model did not return a decisionLog, so only its short designRationale explains its choices.");
    trace.recordOutput(finalOutput, finalBundle, usage);
  }
  const hostExport = exportMode && host && hostStack
    ? buildTracedHostExport({
        request,
        hostStack,
        output: finalOutput,
        tokens,
        components: host.components,
        closure: host.closure,
        lang: resolveHtmlLang(request),
      }, trace)
    : undefined;
  return {
    output: finalOutput,
    bundle: finalBundle,
    blueprint: solved.blueprint,
    compatibility: solved.resolution,
    rendering: renderingReport(request, solved.blueprint, finalOutput, new Set(host?.slots.map(slot => slot.nodeId)), Boolean(patch)),
    usage,
    ...(hostExport ? { hostExport } : {}),
  };
}
