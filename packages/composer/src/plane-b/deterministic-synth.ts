import type { RegistryStore } from "@uiux-agent/core";
import type {
  GenerateUiRequest,
  DesignTokenSystem,
  HostStackProfile,
  PublicComponentContract,
  SynthesizedUiOutput,
} from "@uiux-agent/schema";
import { SynthesizedUiOutputSchema } from "@uiux-agent/schema";
import { resolveHtmlLang, resolveRequestTheme } from "../design-brief.js";
import { buildTracedHostExport, hostExportMode } from "../export/synth-export.js";
import { checkMotherIntegrity, motherIntegrityError } from "../gates/g-mother.js";
import { isG2Error, runTier1Gates } from "../gates/run-tier1.js";
import type { GateIssue } from "../gates/g2-script-rules.js";
import type { ComposeResult } from "../types.js";
import { traceHostMountRendering } from "../trace/host-rendering.js";
import { leakVerdict, type GenerationTraceRecorder } from "../trace/recorder.js";
import { assertBundleClean, checkBundleForVaultLeak } from "./bundle-gate.js";
import type { SolvedBlueprint } from "./compat-solver.js";
import { buildHostAppModule, buildHostCss, escapeHtml, safeClass } from "./host-page.js";
import { prepareHostStack, type PreparedHostStack } from "./host-runtime.js";
import { requestScheme } from "./library-theme.js";
import { checkOutputForVaultLeak } from "./leak-gate.js";
import { assertNativeClosure, assertRequiredNative, renderingReport, requiredNativeIds } from "./native-policy.js";

const BRAND_VARIABLES = { primary: "--accent-primary", accent: "--accent-secondary", surface: "--surface-canvas" } as const;

const CONTENT_NOTES = {
  demo: "literal prop values from the component's own demo example, unchanged.",
  placeholder: "no demo example of the component gave usable values, so its required props hold neutral placeholder copy; optional props keep the component's own defaults. Claude mode writes real copy.",
  defaults: "nothing was filled in; the component renders with its own defaults.",
  html: "the component's own markup and text, with the page headline and summary in its headline slots.",
} as const;

interface RenderingTrace {
  hostStack?: HostStackProfile;
  /** Host preparation, null when it was not attempted. */
  host: PreparedHostStack | null;
  /** Whether the shipped bundle mounts mother components natively. */
  active: boolean;
  hostBuildFailed: boolean;
}

function traceRendering(trace: GenerationTraceRecorder, rendering: RenderingTrace): void {
  const { host, active } = rendering;
  if (active && host) {
    traceHostMountRendering(trace, {
      kinds: [...host.mounts.values()].map((mount) => mount.kind),
      ...(rendering.hostStack ? { hostStack: rendering.hostStack } : {}),
      tailwind: host.tailwind,
    });
    for (const fallback of host.fallbacks) {
      trace.note(`Node ${fallback.nodeId} (${fallback.componentId}) is drawn as the template card because ${fallback.reason}.`);
    }
    for (const [nodeId, mount] of host.mounts) {
      trace.note(`Node ${nodeId} content: ${CONTENT_NOTES[mount.kind === "html" ? "html" : mount.content]}`);
    }
    return;
  }
  const why = rendering.hostBuildFailed
    ? "The host-stack bundle failed to compile, so every node fell back to the template card."
    : rendering.hostStack
      ? "A host stack was given, but none of the picked components could be mounted natively, so every node is the template card."
      : "No host stack was given, so deterministic mode renders every node as the same token-styled card (title, summary, chips). It does not reproduce each component's own visual design or motion, which is the main reason this mode looks generic.";
  trace.design({ aspect: "rendering", value: "deterministic template", source: "default", reason: why });
  trace.note("Deterministic template: every node is drawn as the same generic card, so the picked components' own visuals and motion are not reproduced. Pass hostStack to mount them natively, or use Claude mode to adapt their real design.");
  for (const fallback of host?.fallbacks ?? []) {
    trace.note(`Node ${fallback.nodeId} (${fallback.componentId}) could not be mounted because ${fallback.reason}.`);
  }
}

