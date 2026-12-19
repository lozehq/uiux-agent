import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { buildMarkdownVendors } from "../packages/studio/src/preview-markdown-runtime.js";
import { describe, expect, it } from "vitest";
import { StyleCatalogStore } from "../packages/studio/src/catalog.js";
import { LivePreviewCompiler } from "../packages/studio/src/preview-compiler.js";
import { getLocalPreviewVendorUrl, VendorBundleManager } from "../packages/studio/src/vendor-bundler.js";

const catalog = new StyleCatalogStore(fileURLToPath(new URL("../style-library/", import.meta.url)));
const compiler = new LivePreviewCompiler(catalog);
const entries = [
  ["shiki", "4.6.1", "shiki"],
  ["shiki/core", "4.6.1", "shiki-core"],
  ["shiki/engine/javascript", "4.6.1", "shiki-engine-javascript"],
  ["shiki/engine/oniguruma", "4.6.1", "shiki-engine-oniguruma"],
  ["shiki/wasm", "4.6.1", "shiki-wasm"],
  ["shiki/langs", "4.6.1", "shiki-langs"],
  ["shiki/themes", "4.6.1", "shiki-themes"],
  ["@shikijs/transformers", "4.6.1", "shiki-transformers"],
  ["streamdown", "2.8.2", "streamdown"],
  ["@streamdown/code", "2.0.1", "streamdown-code"],
  ["@streamdown/cjk", "1.0.6", "streamdown-cjk"],
  ["@streamdown/math", "1.1.0", "streamdown-math"],
  ["@streamdown/mermaid", "1.0.5", "streamdown-mermaid"],
  ["react-shiki/core", "0.11.3", "react-shiki-core"],
] as const;
const languages = ["css", "diff", "html", "javascript", "json", "jsx", "markdown", "python", "shellscript", "sql", "tsx", "typescript", "yaml"];
const themes = ["github-dark", "github-light", "github-dark-default", "github-light-default"];

describe("Studio offline syntax highlighting and streaming Markdown", () => {
  it.each(entries)("maps the reviewed %s entry without accepting other versions", (specifier, version, filename) => {
    const packageName = specifier.startsWith("@") ? specifier.split("/").slice(0, 2).join("/") : specifier.split("/")[0]!;
    const suffix = specifier.slice(packageName.length);
    const url = getLocalPreviewVendorUrl(specifier);
    expect(url).toContain(`/vendor/${filename}.mjs?v=`);
    expect(getLocalPreviewVendorUrl(`${packageName}@${version}${suffix}`)).toBe(url);
    expect(getLocalPreviewVendorUrl(specifier, [`${packageName}@^${version}`])).toBe(url);
    expect(getLocalPreviewVendorUrl(specifier, [`${packageName}@0.0.1`])).toBeUndefined();
  });

  it.each(languages)("maps the original lazy grammar %s.mjs", lang => {
    expect(getLocalPreviewVendorUrl(`shiki/langs/${lang}.mjs`)).toContain(`/vendor/shiki-langs-${lang}.mjs?v=`);
  });

  it.each(themes)("maps the original theme %s.mjs", theme => {
    expect(getLocalPreviewVendorUrl(`shiki/themes/${theme}.mjs`)).toContain(`/vendor/shiki-themes-${theme}.mjs?v=`);
  });

  it("does not substitute unknown subpaths or incompatible grammar versions", () => {
    expect(getLocalPreviewVendorUrl("shiki/private")).toBeUndefined();
    expect(getLocalPreviewVendorUrl("shiki/langs/not-a-language.mjs")).toBeUndefined();
    expect(getLocalPreviewVendorUrl("shiki/langs/typescript.mjs", ["shiki@3.0.0"])).toBeUndefined();
  });

  it.each([
    "magicui/code-comparison", "promptkit/code-block", "ai-elements/message",
    "ai-elements/reasoning", "assistant-ui/elements-shiki-highlighter",
    "beui/code-block", "shadcn-base-luma/code-block-example",
  ])("compiles the original %s with only local highlighting dependencies", async id => {
    const detail = catalog.getComponentDetail(id, false)!;
    expect(detail, id).toBeTruthy();
    const original = detail.sourceFiles.map(file => file.content);
    for (const embed of [true, false]) {
      const result = await compiler.compileComponentPreview(detail, { mode: "raw", embed, useLocalTailwind: true });
      expect(result.compileError, id).toBeNull();
      expect(result.usedComponentId).toBe(id);
      expect(result.usedDemo).toBe(false);
      expect(result.html).not.toMatch(/\/vendor\/npm-v5\/(?:shiki|@shikijs\/|streamdown|@streamdown\/|react-shiki)/);
      expect(result.html).not.toContain("allow-same-origin");
      expect(result.html).not.toContain("wasm-unsafe-eval");
    }
    expect(detail.sourceFiles.map(file => file.content)).toEqual(original);
  });

  it("preserves explicit Oniguruma requests in custom code", async () => {
    const result = await compiler.compileCustomCodePreview({ framework: "react", code: `
      import { createOnigurumaEngine } from "shiki/engine/oniguruma";
      export default function Engine() { return <span>{String(createOnigurumaEngine)}</span>; }
    ` });
    expect(result.compileError).toBeNull();
    expect(result.html).toContain("/vendor/shiki-engine-oniguruma.mjs");
    expect(result.html).not.toContain("wasm-unsafe-eval");
  });

  it("preserves Shiki embedded-language detection in Markdown shorthand calls", async () => {
    const assets = await buildMarkdownVendors(fileURLToPath(new URL("../packages/studio/", import.meta.url)));
    const dir = await mkdtemp(path.join(tmpdir(), "studio-markdown-tokens-"));
    try {
      for (const [name, asset] of assets) await writeFile(path.join(dir, name), asset.code);
      const shiki = await import(pathToFileURL(path.join(dir, "shiki.mjs")).href);
      const result = await shiki.codeToTokens('```typescript\nconst greeting: string = "Hello";\n```', {
        lang: "markdown", theme: "github-dark", guessEmbeddedLanguages: true,
      });
      const inner = result.tokens[1] as Array<{ content: string; color: string }>;
      expect(inner.map(token => token.content).join("")).toBe('const greeting: string = "Hello";');
      expect(inner.length).toBeGreaterThan(1);
      expect(new Set(inner.map(token => token.color)).size).toBeGreaterThan(1);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  }, 120_000);

  it("builds a closed browser graph with the reviewed grammar and plugin entries", async () => {
    const manager = new VendorBundleManager(
      fileURLToPath(new URL("../style-library/", import.meta.url)),
      fileURLToPath(new URL("../packages/studio/", import.meta.url)),
    );
    await manager.ensureReady();
    for (const [, , filename] of entries) expect(manager.getAsset(`${filename}.mjs`), filename).not.toBeNull();
    for (const name of manager.listAssetNames()) {
      const asset = manager.getAsset(name)!;
      for (const match of asset.code.matchAll(/["']\.\/(chunk-[\w-]+\.mjs)["']/g)) {
        expect(manager.getAsset(match[1]!), `${name} -> ${match[1]}`).not.toBeNull();
      }
    }
  }, 120_000);
});
