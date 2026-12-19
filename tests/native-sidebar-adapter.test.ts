import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import ts from "typescript";
import { describe, expect, it, vi } from "vitest";
import { synthesizeReactProps } from "../packages/composer/src/plane-b/host-props.js";
import { buildHostRuntimeSource, sidebarFrameSource } from "../packages/composer/src/plane-b/host-mount-source.js";
import { buildReactPage } from "../packages/composer/src/export/page-react.js";
import { buildPageTree } from "../packages/composer/src/export/page-tree.js";
import type { HostPreparedComponent } from "../packages/composer/src/plane-b/host-runtime.js";
import type { LaidOutComponent } from "../packages/composer/src/export/export-layout.js";

const source = readFileSync(new URL("../style-library/sources/tuffui/ai-chat/ai-chat.tsx", import.meta.url), "utf8");
const context = { title: "Test", summary: "Fixture only", cjk: false };
const spec = () => synthesizeReactProps(source, "AIChat", context, { componentId: "tuffui/ai-chat" });

function hooks() {
  const slots: any[] = [];
  let cursor = 0;
  const effects: Array<() => unknown> = [];
  return {
    effects,
    begin: () => { cursor = 0; effects.length = 0; },
    useState: (initial: any) => {
      const index = cursor++;
      if (!(index in slots)) slots[index] = typeof initial === "function" ? initial() : initial;
      return [slots[index], (next: any) => { slots[index] = typeof next === "function" ? next(slots[index]) : next; }];
    },
    useRef: (initial: any) => { const index = cursor++; return slots[index] ??= { current: initial }; },
    useLayoutEffect: (effect: () => unknown) => { effects.push(effect); },
  };
}
const h = (type: unknown, props: any, ...children: any[]) => ({ type, props, children });