function traceDeterministicDesign(request: GenerateUiRequest, trace: GenerationTraceRecorder, tokens: DesignTokenSystem | null, hasNamespaceTokens: boolean, rendering: RenderingTrace): void {
  const brand = request.customizations?.brandColors ?? {};
  for (const key of ["primary", "accent", "surface"] as const) {
    const value = tokens?.cssRootVariables[BRAND_VARIABLES[key]] ?? { primary: "#6366f1", accent: "#22d3ee", surface: "#0c101a" }[key];
    const requested = brand[key]?.trim() === value;
    trace.design({
      aspect: `brand ${key} color`,
      value,
      source: requested ? "request" : hasNamespaceTokens ? "namespace-tokens" : "default",
      reason: requested
        ? `customizations.brandColors.${key} was provided.`
        : "Resolved from namespace tokens and request surface mode, with safe defaults for missing values.",
    });
  }
  trace.design({
    aspect: "namespace design tokens",
    value: hasNamespaceTokens ? "injected as :root CSS variables" : "none configured",
    source: "namespace-tokens",
    reason: hasNamespaceTokens
      ? "The bundler serializes the request-local effective namespace tokens before the page CSS."
      : tokens ? "The request-local palette is injected." : "The namespace has no token system, so CSS fallbacks apply.",
  });
  traceRendering(trace, rendering);
  if (request.customizations?.motionIntensity) {
    trace.design({
      aspect: "motion intensity",
      value: request.customizations.motionIntensity,
      source: "request",
      reason: rendering.active
        ? "Requested, but mounted components keep their own motion; motion intensity is not mapped onto them yet."
        : "Requested, but the deterministic template ignores motion intensity (only the pointer spotlight and density toggle are rendered).",
    });
  }
  if (request.customizations?.tone || request.customizations?.layoutPreference) {
    trace.note("tone can select the request surface mode; deterministic layout is not customized by tone/layoutPreference.");
  }
}

function nodeMarkup(node: SolvedBlueprint["blueprint"]["nodes"][number]): string {
  const details = [
    node.variant ? `Variant: ${node.variant}` : "",
    node.instructions ?? "",
    `Routing: ${node.strategy}`,
  ].filter(Boolean);
  return `<section class="uiux-node card region-${safeClass(node.region)} variant-${safeClass(node.variant ?? "default")}" data-uiux-node="${escapeHtml(node.nodeId)}" data-component-id="${escapeHtml(node.componentId)}"><div class="node-kicker">${escapeHtml(node.region)} · ${escapeHtml(node.strategy)}</div><h2>${escapeHtml(node.title)}</h2><p>${escapeHtml(node.summary)}</p>${details.length ? `<div class="chips">${details.map((detail) => `<span class="chip">${escapeHtml(detail)}</span>`).join("")}</div>` : ""}</section>`;
}

function buildAppModule(
  request: GenerateUiRequest,
  solved: SolvedBlueprint,
  title: string,
): string {
  const blueprint = solved.blueprint;
  const markup = `<main class="stage layout-${safeClass(blueprint.layoutArchetype)}"><div class="container"><header class="hero"><span class="badge">UIUX Cloud · ${escapeHtml(blueprint.layoutArchetype)}</span><h1>${escapeHtml(title)}</h1><p>${escapeHtml(blueprint.intentSummary)}</p></header><div class="toolbar"><input class="search-input" type="search" aria-label="Filter UI nodes" placeholder="Filter interactive modules (Cmd/Ctrl+K)..."/><button class="toggle-btn" type="button">Toggle Density</button></div><div class="node-layout">${blueprint.nodes.map(nodeMarkup).join("")}</div></div></main>`;
  return `
const MARKUP = ${JSON.stringify(markup)};
export function mountApp(root: HTMLElement): void {
  root.innerHTML = MARKUP;
  const stage = root.querySelector("main");
  if (!(stage instanceof HTMLElement)) return;
  const input = stage.querySelector(".search-input");
  const toggle = stage.querySelector(".toggle-btn");
  const nodes = Array.from(stage.querySelectorAll(".uiux-node"));
  let compact = false;
  const filter = () => {
    const query = input instanceof HTMLInputElement ? input.value.trim().toLowerCase() : "";
    for (const element of nodes) {
      if (!(element instanceof HTMLElement)) continue;
      element.hidden = Boolean(query) && !(element.textContent ?? "").toLowerCase().includes(query);
    }
  };
  input?.addEventListener("input", filter);
  toggle?.addEventListener("click", () => {
    compact = !compact;
    stage.classList.toggle("is-compact", compact);
  });
  for (const element of nodes) {
    if (!(element instanceof HTMLElement)) continue;
    element.addEventListener("pointermove", (event: PointerEvent) => {
      const rect = element.getBoundingClientRect();
      element.style.setProperty("--mx", (event.clientX - rect.left) + "px");
      element.style.setProperty("--my", (event.clientY - rect.top) + "px");
    });
  }
  window.addEventListener("keydown", (event: KeyboardEvent) => {
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
      event.preventDefault();
      if (input instanceof HTMLInputElement) input.focus();
    }
  });
}
`;
}

