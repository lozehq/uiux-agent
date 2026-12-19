import { describe, expect, it } from "vitest";
import {
  brandPlaceholder,
  reactPropNames,
  synthesizeReactProps,
  synthesizeVueProps,
  vuePropNames,
} from "../packages/composer/src/plane-b/host-props.js";

const ctx = { title: "Workspace", summary: "Review the layout.", cjk: false };
const panelSource = `
  interface PanelProps {
    title: string; open: boolean; onOpenChange: (open: boolean) => void;
    value?: string; defaultValue?: string; onValueChange?: (value: string) => void;
    formatLabel?: (value: string) => string;
  }
  export function Panel(props: PanelProps) { return null; }
`;
const chatSource = `
  interface AIChatProps {
    data: { title: string; messages: Array<{ content: React.ReactNode }> };
    sidebarOpen?: boolean; defaultSidebarOpen?: boolean;
    onSidebarOpenChange?: (open: boolean) => void; onSend?: (text: string) => void;
  }
  export function AIChat(props: AIChatProps) { return null; }
`;

describe("generic and native prop boundaries", () => {
  it("generates generic chat props without applying asset data or sidebar adaptation", async () => {
    const { synthesizeReactPropsCore } = await import("../packages/composer/src/plane-b/host-props-core.js");
    const result = synthesizeReactPropsCore(chatSource, "AIChat", ctx)!;
    expect(result.spec.props.data).toEqual({ title: "Item 1", messages: [{} , {}, {}] });
    expect(result.spec.callbacks).toEqual(["onSidebarOpenChange", "onSend"]);
    expect(result.spec.controlled).toEqual([]);
    expect(result.booleanProps).toEqual(["sidebarOpen", "defaultSidebarOpen"]);
  });

  it("exposes only actual boolean prop declarations to native adapters", async () => {
    const { synthesizeReactPropsCore } = await import("../packages/composer/src/plane-b/host-props-core.js");
    const result = synthesizeReactPropsCore(panelSource, "Panel", ctx)!;
    expect(result.booleanProps).toEqual(["open"]);
    expect(result.spec.controlled).toEqual([{ prop: "open", event: "onOpenChange", initial: false }]);
    expect(synthesizeReactPropsCore("export function Panel() {}", "Panel", ctx)).toBeUndefined();
  });

  it("adapts chat data and sidebar using plain contract metadata, without source parsing", async () => {
    const { applyNativeProps } = await import("../packages/composer/src/plane-b/host-props-native.js");
    const spec = applyNativeProps({ props: {}, callbacks: ["onSidebarOpenChange", "onSend"], controlled: [] },
      "tuffui/ai-chat", "AIChat", ctx, ["sidebarOpen"]);
    expect(spec.props.data).toMatchObject({ title: ctx.title });
    expect(spec.callbacks).toEqual(["onSend"]);
    expect(spec.controlled).toEqual([{
      prop: "sidebarOpen", event: "onSidebarOpenChange", initial: true,
      desktopToggle: { showLabel: "Show chat sidebar (host)", hideLabel: "Hide chat sidebar (host)" },
    }]);
  });

  it("does not convert a non-boolean sidebar declaration into controlled state", async () => {
    const { applyNativeProps } = await import("../packages/composer/src/plane-b/host-props-native.js");
    const spec = applyNativeProps({ props: {}, callbacks: ["onSidebarOpenChange"], controlled: [] },
      "tuffui/ai-chat", "AIChat", ctx, []);
    expect(spec.callbacks).toEqual(["onSidebarOpenChange"]);
    expect(spec.controlled).toEqual([]);
  });

  it("leaves unrelated asset adapters unchanged", async () => {
    const { applyNativeProps } = await import("../packages/composer/src/plane-b/host-props-native.js");
    const original = { props: { title: "Keep" }, callbacks: ["onSidebarOpenChange"], controlled: [] };
    expect(applyNativeProps(original, "other/ai-chat", "AIChat", ctx, ["sidebarOpen"]))
      .toEqual({ props: { title: "Keep" }, callbacks: ["onSidebarOpenChange"], controlled: [] });
  });
});

// Characterize existing public behavior before moving its implementation.
describe("host props entry compatibility", () => {
  it("preserves generic props and distinguishes controlled state from native defaults", () => {
    expect(synthesizeReactProps(panelSource, "Panel", ctx)).toEqual({
      props: { title: ctx.title },
      callbacks: ["onValueChange"],
      controlled: [{ prop: "open", event: "onOpenChange", initial: false }],
    });
  });

  it("keeps missing prop declarations empty even for a known native asset", () => {
    expect(synthesizeReactProps("export function AIChat() { return null; }", "AIChat", ctx, {
      componentId: "tuffui/ai-chat",
    })).toEqual({ props: {}, callbacks: [], controlled: [] });
  });

  it("preserves Vue prop generation and name discovery through the current entry", () => {
    const source = "defineProps<{ title: string; open: boolean; onOpenChange: (value: boolean) => void; subtitle?: string }>()";
    expect(synthesizeVueProps(source, ctx)).toEqual({
      props: { title: ctx.title }, callbacks: [],
      controlled: [{ prop: "open", event: "onOpenChange", initial: false }],
    });
    expect(vuePropNames(source)).toEqual(["title", "open", "onOpenChange", "subtitle"]);
    expect(reactPropNames(panelSource, "Panel")).toEqual([
      "title", "open", "onOpenChange", "value", "defaultValue", "onValueChange", "formatLabel",
    ]);
    expect(brandPlaceholder(true)).toBe("你的品牌");
  });

  it("retains native chat data and sidebar behavior at the public entry", () => {
    const spec = synthesizeReactProps(chatSource, "AIChat", ctx, { componentId: "tuffui/ai-chat" });
    expect(spec.props.data).toMatchObject({ title: ctx.title, activeId: "sample-chat" });
    expect(spec.callbacks).toEqual(["onSend"]);
    expect(spec.controlled).toEqual([{
      prop: "sidebarOpen", event: "onSidebarOpenChange", initial: true,
      desktopToggle: { showLabel: "Show chat sidebar (host)", hideLabel: "Hide chat sidebar (host)" },
    }]);
  });
});
