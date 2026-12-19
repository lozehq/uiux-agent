import { runInNewContext } from "node:vm";
import ts from "typescript";
import { compileHostedPreviewBundle, HOSTED_PREVIEW_CSP } from "@uiux-agent/composer";
import { describe, expect, it, vi } from "vitest";
import { buildHostRuntimeSource } from "../packages/composer/src/plane-b/host-mount-source.js";

type MountReport = { componentId: string; displayName: string; target: object; state: "pending" | "ready" | "failed"; htmlChildren?: object[] };
function runtime(source: string, requireModule = (_id: string): unknown => { throw new Error("Unexpected import"); }) {
  const js = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS } }).outputText;
  return runInNewContext(`(function(){ const exports = {}; ${js}\nreturn exports; })()`, { require: requireModule }) as {
    mountHostNodes(root: object): void;
    readPreviewMount(node: object): MountReport | undefined;
  };
}

function slot(componentId: string, badHtml = false) {
  const node = { classList: { add: vi.fn() }, getAttribute: () => "section-a" };
  let content = "";
  const children: object[] = [];
  const target = {
    childNodes: children,
    closest: () => node,
    getAttribute: (key: string) => key === "data-component-id" ? componentId : "{}",
    querySelectorAll: () => [],
    get innerHTML() { return content; },
    set innerHTML(next: string) {
      if (badHtml) throw new Error("Mount failed");
      content = next;
      children.splice(0, children.length, { html: next });
    },
  };
  return { node, target };
}

const output = {
  title: "Preview", designRationale: "Test", usedCapabilities: [], css: "",
  appModuleTs: 'export function mountApp(root) { root.innerHTML = \'<section data-uiux-node="node-a">A generated region</section>\'; }',
};

describe("default hosted preview provenance", () => {
  it("includes an independent default inspector even on generated-only pages", async () => {
    const bundle = await compileHostedPreviewBundle(output, null, { lang: "zh-CN" });
    expect(bundle.html).toContain('<div id="uiux-preview-provenance"></div>');
    const jsText = bundle.js.replace(/\\u([a-f0-9]{4})/gi, (_, hex: string) => String.fromCharCode(Number.parseInt(hex, 16)));
    expect(jsText).toContain("未使用原生组件");
    expect(bundle.html).toContain("aria-pressed");
    expect(bundle.html).not.toContain("data-uiux-mount");
    expect(bundle.html).toContain(HOSTED_PREVIEW_CSP);
    expect(HOSTED_PREVIEW_CSP).not.toMatch(/allow-same-origin|allow-forms/);
  });

  it("reads reports only from the runtime, with public names, and does not mark HTML mount failures as ready", () => {
    const r = runtime(buildHostRuntimeSource([
      { componentId: "library/widget", displayName: "Original widget", kind: "html", exportNames: [], html: "<p>Real content</p>" },
    ]));
    const good = slot("library/widget"), bad = slot("library/widget", true), fake = slot("__proto__");
    r.mountHostNodes({ querySelectorAll: () => [good.target, bad.target, fake.target] });
    expect(r.readPreviewMount(good.node)).toMatchObject({ componentId: "library/widget", displayName: "Original widget", target: good.target, state: "ready" });
    expect(good.target.innerHTML).toBe("<p>Real content</p>");
    expect(r.readPreviewMount(bad.node)?.state).toBe("failed");
    expect(bad.node.classList.add).toHaveBeenCalledWith("uiux-mount-failed");
    expect(r.readPreviewMount(fake.node)).toBeUndefined();
  });

  it("does not return the old HTML mount after the page swaps its content for generated markup", () => {
    const r = runtime(buildHostRuntimeSource([
      { componentId: "library/widget", kind: "html", exportNames: [], html: "<p>Original</p>" },
    ]));
    const mounted = slot("library/widget");
    r.mountHostNodes({ querySelectorAll: () => [mounted.target] });
    expect(r.readPreviewMount(mounted.node)?.state).toBe("ready");
    mounted.target.innerHTML = "<p>Replacement</p>";
    expect(r.readPreviewMount(mounted.node)).toBeUndefined();
  });

  it("waits for React to commit and drops the ready status when its boundary reports an error", () => {
    type Element = { component: Function; props: Record<string, unknown>; children: Element[] };
    let tree!: Element;
    let commit: (() => void) | undefined;
    const r = runtime(buildHostRuntimeSource([
      { componentId: "library/react", displayName: "Original React", kind: "react", moduleKey: "fixture", exportNames: ["Widget"] },
    ]), (id) => {
      if (id === "react") return {
        Component: class {}, Fragment: Symbol(),
        createElement: (component: Function, props: Record<string, unknown>, ...children: Element[]) => ({ component, props, children }),
        useState: (init: () => object) => [init(), () => {}],
        useLayoutEffect: (effect: () => void) => { commit = effect; },
      };
      if (id === "react-dom/client") return { createRoot: () => ({ render: (element: Element) => { tree = element; } }) };
      if (id === "fixture") return { Widget: () => null };
      throw new Error("Unexpected import");
    });
    const mounted = slot("library/react");
    r.mountHostNodes({ querySelectorAll: () => [mounted.target] });
    expect(r.readPreviewMount(mounted.node)?.state).toBe("pending");
    const child = tree.children[0]!;
    child.component(child.props);
    expect(commit).toBeTypeOf("function");
    commit!();
    expect(r.readPreviewMount(mounted.node)?.state).toBe("ready");
    (tree.props.onFail as () => void)();
    commit!();
    expect(r.readPreviewMount(mounted.node)?.state).toBe("failed");
  });
});
