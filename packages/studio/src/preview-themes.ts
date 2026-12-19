import type { StyleCatalogStore, StyleComponentDetail } from "./catalog.js";
import { buildSharedTokenLines, buildThemeCss, getAestheticUniverse, type AestheticUniverse } from "./themes.js";

export type PreviewRenderMode = "auto" | "demo" | "raw";
type Scheme = "light" | "dark";
type ThemeId = "original" | Scheme;

export interface PreviewThemeOption {
  id: ThemeId;
  label: string;
}

export type ComponentPreviewThemes = Record<"raw" | "demo", PreviewThemeOption[]>;

interface RegistryVariables {
  light: Record<string, string>;
  dark: Record<string, string>;
  theme: Record<string, string>;
}

export interface PreviewAppearance {
  theme: AestheticUniverse;
  rootClass: string;
  nativeCss?: string;
  foundationCss?: string;
  switchable?: boolean;
}

const original: PreviewThemeOption = { id: "original", label: "原始主题" };
const schemes: PreviewThemeOption[] = [
  { id: "light", label: "浅色" },
  { id: "dark", label: "深色" },
];

function object(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown> : {};
}

function variables(input: unknown): Record<string, string> {
  const entries: Array<[string, string]> = [];
  for (const [name, value] of Object.entries(object(input))) {
    const key = name.startsWith("--") ? name : `--${name}`;
    if (/^--[a-z0-9_-]+$/i.test(key) && typeof value === "string" && value.length <= 512 &&
        value.trim() && !/[;{}<>]/.test(value) && !/\burl\s*\(/i.test(value)) {
      entries.push([key, value]);
    }
  }
  return Object.fromEntries(entries);
}

function registryVariables(catalog: StyleCatalogStore, base: StyleComponentDetail, target: StyleComponentDetail): RegistryVariables {
  const sourceId = target.sourceId;
  const sourceThemeId = sourceId === "originui" ? "originui/origin-theme"
    : sourceId === "shadcn" ? "shadcn/theme-neutral"
    : sourceId === "cossui" || sourceId.startsWith("shadcn-") ? `${sourceId}/style`
    : sourceId === "sona-ui" ? "sona-ui/sona-theme"
    : sourceId === "tuffui" ? "tuffui/theme" : undefined;
  const sourceTheme = sourceThemeId ? catalog.getComponentRecord(sourceThemeId) : null;
  const sourceVars = sourceTheme ? object(catalog.readComponentThemeVariables(sourceTheme)) : {};
  const baseVars = object(catalog.readComponentThemeVariables(base));
  const targetVars = target === base ? {} : object(catalog.readComponentThemeVariables(target));
  const merge = (group: keyof RegistryVariables) => ({
    ...variables(sourceVars[group]), ...variables(baseVars[group]), ...variables(targetVars[group]),
  });
  return { light: merge("light"), dark: merge("dark"), theme: merge("theme") };
}

/** Preserve theme-bearing attributes when the HTML entry is a complete document. */
export function getAuthoredHtmlAttributes(html: string, tag: "html" | "body") {
  const attrs = new Map<string, string>();
  const openTag = new RegExp(`<${tag}(?=[\\s>])((?:[^>"']|"[^"]*"|'[^']*')*)>`, "i").exec(html)?.[1] ?? "";
  for (const [, name, double, single, bare] of openTag.matchAll(/(?:^|\s)([\w-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'<>]+))/g)) {
    const key = name!.toLowerCase();
    if (key === "class" || key === "style" || key === "lang" || key === "dir" || key === "data-theme" || key === "data-color-scheme") {
      attrs.set(key, double ?? single ?? bare ?? "");
    }
  }
  return attrs;
}

function authoredScheme(target: StyleComponentDetail): Scheme {
  if (target.framework === "html-css") {
    const html = target.sourceFiles.find(({ fileName }) => /\.html?$/i.test(fileName))?.content ?? "";
    const attrs = getAuthoredHtmlAttributes(html, "html");
    if (attrs.get("class")?.split(/\s+/).includes("dark") || attrs.get("data-theme") === "dark" ||
        attrs.get("data-color-scheme") === "dark" || /(?:^|;)\s*color-scheme\s*:\s*dark\s*(?:;|$)/i.test(attrs.get("style") ?? "")) {
      return "dark";
    }
  }
  return "light";
}

const color = "(?:white|black|transparent|[a-z]+-\\d{2,3}|background|foreground|card(?:-foreground)?|muted(?:-foreground)?|accent(?:-foreground)?|primary(?:-foreground)?|secondary(?:-foreground)?|input|border|destructive|\\[#[\\da-f]+\\])";
const colorUtility = new RegExp(`^(dark:)?(bg|text|border|fill|stroke)-(${color})(?:/[^\\s]+)?$`, "i");

function hasPairedColorUtilities(source: string): boolean {
  // Require an authored base and a different dark color on the same group of classes.
  for (const [, , classes] of source.matchAll(/(["'`])([^"'`\n]{1,1200})\1/g)) {
    if (!classes!.includes("dark:")) continue;
    const base = new Map<string, string>();
    const dark = new Map<string, string>();
    for (const word of classes!.split(/\s+/)) {
      const token = colorUtility.exec(word);
      if (token) (token[1] ? dark : base).set(token[2]!, token[3]!);
    }
    if ([...dark].some(([kind, value]) => base.has(kind) && base.get(kind) !== value)) return true;
  }
  return false;
}

function getArcFoundation(catalog: StyleCatalogStore, base: StyleComponentDetail, target: StyleComponentDetail) {
  if (target.sourceId !== "arcui" || ![base, target].some((entry) => entry.sourceFiles.some(({ fileName, content }) =>
    /\.css$/i.test(fileName) && /(?:var\(--(?:surface|control-|arc-gradient)|\[data-theme=["']dark["']\])/.test(content)))) {
    return undefined;
  }
  // Use the registry's actual light/dark and density tokens, not Studio's own theme.
  const css = catalog.findLocalComponentFile("arcui", "@components/arc/foundation.css", { originalOnly: true })?.content;
  return css?.includes(':root[data-theme="dark"]') ? css : undefined;
}

function registryCss(rules: Record<string, unknown>): string {
  return Object.entries(rules).map(([name, value]) => {
    if (typeof value === "string" || typeof value === "number") return `${name}: ${value};`;
    return `${name} {\n${registryCss(object(value))}\n}`;
  }).join("\n");
}

function getGoopFoundation(catalog: StyleCatalogStore, sourceId: string) {
  if (sourceId !== "goopui-react" && sourceId !== "goopui-vue") return undefined;
  const record = catalog.getComponentRecord(`${sourceId}/goop-css`);
  const source = record && catalog.readComponentFiles(record)[0];
  if (!source) return undefined;
  return registryCss(object(object(JSON.parse(source.content)).css));
}

function themeOptions(target: StyleComponentDetail, vars: RegistryVariables, foundationCss?: string): PreviewThemeOption[] {
  const codes = target.sourceFiles.filter(({ fileName }) => /\.(?:[jt]sx?|vue|html?|css)$/i.test(fileName));
  const declaresModes = Object.keys(vars.light).length > 0 && Object.keys(vars.dark).length > 0;
  // Shader auto mode reads html.dark/.light. The AIChatCard demo delegates its
  // paired dark utilities to the imported card, not the wrapper inspected here.
  const verifiedModes = target.id === "23rd/shader-anime-fire" || target.id === "spectrumui/ai-chat-card-demo";
  // shadcn intentionally uses its light/dark semantic variables rather than hardcoded colors.
  const usesShadcnTheme = target.sourceId === "shadcn" && codes.some(({ content }) =>
    /\b(?:bg|text)-(?:background|foreground|card|primary|secondary|muted|accent)(?:-foreground)?\b/.test(content));
  const hasAuthorDarkStyles = codes.some(({ content }) => content.includes("dark:") && hasPairedColorUtilities(content));
  const hasAuthorThemeToggle = codes.some(({ content }) =>
    /from\s+["']next-themes["']/.test(content) && /\bsetTheme\(/.test(content) &&
    /["']dark["']/.test(content) && /["']light["']/.test(content));
  return declaresModes || foundationCss || verifiedModes || usesShadcnTheme || hasAuthorDarkStyles || hasAuthorThemeToggle
    ? [original, ...schemes] : [original];
}

export function getComponentPreviewThemes(catalog: StyleCatalogStore, detail: StyleComponentDetail): ComponentPreviewThemes {
  const raw = themeOptions(
    detail, registryVariables(catalog, detail, detail), getArcFoundation(catalog, detail, detail),
  );
  // Retain the legacy response key without consulting a paired demo.
  return { raw, demo: raw };
}

function themeRules(vars: RegistryVariables, controlledDark: boolean) {
  const lines = (values: Record<string, string>) => Object.entries(values).map(([key, value]) => `${key}: ${value};`).join("\n");
  // Registry light/dark groups are semantic colors; expose them to Tailwind as well.
  const colors = Object.fromEntries([...new Set([...Object.keys(vars.light), ...Object.keys(vars.dark)])]
    .filter((key) => !/^--(?:radius|font|spacing|animate)/.test(key))
    .map((key) => [`--color-${key.slice(2)}`, `var(${key})`]));
  return [
    controlledDark ? "@custom-variant dark (&:where(.dark, .dark *));" : "",
    Object.keys(colors).length || Object.keys(vars.theme).length ? `@theme inline {\n${lines({ ...colors, ...vars.theme })}\n}` : "",
    Object.keys(vars.light).length || Object.keys(vars.dark).length
      ? `@layer base {\n:root {\n${lines(vars.light)}\n}\n:root.dark {\n${lines(vars.dark)}\n}\n}` : "",
  ].filter(Boolean).join("\n");
}

export function resolveComponentAppearance(
  catalog: StyleCatalogStore,
  base: StyleComponentDetail,
  target: StyleComponentDetail,
  requested?: string,
): PreviewAppearance {
  const vars = registryVariables(catalog, base, target);
  const foundationCss = getArcFoundation(catalog, base, target);
  const options = themeOptions(target, vars, foundationCss);
  const id = options.find((option) => option.id === requested)?.id ?? "original";
  const scheme = id === "original" ? authoredScheme(target) : id;
  const fallback = getAestheticUniverse(scheme === "dark" ? "obsidian" : "porcelain");
  return {
    // The neutral host colors fill in only what the source doesn't declare.
    theme: { ...fallback, id, name: options.find((option) => option.id === id)!.label },
    rootClass: scheme === "dark" ? "dark" : id === "light" ? "light" : "",
    nativeCss: themeRules(vars, options.length > 1 || scheme === "dark"),
    foundationCss: foundationCss ?? getGoopFoundation(catalog, target.sourceId),
    switchable: options.length > 1,
  };
}

export function buildPreviewAppearanceCss(appearance: PreviewAppearance, radiusPx?: number): string {
  if (appearance.nativeCss === undefined) return buildThemeCss(appearance.theme, radiusPx);
  const base = appearance.switchable ? getAestheticUniverse("porcelain") : appearance.theme;
  const dark = getAestheticUniverse("obsidian");
  const darkTokens = Object.entries(dark.cssVars).map(([key, value]) => `${key}: ${value};`).join("\n");
  return buildThemeCss(base, undefined, { fallbackLayer: true }) +
    (appearance.switchable ? `\n@layer base { :root.dark {\n${darkTokens}\n${buildSharedTokenLines("dark", dark.defaultRadiusPx)}\ncolor-scheme: dark;\n} }\n` : "") +
    appearance.nativeCss;
}
