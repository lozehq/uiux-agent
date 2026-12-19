import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { runInNewContext } from "node:vm";
import ts from "typescript";
import { describe, expect, it, vi } from "vitest";
import { HOST_PACKAGE_ALLOWLIST, resolveHostStackProfile } from "../packages/core/src/host-analyzer.js";
import { createHostStackPlugin, HOST_BUILD_DEFINES, isAllowedHostPackage } from "../packages/composer/src/host-bundle.js";
import { synthesizeReactProps, type HostPropsSpec } from "../packages/composer/src/plane-b/host-props.js";
import { buildHostRuntimeSource } from "../packages/composer/src/plane-b/host-mount-source.js";
import { buildReactPage } from "../packages/composer/src/export/page-react.js";
import { prepareHostStack, type HostPreparedComponent, type HostPrepareInput } from "../packages/composer/src/plane-b/host-runtime.js";
import type { LaidOutComponent } from "../packages/composer/src/export/export-layout.js";
import { chatBaseline, taskRowsBaseline } from "./fixtures/native-runtime-data.js";

const ctx = { title: "Native baseline", summary: "Local fixture, not a live task", cjk: false };
const source = (library: string, component: string) => readFileSync(new URL(`../style-library/sources/${library}/${component}/${component}.tsx`, import.meta.url), "utf8");
const pickerSpec = () => synthesizeReactProps(source("tuffui", "model-picker"), "ModelPicker", ctx);

