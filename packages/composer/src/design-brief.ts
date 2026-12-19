import type { DesignTokenSystem, GenerateUiRequest } from "@uiux-agent/schema";

export type SurfaceMode = "light" | "dark";
export type MotionIntensity = "subtle" | "expressive" | "kinetic";

export interface DesignBrief {
  surfaceMode: SurfaceMode;
  copyLanguage: string;
  brandColors: {
    primary?: string;
    accent?: string;
    surface?: string;
  };
  paletteGuidance: string;
  aestheticDirection: string;
  motionProfile: {
    intensity: MotionIntensity;
    guidance: string;
  };
  interactionRequirements: string[];
  patchSafeRules: string[];
}

const BCP47_TAG_PATTERN = /^[a-zA-Z]{2,3}(?:-[a-zA-Z0-9]{2,8})*$/;
const CJK_CHAR_PATTERN = /[\u3400-\u9fff\u3040-\u30ff\uac00-\ud7af]/;
const LIGHT_CUE_PATTERN =
  /\b(?:light|daylight|bright|white|ivory|paper|editorial|swiss|sunlit|porcelain|clean\s+light)\b|浅色|明亮|白底|纸感|日间|亮色/i;
const DARK_CUE_PATTERN =
  /\b(?:dark|night|obsidian|noir|midnight|terminal|cyberpunk|charcoal)\b|深色|暗色|暗黑|黑底|夜间/i;

/**
 * Validate a BCP-47 language tag strictly so it can be interpolated into
 * `<html lang="...">` without any HTML attribute breakout or XSS risk.
 */
export function sanitizeHtmlLang(raw?: string): string | undefined {
  if (!raw) return undefined;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 35) return undefined;
  return BCP47_TAG_PATTERN.test(trimmed) ? trimmed : undefined;
}

/**
 * Resolve the target document and UI copy language:
 * 1. Explicit valid BCP-47 `request.customizations.copyLanguage`
 * 2. CJK detection on `request.prompt` -> "zh-CN"
 * 3. Default -> "en"
 */
export function resolveHtmlLang(
  request: Pick<GenerateUiRequest, "prompt" | "customizations">,
): string {
  const explicit = sanitizeHtmlLang(request.customizations?.copyLanguage);
  if (explicit) return explicit;
  return CJK_CHAR_PATTERN.test(request.prompt) ? "zh-CN" : "en";
}

