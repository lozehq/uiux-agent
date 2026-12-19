import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { StyleCatalogStore } from "../packages/studio/src/catalog.js";
import { LivePreviewCompiler } from "../packages/studio/src/preview-compiler.js";
import { getReactPreviewFixture } from "../packages/studio/src/preview-fixtures.js";

const catalog = new StyleCatalogStore(fileURLToPath(new URL("../style-library/", import.meta.url)));
const compiler = new LivePreviewCompiler(catalog);
const runtimeTargets = [
  "attachment", "assistant-sidebar", "composer-trigger-popover", "chat-b-ai-sdk-quick-start-json",
  "follow-up-suggestions", "markdown-text", "quote", "reasoning", "thread", "thread-list", "voice",
];
const collections = [
  ["elements-agent-handoff", "carried"],
  ["elements-chart", "points"],
  ["elements-flow-graph", "nodes"],
  ["elements-guardrail-notice", "alternatives"],
  ["elements-job-progress", "stages"],
  ["elements-retrieval-chunks", "chunks"],
  ["elements-spec-sheet", "rows"],
  ["elements-timeline", "events"],
  ["elements-trace-waterfall", "spans"],
  ["elements-web-search", "results"],
] as const;

async function nativePreview(id: string) {
  const detail = catalog.getComponentDetail(id, false)!;
  expect(detail, id).toBeTruthy();
  const fixture = getReactPreviewFixture(detail);
  expect(fixture, id).toBeDefined();
  expect(fixture?.exportName, id).toBeTruthy();
  expect(getReactPreviewFixture({ ...detail, id: `unrelated/${detail.slug}`, sourceId: "unrelated" })).toBeUndefined();
  const result = await compiler.compileComponentPreview(detail, { mode: "raw", embed: true });
  expect(result.compileError, id).toBeNull();
  expect(result.usedComponentId).toBe(id);
  expect(result.usedDemo).toBe(false);
  expect(result.html).toContain(`FIXTURE_EXPORT = ${JSON.stringify(fixture!.exportName)}`);
  expect(result.html).not.toContain("allow-same-origin");
  return { fixture: fixture!, result };
}

describe("Assistant UI native preview runtime", () => {
  it.each(runtimeTargets)("provides an isolated local runtime for %s", async slug => {
    const { fixture, result } = await nativePreview(`assistant-ui/${slug}`);
    expect(fixture.render).toBeTruthy();
    expect(result.html).toContain("/vendor/assistant-ui-react.mjs");
    expect(result.html).toContain("AssistantRuntimeProvider");
    expect(result.html).toContain("useLocalRuntime");
    expect(result.html).toContain("function PreviewFixture(");
    expect(result.html).not.toContain('api: "/api/chat"');
    expect(fixture.setup ?? "").not.toMatch(/getUserMedia|fetch\s*\(|new WebSocket/);
    if (slug === "chat-b-ai-sdk-quick-start-json") expect(fixture.runInDemo).toBe(true);
  });

  it("shares the installed Assistant runtime with Markdown without redirecting unrelated package versions", async () => {
    const detail = catalog.getComponentDetail("assistant-ui/markdown-text", false)!;
    const result = await compiler.compileComponentPreview(detail, { mode: "raw" });
    const map = JSON.parse(result.html.split('<script type="importmap">')[1]!.split('</script>')[0]!);
    // The offline Markdown entry now shares the installed runtime directly.
    // It must not depend on the old CDN-specific peer alias.
    expect(result.compileError).toBeNull();
    expect(result.html).toContain("/vendor/assistant-ui-react-markdown.mjs");
    expect(result.html).toContain("/vendor/assistant-ui-react.mjs");
    expect(result.html).not.toContain("/@assistant-ui/react-markdown/+esm");
    expect(result.html).not.toContain("@assistant-ui/react@0.15.35/+esm");
    expect(Object.keys(map.scopes ?? {}).some(key => key.includes("/@assistant-ui/react-markdown/"))).toBe(false);
    expect(Object.keys(map.imports).some(key => key.includes("@assistant-ui/react@0.15.35"))).toBe(false);
  });

  it("omits the Markdown peer scope from previews without Markdown imports", async () => {
    for (const id of ["assistant-ui/elements-chart", "tuffui/chart-card", "aceternity/globe"]) {
      const detail = catalog.getComponentDetail(id, false)!;
      const result = await compiler.compileComponentPreview(detail, { embed: true });
      expect(result.compileError, id).toBeNull();
      const map = JSON.parse(result.html.split('<script type="importmap">')[1]!.split('</script>')[0]!);
      expect(Object.keys(map.scopes ?? {}).some(key => key.includes("/@assistant-ui/react-markdown/")), id).toBe(false);
    }
  });

  it("keeps the Quick Start UI but removes the real transport from its preview graph", async () => {
    const detail = catalog.getComponentDetail("assistant-ui/chat-b-ai-sdk-quick-start-json", false)!;
    const result = await compiler.compileComponentPreview(detail, { mode: "raw" });
    expect(detail.sourceFiles[0]!.content).toContain('/api/chat');
    expect(result.html).not.toContain('/api/chat');
    expect(result.html).not.toContain('@assistant-ui/ai-sdk/+esm');
    expect(result.html).toContain('aui-thread-root');
    expect(result.html).toContain('useLocalRuntime');
  });

  it.each(collections)("supplies %s with native collection %s", async (slug, key) => {
    const { fixture } = await nativePreview(`assistant-ui/${slug}`);
    const list = fixture.props?.[key];
    expect(Array.isArray(list)).toBe(true);
    expect((list as unknown[]).length).toBeGreaterThan(0);
    const count = fixture.props?.visibleCount ?? fixture.props?.visibleResults;
    if (count !== undefined) {
      expect(Number.isInteger(count)).toBe(true);
      expect(count).toBeGreaterThan(0);
      expect(count).toBeLessThanOrEqual((list as unknown[]).length);
    }
  });

  it("keeps graph endpoints and trace durations coherent", async () => {
    const graph = (await nativePreview("assistant-ui/elements-flow-graph")).fixture.props as {
      nodes: { id: string }[]; edges: { from: string; to: string }[];
    };
    const ids = new Set(graph.nodes.map(node => node.id));
    expect(ids.size).toBe(graph.nodes.length);
    expect(graph.edges.length).toBeGreaterThan(0);
    expect(graph.edges.every(edge => ids.has(edge.from) && ids.has(edge.to))).toBe(true);
    const trace = (await nativePreview("assistant-ui/elements-trace-waterfall")).fixture.props as {
      totalMs: number; spans: { startMs: number; durationMs: number }[];
    };
    expect(trace.totalMs).toBeGreaterThan(0);
    expect(trace.spans.every(s => s.startMs >= 0 && s.durationMs > 0 && s.startMs + s.durationMs <= trace.totalMs)).toBe(true);
  });
});