// Execute only our generated adapter with fake React hooks, not upstream source.
function reactHost(spec: HostPropsSpec) {
  const emit = vi.fn();
  let state: Record<string, unknown> = {};
  const runtime = buildHostRuntimeSource([{ componentId: "test", kind: "react", moduleKey: "fixture", exportNames: ["Widget"] }]);
  const js = ts.transpileModule(`${runtime}\nexport { UiuxReactHost };`, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const exports = runInNewContext(`(function(){const exports={};${js};return exports;})()`, {
    require: (name: string) => name === "react" ? {
      Component: class {}, Fragment: "fragment", useLayoutEffect: () => {},
      createElement: (component: unknown, props: unknown, ...children: unknown[]) => ({ component, props, children }),
      useState: (init: () => Record<string, unknown>) => {
        state = init();
        return [state, (update: (s: Record<string, unknown>) => Record<string, unknown>) => { state = update(state); }];
      },
    } : name === "react-dom/client" ? {} : { Widget: () => null },
  });
  const tree = exports.UiuxReactHost({ comp: "mother", spec, emit, ready: () => {} });
  return { tree, emit, state: () => state };
}

describe("native runtime package admission", () => {
  it("admits only the reviewed package roots and preserves host dependency intersection", () => {
    for (const name of ["@phosphor-icons/react", "radix-ui"]) expect(isAllowedHostPackage(name)).toBe(true);
    for (const name of ["fs", "left-pad", "@phosphor-icons/unreviewed"]) expect(isAllowedHostPackage(name)).toBe(false);
    expect(HOST_PACKAGE_ALLOWLIST).not.toContain("class-variance-authority");
    expect(HOST_PACKAGE_ALLOWLIST).not.toContain("lit");
    for (const pkg of HOST_PACKAGE_ALLOWLIST) {
      if (pkg !== "tailwindcss") expect(isAllowedHostPackage(pkg)).toBe(true);
    }
    expect(resolveHostStackProfile({ dependencies: { react: "19", "@phosphor-icons/react": "2.1.10", "radix-ui": "1.8.1" } })?.allowedExternalPackages)
      .toEqual(expect.arrayContaining(["@phosphor-icons/react", "radix-ui"]));
    expect(resolveHostStackProfile({ dependencies: { react: "19" } })?.allowedExternalPackages).not.toContain("radix-ui");
  });

  it("bundles real named icon and Radix exports through the closed production resolver", async () => {
    const require = createRequire(new URL("../packages/composer/package.json", import.meta.url));
    const esbuild = require("esbuild") as typeof import("esbuild");
    const key = "uiux-vault:/probe.tsx";
    const host = {
      modules: new Map([[key, { contents: 'import { X } from "@phosphor-icons/react"; import { Dialog } from "radix-ui"; export const probe = [X, Dialog.Root];', loader: "tsx" as const }]]),
      css: "", inlineScripts: [],
    };
    const result = await esbuild.build({ stdin: { contents: `export * from "${key}";` }, bundle: true, write: false, platform: "browser", format: "esm", define: HOST_BUILD_DEFINES, plugins: [createHostStackPlugin(host, "entry")], logLevel: "silent" });
    expect(result.outputFiles?.[0]?.text).toContain("probe");
    host.modules.set(key, { contents: 'import fs from "node:fs"; export default fs;', loader: "tsx" });
    await expect(esbuild.build({ stdin: { contents: `export * from "${key}";` }, bundle: true, write: false, platform: "browser", plugins: [createHostStackPlugin(host, "entry")], logLevel: "silent" })).rejects.toThrow();
  }, 120_000);
});

describe("native adapter contracts", () => {
  it("does not freeze native state by copying controlled values out of a demo", () => {
    const input = {
      nodes: [{ nodeId: "picker", componentId: "test/picker", region: "toolbar", title: "Picker" }],
      contracts: new Map([["test/picker", { id: "test/picker", name: "Picker", framework: "react-tsx" }]]),
      closure: { sharedModules: [], components: [{
        id: "test/picker", entryFile: "Picker.tsx", exports: ["Picker"], provenance: { originType: "proprietary" },
        sourceFiles: [{ relativePath: "Picker.tsx", content: "interface PickerProps { value?: string; defaultValue?: string; onValueChange?: (id: string) => void; open?: boolean; defaultOpen?: boolean; onOpenChange?: (open: boolean) => void } export function Picker(props: PickerProps) { return null; }" }],
        examples: [{ title: "Controlled example", code: '<Picker value="model-b" open={true} defaultValue="model-a" />' }],
      }] },
      pageTitle: "Test", pageSummary: "Fixture", lang: "en", privatePaths: [],
    } as unknown as HostPrepareInput;
    const prepared = prepareHostStack(input);
    expect(prepared.fallbacks).toEqual([]);
    const spec = prepared.mounts.get("picker")!.spec;
    expect(spec.props).not.toHaveProperty("value");
    expect(spec.props).not.toHaveProperty("open");
    expect(spec.props.defaultValue).toBe("model-a");
  });

  it("leaves optional ModelPicker state native, preserves actions and default formatter", () => {
    const spec = pickerSpec();
    expect(spec.props).not.toHaveProperty("value");
    expect(spec.props).not.toHaveProperty("open");
    expect(spec.controlled).toEqual([]);
    expect(spec.callbacks).toEqual(expect.arrayContaining(["onValueChange", "onOpenChange", "onHighlightChange"]));
    expect(spec.callbacks).not.toContain("formatCost");
    const host = reactHost(spec);
    expect(host.tree.children).toHaveLength(1);
    const props = host.tree.children[0].props;
    props.onValueChange("model-b");
    expect(host.emit).toHaveBeenCalledWith("onValueChange", ["model-b"]);
    expect(props).not.toHaveProperty("formatCost");
  });

  it("retains boolean controls without native defaults and their external opener", () => {
    const spec = synthesizeReactProps("interface PanelProps { open: boolean; onOpenChange: (open: boolean) => void }", "Panel", ctx);
    expect(spec.controlled).toEqual([{ prop: "open", event: "onOpenChange", initial: false }]);
    const host = reactHost(spec);
    expect(host.tree.children).toHaveLength(2);
    host.tree.children[1].props.onOpenChange(true);
    expect(host.state().open).toBe(true);
    expect(host.emit).toHaveBeenCalledWith("onOpenChange", [true]);
  });

  it("preserves AIChat event arguments without claiming a session state engine", () => {
    const spec = synthesizeReactProps(source("tuffui", "ai-chat"), "AIChat", ctx);
    // Explicit deterministic data, not generic placeholder dates or JSX injection.
    spec.props.data = chatBaseline;
    const host = reactHost(spec);
    const props = host.tree.children.at(-1).props;
    props.onSend("Hello");
    props.onSelectConversation({ id: "chat-1" });
    props.onNewChat();
    expect(host.emit.mock.calls).toEqual([["onSend", ["Hello"]], ["onSelectConversation", [{ id: "chat-1" }]], ["onNewChat", []]]);
    expect(props.data.messages).toHaveLength(1);
  });

  it("keeps TaskRows expansion native and supplies honest notes without invented progress", () => {
    const spec = synthesizeReactProps(source("spectrumui", "task-rows"), "TaskRows", ctx);
    spec.props = taskRowsBaseline;
    expect(spec.controlled).toEqual([]);
    expect(spec.callbacks).toEqual([]);
    const props = reactHost(spec).tree.children[0].props;
    expect(props.variant).toBe("Default");
    expect(props.tasks.every((task: { status: string; note: string }) => task.status === "queued" && task.note.length > 0)).toBe(true);
  });

  it("mirrors uncontrolled picker and payload callbacks in React export", () => {
    const spec = pickerSpec();
    const mount = { index: 0, componentId: "tuffui/model-picker", kind: "react" as const, spec };
    const page = buildReactPage({ nodes: [{ type: "mount", mount }], mounts: [mount], anchors: [], componentIds: [mount.componentId] },
      new Map([[mount.componentId, { kind: "react", name: "ModelPicker", exports: ["ModelPicker"] } as HostPreparedComponent]]),
      new Map([[mount.componentId, { entryPath: "components/ModelPicker.tsx" } as LaidOutComponent]]),
      { pagePath: "Page.tsx", behaviorsImport: "./behaviors.js", stylesheets: [] });
    expect(page).not.toContain("uiux-host-trigger");
    expect(page).not.toContain('props["formatCost"]');
    expect(page).toContain("...args: unknown[]");
    expect(page).toContain("action, args");
  });
});
