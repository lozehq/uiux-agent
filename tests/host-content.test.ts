import { describe, expect, it } from "vitest";
import type { BlueprintNode, PublicComponentContract } from "@uiux-agent/schema";
import {
  displayTitle,
  isCjkLang,
  prepareHostStack,
  sectionCopy,
  type HostPrepareInput,
} from "../packages/composer/src/plane-b/host-runtime.js";

const widgetSource = `
  interface WidgetProps {
    title: string; summary: string; variant?: "plain" | "glass";
    open: boolean; onOpenChange: (open: boolean) => void;
    value?: string; defaultValue?: string; onValueChange?: (value: string) => void;
    onAction?: () => void;
  }
  export function Widget(props: WidgetProps) { return null; }
`;
const contract: PublicComponentContract = {
  id: "fixture/widget", namespace: "default", name: "Widget", displayName: "Fixture widget",
  version: "1.0.0", tier: "block", category: "custom", framework: "react-tsx", styleSystem: "vanilla-css",
  summary: "Contract metadata is not visible copy.", useCases: [], antiPatterns: [], visualTags: [],
  interactionPrimitives: [], motionProfile: { library: "none", intensity: "subtle", supportsReducedMotion: true },
  propsContract: [], events: [], slots: [], customizableDimensions: [], variants: [], designTokenRefs: [],
  externalPackageNames: [], qualityScore: 80, updatedAt: "2026-01-01T00:00:00.000Z",
};
const node: BlueprintNode = {
  nodeId: "widget", componentId: contract.id, region: "hero", strategy: "reuse",
  title: "节点标题 / Node title", summary: "Node summary", rationale: "Fixture",
};
const page = { pageTitle: "Page headline", pageSummary: "Page body", lang: "en" };
const component = {
  kind: "react" as const, propsSource: widgetSource, mountName: "Widget",
  examples: [] as Array<{ title: string; code: string }>, slotNames: [] as string[],
  typeSources: [] as string[], localAssets: false,
};

interface FixtureOptions {
  source?: string;
  framework?: PublicComponentContract["framework"];
  examples?: Array<{ title: string; code: string }>;
  node?: Partial<BlueprintNode>;
  page?: Partial<typeof page>;
  override?: NonNullable<HostPrepareInput["nodeOverrides"]>[string];
  scheme?: "light" | "dark";
}

function fixtureInput(options: FixtureOptions = {}): HostPrepareInput {
  const framework = options.framework ?? contract.framework;
  const file = {
    relativePath: framework === "html-css-js" ? "Widget.html" : "Widget.tsx",
    language: framework === "html-css-js" ? "html" as const : "tsx" as const,
    role: "entry" as const, content: options.source ?? widgetSource,
  };
  return {
    ...page, ...options.page, scheme: options.scheme,
    nodes: [{ ...node, ...options.node }],
    contracts: new Map([[contract.id, { ...contract, framework }]]),
    closure: {
      components: [{
        id: contract.id, namespace: "default", contentHash: "fixture", entryFile: file.relativePath,
        exports: ["Widget"], sourceFiles: [file], internalDeps: [], externalDeps: {},
        extensionGuide: { safeMutationPoints: [], invariants: [], compositionTips: [], stateHooks: [] },
        examples: options.examples ?? [], provenance: { originType: "open-source-curated", license: "MIT" },
        updatedAt: "2026-01-01T00:00:00.000Z",
      }],
      sharedModules: [], mergedExternalDeps: {}, missingInternalDeps: [],
    },
    ...(options.override ? { nodeOverrides: { [contract.id]: options.override } } : {}),
  };
}

function preparedContent(options: FixtureOptions = {}) {
  const prepared = prepareHostStack(fixtureInput(options));
  expect(prepared.fallbacks).toEqual([]);
  return prepared.mounts.get(node.nodeId)!;
}

