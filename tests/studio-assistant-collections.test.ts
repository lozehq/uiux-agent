import path from "node:path";
import { fileURLToPath } from "node:url";
import { createStudioApp } from "@uiux-agent/studio";
import { beforeAll, describe, expect, it } from "vitest";

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const text = expect.any(String);
const number = expect.any(Number);

// Match the native props serialized into the raw preview, including nested collections.
const samples = [
  ["background-inbox", "BackgroundInbox", { runs: expect.arrayContaining([
    expect.objectContaining({ id: text, title: text, elapsed: text, state: "ready" }),
  ]) }],
  ["file-tree", "FileTree", { visibleCount: number, totalAdditions: number, totalDeletions: number, nodes: expect.arrayContaining([
    expect.objectContaining({ path: text, name: text, depth: 0, kind: "folder" }),
    expect.objectContaining({ path: text, name: text, depth: 1, kind: "file" }),
  ]) }],
  ["mcp-server-panel", "McpServerPanel", { expandedId: text, servers: expect.arrayContaining([
    expect.objectContaining({ id: text, name: text, transport: text, status: "connected", tools: expect.arrayContaining([text]) }),
  ]) }],
  ["memory-chips", "MemoryChips", { chips: expect.arrayContaining([
    expect.objectContaining({ id: text, text, change: "added" }),
  ]) }],
  ["prompt-library", "PromptLibrary", { query: "", selectedId: text, prompts: expect.arrayContaining([
    expect.objectContaining({ id: text, name: text, body: text, variables: expect.arrayContaining([text]) }),
  ]) }],
  ["research-report", "ResearchReport", { title: text, sourcesRead: number, sections: expect.arrayContaining([
    expect.objectContaining({ id: text, heading: text, state: "done", sources: number }),
  ]) }],
  ["reviewable-diff", "ReviewableDiff", { filename: text, hunks: expect.arrayContaining([
    expect.objectContaining({ id: text, range: text, decision: "pending", lines: expect.arrayContaining([
      expect.objectContaining({ kind: "removed", text }), expect.objectContaining({ kind: "added", text }),
    ]) }),
  ]) }],
  ["tool-group", "ToolGroup", { label: text, open: true, tools: expect.arrayContaining([
    expect.objectContaining({ id: text, name: text, target: text, state: "done", durationMs: number }),
  ]) }],
] as const;

describe("Studio raw assistant-ui collection previews", () => {
  const studio = createStudioApp({ styleLibDir: path.join(rootDir, "style-library"), resolveDir: path.join(rootDir, "packages/studio") });
  beforeAll(() => studio.ready(), 30_000);

  it.each(samples)("supplies the native collection contract for %s", async (slug, exportName, expected) => {
    const id = `assistant-ui/elements-${slug}`;
    const detail = studio.catalog.getComponentDetail(id, true)!;
    const preview = await studio.compiler.compileComponentPreview(detail, { mode: "raw" });
    expect(preview.compileError).toBeNull();
    expect(preview.usedComponentId).toBe(id);
    expect(preview.usedDemo).toBe(false);
    const json = /\bFIXTURE_PROPS = (\{[^\n]*\}|null);/.exec(preview.html)?.[1];
    const props = JSON.parse(json ?? "null");
    expect(props).toMatchObject(expected);
    expect(preview.html).toContain(`FIXTURE_EXPORT = "${exportName}";`);
    if (slug === "prompt-library") expect(props.prompts).toContainEqual(expect.objectContaining({ id: props.selectedId }));
    if (slug === "mcp-server-panel") expect(props.servers).toContainEqual(expect.objectContaining({ id: props.expandedId }));
    if (slug === "file-tree") expect(props.visibleCount).toBe(props.nodes.length);
  });
});
