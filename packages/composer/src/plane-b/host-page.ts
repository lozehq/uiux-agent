import type { GenerateUiRequest } from "@uiux-agent/schema";
import type { SolvedBlueprint } from "./compat-solver.js";
import { displayTitle, type HostNodeMount } from "./host-runtime.js";
import { buildHostSlotHtml, escapeHtml, HOST_RUNTIME_IMPORT } from "./host-slots.js";

export { escapeHtml } from "./host-slots.js";

/**
 * Page shell for host-stack synthesis (spec 16, mother-first). Mother
 * components are placed, never restyled: the shell only orders the sections
 * and spaces them. It sets no card chrome, visible heading bar or text styles
 * around a mount, and every class it styles is a `uiux-` class of its own, so
 * the G-MOTHER gate can prove nothing reaches inside a component. Section
 * titles stay for screen readers only. A node that cannot be mounted is drawn
 * as a token-styled filler card that follows the namespace design tokens.
 */
type BlueprintNode = SolvedBlueprint["blueprint"]["nodes"][number];

export function safeClass(value: string): string {
  return value.toLowerCase().replaceAll(/[^a-z0-9_-]+/g, "-").replace(/^-|-$/g, "") || "default";
}

/** Page order of regions: bars first, then the hero, the body sections, the footer last. */
const REGION_ORDER: Record<string, number> = { header: 0, toolbar: 1, hero: 2, main: 3, grid: 4, detail: 5, sidebar: 6, footer: 9 };

/** A mount whose open state starts false (command palette, dialog): it shows only its trigger. */
export function isClosedOverlay(mount: HostNodeMount | undefined): boolean {
  return Boolean(mount?.spec.controlled.some((entry) => !entry.initial));
}

/**
 * A toolbar component that renders open (a command search box) would sit over
 * the page as a full panel. The shell folds it behind one trigger button in the
 * action bar; the component inside is the same mount, unchanged.
 */
export function hostDisclosureMarkup(node: BlueprintNode, mount: HostNodeMount, lang: string): string {
  const zh = lang.toLowerCase().startsWith("zh");
  const search = /command|search|palette|spotlight|finder/i.test(`${node.componentId} ${node.title}`);
  const label = search ? (zh ? "搜索" : "Search") : displayTitle(node.title, lang);
  return `<details class="uiux-host-disclosure"><summary class="uiux-host-trigger">${escapeHtml(label)}</summary><div class="uiux-host-popover">${hostNodeMarkup(node, mount, lang)}</div></details>`;
}

export function hostNodeMarkup(node: BlueprintNode, mount: HostNodeMount, lang: string): string {
  return `<section class="uiux-node uiux-host uiux-region-${safeClass(node.region)}" data-uiux-node="${escapeHtml(node.nodeId)}" data-component-id="${escapeHtml(node.componentId)}" aria-label="${escapeHtml(displayTitle(node.title, lang))}"><header class="uiux-node-head uiux-sr-only"><h2 class="uiux-node-title">${escapeHtml(displayTitle(node.title, lang))}</h2><p class="uiux-node-summary">${escapeHtml(node.summary)}</p></header>${buildHostSlotHtml(node.componentId, mount)}</section>`;
}

/** Filler for a node with no mounted mother component, drawn from the design tokens. */
export function hostCardMarkup(node: BlueprintNode, lang: string): string {
  const attrs = `data-uiux-node="${escapeHtml(node.nodeId)}" data-component-id="${escapeHtml(node.componentId)}"`;
  const zh = lang.toLowerCase().startsWith("zh");
  if (node.componentId === "custom/footer") {
    return `<footer class="uiux-node uiux-filler-footer uiux-region-footer" ${attrs}><span class="uiux-filler-footer-name">${escapeHtml(displayTitle(node.title, lang))}</span><span class="uiux-filler-footer-note">${zh ? "保留所有权利" : "All rights reserved"}</span></footer>`;
  }
  if (node.componentId === "custom/cta") {
    const action = zh ? "开始使用" : "Get started";
    return `<section class="uiux-node uiux-card uiux-filler-cta uiux-region-${safeClass(node.region)}" ${attrs}><h2 class="uiux-card-title">${escapeHtml(displayTitle(node.title, lang))}</h2>${node.summary ? `<p class="uiux-card-text">${escapeHtml(node.summary)}</p>` : ""}<button type="button" class="uiux-filler-action">${action}</button></section>`;
  }
  return `<section class="uiux-node uiux-card uiux-region-${safeClass(node.region)}" data-uiux-node="${escapeHtml(node.nodeId)}" data-component-id="${escapeHtml(node.componentId)}"><h2 class="uiux-card-title">${escapeHtml(displayTitle(node.title, lang))}</h2><p class="uiux-card-text">${escapeHtml(node.summary)}</p></section>`;
}