function buildCss(): string {
  const primary = "var(--accent-primary, #6366f1)";
  const accent = "var(--accent-secondary, var(--accent-cyan, #22d3ee))";
  const surface = "var(--surface-canvas, #0c101a)";
  return `
:root { --brand-primary: ${primary}; --brand-accent: ${accent}; --brand-surface: ${surface}; }
.stage { min-height:100vh; padding:48px 24px 80px; background:radial-gradient(900px circle at 20% -10%,color-mix(in srgb,var(--brand-primary) 26%,transparent),transparent 60%),var(--brand-surface); }
.container { max-width:1180px; margin:0 auto; }
.hero { display:flex; flex-direction:column; gap:16px; margin-bottom:30px; }
.hero h1 { margin:0; font-size:clamp(30px,5vw,54px); line-height:1.08; letter-spacing:-.03em; }
.hero p { margin:0; max-width:72ch; color:var(--text-secondary, rgba(245,247,251,.75)); line-height:1.65; }
.badge,.node-kicker { color:var(--brand-accent); font-size:11px; letter-spacing:.08em; text-transform:uppercase; }
.toolbar { display:flex; flex-wrap:wrap; gap:12px; margin-bottom:24px; }
.search-input { flex:1 1 240px; padding:12px 14px; border-radius:12px; border:1px solid rgba(255,255,255,.14); background:rgba(255,255,255,.04); color:inherit; }
.toggle-btn { padding:10px 16px; border:0; border-radius:12px; background:linear-gradient(135deg,var(--brand-primary),var(--brand-accent)); color:#05070d; font-weight:700; cursor:pointer; }
.node-layout { display:grid; grid-template-columns:repeat(12,minmax(0,1fr)); gap:18px; }
.uiux-node { grid-column:span 6; position:relative; padding:24px; border-radius:18px; border:1px solid rgba(255,255,255,.1); background:rgba(255,255,255,.035); overflow:hidden; }
.uiux-node.region-hero,.uiux-node.region-main { grid-column:span 12; }
.layout-dashboard .uiux-node.region-grid,.layout-workspace .uiux-node.region-grid { grid-column:span 4; }
.layout-landing .uiux-node.region-hero { min-height:300px; display:flex; flex-direction:column; justify-content:center; }
.layout-form-flow .node-layout { max-width:760px; margin:auto; }
.uiux-node::before { content:""; position:absolute; inset:0; opacity:0; pointer-events:none; background:radial-gradient(320px circle at var(--mx,50%) var(--my,50%),color-mix(in srgb,var(--brand-accent) 22%,transparent),transparent 65%); transition:opacity .2s; }
.uiux-node:hover::before { opacity:1; }
.uiux-node h2 { margin:8px 0; font-size:22px; }
.uiux-node p { color:var(--text-secondary, rgba(245,247,251,.72)); line-height:1.6; }
.uiux-node.variant-compact { padding:14px; }
.uiux-node.variant-elevated { box-shadow:0 20px 60px color-mix(in srgb,var(--brand-primary) 20%,transparent); }
.is-compact .uiux-node { padding:14px; }
.chips { display:flex; flex-wrap:wrap; gap:7px; margin-top:16px; }
.chip { padding:4px 9px; border-radius:999px; background:rgba(255,255,255,.08); font-size:11px; }
[hidden] { display:none !important; }
@media(max-width:760px) { .uiux-node,.layout-dashboard .uiux-node.region-grid,.layout-workspace .uiux-node.region-grid { grid-column:span 12; } }
`;
}

function specializedPage(title: string, solved: SolvedBlueprint): string {
  const sections = solved.blueprint.nodes.map((node) => {
    const details = [
      node.variant ? `Variant: ${node.variant}` : "",
      node.instructions ?? "",
    ].filter(Boolean);
    return `<section data-uiux-node=${JSON.stringify(node.nodeId)} className="uiux-node variant-${safeClass(node.variant ?? "default")}"><h2>{${JSON.stringify(node.title)}}</h2><p>{${JSON.stringify(node.summary)}}</p>${details.map((detail) => `<span className="node-detail">{${JSON.stringify(detail)}}</span>`).join("")}</section>`;
  }).join("\n");
  return `export function SynthesizedPage() {\n  return (<main className="stage"><h1>{${JSON.stringify(title)}}</h1>${sections}</main>);\n}\n`;
}

