import { describe, expect, it } from "vitest";
import { extractDemoProps, reactPropNames, synthesizeReactProps, vuePropNames } from "@uiux-agent/composer";

const bentoSource = `export interface BentoItem { id: string; title: string; description: string; badge?: string; icon?: React.ReactNode }
export interface SpotlightBentoProps { items: BentoItem[]; variant?: "glass" | "elevated"; onSelectItem?: (id: string) => void; className?: string; heroImage?: string }
export function SpotlightBento(props: SpotlightBentoProps) { return null; }`;

describe("demo-example props", () => {
  it("takes literal values for declared props from the first example that renders the component", () => {
    const code = `import { SpotlightBento } from "./SpotlightBento";
const items = [
  { id: "a", title: "Realtime sync", description: "Edits land everywhere at once.", icon: <Bolt />, onClick: () => go() },
  { id: "b", title: "Offline mode", description: "Keep working on a plane.", badge: "Beta" },
] as const;
export default function Demo() {
  return <SpotlightBento items={items} variant="elevated" onSelectItem={(id) => console.log(id)} className="mt-8" heroImage="/hero.png" unknownProp="x" />;
}`;
    const allowed = reactPropNames(bentoSource, "SpotlightBento");
    expect(allowed).toEqual(["items", "variant", "onSelectItem", "className", "heroImage"]);
    const result = extractDemoProps([{ title: "Other", code: "<Card title=\"x\" />" }, { title: "Basic", code }], "react", {
      componentName: "SpotlightBento",
      allowed,
      exclude: ["onSelectItem"],
    });
    expect(result.example).toBe("Basic");
    expect(result.props).toEqual({
      items: [
        { id: "a", title: "Realtime sync", description: "Edits land everywhere at once." },
        { id: "b", title: "Offline mode", description: "Keep working on a plane.", badge: "Beta" },
      ],
      variant: "elevated",
    });
  });

  it("drops values that carry a vault marker, a path or a private file name", () => {
    const code = `<SpotlightBento items={[{ id: "a", title: "@vault internal", description: "ok" }]} variant="glass" />`;
    const result = extractDemoProps([{ title: "Leaky", code }], "react", {
      componentName: "SpotlightBento",
      allowed: ["items", "variant"],
      privatePaths: ["spotlight-bento/SpotlightBento.tsx"],
    });
    expect(result.props).toEqual({ variant: "glass" });
    const pathy = extractDemoProps([{ title: "Path", code: `<SpotlightBento variant="./spotlight-bento/SpotlightBento.tsx" />` }], "react", {
      componentName: "SpotlightBento",
      allowed: ["variant"],
    });
    expect(pathy.props).toEqual({});
  });

  it("reads Vue examples: static and bound attributes, with consts from the script", () => {
    const script = `const props = defineProps<{ columns: Array<{ id: string; title: string }>; allowInlineCreate?: boolean; dense?: boolean }>();`;
    expect(vuePropNames(script)).toEqual(["columns", "allowInlineCreate", "dense"]);
    const code = `<template>
  <ElasticKanbanBoard :columns="columns" allow-inline-create @move-card="onMove" :dense="false" />
</template>
<script setup lang="ts">
const columns = [{ id: "todo", title: "Backlog" }, { id: "done", title: "Shipped" }];
function onMove() {}
</script>`;
    const result = extractDemoProps([{ title: "Board", code }], "vue", { componentName: "ElasticKanbanBoard", allowed: vuePropNames(script) });
    expect(result.props).toEqual({
      columns: [{ id: "todo", title: "Backlog" }, { id: "done", title: "Shipped" }],
      allowInlineCreate: true,
      dense: false,
    });
  });

  it("returns nothing when no example renders the component", () => {
    expect(extractDemoProps([], "react", { componentName: "X", allowed: ["a"] })).toEqual({ props: {} });
    expect(extractDemoProps([{ title: "t", code: "<Y a=\"1\" />" }], "react", { componentName: "X", allowed: ["a"] })).toEqual({ props: {} });
  });

  it("fills readonly lists and aliased states used by catalog message and tool components", () => {
    const source = `type Status = "running" | "done" | "failed";
      interface Tool { id: string; label: string; state: Status }
      export function AgentPanel(props: { words: readonly string[]; tools: readonly Tool[]; steps: readonly (string | { label: string })[] }) { return null; }`;
    const { props } = synthesizeReactProps(source, "AgentPanel", { title: "任务", summary: "公开摘要", cjk: true });
    expect(props.words).toEqual([expect.any(String), expect.any(String), expect.any(String)]);
    expect(props.steps).toEqual([expect.any(String), expect.any(String), expect.any(String)]);
    expect(props.tools).toEqual([
      { id: "item-1", label: expect.any(String), state: "running" },
      { id: "item-2", label: expect.any(String), state: "running" },
      { id: "item-3", label: expect.any(String), state: "running" },
    ]);
  });

  it("fills required props with neutral, distinct placeholders, never contract text", () => {
    const spec = synthesizeReactProps(bentoSource, "SpotlightBento", { title: "Spotlight", summary: "", cjk: false });
    const items = spec.props.items as Array<Record<string, unknown>>;
    expect(items.map((item) => item.title)).toEqual(["Built for speed", "Works with your stack", "Secure by default"]);
    expect(new Set(items.map((item) => item.description)).size).toBe(3);
    expect(items[0]!.badge).toBe("New");
    expect(spec.props.variant).toBeUndefined();
    const zh = synthesizeReactProps(bentoSource, "SpotlightBento", { title: "聚光", summary: "", cjk: true });
    expect((zh.props.items as Array<Record<string, unknown>>)[0]!.title).toBe("快速上手");
  });
});
