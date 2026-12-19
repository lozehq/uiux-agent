import { createHash } from "node:crypto";
import { compileScript, compileStyle, compileTemplate, parse } from "vue/compiler-sfc";

export interface CompiledVueSfc {
  /** ES module (TypeScript when the SFC uses lang="ts") exporting the component as default. */
  code: string;
  css: string;
  /** Script block text, for props synthesis. */
  scriptText: string;
}

function message(error: unknown): string {
  return typeof error === "string" ? error : error instanceof Error ? error.message : String(error);
}

/**
 * Compile one self-contained Vue SFC in Plane B. No file system access: type
 * macros that point at other files are not resolved.
 */
export function compileVueSfc(source: string, filename: string): CompiledVueSfc {
  const { descriptor, errors } = parse(source, { filename });
  if (errors.length) throw new Error(errors.map(message).join("\n"));
  if ([descriptor.script, descriptor.scriptSetup, descriptor.template, ...descriptor.styles].some((block) => block?.src)) {
    throw new Error("Vue SFC blocks with external src are not supported.");
  }
  if (!descriptor.template && !descriptor.script && !descriptor.scriptSetup) {
    throw new Error("Vue SFC has no template or script block.");
  }
  const id = `data-v-${createHash("sha1").update(source).digest("hex").slice(0, 8)}`;
  const scoped = descriptor.styles.some((style) => style.scoped);
  const parts: string[] = [];
  if (descriptor.script || descriptor.scriptSetup) {
    const script = compileScript(descriptor, {
      id,
      isProd: true,
      inlineTemplate: Boolean(descriptor.scriptSetup),
      genDefaultAs: "__UiuxVue",
      templateOptions: { transformAssetUrls: false },
      fs: { fileExists: () => false, readFile: () => undefined },
    });
    parts.push(script.content);
  } else {
    parts.push("const __UiuxVue = {};");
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
    parts.push(template.code, "__UiuxVue.render = render;");
  }
  if (scoped) parts.push(`__UiuxVue.__scopeId = ${JSON.stringify(id)};`);
  parts.push("export default __UiuxVue;");

  const css = descriptor.styles.map((style) => {
    if (style.module || (style.lang && style.lang !== "css")) {
      throw new Error("Only plain or scoped CSS is supported in Vue SFC styles.");
    }
    const compiled = compileStyle({ source: style.content, filename, id, scoped: style.scoped });
    if (compiled.errors.length) throw new Error(compiled.errors.map(message).join("\n"));
    return compiled.code;
  }).join("\n");

  const scriptText = [descriptor.scriptSetup?.content, descriptor.script?.content].filter(Boolean).join("\n");
  return { code: parts.join("\n"), css, scriptText };
}
