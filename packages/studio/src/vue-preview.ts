import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { compileScript, compileStyle, compileTemplate, parse, type SFCScriptCompileOptions } from "vue/compiler-sfc";

type VueTypeFs = NonNullable<SFCScriptCompileOptions["fs"]>;
const emptyTypeFs: VueTypeFs = { fileExists: () => false, readFile: () => undefined };
const require = createRequire(import.meta.url);
let nextScope = 0;
let vendorTypes: Map<string, string> | undefined;

function getVendorTypes() {
  if (vendorTypes) return vendorTypes;
  const reka = path.join(path.dirname(require.resolve("reka-ui/package.json")), "dist");
  const sonner = path.dirname(require.resolve("vue-sonner/style.css"));
  vendorTypes = new Map([
    ...["index.d.ts", "index2.d.ts", "index3.d.ts"].map((file) =>
      [`__vendor/reka-ui/${file}`, readFileSync(path.join(reka, file), "utf8")] as const),
    ["__vendor/vue-sonner/index.d.ts", readFileSync(path.join(sonner, "index.d.ts"), "utf8")],
  ]);
  return vendorTypes;
}

/** Vue's type-macro resolver sees the current build's original paths, never the host disk. */
export function createVuePreviewTypeScope(readCatalogType: (relativePath: string) => string | undefined) {
  // Vue caches parsed type scopes by filename; isolate each build, including edited previews.
  const root = `/__studio_vue_types__/${++nextScope}/`;
  const config = JSON.stringify({ compilerOptions: {
    noLib: true,
    types: [],
    module: "ESNext",
    moduleResolution: "Bundler",
    paths: {
      "@/*": ["./*"],
      "@goopui/core": ["./packages/core/src/index.ts"],
      "reka-ui": ["./__vendor/reka-ui/index.d.ts"],
      "vue-sonner": ["./__vendor/vue-sonner/index.d.ts"],
    },
  } });
  const local = new Map<string, string | undefined>();
  function readFile(file: string): string | undefined {
    const normalized = path.posix.normalize(file.replaceAll("\\", "/"));
    if (!normalized.startsWith(root)) return undefined;
    const relative = normalized.slice(root.length);
    if (relative === "tsconfig.json") return config;
    if (relative.startsWith("__vendor/")) return getVendorTypes().get(relative);
    if (!/\.(?:[cm]?tsx?|vue)$/.test(relative)) return undefined;
    if (!local.has(relative)) local.set(relative, readCatalogType(relative));
    return local.get(relative);
  }
  const fs: VueTypeFs = { readFile, fileExists: (file) => readFile(file) !== undefined };
  return { fs, filename: (relative: string) => root + relative.replace(/^\/+/, "") };
}

function message(error: unknown): string {
  return typeof error === "string" ? error : error instanceof Error ? error.message : String(error);
}

export function compileVueSingleFile(source: string, filename: string, fs: VueTypeFs = emptyTypeFs): { entry: string; css: string } {
  const { descriptor, errors } = parse(source, { filename });
  if (errors.length) throw new Error(errors.map(message).join("\n"));
  if ([descriptor.script, descriptor.scriptSetup, descriptor.template, ...descriptor.styles].some((block) => block?.src)) {
    throw new Error("预览需要自包含的 Vue 文件，不支持 src 指向外部的区块。");
  }
  if (descriptor.template?.lang && descriptor.template.lang !== "html") {
    throw new Error("Vue 预览需要 HTML 模板。");
  }

  const id = `data-v-${createHash("sha1").update(source).digest("hex").slice(0, 8)}`;
  const scoped = descriptor.styles.some((style) => style.scoped);
  const parts: string[] = [];
  if (descriptor.script || descriptor.scriptSetup) {
    const script = compileScript(descriptor, {
      id,
      isProd: true,
      inlineTemplate: Boolean(descriptor.scriptSetup),
      genDefaultAs: "__StudioVue",
      templateOptions: { transformAssetUrls: false },
      fs,
    });
    parts.push(script.content);
  } else {
    parts.push("const __StudioVue = {};");
  }
  if (descriptor.template && !descriptor.scriptSetup) {
    const template = compileTemplate({
      source: descriptor.template.content,
      filename,
      id,
      scoped,
      isProd: true,
      transformAssetUrls: false,
    });
    if (template.errors.length) throw new Error(template.errors.map(message).join("\n"));
    parts.push(template.code, "__StudioVue.render = render;");
  }
  if (scoped) parts.push(`__StudioVue.__scopeId = ${JSON.stringify(id)};`);

  const css = descriptor.styles.map((style) => {
    if (style.module || (style.lang && style.lang !== "css")) {
      throw new Error("Vue 预览支持 CSS 和 scoped CSS，不支持 CSS Modules 或预处理器。");
    }
    const compiled = compileStyle({ source: style.content, filename, id, scoped: style.scoped });
    if (compiled.errors.length) throw new Error(compiled.errors.map(message).join("\n"));
    return compiled.code;
  }).join("\n");

  return { entry: parts.join("\n"), css };
}
