import { type DesignTokenSystem, type GenerateUiRequest, LIBRARY_THEME_DIR } from "@uiux-agent/schema";

/**
 * Library themes (Plane B). Some style libraries keep their design tokens in
 * one foundation stylesheet that the app installs once (arcui's
 * `foundation.css` sets `--foreground`, `--surface`, `--series-1` … on
 * `:root`). Ingest stores that sheet with each component that reads its
 * tokens, under `_library-theme/`. Mounting it on `:root` would restyle the
 * page and every other library, so the sheet is scoped to the component's own
 * mount root: `:root` and `html` become the root, every other rule is nested
 * under it. Custom properties inherit, so the component sees its tokens.
 */
export const LIBRARY_THEME_PREFIX = `${LIBRARY_THEME_DIR}/`;

export function isLibraryThemePath(file: string): boolean {
  return file.startsWith(LIBRARY_THEME_PREFIX) && file.toLowerCase().endsWith(".css");
}

/** The mount root of one component, in the preview and in the export. */
export function componentScope(componentId: string): string {
  return `.uiux-host-root[data-component-id="${componentId.replaceAll("\\", "\\\\").replaceAll('"', '\\"')}"]`;
}

const NESTED_AT_RULES = /^@(media|supports|container|layer|document)\b/i;

function splitSelectors(prelude: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let quote = "";
  let current = "";
  for (const char of prelude) {
    if (quote) {
      if (char === quote) quote = "";
    } else if (char === '"' || char === "'") quote = char;
    else if (char === "(" || char === "[") depth++;
    else if (char === ")" || char === "]") depth = Math.max(0, depth - 1);
    else if (char === "," && depth === 0) {
      parts.push(current.trim());
      current = "";
      continue;
    }
    current += char;
  }
  if (current.trim()) parts.push(current.trim());
  return parts;
}

function scopeSelector(selector: string, scope: string): string {
  const root = /^(:root|html|body)(?![\w-])/i.exec(selector);
  if (root) return `${scope}${selector.slice(root[0].length)}`;
  // The host puts `dark` on the mount root itself, not just on descendants.
  if (/^\.dark(?![\w-])/.test(selector)) return `${scope}${selector}, ${scope} ${selector}`;
  return `${scope} ${selector}`;
}

/** Index of the `}` closing the block that opens at `open`, skipping strings and comments. */
function blockEnd(css: string, open: number): number {
  let depth = 0;
  for (let i = open; i < css.length; i++) {
    const char = css[i]!;
    if (char === '"' || char === "'") {
      const close = css.indexOf(char, i + 1);
      i = close < 0 ? css.length : close;
    } else if (char === "/" && css[i + 1] === "*") {
      const close = css.indexOf("*/", i + 2);
      i = close < 0 ? css.length : close + 1;
    } else if (char === "{") depth++;
    else if (char === "}") {
      depth--;
      if (depth === 0) return i;
    }
  }
  return css.length;
}

function scopeRules(css: string, scope: string): string {
  let out = "";
  let i = 0;
  while (i < css.length) {
    const open = css.indexOf("{", i);
    const semi = css.indexOf(";", i);
    if (open < 0) {
      out += css.slice(i);
      break;
    }
    // A statement at-rule (`@import x;`, `@charset`) before the next block.
    if (semi >= 0 && semi < open && css.slice(i, semi).trim().startsWith("@")) {
      out += css.slice(i, semi + 1);
      i = semi + 1;
      continue;
    }
    const prelude = css.slice(i, open).trim();
    const end = blockEnd(css, open);
    const body = css.slice(open + 1, end);
    if (prelude.startsWith("@")) {
      out += NESTED_AT_RULES.test(prelude) ? `${prelude} {${scopeRules(body, scope)}}\n` : `${prelude} {${body}}\n`;
    } else if (prelude) {
      out += `${splitSelectors(prelude).map((selector) => scopeSelector(selector, scope)).join(", ")} {${body}}\n`;
    }
    i = end + 1;
  }
  return out;
}

function isTuffuiRegistryTheme(componentId: string, themePath: string): boolean {
  return /^tuffui\/[a-z0-9-]+$/.test(componentId)
    && themePath === `${LIBRARY_THEME_PREFIX}theme/registry-theme.css`;
}

