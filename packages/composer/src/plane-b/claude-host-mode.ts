import type { PrivateBundleClosure, RegistryStore } from "@uiux-agent/core";
import type { GenerateUiRequest, HostStackProfile, PublicComponentContract } from "@uiux-agent/schema";
import { compileHostedPreviewBundle } from "../bundler.js";
import type { HostBundleInput } from "../host-bundle.js";
import { traceHostMountRendering } from "../trace/host-rendering.js";
import type { GenerationTraceRecorder } from "../trace/recorder.js";
import { checkBundleForVaultLeak } from "./bundle-gate.js";
import type { SolvedBlueprint } from "./compat-solver.js";
import { prepareHostStack, type HostExportMode, type HostFallback, type HostPreparedComponent } from "./host-runtime.js";
import { HOST_RUNTIME_IMPORT, buildHostSlotHtml, hostSlotPlaceholder, type HostSlotSpec } from "./host-slots.js";
import { mountContent } from "./mount-copy.js";

/**
 * Host mount mode for Claude synthesis: the server prepares the mother
 * components exactly as deterministic mode does, proves they compile on their
 * own, and hands the model one fixed slot per mounted node. Any failure turns
 * the mode off, so the model writes every node itself.
 */
export interface ClaudeHostMode {
  bundle: HostBundleInput;
  /** Closure of every mounted component, for the compiled-bundle leak gate. */
  closure: PrivateBundleClosure;
  slots: HostSlotSpec[];
  fallbacks: HostFallback[];
  tailwind: boolean;
  /** Mounted components, for the Level-2 host export. */
  components: Map<string, HostPreparedComponent>;
}

export interface ClaudeHostInput {
  namespace: string;
  store: RegistryStore;
  solved: SolvedBlueprint;
  pageTitle: string;
  lang: string;
  nodeOverrides?: GenerateUiRequest["nodeOverrides"];
  trace?: GenerationTraceRecorder;
  /** Level-2 host export: mount only components the export may ship. */
  exportMode?: HostExportMode;
  /** Page color scheme, for component libraries with a dark theme. */
  scheme?: "light" | "dark";
}

export interface ClaudeHostPreparation {
  mode: ClaudeHostMode | null;
  /** Why the mode is off; fixed server wording, never compiler text or paths. */
  reason?: string;
  fallbacks: HostFallback[];
}

const PROBE_MODULE = `${HOST_RUNTIME_IMPORT}
export function mountApp(root: HTMLElement): void {
  mountHostNodes(root);
}
`;

/** Compile the mount runtime and mother sources alone; "ok" proves later G1 errors are the model's own. */
async function probeHostBundle(bundle: HostBundleInput, closure: PrivateBundleClosure): Promise<"ok" | "compile" | "leak"> {
  try {
    const probe = await compileHostedPreviewBundle({ title: "probe", designRationale: "probe", usedCapabilities: [], css: "", appModuleTs: PROBE_MODULE }, null, { host: bundle });
    return checkBundleForVaultLeak(probe.html, closure).passed ? "ok" : "leak";
  } catch {
    return "compile";
  }
}

