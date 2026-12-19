import { readFileSync, realpathSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import * as esbuild from "esbuild";
import type { VendorAsset } from "./vendor-bundler.js";

const shikiVersion = "4.6.1";
const languages = ["css", "diff", "html", "javascript", "json", "jsx", "markdown", "python", "shellscript", "sql", "tsx", "typescript", "yaml"];
const themes = ["github-dark", "github-light", "github-dark-default", "github-light-default"];
const modules = [
  ["shiki", shikiVersion, "shiki"],
  ["shiki/core", shikiVersion, "shiki-core"],
  ["shiki/engine/javascript", shikiVersion, "shiki-engine-javascript"],
  ["shiki/engine/oniguruma", shikiVersion, "shiki-engine-oniguruma"],
  ["shiki/wasm", shikiVersion, "shiki-wasm"],
  ["shiki/langs", shikiVersion, "shiki-langs"],
  ["shiki/themes", shikiVersion, "shiki-themes"],
  ...languages.map(lang => [`shiki/langs/${lang}.mjs`, shikiVersion, `shiki-langs-${lang}`]),
  ...themes.map(theme => [`shiki/themes/${theme}.mjs`, shikiVersion, `shiki-themes-${theme}`]),
  ["@shikijs/transformers", shikiVersion, "shiki-transformers"],
  ["streamdown", "2.8.2", "streamdown"],
  ["@streamdown/code", "2.0.1", "streamdown-code"],
  ["@streamdown/cjk", "1.0.6", "streamdown-cjk"],
  ["@streamdown/math", "1.1.0", "streamdown-math"],
  ["@streamdown/mermaid", "1.0.5", "streamdown-mermaid"],
  ["react-shiki/core", "0.11.3", "react-shiki-core"],
  ["marked", "18.4.1", "marked"],
  ["remark-breaks", "4.0.0", "remark-breaks"],
  ["use-stick-to-bottom", "1.1.6", "use-stick-to-bottom"],
  ["@icons-pack/react-simple-icons", "13.16.0", "react-simple-icons"],
  ["nanoid", "6.0.2", "nanoid"],
] as const;

export const markdownVendorEntries = modules.map(([moduleId, version, name]) => {
  const parts = moduleId.split("/");
  const packageName = moduleId.startsWith("@") ? parts.slice(0, 2).join("/") : parts[0]!;
  return { packageName, version, name, moduleId, versionedId: packageName + "@" + version + moduleId.slice(packageName.length) };
});

function browserStyle(filename: string, id: string): string {
  const css = readFileSync(filename, "utf8").replace(/url\(([^)]+)\)/g, (match, raw: string) => {
    const value = raw.trim().replace(/^["']|["']$/g, "");
    if (/^(?:data:|https?:|#)/.test(value)) return match;
    const file = path.resolve(path.dirname(filename), value);
    const mime = file.endsWith(".woff2") ? "font/woff2" : file.endsWith(".woff") ? "font/woff" : "font/ttf";
    return `url(data:${mime};base64,${readFileSync(file).toString("base64")})`;
  });
  return `if (typeof document !== "undefined" && !document.getElementById(${JSON.stringify(id)})) {
    const style = document.createElement("style"); style.id = ${JSON.stringify(id)};
    style.textContent = ${JSON.stringify(css)}; document.head.appendChild(style);
  }`;
}

/** One browser graph keeps Shiki's grammars/themes and Markdown plugins version-aligned. */
export async function buildMarkdownVendors(resolveDir: string): Promise<Map<string, VendorAsset>> {
  const entries: Record<string, string> = Object.fromEntries(markdownVendorEntries.map(({ moduleId, name }) => [name, `export * from ${JSON.stringify(moduleId)};`]));
  for (const name of [...languages.map(lang => `shiki-langs-${lang}`), ...themes.map(theme => `shiki-themes-${theme}`), "shiki-wasm", "remark-breaks"]) {
    const moduleId = markdownVendorEntries.find(entry => entry.name === name)!.moduleId;
    entries[name] += `export { default } from ${JSON.stringify(moduleId)};`;
  }
  // The preview's default is a supported JS-engine bundle, not a rewrite of explicit engines.
  // Re-export the complete upstream surface; explicit Oniguruma factories stay unchanged.
  entries.shiki += `
    import { createBundledHighlighter, createSingletonShorthands, guessEmbeddedLanguages } from "shiki/core";
    import { createJavaScriptRegexEngine } from "shiki/engine/javascript";
    import { bundledLanguages } from "shiki/langs";
    import { bundledThemes } from "shiki/themes";
    export const createHighlighter = createBundledHighlighter({ langs: bundledLanguages, themes: bundledThemes,
      engine: () => createJavaScriptRegexEngine() });
    export const { codeToHtml, codeToHast, codeToTokens, codeToTokensBase, codeToTokensWithThemes,
      getSingletonHighlighter, getLastGrammarState } = createSingletonShorthands(createHighlighter, { guessEmbeddedLanguages });
  `;
  entries.streamdown += browserStyle(path.join(resolveDir, "node_modules/streamdown/styles.css"), "uiux-streamdown-style");
  const mathRequire = createRequire(realpathSync(path.join(resolveDir, "node_modules/@streamdown/math/dist/index.js")));
  entries["streamdown-math"] += browserStyle(mathRequire.resolve("katex/dist/katex.min.css"), "uiux-katex-style");

  const result = await esbuild.build({
    entryPoints: Object.fromEntries(Object.keys(entries).map(name => [name, `markdown-entry:${name}`])),
    bundle: true, splitting: true, write: false, format: "esm", platform: "browser", target: ["es2022"],
    minify: true, outdir: "markdown-vendor-out", entryNames: "[name]", chunkNames: "chunk-[hash]",
    outExtension: { ".js": ".mjs" }, define: { "process.env.NODE_ENV": '"production"' },
    external: ["react", "react-dom", "react-dom/client", "react/jsx-runtime", "react/jsx-dev-runtime"],
    plugins: [{ name: "studio-markdown-runtime", setup(build) {
      build.onResolve({ filter: /^markdown-entry:/ }, args => ({ path: args.path.slice("markdown-entry:".length), namespace: "markdown-entry" }));
      build.onLoad({ filter: /.*/, namespace: "markdown-entry" }, args => ({ contents: entries[args.path]!, loader: "js", resolveDir }));
    } }],
  });
  return new Map(result.outputFiles.map(file => [path.basename(file.path), { code: file.text, contentType: "application/javascript; charset=utf-8" }]));
}