describe("isolated node content construction", () => {
  it("builds React content from copy and prop inputs without runtime modules", async () => {
    const { buildNodeContent } = await import("../packages/composer/src/plane-b/host-content.js");
    const result = buildNodeContent(component, contract, node, { ...page, scheme: "light" });
    expect(result.spec.props).toEqual({ title: "Page headline", summary: "Page body" });
    expect(result.spec.label).toBe("Node title");
    expect(result.spec.scheme).toBe("light");
    expect(result.content).toBe("placeholder");
  });

  it("merges author data while preserving explicit copy and chosen variant", async () => {
    const { buildNodeContent } = await import("../packages/composer/src/plane-b/host-content.js");
    const result = buildNodeContent({ ...component,
      examples: [{ title: "Author", code: '<Widget title="Author headline" summary="Author body" variant="glass" />' }],
    }, contract, { ...node, variant: "plain" }, { ...page, override: { title: "Requested headline" } });
    expect(result.spec.props).toEqual({ title: "Requested headline", summary: "Author body", variant: "plain" });
    expect(result.content).toBe("demo");
  });

  it("preserves Vue demo extraction using a script rather than a compiled runtime", async () => {
    const { buildNodeContent } = await import("../packages/composer/src/plane-b/host-content.js");
    const result = buildNodeContent({ ...component, kind: "vue",
      propsSource: 'defineProps<{ title: string; summary: string; variant?: "plain" | "glass" }>()',
      examples: [{ title: "Author", code: '<template><Widget title="Vue headline" summary="Vue body" variant="glass" /></template>' }],
    }, contract, { ...node, variant: "plain" }, page);
    expect(result.spec.props).toEqual({ title: "Vue headline", summary: "Vue body", variant: "plain" });
    expect(result.content).toBe("demo");
  });

  it("builds HTML slots using only slot names and page copy", async () => {
    const { buildNodeContent } = await import("../packages/composer/src/plane-b/host-content.js");
    const result = buildNodeContent({ ...component, kind: "html", propsSource: undefined,
      slotNames: ["headline", "subcopy", "badge"],
    }, contract, node, page);
    expect(result.spec.props).toEqual({});
    expect(result.spec.slots).toEqual({ headline: "Page headline", subcopy: "Page body" });
    expect(result.content).toBe("defaults");
  });

  it("keeps controlled props and callbacks out of the demo merge", async () => {
    const { buildNodeContent } = await import("../packages/composer/src/plane-b/host-content.js");
    const result = buildNodeContent({ ...component,
      examples: [{ title: "Author", code: '<Widget open={true} value="fixed" defaultValue="initial" onAction={() => {}} />' }],
    }, contract, node, page);
    expect(result.spec.props).toEqual({ title: "Page headline", summary: "Page body", defaultValue: "initial" });
    expect(result.spec.callbacks).toEqual(["onValueChange", "onAction"]);
    expect(result.spec.controlled).toEqual([{ prop: "open", event: "onOpenChange", initial: false }]);
  });
});

// Pin real preparation behavior before extracting the content builder.
describe("host content compatibility", () => {
  it("uses page copy for the hero and localizes the node label", () => {
    const mount = preparedContent({ scheme: "dark" });
    expect(mount.spec.props).toEqual({ title: "Page headline", summary: "Page body" });
    expect(mount.spec.label).toBe("Node title");
    expect(mount.spec.scheme).toBe("dark");
    expect(mount.content).toBe("placeholder");
  });

  it("keeps author copy ahead of generated placeholders", () => {
    const mount = preparedContent({ examples: [{ title: "Author", code: '<Widget title="Author headline" summary="Author body" variant="glass" />' }] });
    expect(mount.spec.props).toEqual({ title: "Author headline", summary: "Author body", variant: "glass" });
    expect(mount.content).toBe("demo");
  });

  it("keeps explicit copy and blueprint variant ahead of author data", () => {
    const mount = preparedContent({
      override: { title: "Requested headline", summary: "Requested body" }, node: { variant: "plain" },
      examples: [{ title: "Author", code: '<Widget title="Author headline" summary="Author body" variant="glass" />' }],
    });
    expect(mount.spec.props).toEqual({ title: "Requested headline", summary: "Requested body", variant: "plain" });
    expect(mount.content).toBe("demo");
  });

  it("excludes controlled state and action callbacks from author data", () => {
    const mount = preparedContent({ examples: [{ title: "Controlled", code: '<Widget open={true} value="fixed" defaultValue="initial" onOpenChange={() => {}} onAction={() => {}} />' }] });
    expect(mount.spec.props).toEqual({ title: "Page headline", summary: "Page body", defaultValue: "initial" });
    expect(mount.spec.callbacks).toEqual(["onValueChange", "onAction"]);
    expect(mount.spec.controlled).toEqual([{ prop: "open", event: "onOpenChange", initial: false }]);
  });

  it("leaves variant-only props classified as native defaults", () => {
    const mount = preparedContent({
      source: 'export function Widget(props: { variant?: "plain" | "glass" }) { return null; }',
      node: { variant: "glass" },
    });
    expect(mount.spec.props).toEqual({ variant: "glass" });
    expect(mount.content).toBe("defaults");
  });

  it("fills only HTML heading and summary slots with page copy", () => {
    const mount = preparedContent({
      framework: "html-css-js", override: { title: "Not an HTML slot override" },
      source: '<section><h1 data-slot="headline">Original</h1><p data-slot="subcopy">Original body</p><b data-slot="badge">Beta</b></section>',
    });
    expect(mount.kind).toBe("html");
    expect(mount.spec.slots).toEqual({ headline: "Page headline", subcopy: "Page body" });
    expect(mount.content).toBe("defaults");
  });

  it("does not duplicate the heading into an HTML summary slot", () => {
    const mount = preparedContent({
      framework: "html-css-js", page: { pageSummary: "Page headline" },
      source: '<section><h1 data-slot="headline">Original</h1><p data-slot="subcopy">Original body</p></section>',
    });
    expect(mount.spec.slots).toEqual({ headline: "Page headline" });
  });

  it("preserves existing title and section-copy exports", () => {
    expect(displayTitle(node.title, "zh-CN")).toBe("节点标题");
    expect(displayTitle(node.title, "en")).toBe("Node title");
    expect(isCjkLang("ja-JP")).toBe(true);
    expect(sectionCopy({ category: "pricing", name: "Pricing" }, "main", page).title).toBe("Choose your plan");
    expect(sectionCopy({ category: "pricing", name: "Pricing" }, "hero", page)).toEqual({ title: "Page headline", summary: "Page body" });
  });
});