export function buildHostAppModule(
  solved: SolvedBlueprint,
  title: string,
  mounts: Map<string, HostNodeMount>,
  lang: string,
  intro?: string,
): string {
  const blueprint = solved.blueprint;
  const heroMounted = blueprint.nodes.some((node) => node.region === "hero" && mounts.has(node.nodeId));
  const summary = intro ?? blueprint.intentSummary;
  const header = heroMounted
    ? `<header class="uiux-sr-only"><h1>${escapeHtml(title)}</h1><p>${escapeHtml(summary)}</p></header>`
    : `<header class="uiux-page-head uiux-container"><h1 class="uiux-page-title">${escapeHtml(title)}</h1><p class="uiux-page-intro">${escapeHtml(summary)}</p></header>`;
  const rank = (node: BlueprintNode): number => REGION_ORDER[node.region] ?? 5;
  const ordered = blueprint.nodes
    .map((node, index) => ({ node, index }))
    .sort((a, b) => rank(a.node) - rank(b.node) || a.index - b.index)
    .map(({ node }) => node);
  const actions: string[] = [];
  const sections: string[] = [];
  for (const node of ordered) {
    const mount = mounts.get(node.nodeId);
    if (mount && isClosedOverlay(mount)) actions.push(hostNodeMarkup(node, mount, lang));
    else if (mount && node.region === "toolbar") actions.push(hostDisclosureMarkup(node, mount, lang));
    else sections.push(mount ? hostNodeMarkup(node, mount, lang) : hostCardMarkup(node, lang));
  }
  // Mounted sections span the full viewport width and bring their own inner width and spacing;
  // only the page's own head, the action bar and filler cards keep the centered container.
  // Over a mounted hero the action bar floats in its top corner instead of taking a row above it.
  const actionBar = actions.length > 0
    ? `<div class="uiux-page-actions uiux-container${heroMounted ? " uiux-page-actions-overlay" : ""}">${actions.join("")}</div>`
    : "";
  const markup = `<main class="uiux-host-stage uiux-layout-${safeClass(blueprint.layoutArchetype)}${heroMounted ? " uiux-host-stage-hero" : ""}">${actionBar}${header}<div class="uiux-node-layout">${sections.join("")}</div></main>`;
  return `
${HOST_RUNTIME_IMPORT}

const MARKUP = ${JSON.stringify(markup)};
export function mountApp(root: HTMLElement): void {
  root.innerHTML = MARKUP;
  mountHostNodes(root);
}
`;
}

/** Defaults equal to the reference design tokens, used only when a namespace has none. */
const TOKEN_DEFAULTS = "--surface-canvas:#090b10; --surface-elevated:#111622; --surface-glass:rgba(255,255,255,.045); --border-subtle:rgba(255,255,255,.10); --text-primary:#f5f7fb; --text-secondary:#9aa4b8; --accent-primary:#6366f1; --accent-cyan:#22d3ee; --radius-card:18px; --radius-pill:999px; --shadow-glow:0 0 40px -12px rgba(99,102,241,.45); --font-sans:Inter, ui-sans-serif, system-ui, sans-serif; --font-mono:JetBrains Mono, ui-monospace, monospace; --space-section:64px; --space-card:24px; --duration-fast:180ms; --motion-spring:cubic-bezier(0.22, 1, 0.36, 1);";

/**
 * Base styles of the page root: font, text color and background as design
 * tokens, the same base the preview shell gives `body`. Shared with the
 * Level-2 export, which scopes them to its own root element.
 */
export function hostBaseDeclarations(scheme: "light" | "dark" = "dark"): string {
  const text = scheme === "light" ? "#0f172a" : "#f5f7fb";
  const canvas = scheme === "light" ? "#f8fafc" : "#090b10";
  return `font-family:var(--font-sans, ui-sans-serif, system-ui, sans-serif); color:var(--text-primary, ${text}); background:var(--surface-canvas, ${canvas}); -webkit-font-smoothing:antialiased;`;
}

