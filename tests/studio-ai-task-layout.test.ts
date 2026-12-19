import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { StyleCatalogStore } from "../packages/studio/src/catalog.js";
import { LivePreviewCompiler } from "../packages/studio/src/preview-compiler.js";
import { getReactPreviewFixture } from "../packages/studio/src/preview-fixtures.js";

const catalog = new StyleCatalogStore(fileURLToPath(new URL("../style-library/", import.meta.url)));
const compiler = new LivePreviewCompiler(catalog);

// Inspect the rendered root tag, not CSS selectors embedded in module strings.
function previewRoot(html: string): string {
  const root = html.match(/<div id="root"[^>]*>/)?.[0];
  expect(root, "Missing preview root element").toBeDefined();
  return root!;
}
const styles = ["luma", "lyra", "maia", "mira", "nova", "rhea", "sera", "vega"];
const sources = ["aria", "base", "radix"].flatMap(family =>
  styles.map(style => `shadcn-${family}-${style}`),
);

describe("Studio native Assistant UI Task Card", () => {
  it("provides a complete local task part and native Assistant runtime", async () => {
    const detail = catalog.getComponentDetail("assistant-ui/task-card", false)!;
    expect(detail).toBeTruthy();
    const original = detail.sourceFiles.map(file => file.content);
    const fixture = getReactPreviewFixture(detail);
    expect(fixture?.exportName).toBe("TaskCard");
    expect(fixture?.entryFile).toBe("task-card.aui.tsx");
    const jsx = `${fixture?.setup ?? ""} ${fixture?.render ?? ""}`;
    expect(jsx).toContain("AssistantRuntimeProvider");
    expect(jsx).toContain("useLocalRuntime");
    expect(jsx).toContain("<Component");
    expect(jsx).toContain("part=");
    expect(jsx).not.toMatch(/fetch\(|new WebSocket|localStorage|sessionStorage/);
    const part = fixture?.props?.part as {
      type: string;
      toolCallId: string;
      toolName: string;
      args: Record<string, unknown>;
      argsText: string;
      status: { type: string };
      timing: { startedAt: number; completedAt: number };
      result: string;
      messages: Array<{ id: string; role: string; content: unknown[] }>;
    };
    expect(part.type).toBe("tool-call");
    expect(part.toolCallId).toBeTruthy();
    expect(part.toolName).toBeTruthy();
    expect(JSON.parse(part.argsText)).toEqual(part.args);
    expect(part.status.type).toBe("complete");
    expect(Number.isFinite(part.timing.startedAt)).toBe(true);
    expect(part.timing.completedAt).toBeGreaterThan(part.timing.startedAt);
    expect(part.result).toBeTruthy();
    expect(part.messages.length).toBeGreaterThanOrEqual(2);
    expect(new Set(part.messages.map(message => message.id)).size).toBe(part.messages.length);
    expect(part.messages.some(message => message.role === "user")).toBe(true);
    expect(part.messages.some(message => message.role === "assistant")).toBe(true);
    expect(part.messages.every(message => message.content.length > 0)).toBe(true);

    for (const embed of [true, false]) {
      const result = await compiler.compileComponentPreview(detail, {
        mode: "raw", embed, useLocalTailwind: true,
      });
      expect(result.compileError).toBeNull();
      expect(result.usedComponentId).toBe(detail.id);
      expect(result.usedDemo).toBe(false);
      expect(result.html).toContain("/vault/assistant-ui/task-card/task-card.aui.tsx");
      expect(result.html).toContain("/vendor/assistant-ui-react.mjs");
      expect(result.html).toContain("/vendor/assistant-ui-react-markdown.mjs");
      expect(result.html).not.toContain("/vendor/npm-v5/");
      expect(result.html).not.toContain("allow-same-origin");
      expect(result.html).not.toContain("allow-forms");
      if (embed) expect(previewRoot(result.html)).toContain('data-preview-layout="scroll"');
      else expect(previewRoot(result.html)).not.toContain("data-preview-layout");
    }
    expect(detail.sourceFiles.map(file => file.content)).toEqual(original);
  });

  it("does not apply the task runtime to unrelated registries", () => {
    const detail = catalog.getComponentDetail("assistant-ui/task-card", false)!;
    expect(getReactPreviewFixture({
      ...detail, id: "unrelated/task-card", sourceId: "unrelated",
    })).toBeUndefined();
  });
});

describe("Studio native AI example layout isolation", () => {
  for (const slug of ["message-scroller-example", "trace-example"]) {
    it.each(sources)(`keeps the original %s/${slug} reachable inside its thumbnail`, async source => {
      const id = `${source}/${slug}`;
      const detail = catalog.getComponentDetail(id, false)!;
      expect(detail, id).toBeTruthy();
      const original = detail.sourceFiles.map(file => file.content);
      const embedded = await compiler.compileComponentPreview(detail, {
        mode: "raw", embed: true, useLocalTailwind: true,
      });
      const desktop = await compiler.compileComponentPreview(detail, {
        mode: "raw", embed: false, useLocalTailwind: true,
      });
      for (const result of [embedded, desktop]) {
        expect(result.compileError, id).toBeNull();
        expect(result.usedComponentId).toBe(id);
        expect(result.usedDemo).toBe(false);
        expect(result.html).toContain("/vendor/ai-sdk-react.mjs");
        expect(result.html).not.toContain("/vendor/npm-v5/");
        expect(result.html).not.toContain("allow-same-origin");
        expect(result.html).not.toContain("allow-forms");
      }
      expect(previewRoot(embedded.html)).toContain('data-preview-layout="scroll"');
      expect(embedded.html).toContain("overflow-y: auto");
      expect(previewRoot(desktop.html)).not.toContain("data-preview-layout");
      expect(embedded.html).toContain("data-preview-chat-example");
      if (slug === "message-scroller-example") {
        expect(embedded.html).toContain("submitPreviewMessage");
        expect(embedded.html).toContain("SubmitEvent");
        const fixture = getReactPreviewFixture(detail)!;
        const layout = `${fixture.setup ?? ""} ${fixture.render ?? ""}`;
        expect(layout).toContain("data-preview-chat-example");
        expect(layout).toContain("message-scroller-viewport");
        expect(layout).toContain("message-scroller-content");
        expect(layout).toContain("card-header");
        expect(layout).toContain("card-footer");
        expect(layout).toContain("dvh");
        expect(layout).toContain("--card-spacing");
        expect(layout).toContain("overflow-y: auto");
        expect(layout).not.toMatch(/window\.scrollTo|document\.addEventListener|setInterval\(/);
      }
      expect(detail.sourceFiles.map(file => file.content)).toEqual(original);
    });
  }

  it("keeps unrelated registry entries outside the AI layout adapter", async () => {
    const detail = catalog.getComponentDetail("shadcn-aria-luma/button", false)!;
    expect(detail).toBeTruthy();
    const result = await compiler.compileComponentPreview(detail, {
      mode: "raw", embed: true, useLocalTailwind: true,
    });
    expect(result.compileError).toBeNull();
    expect(previewRoot(result.html)).not.toContain("data-preview-layout");
    expect(result.html).not.toContain("data-preview-chat-example");
  });
});
