import { createHash } from "node:crypto";

/**
 * CSS Modules for the hosted preview. Style-library components (arcui and
 * others) style themselves with `import styles from "./x.module.css"` and
 * `className={styles.root}`. The preview bundler only collects plain CSS, so
 * without this every such class is `undefined` and the component renders as
 * bare text. Here each local class selector gets a stable scoped name, the
 * sheet is rewritten to use it, and the module's default export maps the
 * original names to the scoped ones, the way a host bundler (Vite, Next.js)
 * would. `:global(...)` keeps its contents unscoped; strings, `url(...)` and
 * numbers are never touched. The exported package keeps the original
 * `.module.css` files, since the host project's own bundler handles them.
 */
export interface CssModuleResult {
  css: string;
  classes: Record<string, string>;
  /** JS module source exporting the class map. */
  js: string;
}

export function isCssModulePath(file: string): boolean {
  return /\.module\.css$/i.test(file);
}

const IDENT_START = /[_a-zA-Z\\-]/;
const IDENT_CHAR = /[\w\\-]/;

function readIdent(text: string, at: number): string {
  let end = at;
  while (end < text.length && IDENT_CHAR.test(text[end]!)) end++;
  return text.slice(at, end);
}

function stem(file: string): string {
  const base = file.split("/").pop() ?? "m";
  return base.replace(/\.module\.css$/i, "").replace(/[^A-Za-z0-9_-]/g, "_") || "m";
}

function isJsIdentifier(name: string): boolean {
  return /^[A-Za-z_$][\w$]*$/.test(name) && !RESERVED.has(name);
}

const RESERVED = new Set(
  "arguments eval break case catch class const continue debugger default delete do else export extends false finally for function if import in instanceof new null return super switch this throw true try typeof var void while with yield let static enum await implements package protected interface private public".split(" "),
);

export function compileCssModule(file: string, sheet: string): CssModuleResult {
  const hash = createHash("sha256").update(file).update("\0").update(sheet).digest("hex").slice(0, 6);
  const prefix = stem(file);
  const classes: Record<string, string> = Object.create(null);
  const scoped = (name: string): string => {
    if (!classes[name]) classes[name] = `${prefix}_${name}__${hash}`;
    return classes[name]!;
  };

  let out = "";
  let i = 0;
  let globalDepth = 0;
  const parenStack: Array<"global" | "local" | "plain"> = [];
  while (i < sheet.length) {
    const ch = sheet[i]!;
    if (ch === '"' || ch === "'") {
      let end = i + 1;
      while (end < sheet.length && sheet[end] !== ch) end += sheet[end] === "\\" ? 2 : 1;
      out += sheet.slice(i, end + 1);
      i = end + 1;
      continue;
    }
    if (ch === "/" && sheet[i + 1] === "*") {
      const end = sheet.indexOf("*/", i + 2);
      const stop = end < 0 ? sheet.length : end + 2;
      out += sheet.slice(i, stop);
      i = stop;
      continue;
    }
    if (/^url\(/i.test(sheet.slice(i, i + 4))) {
      const end = sheet.indexOf(")", i);
      const stop = end < 0 ? sheet.length : end + 1;
      out += sheet.slice(i, stop);
      i = stop;
      continue;
    }
    // `:global(...)` / `:local(...)` wrappers are dropped from the output; their contents stay.
    if (sheet.startsWith(":global(", i)) {
      parenStack.push("global");
      globalDepth++;
      i += ":global(".length;
      continue;
    }
    if (sheet.startsWith(":local(", i)) {
      parenStack.push("local");
      i += ":local(".length;
      continue;
    }
    if (ch === "(") {
      parenStack.push("plain");
      out += ch;
      i++;
      continue;
    }
    if (ch === ")") {
      const kind = parenStack.pop() ?? "plain";
      if (kind === "global") globalDepth--;
      if (kind === "plain") out += ch;
      i++;
      continue;
    }
    // A class selector: `.` then an identifier. `.5` (a number) starts with a digit and is left alone.
    if (ch === "." && i + 1 < sheet.length && IDENT_START.test(sheet[i + 1]!)) {
      const name = readIdent(sheet, i + 1);
      if (name && !/^-?[0-9]/.test(name) && name !== "-") {
        out += `.${globalDepth > 0 ? name : scoped(name)}`;
        i += 1 + name.length;
        continue;
      }
    }
    out += ch;
    i++;
  }

  const entries = Object.entries(classes);
  const lines = [`export default Object.fromEntries(${JSON.stringify(entries)});`];
  for (const [name, value] of entries) if (isJsIdentifier(name)) lines.push(`export const ${name} = ${JSON.stringify(value)};`);
  return { css: out, classes, js: `${lines.join("\n")}\n` };
}
