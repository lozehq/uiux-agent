import type { RegistryStore } from "@uiux-agent/core";
import type { GenerateUiRequest, GenerationRendering, HostStackProfile, SynthesizedUiOutput, UiBlueprint } from "@uiux-agent/schema";
import { resolveHtmlLang, resolveRequestTheme } from "../design-brief.js";
import { ComposerError } from "../errors.js";
import { hostExportMode } from "../export/synth-export.js";
import { parseHtmlFragment, type PageNode } from "../export/page-tree.js";
import type { GenerationTraceRecorder } from "../trace/recorder.js";
import { prepareClaudeHostMode } from "./claude-host-mode.js";
import type { SolvedBlueprint } from "./compat-solver.js";
import { requestScheme } from "./library-theme.js";
import { extractStaticNodeFragments } from "./static-markup.js";

type NodeIdentity = Pick<UiBlueprint["nodes"][number], "nodeId" | "componentId">;

export function requiredNativeIds(request: GenerateUiRequest): string[] {
  return request.hostStack ? [...(request.componentIds ?? [])] : [];
}

function nativeRequiredError(request: GenerateUiRequest, componentIds: string[], reason = "native_preparation_failed", missingCount?: number): ComposerError {
  return new ComposerError({
    code: "ERR_SYNTH_NATIVE_REQUIRED", ownerModule: "SYNTH", faultDomain: "compatibility",
    httpStatus: 422, retryable: false,
    message: "Explicit components with a host stack must be included natively. No generated substitution was made.",
    targetRef: { namespace: request.namespace, ...(componentIds.length === 1 ? { componentId: componentIds[0]! } : {}) },
    suggestedAction: "Check the selected assets' offline dependency closure, approved runtime packages and host compatibility. Repair or explicitly choose different components before retrying.",
    issues: missingCount
      ? [{ componentIds, reason, missingDependencyCount: missingCount }]
      : componentIds.map(componentId => ({ componentId, reason })),
  });
}

export function assertNativeClosure(request: GenerateUiRequest, missingCount: number, required = requiredNativeIds(request)): void {
  if (required.length && missingCount) throw nativeRequiredError(request, required, "dependency_closure_incomplete", missingCount);
}

export function assertRequiredNative(
  request: GenerateUiRequest, nodes: NodeIdentity[], nativeNodeIds: Set<string>, required = requiredNativeIds(request),
): void {
  const failed = required.filter(id => {
    const matches = nodes.filter(node => node.componentId === id);
    return !matches.length || matches.some(node => !nativeNodeIds.has(node.nodeId));
  });
  if (failed.length) throw nativeRequiredError(request, failed);
}

/** Prove pinned assets compile before spending a planning model request. No source enters public diagnostics. */
export async function preflightRequiredNative(input: {
  request: GenerateUiRequest; store: RegistryStore; solved: SolvedBlueprint; hostStack: HostStackProfile;
  hostSourceExport?: boolean; trace?: GenerationTraceRecorder;
}): Promise<void> {
  const required = requiredNativeIds(input.request);
  if (!required.length) return;
  const closure = input.store.getPrivateBundleClosure(input.request.namespace, required);
  assertNativeClosure(input.request, closure.missingInternalDeps.length);
  const exportMode = hostExportMode(input.request, input.hostStack, input.hostSourceExport);
  const tokens = resolveRequestTheme(input.request, input.store.getDesignTokens(input.request.namespace));
  const prepared = await prepareClaudeHostMode({
    namespace: input.request.namespace, store: input.store, solved: input.solved,
    pageTitle: input.request.targetTitle ?? input.solved.blueprint.title, lang: resolveHtmlLang(input.request),
    ...(input.request.nodeOverrides ? { nodeOverrides: input.request.nodeOverrides } : {}),
    scheme: requestScheme({}, tokens), ...(exportMode ? { exportMode } : {}),
  });
  assertRequiredNative(input.request, input.solved.blueprint.nodes, new Set(prepared.mode?.slots.map(slot => slot.nodeId)));
  input.trace?.step("request", "native_preflight", "ok", `All ${required.length} pinned component(s) passed native preparation and compilation before model planning. Browser behavior is not verified by this check.`);
}

function hasMount(nodes: PageNode[], componentId: string): boolean {
  return nodes.some(node => node.type === "element" && (
    (node.attrs.some(a => a.name === "data-uiux-mount")
      && node.attrs.some(a => a.name === "data-component-id" && a.value === componentId))
    || hasMount(node.children, componentId)
  ));
}

/** Use actual static mount slots, not the model's adaptations string or the list of prepared modules. */
export function nativeNodesInOutput(output: SynthesizedUiOutput | null, nodes: NodeIdentity[]): Set<string> {
  const found = new Set<string>();
  if (!output) return found;
  const fragments = extractStaticNodeFragments(output.appModuleTs);
  for (const node of nodes) {
    const matches = fragments.get(node.nodeId) ?? [];
    if (matches.length === 1 && hasMount(parseHtmlFragment(matches[0]!), node.componentId)) found.add(node.nodeId);
  }
  return found;
}

export function previousNativeIds(output: SynthesizedUiOutput | null, nodes: NodeIdentity[]): string[] {
  const native = nativeNodesInOutput(output, nodes);
  return [...new Set(nodes.filter(node => native.has(node.nodeId)).map(node => node.componentId))];
}

export function renderingReport(
  request: GenerateUiRequest, blueprint: UiBlueprint, output: SynthesizedUiOutput,
  prepared: Set<string>, isPatch = false,
): GenerationRendering {
  const actual = nativeNodesInOutput(output, blueprint.nodes);
  return {
    target: "hosted-preview",
    policy: isPatch ? (actual.size ? "preserve-native" : "generated")
      : requiredNativeIds(request).length ? "required-native" : request.hostStack ? "best-effort" : "generated",
    evidence: "compiled", runtimeVerification: "not-performed",
    nodes: blueprint.nodes.map(node => {
      const native = actual.has(node.nodeId) && prepared.has(node.nodeId);
      return {
        nodeId: node.nodeId, componentId: node.componentId,
        mode: native ? "native" : "generated",
        selectionSource: isPatch ? "previous-session" : request.componentIds?.includes(node.componentId) ? "caller-pinned" : "planner",
        ...(!native ? { reason: node.strategy === "create" ? "planned-generation" as const
          : !request.hostStack ? "no-host-stack" as const
          : prepared.has(node.nodeId) ? "native-slot-absent" as const : "native-preparation-unavailable" as const } : {}),
      };
    }),
  };
}
