import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { StyleCatalogStore } from "../packages/studio/src/catalog.js";
import { LivePreviewCompiler } from "../packages/studio/src/preview-compiler.js";
import { getReactPreviewFixture } from "../packages/studio/src/preview-fixtures.js";

const catalog = new StyleCatalogStore(fileURLToPath(new URL("../style-library/", import.meta.url)));
const compiler = new LivePreviewCompiler(catalog);
const targets = [
  ["magicui/code-comparison", "CodeComparison"],
  ["beui/code-block", "CodeBlock"],
  ["promptkit/code-block", "CodeBlock"],
  ["promptkit/markdown", "Markdown"],
  ["promptkit/message", "Message"],
  ["ai-elements/message", "Message"],
  ["ai-elements/reasoning", "Reasoning"],
  ["promptkit/reasoning", "Reasoning"],
  ["watermelon/code", "Code"],
  ["watermelon/code-tabs", "CodeTabs"],
  ["assistant-ui/elements-shiki-highlighter", "SyntaxHighlighter"],
  ["assistant-ui/shiki-highlighter", "SyntaxHighlighter"],
  ["kibo-ui/code-block", "CodeBlock"],
  ["beui/file-diff", "FileDiff"],
] as const;

describe("Studio original syntax and Markdown preview inputs", () => {
  it.each(targets)("supplies the native %s contract", async (id, exportName) => {
    const detail = catalog.getComponentDetail(id, false)!;
    expect(detail, id).toBeTruthy();
    const before = detail.sourceFiles.map(file => file.content);
    const fixture = getReactPreviewFixture(detail);
    expect(fixture, id).toBeDefined();
    expect(fixture?.exportName).toBe(exportName);
    const result = await compiler.compileComponentPreview(detail, { mode: "raw", embed: true, useLocalTailwind: true });
    expect(result.compileError, id).toBeNull();
    expect(result.usedComponentId).toBe(id);
    expect(result.usedDemo).toBe(false);
    expect(detail.sourceFiles.map(file => file.content)).toEqual(before);
  });

  it("passes real code to both native Shiki highlighters", () => {
    for (const id of ["assistant-ui/elements-shiki-highlighter", "assistant-ui/shiki-highlighter"]) {
      const fixture = getReactPreviewFixture(catalog.getComponentDetail(id, false)!);
      expect(fixture?.props?.code).toContain("const");
      expect(fixture?.props?.language).toBe("typescript");
      expect(fixture?.props?.engine).toBeUndefined();
    }
  });

  it("keeps Markdown content textual and preserves native compound children", () => {
    const message = getReactPreviewFixture(catalog.getComponentDetail("ai-elements/message", false)!);
    expect(message?.render).toContain("TargetMod.MessageResponse");
    expect(message?.props?.children).toMatch(/```typescript/);
    const reasoning = getReactPreviewFixture(catalog.getComponentDetail("ai-elements/reasoning", false)!);
    expect(reasoning?.render).toContain("TargetMod.ReasoningContent");
    const prompt = getReactPreviewFixture(catalog.getComponentDetail("promptkit/code-block", false)!);
    expect(prompt?.render).toContain("TargetMod.CodeBlockCode");
  });
});