/** Scope a library foundation sheet to one component's mount root. Comments are dropped. */
export function scopeLibraryTheme(css: string, componentId: string, themePath = ""): string {
  // TUFFUI adds surface tokens to a shadcn host but omits its foreground
  // foundation. Pair those surfaces locally, instead of inheriting a dark
  // page's text on a light panel. Authored library values come afterwards.
  const foundation = isTuffuiRegistryTheme(componentId, themePath)
    ? ":root { --background: #ffffff; --foreground: #18181b; --muted-foreground: #52525b; }\n.dark { --background: #09090b; --foreground: #fafafa; --muted-foreground: #a1a1aa; }\n"
    : "";
  return scopeRules(foundation + css.replace(/\/\*[\s\S]*?\*\//g, ""), componentScope(componentId));
}

/**
 * TUFFUI's cached registry theme declares light/dark values but no Tailwind
 * namespace aliases. Register its audited color vocabulary at compile time.
 * Unlike a global @theme alias these utilities apply only inside this mount;
 * var() remains on the element so descendant overrides and dark regions work.
 * Gradient/shadow tokens are deliberately not misclassified as colors.
 */
export function libraryTailwindStyles(css: string, componentId: string, themePath: string): string {
  if (!isTuffuiRegistryTheme(componentId, themePath)) return "";
  const colors = [
    "surface", "surface-inset", "surface-raised", "brand", "brand-foreground",
    "positive", "negative", "warning", "button-foreground", "button-edge",
  ];
  const properties = {
    bg: "background-color", text: "color", border: "border-color",
    outline: "outline-color", ring: "--tw-ring-color", fill: "fill", stroke: "stroke",
  };
  const scope = componentScope(componentId);
  const declared = colors.filter(token => new RegExp(`--${token}\\s*:`).test(css));
  if (declared.length === 0) return "";
  const styles = [`@theme inline {\n${declared.map(token =>
    `  --uiux-tuffui-color-${token}: var(--${token});`).join("\n")}\n}`];
  for (const [utility, property] of Object.entries(properties)) {
    styles.push(`@utility ${utility}-* {
  &:where(${scope}, ${scope} *) {
    ${property}: --value(--uiux-tuffui-color-*);
    ${property}: color-mix(in oklab, --value(--uiux-tuffui-color-*) calc(--modifier(integer) * 1%), transparent);
  }
}`);
  }
  return styles.join("\n");
}

/**
 * Base color tokens for components that follow the shadcn convention
 * (`--foreground`, `--muted-foreground`, `--border` …) but whose library ships
 * no theme. They take the page's own design tokens, so a logo drawn with
 * `var(--foreground)` reads on the page. A library theme scoped to a
 * component's root is more specific and wins.
 */
export const HOST_BASE_TOKENS_CSS = `.uiux-host-root {
  --background: var(--surface-canvas, #090b10);
  --foreground: var(--text-primary, #f5f7fb);
  --card: var(--surface-elevated, #111622);
  --card-foreground: var(--text-primary, #f5f7fb);
  --popover: var(--surface-elevated, #111622);
  --popover-foreground: var(--text-primary, #f5f7fb);
  --primary: var(--accent-primary, #6366f1);
  --primary-foreground: #ffffff;
  --secondary: var(--surface-elevated, #111622);
  --secondary-foreground: var(--text-primary, #f5f7fb);
  --muted: var(--surface-elevated, #111622);
  --muted-foreground: var(--text-secondary, #9aa4b8);
  --accent: var(--surface-elevated, #111622);
  --accent-foreground: var(--text-primary, #f5f7fb);
  --destructive: #ef4444;
  --border: var(--border-subtle, rgba(255,255,255,.1));
  --input: var(--border-subtle, rgba(255,255,255,.1));
  --ring: var(--accent-primary, #6366f1);
  --line: var(--border-subtle, rgba(255,255,255,.1));
}`;

/**
 * Tailwind v4 theme for the same tokens, so `text-muted-foreground` or
 * `border-border` resolve, and a class-based `dark:` variant: a component on a
 * dark page gets the `dark` class on its mount root.
 */
export const HOST_TAILWIND_THEME_CSS = `@custom-variant dark (&:where(.dark, .dark *));
@theme inline {
  --color-background: var(--background);
  --color-foreground: var(--foreground);
  --color-card: var(--card);
  --color-card-foreground: var(--card-foreground);
  --color-popover: var(--popover);
  --color-popover-foreground: var(--popover-foreground);
  --color-primary: var(--primary);
  --color-primary-foreground: var(--primary-foreground);
  --color-secondary: var(--secondary);
  --color-secondary-foreground: var(--secondary-foreground);
  --color-muted: var(--muted);
  --color-muted-foreground: var(--muted-foreground);
  --color-accent: var(--accent);
  --color-accent-foreground: var(--accent-foreground);
  --color-destructive: var(--destructive);
  --color-border: var(--border);
  --color-input: var(--input);
  --color-ring: var(--ring);
  --color-line: var(--line);
}
`;

function channel(value: number): number {
  const c = value / 255;
  return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

/** Relative luminance of a #rgb / #rrggbb color, or undefined for anything else. */
export function hexLuminance(color: string): number | undefined {
  const match = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(color.trim());
  if (!match) return undefined;
  const hex = match[1]!.length === 3 ? [...match[1]!].map((char) => char + char).join("") : match[1]!;
  const [r, g, b] = [0, 2, 4].map((at) => parseInt(hex.slice(at, at + 2), 16));
  return 0.2126 * channel(r!) + 0.7152 * channel(g!) + 0.0722 * channel(b!);
}

/**
 * Light or dark page, from the page canvas color (brand surface first, then
 * the namespace tokens). The reference tokens are dark, so dark is the default.
 */
export function pageScheme(canvas: string | undefined): "light" | "dark" {
  const luminance = canvas ? hexLuminance(canvas) : undefined;
  return luminance !== undefined && luminance > 0.4 ? "light" : "dark";
}

function tokenCanvas(tokens: DesignTokenSystem | null): string | undefined {
  if (!tokens) return undefined;
  for (const [name, value] of Object.entries(tokens.cssRootVariables ?? {})) {
    if (name.replace(/^--/, "") === "surface-canvas") return String(value);
  }
  for (const entries of Object.values(tokens.domains ?? {})) {
    for (const entry of Object.values(entries)) {
      if (entry.cssVar === "--surface-canvas") return String(entry.value);
    }
  }
  return undefined;
}

/** The page's color scheme for a request: its brand surface, else the namespace canvas token. */
export function requestScheme(request: Pick<GenerateUiRequest, "customizations">, tokens: DesignTokenSystem | null): "light" | "dark" {
  return pageScheme(request.customizations?.brandColors?.surface ?? tokenCanvas(tokens));
}
