/**
 * Generates the `uiux-host:runtime` module: it imports each mounted mother
 * component from the vault map and mounts it into its node with React, Vue or
 * plain HTML. The module only exists inside the compiled preview bundle; it is
 * never part of the synthesized output that clients or the model see.
 */
export type HostMountKind = "react" | "vue" | "html";

export interface HostRuntimeComponent {
  componentId: string;
  /** Public contract label for the preview inspector, independent of model-written copy. */
  displayName?: string;
  kind: HostMountKind;
  /** Vault module key for React/Vue components. */
  moduleKey?: string;
  /** Export names to try, best first. */
  exportNames: string[];
  /** Comment-free markup for plain HTML components. */
  html?: string;
}

/** Shared implementation for preview and React export. Styles touch host wrappers only. */
export function sidebarFrameSource(typescript = false): string {
  const params = typescript ? ": { children?: ReactNode; open: boolean; onToggle: () => void; onReady?: (target: HTMLDivElement) => void; labels: { showLabel: string; hideLabel: string } }" : "";
  const refType = typescript ? "<HTMLDivElement>" : "";
  return `
function UiuxSidebarFrame({ children, open, onToggle, onReady, labels }${params}) {
  const frame = useRef${refType}(null);
  const content = useRef${refType}(null);
  const [desktop, setDesktop] = useState(false);
  const [hasContent, setHasContent] = useState(false);
  useLayoutEffect(() => {
    const refresh = () => {
      if (!frame.current || !content.current) return;
      const rem = Number.parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
      setDesktop(frame.current.getBoundingClientRect().width >= 56 * rem);
      setHasContent(Array.from(content.current.childNodes).some(node => node.nodeType === 1 || (node.nodeType === 3 && Boolean(node.textContent?.trim()))));
      onReady?.(content.current);
    };
    refresh();
    const resize = new ResizeObserver(refresh);
    const mutation = new MutationObserver(refresh);
    if (frame.current) resize.observe(frame.current);
    if (content.current) mutation.observe(content.current, { childList: true, subtree: true });
    window.addEventListener("resize", refresh);
    return () => { resize.disconnect(); mutation.disconnect(); window.removeEventListener("resize", refresh); };
  }, [onReady]);
  return h("div", { ref: frame, style: { height: "100%", minHeight: 0, display: "flex", flexDirection: "column" } },
    desktop && hasContent ? h("div", { "data-uiux-host-control": "sidebar", style: { flex: "0 0 auto", padding: "4px 8px" } },
      h("button", { type: "button", "aria-expanded": open, onClick: onToggle,
        style: { font: "inherit", fontSize: "13px", padding: "4px 8px", border: "1px solid #64748b", borderRadius: "4px", color: "#172033", background: "#ffffff", cursor: "pointer" },
      }, open ? labels.hideLabel : labels.showLabel)) : null,
    h("div", { ref: content, style: { flex: "1 1 0%", minHeight: 0 } }, children));
}
`;
}

const REACT_RUNTIME = `
class UiuxBoundary extends Component {
  constructor(props) { super(props); this.state = { failed: false }; }
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch() { this.props.onFail(); }
  render() { return this.state.failed ? null : this.props.children; }
}
function UiuxReactHost({ comp, spec, emit, ready }) {
  const controlled = spec.controlled || [];
  const sidebar = controlled.find((c) => c.desktopToggle);
  useLayoutEffect(() => { if (!sidebar) ready(); }, [ready, sidebar]);
  const [state, setState] = useState(() => Object.fromEntries(controlled.map((c) => [c.prop, c.initial])));
  const props = { ...(spec.props || {}) };
  for (const c of controlled) {
    props[c.prop] = state[c.prop];
    props[c.event] = (value) => {
      setState((s) => ({ ...s, [c.prop]: typeof value === "boolean" ? value : !s[c.prop] }));
      emit(c.event, [value]);
    };
  }
  for (const name of spec.callbacks || []) props[name] = (...args) => emit(name, args);
  const triggers = controlled.filter((c) => !c.initial && !c.desktopToggle).map((c) => h("button", {
    key: c.prop, type: "button", className: "uiux-host-trigger",
    onClick: () => setState((s) => ({ ...s, [c.prop]: true })),
  }, spec.label || "Open"));
  if (sidebar) return h(UiuxSidebarFrame, {
    open: state[sidebar.prop], labels: sidebar.desktopToggle, onReady: ready,
    onToggle: () => props[sidebar.event](!state[sidebar.prop]),
  }, h(comp, props));
  return h(Fragment, null, ...triggers, h(comp, props));
}
function uiuxMountReact(target, comp, spec, emit, fail, ready) {
  createRoot(target).render(h(UiuxBoundary, { onFail: fail }, h(UiuxReactHost, { comp, spec, emit, ready })));
}
`;