function parseHexLuminance(color: string | undefined): number | null {
  if (!color) return null;
  const trimmed = color.trim();
  const match = /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.exec(trimmed);
  if (!match) return null;
  const hex = match[1]!;
  const expanded =
    hex.length === 3
      ? `${hex[0]}${hex[0]}${hex[1]}${hex[1]}${hex[2]}${hex[2]}`
      : hex;
  const r = parseInt(expanded.slice(0, 2), 16) / 255;
  const g = parseInt(expanded.slice(2, 4), 16) / 255;
  const b = parseInt(expanded.slice(4, 6), 16) / 255;
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function inferSurfaceMode(
  request: GenerateUiRequest,
  tokens: DesignTokenSystem | null,
): SurfaceMode {
  const surfaceLuminance = parseHexLuminance(request.customizations?.brandColors?.surface);
  if (surfaceLuminance !== null) {
    return surfaceLuminance >= 0.5 ? "light" : "dark";
  }

  const cueText = `${request.customizations?.tone ?? ""} ${request.prompt}`;
  const wantsLight = LIGHT_CUE_PATTERN.test(cueText);
  const wantsDark = DARK_CUE_PATTERN.test(cueText);
  if (wantsLight && !wantsDark) return "light";
  if (wantsDark && !wantsLight) return "dark";

  const tokenCanvasLuminance = parseHexLuminance(
    tokens?.cssRootVariables?.["--surface-canvas"],
  );
  if (tokenCanvasLuminance !== null) {
    return tokenCanvasLuminance >= 0.5 ? "light" : "dark";
  }
  return "dark";
}

function normalizeBrandColors(
  request: GenerateUiRequest,
): DesignBrief["brandColors"] {
  const colors = request.customizations?.brandColors;
  if (!colors) return {};
  const result: DesignBrief["brandColors"] = {};
  for (const key of ["primary", "accent", "surface"] as const) {
    // A deliberately small literal-color grammar: never copy CSS expressions,
    // URLs, escapes or declaration/HTML delimiters from the public request.
    const value = colors[key]?.trim();
    if (value && /^#(?:[\da-f]{3}|[\da-f]{6})$/i.test(value)) result[key] = value;
  }
  return result;
}

/** A detached per-request palette. Domain precedence matches the CSS serializer. */
export function resolveRequestTheme(
  request: GenerateUiRequest,
  namespaceTokens: DesignTokenSystem | null,
): DesignTokenSystem | null {
  const tokens: DesignTokenSystem = namespaceTokens ? structuredClone(namespaceTokens) : {
    namespace: request.namespace, version: "1.0.0", updatedAt: "1970-01-01T00:00:00.000Z",
    cssRootVariables: {},
    domains: { color: {}, typography: {}, spacing: {}, radius: {}, shadow: {}, motion: {} },
  };
  const root: Record<string, string> = {};
  for (const [key, value] of Object.entries(tokens.cssRootVariables)) {
    root[key.startsWith("--") ? key : `--${key}`] = value;
  }
  for (const entries of Object.values(tokens.domains)) {
    for (const entry of Object.values(entries)) if (entry.cssVar) root[entry.cssVar] = entry.value;
  }
  tokens.cssRootVariables = root;
  const mode = inferSurfaceMode(request, tokens);
  const previous = parseHexLuminance(root["--surface-canvas"]);
  const switched = previous !== null && (previous >= 0.5 ? "light" : "dark") !== mode;
  const brand = normalizeBrandColors(request);
  const cueText = `${request.customizations?.tone ?? ""} ${request.prompt}`;
  const explicitMode = LIGHT_CUE_PATTERN.test(cueText) !== DARK_CUE_PATTERN.test(cueText);
  // No-op requests must retain the exact catalog shape (including null).
  // Only an actual mode change or validated color override creates a palette.
  const needsMode = switched || (explicitMode && previous === null);
  if (Object.keys(brand).length === 0 && !needsMode) {
    return namespaceTokens ? structuredClone(namespaceTokens) : null;
  }
  const light = mode === "light";
  const palette: Record<string, string> = {
    "--surface-canvas": light ? "#f8fafc" : "#090b10",
    "--surface-elevated": light ? "#ffffff" : "#111622",
    "--surface-glass": light ? "rgba(15, 23, 42, 0.035)" : "rgba(255, 255, 255, 0.045)",
    "--text-primary": light ? "#0f172a" : "#f5f7fb",
    "--text-secondary": light ? "#475569" : "#9aa4b8",
    "--text-muted": light ? "#475569" : "#94a3b8",
    "--border-subtle": light ? "rgba(15, 23, 42, 0.12)" : "rgba(255, 255, 255, 0.12)",
  };
  for (const [key, value] of Object.entries(palette)) {
    if (switched || root[key] === undefined) root[key] = value;
  }
  root["--accent-primary"] = brand.primary ?? root["--accent-primary"] ?? (light ? "#0f766e" : "#6366f1");
  const accent = brand.accent ?? root["--accent-secondary"] ?? root["--accent-cyan"] ?? (light ? "#d97706" : "#22d3ee");
  root["--accent-secondary"] = accent;
  root["--accent-cyan"] = brand.accent ?? root["--accent-cyan"] ?? accent;
  if (brand.surface) root["--surface-canvas"] = brand.surface;
  // The serializer emits domains last: keep every alias in agreement, not just
  // the color domain's best-known keys. Never change the stored token system.
  for (const entries of Object.values(tokens.domains)) {
    for (const entry of Object.values(entries)) if (entry.cssVar) entry.value = root[entry.cssVar]!;
  }
  return tokens;
}

function buildPaletteGuidance(
  surfaceMode: SurfaceMode,
  tokens: DesignTokenSystem | null,
): string {
  const values = { ...tokens?.cssRootVariables };
  for (const entries of Object.values(tokens?.domains ?? {})) {
    for (const entry of Object.values(entries)) if (entry.cssVar) values[entry.cssVar] = entry.value;
  }
  const palette = ["--surface-canvas", "--surface-elevated", "--text-primary", "--text-muted", "--border-subtle", "--accent-primary", "--accent-secondary"]
    .filter(key => values[key] !== undefined)
    .map(key => `${key}: ${values[key]}`).join("; ");
  return [
    `Surface mode: ${surfaceMode}.`,
    palette
      ? `The platform supplies the effective request palette in :root (${palette}). Consume these existing variables without redefining them or introducing a conflicting page palette; explicitly scoped native library themes remain unchanged.`
      : "No namespace palette is configured. Use the platform's existing sandbox defaults and CSS variable fallbacks; do not redefine host theme tokens or explicitly scoped native library themes.",
    `Maintain WCAG AA text contrast (>= 4.5:1), use primary/accent colors with restraint for focal actions and active states, and avoid unrequested generic dark-purple gradients or hardcoded opposing-theme colors.`,
  ].join(" ");
}

function buildAestheticDirection(
  request: GenerateUiRequest,
  surfaceMode: SurfaceMode,
): string {
  const parts: string[] = [];
  const tone = request.customizations?.tone?.trim();
  const layout = request.customizations?.layoutPreference?.trim();
  parts.push(
    tone
      ? `Tone: ${tone}.`
      : `Tone: cohesive, modern ${surfaceMode} product interface with crisp typographic hierarchy and disciplined whitespace.`,
  );
  if (layout) {
    parts.push(`Layout preference: ${layout}.`);
  }
  parts.push(
    "Establish one unmistakable primary focal area, clear display-to-body scale contrast, tabular numerals for metrics, balanced 1px structural borders, and responsive collapse on narrow viewports.",
  );
  return parts.join(" ");
}

function buildMotionProfile(
  intensity: MotionIntensity,
): DesignBrief["motionProfile"] {
  switch (intensity) {
    case "kinetic":
      return {
        intensity,
        guidance:
          "Use responsive choreographed transitions (220-360ms cubic-bezier) and interactive pointer/state feedback while honoring prefers-reduced-motion.",
      };
    case "expressive":
      return {
        intensity,
        guidance:
          "Use crisp staged reveals and tactile hover/focus elevation (180-260ms ease-out) while honoring prefers-reduced-motion.",
      };
    default:
      return {
        intensity: "subtle",
        guidance:
          "Use restrained micro-transitions (120-180ms ease-out) for hover, focus-visible, and state toggles; keep layout steady and honor prefers-reduced-motion.",
      };
  }
}

const PATCH_SAFE_RULES: readonly string[] = [
  "Render every blueprint node inside a single static HTML string or no-substitution template literal assigned to an element's innerHTML inside mountApp; never assemble node shells via dynamic JS loops or string concatenation.",
  'Attach exactly one persistent data-uiux-node="<nodeId>" attribute to each blueprint node root element with no nested data-uiux-node anchors inside it.',
  "Keep shared layout and tokens in :root and shared CSS, and expose stable semantic classes, id, and data-variant attributes so later single-node HTML and scoped nodeCss patches remain isolated.",
];

/**
 * Translate public request customizations and namespace design tokens into a
 * structured, vault-free DesignBrief consumed by Plane A planning, Plane B
 * synthesis, and node-level patching.
 */
export function buildDesignBrief(
  request: GenerateUiRequest,
  tokens: DesignTokenSystem | null,
): DesignBrief {
  const effectiveTokens = resolveRequestTheme(request, tokens);
  const surfaceMode = inferSurfaceMode(request, effectiveTokens);
  const copyLanguage = resolveHtmlLang(request);
  const brandColors = normalizeBrandColors(request);
  const intensity: MotionIntensity = request.customizations?.motionIntensity ?? "subtle";
  const interactionRequirements = (request.customizations?.extraInteractions ?? [])
    .map((item) => item.trim())
    .filter(Boolean);

  return {
    surfaceMode,
    copyLanguage,
    brandColors,
    paletteGuidance: buildPaletteGuidance(surfaceMode, effectiveTokens),
    aestheticDirection: buildAestheticDirection(request, surfaceMode),
    motionProfile: buildMotionProfile(intensity),
    interactionRequirements,
    patchSafeRules: [...PATCH_SAFE_RULES],
  };
}