export async function prepareClaudeHostMode(input: ClaudeHostInput): Promise<ClaudeHostPreparation> {
  const { solved, trace } = input;
  const nodes = solved.blueprint.nodes;
  const contracts = new Map<string, PublicComponentContract>(solved.contracts.map((contract) => [contract.id, contract]));
  const ids = [...new Set(nodes.map((node) => node.componentId).filter((id) => contracts.has(id)))];
  if (ids.length === 0) {
    trace?.step("synthesis", "host_prepare", "skipped", "No blueprint node uses a library component, so nothing can be mounted.");
    return { mode: null, reason: "no blueprint node uses a library component", fallbacks: [] };
  }
  const closure = input.store.getPrivateBundleClosure(input.namespace, ids);
  const prepared = prepareHostStack({
    nodes,
    contracts,
    closure,
    pageTitle: input.pageTitle,
    pageSummary: solved.blueprint.intentSummary,
    lang: input.lang,
    ...(input.nodeOverrides ? { nodeOverrides: input.nodeOverrides } : {}),
    ...(input.exportMode ? { exportMode: input.exportMode } : {}),
    ...(input.scheme ? { scheme: input.scheme } : {}),
  });
  trace?.step(
    "synthesis",
    "host_prepare",
    "ok",
    `Prepared ${prepared.mounts.size} native mount(s); ${prepared.fallbacks.length} node(s) could not be mounted and are written by the model.`,
  );
  if (!prepared.bundle) {
    return { mode: null, reason: "none of the picked components could be mounted natively", fallbacks: prepared.fallbacks };
  }
  const probe = await probeHostBundle(prepared.bundle, closure);
  // Compiler messages can name private module paths, so the trace only says that it failed.
  trace?.step(
    "compile",
    "host_mount_probe",
    probe === "ok" ? "ok" : probe === "leak" ? "leak_gate_error" : "compile_error",
    probe === "ok"
      ? "The mounted components compile on their own and their bundle is clean."
      : probe === "leak"
        ? "The mounted components' bundle still carried vault metadata, so mounting was turned off."
        : "The mounted components failed to compile on their own, so mounting was turned off.",
  );
  if (probe !== "ok") {
    return {
      mode: null,
      reason: probe === "leak" ? "their compiled bundle still carried vault metadata" : "their bundle failed to compile",
      fallbacks: prepared.fallbacks,
    };
  }
  const slots = nodes.flatMap((node): HostSlotSpec[] => {
    const mount = prepared.mounts.get(node.nodeId);
    return mount ? [{ nodeId: node.nodeId, componentId: node.componentId, kind: mount.kind, slotHtml: buildHostSlotHtml(node.componentId, mount), mount }] : [];
  });
  return {
    mode: { bundle: prepared.bundle, closure, slots, fallbacks: prepared.fallbacks, tailwind: prepared.tailwind, components: prepared.components },
    fallbacks: prepared.fallbacks,
  };
}

/**
 * Model payload fields for host mount mode: component ids, slot placeholders,
 * fixed reasons, and each mount's current content props (generated
 * placeholders or the component's own demo copy, as JSON) for the model to
 * rewrite with vault_write_mount_copy. The model never sees slotHtml; the
 * server swaps each placeholder for it before checking the page.
 */
export function hostModePayload(mode: ClaudeHostMode, hostStack: HostStackProfile | undefined): Record<string, unknown> {
  return {
    ...(hostStack
      ? { hostStack: { framework: hostStack.framework, styleSystem: hostStack.styleSystem ?? null, metaFramework: hostStack.metaFramework } }
      : {}),
    hostMounts: mode.slots.map(({ nodeId, componentId, kind, mount }) => {
      const content = mount ? mountContent(mount) : {};
      return {
        nodeId,
        componentId,
        kind,
        placeholder: hostSlotPlaceholder(nodeId),
        ...(Object.keys(content).length > 0 ? { content, contentSource: mount?.content } : {}),
      };
    }),
    hostFallbacks: mode.fallbacks.map(({ nodeId, componentId, reason }) => ({ nodeId, componentId, reason })),
  };
}

/**
 * Component ids whose source the model may read in host mount mode: only those
 * of nodes it writes itself (fallbacks and nodes without a slot). Mounted
 * components need no source, and reading it pulls the model toward rewriting them.
 */
export function componentIdsToWrite(
  nodes: Array<{ nodeId: string; componentId: string }>,
  mode: ClaudeHostMode,
  allowed: string[],
): string[] {
  const mounted = new Set(mode.slots.map((slot) => slot.nodeId));
  return [...new Set(nodes.filter((node) => !mounted.has(node.nodeId)).map((node) => node.componentId))].filter((id) => allowed.includes(id));
}

export function traceClaudeRendering(trace: GenerationTraceRecorder, preparation: ClaudeHostPreparation, hostStack: HostStackProfile | undefined): void {
  const { mode } = preparation;
  if (mode) {
    traceHostMountRendering(trace, {
      kinds: mode.slots.map((slot) => slot.kind),
      ...(hostStack ? { hostStack } : {}),
      tailwind: mode.tailwind,
      extraReason: "The model writes the page layout, copy and styling around each mount slot, the visible copy inside each mount's content props (same shape, checked by the server), and every node that is not mounted.",
    });
  } else {
    trace.design({
      aspect: "rendering",
      value: "model-written",
      source: "model",
      reason: `A host stack was given, but native mounting is off because ${preparation.reason ?? "it could not be prepared"}, so the model writes every node itself.`,
    });
  }
  for (const fallback of preparation.fallbacks) {
    trace.note(`Node ${fallback.nodeId} (${fallback.componentId}) is written by the model because ${fallback.reason}.`);
  }
}