const VUE_RUNTIME = `
function uiuxMountVue(target, comp, spec, emit, fail) {
  const props = { ...(spec.props || {}) };
  for (const name of spec.callbacks || []) props[name] = () => emit(name);
  const app = createApp({ render: () => vueH(comp, props) });
  app.config.errorHandler = () => fail();
  app.mount(target);
}
`;

const COMMON_RUNTIME = `
// The preview inspector reads actual mount reports, never unverified data attributes or plans.
const UIUX_PREVIEW_MOUNTS = new WeakMap();
export function readPreviewMount(node) {
  const report = UIUX_PREVIEW_MOUNTS.get(node);
  if (report?.htmlChildren) {
    const current = report.target.childNodes;
    if (current.length !== report.htmlChildren.length || report.htmlChildren.some((child, index) => child !== current[index])) {
      UIUX_PREVIEW_MOUNTS.delete(node);
      return undefined;
    }
  }
  return report;
}

function uiuxPick(mod, names) {
  if (!mod) return undefined;
  for (const name of names) {
    const value = mod[name];
    if (typeof value === "function" || (value && typeof value === "object")) return value;
  }
  if (mod.default) return mod.default;
  return Object.values(mod).find((value) => typeof value === "function");
}
function uiuxMountHtml(target, html, spec) {
  target.innerHTML = html;
  for (const [slot, text] of Object.entries(spec.slots || {})) {
    for (const el of Array.from(target.querySelectorAll("[data-slot]"))) {
      if (el.getAttribute("data-slot") === slot) el.textContent = String(text);
    }
  }
}
export function mountHostNodes(root) {
  for (const target of Array.from(root.querySelectorAll("[data-uiux-mount]"))) {
    const componentId = target.getAttribute("data-component-id") || "";
    const entry = UIUX_COMPONENTS.get(componentId);
    const node = target.closest("[data-uiux-node]") || target;
    if (!entry) continue;
    const report = { componentId, displayName: entry.displayName, target, state: "pending" };
    UIUX_PREVIEW_MOUNTS.set(node, report);
    const ready = (nativeTarget) => {
      // Never count the external toolbar or flex wrapper as native content.
      if (nativeTarget) report.target = nativeTarget;
      if (report.state === "pending") report.state = "ready";
    };
    const fail = () => {
      report.state = "failed";
      node.classList.add("uiux-mount-failed");
    };
    const nodeId = node.getAttribute("data-uiux-node");
    const emit = (action, args = []) => node.dispatchEvent(new CustomEvent("uiux:action", { bubbles: true, detail: { nodeId, action, args } }));
    let spec = {};
    try { spec = JSON.parse(target.getAttribute("data-uiux-props") || "{}"); } catch { spec = {}; }
    try {
      if (entry.kind === "html") {
        uiuxMountHtml(target, entry.html, spec);
        report.htmlChildren = Array.from(target.childNodes);
        ready();
        continue;
      }
      const comp = uiuxPick(entry.mod, entry.names);
      if (!comp) { fail(); continue; }
      if (entry.kind === "react") uiuxMountReact(target, comp, spec, emit, fail, ready);
      else { uiuxMountVue(target, comp, spec, emit, fail); ready(); }
    } catch {
      fail();
    }
  }
}
`;

export function buildHostRuntimeSource(components: HostRuntimeComponent[]): string {
  const usesReact = components.some((c) => c.kind === "react");
  const usesVue = components.some((c) => c.kind === "vue");
  const lines: string[] = [];
  if (usesReact) {
    lines.push('import { Component, Fragment, createElement as h, useLayoutEffect, useRef, useState } from "react";');
    lines.push('import { createRoot } from "react-dom/client";');
  }
  if (usesVue) lines.push('import { createApp, h as vueH } from "vue";');
  const entries: string[] = [];
  components.forEach((component, index) => {
    const id = JSON.stringify(component.componentId);
    const displayName = JSON.stringify(component.displayName ?? component.componentId);
    if (component.kind === "html") {
      entries.push(`[${id}, { kind: "html", displayName: ${displayName}, html: ${JSON.stringify(component.html ?? "")} }]`);
      return;
    }
    lines.push(`import * as UiuxM${index} from ${JSON.stringify(component.moduleKey)};`);
    entries.push(`[${id}, { kind: ${JSON.stringify(component.kind)}, displayName: ${displayName}, mod: UiuxM${index}, names: ${JSON.stringify(component.exportNames)} }]`);
  });
  lines.push(`const UIUX_COMPONENTS = new Map([\n  ${entries.join(",\n  ")}\n]);`);
  if (usesReact) lines.push(sidebarFrameSource());
  lines.push(usesReact ? REACT_RUNTIME : 'function uiuxMountReact() { throw new Error("react"); }');
  lines.push(usesVue ? VUE_RUNTIME : 'function uiuxMountVue() { throw new Error("vue"); }');
  lines.push(COMMON_RUNTIME);
  return lines.join("\n");
}