/** Host-stack page CSS. Namespace `:root` tokens win over the html defaults; brand colors win over both. */
export function buildHostCss(request: GenerateUiRequest): string {
  const brand = request.customizations?.brandColors;
  const overrides = [
    brand?.primary ? `--accent-primary: ${brand.primary};` : "",
    brand?.accent ? `--accent-cyan: ${brand.accent};` : "",
    brand?.surface ? `--surface-canvas: ${brand.surface};` : "",
  ].filter(Boolean);
  return `
html { ${TOKEN_DEFAULTS} }
${overrides.length > 0 ? `:root { ${overrides.join(" ")} }` : ""}
.uiux-host-stage { position:relative; min-height:100vh; padding:40px 0 0; ${hostBaseDeclarations()} }
.uiux-host-stage-hero { padding-top:0; }
.uiux-container { box-sizing:border-box; width:100%; max-width:1200px; margin-left:auto; margin-right:auto; padding-left:24px; padding-right:24px; }
.uiux-page-actions { display:flex; flex-wrap:wrap; justify-content:flex-end; gap:12px; margin-bottom:24px; }
.uiux-page-actions-overlay { position:absolute; top:16px; right:0; left:0; z-index:50; max-width:none; margin:0; pointer-events:none; }
.uiux-page-actions-overlay > * { pointer-events:auto; }
.uiux-page-head { display:flex; flex-direction:column; gap:14px; margin-bottom:var(--space-section, 64px); }
.uiux-page-title { margin:0; font-size:clamp(32px,5vw,56px); line-height:1.08; letter-spacing:-.03em; }
.uiux-page-intro { margin:0; max-width:68ch; color:var(--text-secondary, #9aa4b8); font-size:17px; line-height:1.65; }
.uiux-node-layout { display:flex; flex-direction:column; }
.uiux-node { position:relative; min-width:0; }
.uiux-node.uiux-host { width:100%; }
.uiux-node-layout > .uiux-card, .uiux-node-layout > .uiux-filler-footer { box-sizing:border-box; width:calc(100% - 48px); max-width:1152px; margin:var(--space-section, 64px) auto; }
.uiux-card { padding:var(--space-card, 24px); border:1px solid var(--border-subtle, rgba(255,255,255,.1)); border-radius:var(--radius-card, 18px); background:var(--surface-elevated, #111622); box-shadow:var(--shadow-glow, none); }
.uiux-card-title { margin:0 0 8px; font-size:22px; line-height:1.25; }
.uiux-card-text { margin:0; color:var(--text-secondary, #9aa4b8); line-height:1.6; }
.uiux-filler-cta { display:flex; flex-direction:column; align-items:center; gap:16px; padding:calc(var(--space-card, 24px) * 2); text-align:center; }
.uiux-filler-cta .uiux-card-title { margin:0; font-size:clamp(26px,3.4vw,38px); letter-spacing:-.02em; }
.uiux-filler-cta .uiux-card-text { max-width:60ch; }
.uiux-filler-action { display:inline-flex; align-items:center; padding:12px 22px; border:0; border-radius:var(--radius-pill, 999px); font:inherit; cursor:pointer; background:var(--accent-primary, #6366f1); color:var(--text-primary, #f5f7fb); font-weight:600; text-decoration:none; transition:filter var(--duration-fast, 180ms) var(--motion-spring, ease); }
.uiux-filler-action:hover { filter:brightness(1.12); }
.uiux-filler-footer { display:flex; flex-wrap:wrap; justify-content:space-between; gap:12px; padding-top:var(--space-card, 24px); border-top:1px solid var(--border-subtle, rgba(255,255,255,.1)); color:var(--text-secondary, #9aa4b8); font-size:14px; }
.uiux-host-trigger { padding:10px 16px; border:1px solid var(--border-subtle, rgba(255,255,255,.12)); border-radius:12px; background:var(--surface-elevated, #111622); color:var(--text-primary, #f5f7fb); font:inherit; cursor:pointer; transition:border-color var(--duration-fast, 180ms) var(--motion-spring, ease); }
.uiux-host-trigger:hover { border-color:var(--accent-primary, #6366f1); }
.uiux-host-disclosure { position:relative; }
.uiux-host-disclosure > summary { display:inline-flex; list-style:none; }
.uiux-host-disclosure > summary::-webkit-details-marker { display:none; }
.uiux-host-disclosure[open] > summary { border-color:var(--accent-primary, #6366f1); }
.uiux-host-popover { position:absolute; top:calc(100% + 8px); right:0; z-index:40; width:min(640px, calc(100vw - 48px)); }
.uiux-sr-only { position:absolute !important; width:1px; height:1px; padding:0; margin:-1px; overflow:hidden; clip:rect(0 0 0 0); white-space:nowrap; border:0; }
.uiux-mount-failed .uiux-node-head, .uiux-mount-failed .uiux-node-summary { position:static !important; width:auto; height:auto; margin:0; clip:auto; white-space:normal; }
`;
}
