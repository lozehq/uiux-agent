import path from "node:path";
import { createHash } from "node:crypto";
import { LIBRARY_THEME_DIR, type SourceFile } from "@uiux-agent/schema";

/**
 * Library foundation sheets. Some libraries keep their design tokens in one
 * stylesheet the app installs once (arcui's `foundation.css` sets
 * `--foreground`, `--surface`, `--series-1` … on `:root`), stored in the
 * catalog as a row of its own with no entry file. A component that reads
 * those tokens renders without color unless the sheet comes with it, so ingest
 * stores the sheet with each such component under `_library-theme/`.
 */

const THEME_SLUG = /(^|[-_/])(foundation|tokens?|theme|themes|globals?|variables|vars)([-_/]|$)/i;
const MIN_ROOT_PROPERTIES = 8;

export interface LibraryTheme {
  slug: string;
  fileName: string;
  content: string;
  /** Custom properties the sheet defines. */
  defines: Set<string>;
}

export interface ThemeCandidateRow {
  slug: string;
  files: Array<{ fileName?: string }>;
}

function definedProperties(css: string): Set<string> {
  const names = new Set<string>();
  for (const match of css.matchAll(/(--[\w-]+)\s*:/g)) names.add(match[1]!);
  return names;
}

function rootPropertyCount(css: string): number {
  let count = 0;
  for (const match of css.replace(/\/\*[\s\S]*?\*\//g, "").matchAll(/(^|[},;\s]):root[^{,]*\{([^}]*)\}/g)) {
    count += (match[2]!.match(/--[\w-]+\s*:/g) ?? []).length;
  }
  return count;
}

/** Narrow TUFFUI registry:theme conversion; never evaluate registry configuration. */
function tuffuiTheme(raw: string): string {
  const invalid = (): never => { throw new Error("ERR_INGEST_INVALID_THEME: unsafe or malformed TUFFUI cssVars"); };
  if (Buffer.byteLength(raw) > 64_000) invalid();
  let data: unknown;
  try { data = JSON.parse(raw); } catch { return invalid(); }
  const record = (value: unknown): value is Record<string, unknown> =>
    typeof value === "object" && value !== null && !Array.isArray(value);
  if (!record(data) || data.type !== "registry:theme" || !record(data.cssVars)) return invalid();
  const modes = data.cssVars;
  if (Object.keys(modes).some(key => key !== "light" && key !== "dark")) invalid();
  const blocks: string[] = [];
  for (const mode of ["light", "dark"]) {
    const values = modes[mode];
    if (!record(values) || Object.keys(values).length === 0 || Object.keys(values).length > 128) return invalid();
    const lines: string[] = [];
    for (const [key, value] of Object.entries(values).sort(([a], [b]) => a.localeCompare(b))) {
      if (!/^[a-z][a-z0-9-]{0,79}$/.test(key) || typeof value !== "string" || !value || value.length > 512
        || !/^[a-zA-Z0-9#.,%()+ \t-]+$/.test(value)
        || [...value.matchAll(/([a-zA-Z-]+)\s*\(/g)].some(match =>
          !["oklch", "oklab", "rgb", "rgba", "hsl", "hsla", "linear-gradient", "radial-gradient"].includes(match[1]!.toLowerCase()))) return invalid();
      let depth = 0;
      for (const char of value) {
        if (char === "(") depth++;
        if (char === ")") depth--;
        if (depth < 0 || depth > 8) invalid();
      }
      if (depth !== 0) invalid();
      lines.push(`  --${key}: ${value};`);
    }
    blocks.push(`${mode === "light" ? ":root" : ".dark"} {\n${lines.join("\n")}\n}`);
  }
  const hash = createHash("sha256").update(raw).digest("hex");
  return `/* Generated from tuffui/theme/registry-item.json; source sha256=${hash}. Original license applies. */\n${blocks.join("\n")}\n`;
}

/** The foundation sheets of one library: CSS-only rows named like a theme that set tokens on `:root`. */
export function findLibraryThemes(
  rows: ThemeCandidateRow[],
  readFile: (slug: string, fileName: string) => string | undefined,
  sourceId?: string,
): LibraryTheme[] {
  const themes: LibraryTheme[] = [];
  for (const row of rows) {
    const files = row.files.map((f) => f.fileName?.trim() ?? "").filter(Boolean);
    if (sourceId === "tuffui" && row.slug === "theme" && files.includes("registry-item.json")) {
      const raw = readFile(row.slug, "registry-item.json");
      if (raw === undefined) throw new Error("ERR_INGEST_INVALID_THEME: TUFFUI theme is unavailable or unauthorized");
      const content = tuffuiTheme(raw);
      themes.push({ slug: row.slug, fileName: "registry-theme.css", content, defines: definedProperties(content) });
      continue;
    }
    if (files.length === 0 || !files.every((f) => f.toLowerCase().endsWith(".css"))) continue;
    if (!THEME_SLUG.test(row.slug)) continue;
    for (const fileName of files) {
      const content = readFile(row.slug, fileName);
      if (!content || rootPropertyCount(content) < MIN_ROOT_PROPERTIES) continue;
      themes.push({ slug: row.slug, fileName, content, defines: definedProperties(content) });
    }
  }
  return themes;
}

/** Theme files a component needs: it reads a token the sheet defines and its own files don't. */
export function themeFilesFor(sourceFiles: SourceFile[], themes: LibraryTheme[]): SourceFile[] {
  if (themes.length === 0) return [];
  const own = new Set<string>();
  const used = new Set<string>();
  for (const file of sourceFiles) {
    for (const name of definedProperties(file.content)) own.add(name);
    for (const match of file.content.matchAll(/var\(\s*(--[\w-]+)/g)) used.add(match[1]!);
  }
  const needed = [...used].filter((name) => !own.has(name));
  const linked: SourceFile[] = [];
  for (const theme of themes) {
    if (!needed.some((name) => theme.defines.has(name))) continue;
    linked.push({
      relativePath: path.posix.join(LIBRARY_THEME_DIR, theme.slug, path.posix.basename(theme.fileName)),
      language: "css",
      role: "style",
      content: theme.content,
    });
  }
  return linked;
}