describe("AIChat host-owned desktop sidebar integration", () => {
  it("is scoped to the admitted asset, controls only its public sidebar contract", () => {
    const s = spec();
    expect(s.controlled).toEqual([{
      prop: "sidebarOpen", event: "onSidebarOpenChange", initial: true,
      desktopToggle: { showLabel: "Show chat sidebar (host)", hideLabel: "Hide chat sidebar (host)" },
    }]);
    expect(s.callbacks).not.toContain("onSidebarOpenChange");
    expect(s.callbacks).toContain("onSend");
    expect(synthesizeReactProps(source, "AIChat", context).controlled).toEqual([]);
    expect(synthesizeReactProps(source, "AIChat", context, { componentId: "another/ai-chat" }).controlled).toEqual([]);
  });

  it("renders a desktop-only external toggle, preserves content height and excludes empty content", () => {
    const hook = hooks();
    const onReady = vi.fn();
    const onToggle = vi.fn();
    const observers: Array<{ callback: () => void; disconnect: ReturnType<typeof vi.fn> }> = [];
    class Observer {
      disconnect = vi.fn();
      constructor(callback: () => void) { observers.push({ callback, disconnect: this.disconnect }); }
      observe() {}
    }
    const frame = runInNewContext(`${sidebarFrameSource()}; UiuxSidebarFrame`, {
      h, ...hook, ResizeObserver: Observer, MutationObserver: Observer,
      document: { documentElement: {} }, getComputedStyle: () => ({ fontSize: "16px" }),
      window: { addEventListener: vi.fn(), removeEventListener: vi.fn() },
    });
    const props = { children: h("Mother", {}, "native"), open: true, onToggle, onReady, labels: { showLabel: "Show", hideLabel: "Hide" } };
    const render = () => { hook.begin(); return frame(props); };
    let tree = render();
    let width = 1440;
    const native = { childNodes: [{ nodeType: 1 }], getBoundingClientRect: () => ({ width: 1440 }) };
    tree.props.ref.current = { getBoundingClientRect: () => ({ width }) };
    tree.children.at(-1).props.ref.current = native;
    const cleanup = hook.effects[0]!() as () => void;
    tree = render();
    expect(tree.props.style.height).toBe("100%");
    expect(tree.children.at(-1).props.style.minHeight).toBe(0);
    const button = tree.children[0].children[0];
    expect(button.props["aria-expanded"]).toBe(true);
    button.props.onClick();
    expect(onToggle).toHaveBeenCalledOnce();
    expect(onReady).toHaveBeenCalledWith(native);
    width = 390;
    observers[0]!.callback();
    expect(render().children[0]).toBeNull();
    width = 1440;
    native.childNodes = [];
    observers[0]!.callback();
    expect(render().children[0]).toBeNull();
    cleanup();
    expect(observers.every(o => o.disconnect.mock.calls.length === 1)).toBe(true);
  });

  it("shares state between the host button and original component callback without changing chat data", () => {
    const hook = hooks();
    const emit = vi.fn();
    const data = { messages: ["unchanged"] };
    const s = spec(); s.props.data = data;
    const js = ts.transpileModule(`${buildHostRuntimeSource([{ componentId: "test", kind: "react", moduleKey: "fixture", exportNames: ["AIChat"] }])}\nexport { UiuxReactHost };`, {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    }).outputText;
    // Only execute generated adapter code, not the vendor source.
    const runtime = runInNewContext(`(function(){const exports={};${js};return exports;})()`, {
      require: (name: string) => name === "react" ? { ...hook, Component: class {}, Fragment: "fragment", createElement: h } : {},
    });
    const render = () => { hook.begin(); return runtime.UiuxReactHost({ comp: "Mother", spec: s, emit, ready: vi.fn() }); };
    let frame = render();
    expect(frame.children[0].props.sidebarOpen).toBe(true);
    frame.props.onToggle();
    frame = render();
    expect(frame.children[0].props.sidebarOpen).toBe(false);
    frame.children[0].props.onSidebarOpenChange(true);
    frame = render();
    expect(frame.children[0].props.sidebarOpen).toBe(true);
    expect(frame.children[0].props.data).toBe(data);
    expect(emit.mock.calls).toEqual([["onSidebarOpenChange", [false]], ["onSidebarOpenChange", [true]]]);
  });

  it("exports the same external frame and preserves toggle metadata in the wrapper", () => {
    const mount = { index: 0, componentId: "tuffui/ai-chat", kind: "react" as const, spec: spec() };
    const page = buildReactPage({ nodes: [{ type: "mount", mount }], mounts: [mount], anchors: [], componentIds: [mount.componentId] },
      new Map([[mount.componentId, { kind: "react", name: "AIChat", exports: ["AIChat"] } as HostPreparedComponent]]),
      new Map([[mount.componentId, { entryPath: "components/AIChat.tsx" } as LaidOutComponent]]),
      { pagePath: "Page.tsx", behaviorsImport: "./behaviors.js", stylesheets: [] });
    expect(page).toContain(sidebarFrameSource(true));
    expect(page).toContain("<UiuxSidebarFrame");
    expect(page).toContain('state["sidebarOpen"]');
    expect(page).not.toContain("uiux-host-trigger");
    expect(page).toContain("onSidebarOpenChange");
    expect(ts.transpileModule(page, { fileName: "Page.tsx", reportDiagnostics: true, compilerOptions: { jsx: ts.JsxEmit.ReactJSX } }).diagnostics).toEqual([]);
  });

  it("preserves internal sidebar metadata through the real export page parser", () => {
    const componentId = "tuffui/ai-chat";
    const html = `<div data-uiux-node="chat"><div data-uiux-mount="react" data-component-id="${componentId}" data-uiux-props='${JSON.stringify(spec())}'></div></div>`;
    const tree = buildPageTree(`export function mountApp(root) { root.innerHTML = ${JSON.stringify(html)}; }`,
      new Map([[componentId, { componentId, kind: "react" } as HostPreparedComponent]]));
    expect(tree.mounts[0]!.spec.controlled[0]!.desktopToggle).toEqual(spec().controlled[0]!.desktopToggle);
  });

  it("reports only the inner native content target and never revives a failed boundary", () => {
    const hook = hooks();
    let boundary: any;
    const runtimeSource = buildHostRuntimeSource([{ componentId: "tuffui/ai-chat", kind: "react", moduleKey: "fixture", exportNames: ["AIChat"] }]);
    const js = ts.transpileModule(runtimeSource, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
    const runtime = runInNewContext(`(function(){const exports={};${js};return exports;})()`, {
      require: (name: string) => name === "react" ? { ...hook, Component: class {}, Fragment: "fragment", createElement: h }
        : name === "react-dom/client" ? { createRoot: () => ({ render: (tree: any) => { boundary = tree; } }) }
        : { AIChat: () => null },
    });
    const node = { getAttribute: () => "chat", classList: { add: vi.fn() } };
    const outer = { closest: () => node, getAttribute: (key: string) => key === "data-component-id" ? "tuffui/ai-chat" : JSON.stringify(spec()) };
    runtime.mountHostNodes({ querySelectorAll: () => [outer] });
    const host = boundary.children[0];
    hook.begin();
    const frame = host.type(host.props);
    hook.effects.forEach(effect => effect());
    expect(runtime.readPreviewMount(node).state).toBe("pending");
    const emptyNativeTarget = { childNodes: [] };
    frame.props.onReady(emptyNativeTarget);
    expect(runtime.readPreviewMount(node).target).toBe(emptyNativeTarget);
    expect(runtime.readPreviewMount(node).target).not.toBe(outer);
    boundary.props.onFail();
    frame.props.onReady(emptyNativeTarget);
    expect(runtime.readPreviewMount(node).state).toBe("failed");
    expect(node.classList.add).toHaveBeenCalledWith("uiux-mount-failed");
  });
});
