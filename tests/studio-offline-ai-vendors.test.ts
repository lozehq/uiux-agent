import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { StyleCatalogStore } from "../packages/studio/src/catalog.js";
import { LivePreviewCompiler } from "../packages/studio/src/preview-compiler.js";
import { getLocalPreviewVendorUrl } from "../packages/studio/src/vendor-bundler.js";

const catalog = new StyleCatalogStore(fileURLToPath(new URL("../style-library/", import.meta.url)));
const compiler = new LivePreviewCompiler(catalog);

const entries = [
  ["@ai-sdk/react", "4.0.184", "ai-sdk-react"],
  ["ai", "7.0.179", "ai-sdk-core"],
  ["@assistant-ui/react-markdown", "0.14.26", "assistant-ui-react-markdown"],
  ["@assistant-ui/react-mcp", "0.1.29", "assistant-ui-react-mcp"],
  ["remark-gfm", "4.0.1", "remark-gfm"],
  ["react-markdown", "10.1.0", "react-markdown"],
] as const;

describe("Studio offline AI and Markdown browser graph", () => {
  it.each(entries)("maps reviewed runtime %s without a dynamic proxy", (name, version, filename) => {
    const url = getLocalPreviewVendorUrl(name);
    expect(url).toContain(`/vendor/${filename}.mjs?v=`);
    expect(getLocalPreviewVendorUrl(`${name}@${version}`)).toBe(url);
    expect(getLocalPreviewVendorUrl(name, [`${name}@^${version}`])).toBe(url);
    expect(getLocalPreviewVendorUrl(name, [`${name}@0.0.1`])).toBeUndefined();
    expect(getLocalPreviewVendorUrl(`${name}/private`)).toBeUndefined();
    expect(getLocalPreviewVendorUrl(`${name}/package.json`)).toBeUndefined();
  });

  it.each([
    "assistant-ui/elements-generative-markdown",
    "assistant-ui/markdown-text",
    "assistant-ui/reasoning",
    "assistant-ui/task-card",
    "chanhdai/work-experience",
    "shadcn-aria-luma/message-scroller-example",
    "shadcn-base-luma/message-scroller-example",
    "shadcn-radix-maia/trace-example",
  ])("keeps the original %s entry and local module graph", async id => {
    const detail = catalog.getComponentDetail(id, false)!;
    expect(detail, id).toBeTruthy();
    const original = detail.sourceFiles.map(file => file.content);
    for (const embed of [true, false]) {
      const result = await compiler.compileComponentPreview(detail, {
        mode: "raw", embed, useLocalTailwind: true,
      });
      expect(result.compileError, id).toBeNull();
      expect(result.usedComponentId).toBe(id);
      expect(result.usedDemo).toBe(false);
      expect(result.html).not.toMatch(/\/vendor\/npm-v\d+\/(?:@ai-sdk\/react|ai|@assistant-ui\/react-markdown|@assistant-ui\/react-mcp|remark-gfm|react-markdown)\/\+esm/);
      expect(result.html).not.toContain("allow-same-origin");
      expect(result.html).not.toContain("allow-forms");
      expect(result.html).not.toContain('data-preview-status="compile-error"');
      if (id.includes("message-scroller-example")) {
        expect(result.html).toContain("/vendor/ai-sdk-react.mjs");
        expect(result.html).toContain("transport");
      }
      if (id === "assistant-ui/markdown-text") {
        expect(result.html).toContain("/vendor/assistant-ui-react-markdown.mjs");
        expect(result.html).toContain("/vendor/assistant-ui-react.mjs");
      }
    }
    expect(detail.sourceFiles.map(file => file.content)).toEqual(original);
  });

  it.each(["chatbot", "tool-calling"])("isolates the PromptKit %s transport from backend requests", async slug => {
    const id = `promptkit/${slug}`;
    const detail = catalog.getComponentDetail(id, false)!;
    expect(detail.sourceFiles.some(file => file.content.includes(`/api/primitives/${slug}`))).toBe(true);
    const result = await compiler.compileComponentPreview(detail, {
      mode: "raw", embed: true, useLocalTailwind: true,
    });
    expect(result.compileError).toBeNull();
    expect(result.usedComponentId).toBe(id);
    expect(result.usedDemo).toBe(false);
    expect(result.html).not.toContain(`/api/primitives/${slug}`);
    expect(result.html).toContain("Local preview response");
    expect(result.html).toContain("/vendor/ai-sdk-react.mjs");
    expect(result.html).not.toMatch(/(?:window|globalThis)\.fetch\s*=/);
  });

  it("preserves custom transport expressions outside the reviewed registry modules", async () => {
    const result = await compiler.compileCustomCodePreview({
      framework: "react",
      code: `export default function Example() {
        return <button onClick={() => fetch("/api/primitives/chatbot")}>Load</button>;
      }`,
    });
    expect(result.compileError).toBeNull();
    expect(result.html).toContain("/api/primitives/chatbot");
    expect(result.html).not.toContain("Local preview response");
  });
});