export async function synthesizeDeterministic(
  request: GenerateUiRequest,
  store: RegistryStore,
  solved: SolvedBlueprint,
  trace?: GenerationTraceRecorder,
  hostStack?: HostStackProfile,
  options: { hostSourceExport?: boolean; nativeRequiredIds?: string[]; isPatch?: boolean } = {},
): Promise<ComposeResult> {
  const exportMode = hostExportMode(request, hostStack, options.hostSourceExport);
  const contractById = new Map(solved.contracts.map((contract) => [contract.id, contract]));
  const realIds = solved.blueprint.nodes
    .map((node) => node.componentId)
    .filter((id) => contractById.has(id));
  const closure = realIds.length > 0 ? store.getPrivateBundleClosure(request.namespace, realIds) : null;
  const required = options.nativeRequiredIds ?? requiredNativeIds(request);
  const requiredClosure = options.isPatch && required.length && (required.length !== new Set(realIds).size || required.some(id => !realIds.includes(id)))
    ? store.getPrivateBundleClosure(request.namespace, required) : closure;
  assertNativeClosure(request, requiredClosure?.missingInternalDeps.length ?? 0, required);
  const title = request.targetTitle ?? solved.blueprint.title;
  const htmlLang = resolveHtmlLang(request);
  const namespaceTokens = store.getDesignTokens(request.namespace);
  const tokens = resolveRequestTheme(request, namespaceTokens);
  const host = hostStack && closure
    ? prepareHostStack({
      nodes: solved.blueprint.nodes,
      contracts: contractById,
      closure,
      pageTitle: title,
      pageSummary: solved.blueprint.intentSummary,
      lang: htmlLang,
      ...(request.nodeOverrides ? { nodeOverrides: request.nodeOverrides } : {}),
      scheme: requestScheme({}, tokens),
      ...(exportMode ? { exportMode } : {}),
    })
    : null;

  const buildOutput = (active: PreparedHostStack | null): SynthesizedUiOutput => {
    const usedCapabilities = solved.blueprint.nodes.flatMap((node) => {
      const contract: PublicComponentContract | undefined = contractById.get(node.componentId);
      if (!contract) return [];
      const sourceCount = closure?.components.find((vault) => vault.id === contract.id)?.sourceFiles.length ?? 0;
      const mount = active?.mounts.get(node.nodeId);
      return [{
        id: contract.id,
        name: node.title,
        adaptations: [
          `Blueprint ${node.region} / ${node.strategy}${node.variant ? ` / ${node.variant}` : ""}`,
          `Activated ${contract.interactionPrimitives.slice(0, 3).join(", ") || "semantic interactions"}`,
          `Resolved private closure (${sourceCount} source files, ${closure?.sharedModules.length ?? 0} shared modules)`,
          ...(mount ? [`Mounted natively in the hosted preview (${mount.kind} runtime, own styles and motion)`] : []),
        ],
      }];
    });
    return SynthesizedUiOutputSchema.parse({
      title,
      designRationale: active
        ? `Planned ${solved.blueprint.layoutArchetype} with ${solved.blueprint.nodes.length} blueprint nodes; mounted ${active.mounts.size} mother component(s) natively for the ${hostStack?.framework ?? "host"} stack and unified them with token theming.`
        : `Planned ${solved.blueprint.layoutArchetype} with ${solved.blueprint.nodes.length} blueprint nodes; applied compatibility decisions and unified token theming.`,
      usedCapabilities,
      // Branding is already supplied once by the resolved token system. Never
      // interpolate untrusted request colors again in the page stylesheet.
      css: active ? buildHostCss({ ...request, customizations: { ...request.customizations, brandColors: {} } }) : buildCss(),
      appModuleTs: active
        ? buildHostAppModule(solved, title, active.mounts, htmlLang)
        : buildAppModule(request, solved, title),
      ...(request.deliveryMode === "specialized-export" ? { specializedPageTsx: specializedPage(title, solved) } : {}),
    });
  };

  let active = host?.bundle ? host : null;
  assertRequiredNative(request, solved.blueprint.nodes, new Set(active?.mounts.keys()), required);
  let output = buildOutput(active);
  if (active) {
    // G-MOTHER: the generated shell must place mother components without restyling them.
    const issues = checkMotherIntegrity(output.css, output.appModuleTs, { source: "server" });
    trace?.step(
      "compile",
      "g_mother",
      issues.length === 0 ? "ok" : "gate_error",
      issues.length === 0
        ? "The page shell places every mother component without restyling it (G-MOTHER)."
        : `G-MOTHER blocked the page shell (${[...new Set(issues.map((item) => item.ruleId))].join(", ")}).`,
      issues.length === 0 ? {} : { violations: issues.map((item) => `${item.selector ?? "markup"}: ${item.ruleId}`) },
    );
    if (issues.length > 0) throw motherIntegrityError(request.namespace, issues);
  }
  if (trace) {
    trace.recordComponents({
      namespace: request.namespace,
      store,
      solved: solved.blueprint,
      contracts: solved.contracts,
      explicitIds: new Set(request.componentIds ?? []),
      closure,
    });
    if (closure) trace.recordClosure(closure);
    trace.step(
      "synthesis",
      active ? "render_host_stack" : "render_template",
      "ok",
      active
        ? `Mounted ${active.mounts.size} of ${solved.blueprint.nodes.length} node(s) natively; ${solved.blueprint.nodes.length - active.mounts.size} use the template card.`
        : `Rendered ${solved.blueprint.nodes.length} node(s) with the deterministic template.`,
    );
  }

  let bundle: ComposeResult["bundle"];
  let hostBuildFailed = false;
  const gateOptions = { lang: htmlLang, namespace: request.namespace, closure };
  // A G2 finding in template output is a generator defect: fail closed, never fall back.
  const traceG2 = (error: unknown): void => {
    if (!isG2Error(error)) return;
    const issues = (error.details.issues ?? []) as GateIssue[];
    trace?.step("compile", "g2_static_scan", "gate_error", `G2 static scan blocked the template output (${issues.map((issue) => issue.ruleId).join(", ")}).`, {
      violations: issues.map((issue) => `${issue.field}: ${issue.ruleId}`),
    });
  };
  try {
    bundle = await runTier1Gates(output, tokens, { ...gateOptions, ...(active?.bundle ? { host: active.bundle } : {}) });
  } catch (error) {
    traceG2(error);
    if (!active || isG2Error(error) || required.length > 0) {
      if (!isG2Error(error)) trace?.step("compile", "esbuild", "compile_error", "The template bundle failed to compile.");
      throw error;
    }
    // Messages can name private module paths, so the trace only says that it failed.
    trace?.step("compile", "esbuild_host", "compile_error", "The host-stack bundle failed to compile; falling back to the template.");
    hostBuildFailed = true;
    active = null;
    output = buildOutput(null);
    try {
      bundle = await runTier1Gates(output, tokens, gateOptions);
    } catch (fallbackError) {
      traceG2(fallbackError);
      if (!isG2Error(fallbackError)) trace?.step("compile", "esbuild", "compile_error", "The template bundle failed to compile.");
      throw fallbackError;
    }
  }
  trace?.step("compile", "g2_static_scan", "ok", "Generated code passed the G2 static security, leak and token scan.");
  if (trace) {
    traceDeterministicDesign(request, trace, tokens, Boolean(namespaceTokens), { ...(hostStack ? { hostStack } : {}), host, active: Boolean(active), hostBuildFailed });
    trace.step("compile", active ? "esbuild_host" : "esbuild", "compiled_ok", `Compiled ${bundle.htmlBytes} bytes of HTML (${bundle.jsBytes} JS, ${bundle.cssBytes} CSS).`);
  }
  if (active && closure) {
    // Blocking: this bundle contains compiled mother source.
    const gate = checkBundleForVaultLeak(bundle.html, closure);
    trace?.step(
      "leak-gate",
      "bundle_gate",
      gate.passed ? "ok" : "leak_gate_error",
      gate.passed
        ? "Compiled bundle carries no vault markers, vault metadata keys or private file paths."
        : `Compiled bundle was blocked: ${gate.findings.join(" ")}`,
    );
    assertBundleClean(bundle.html, closure, request.namespace);
  }
  if (trace) {
    // Informational: the synthesized output itself is generated text, never vault source.
    if (closure) {
      const verdict = leakVerdict(checkOutputForVaultLeak(output, closure));
      trace.step("leak-gate", "leak_gate", verdict.passed ? "ok" : "leak_gate_error", verdict.passed ? "Output shares no private source with the closure." : "Leak gate flagged the template output.", { leakGate: verdict });
    }
    trace.recordOutput(output, bundle);
  }
  const hostExport = exportMode && active && closure && hostStack
    ? buildTracedHostExport({ request, hostStack, output, tokens, components: active.components, closure, lang: htmlLang }, trace)
    : undefined;
  return { output, bundle, blueprint: solved.blueprint, compatibility: solved.resolution,
    rendering: renderingReport(request, solved.blueprint, output, new Set(active?.mounts.keys()), options.isPatch),
    ...(hostExport ? { hostExport } : {}) };
}
