export interface AestheticUniverse {
  id: string;
  name: string;
  enName: string;
  tagline: string;
  mode: "dark" | "light";
  swatch: [string, string, string];
  defaultRadiusPx: number;
  fontFamily: string;
  cssVars: Record<string, string>;
  extraCss: string;
}

/**
 * 8 Curated Aesthetic Universes ("千变万化" 风格宇宙).
 * Page-level styling presets for composed Morph output. Standalone component
 * previews use the source theme rules in preview-themes.ts instead.
 */
export const AESTHETIC_UNIVERSES: AestheticUniverse[] = [
  {
    id: "obsidian",
    name: "曜石深邃",
    enName: "Obsidian Pro",
    tagline: "极简微光暗黑 · 精密高对比",
    mode: "dark",
    swatch: ["#09090b", "#18181b", "#6366f1"],
    defaultRadiusPx: 12,
    fontFamily:
      'Inter, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
    cssVars: {
      "--background": "#09090b",
      "--foreground": "#fafafa",
      "--card": "#111114",
      "--card-foreground": "#fafafa",
      "--popover": "#111114",
      "--popover-foreground": "#fafafa",
      "--primary": "#fafafa",
      "--primary-foreground": "#09090b",
      "--secondary": "#1c1c21",
      "--secondary-foreground": "#e4e4e7",
      "--muted": "#18181c",
      "--muted-foreground": "#a1a1aa",
      "--accent": "#23232b",
      "--accent-foreground": "#fafafa",
      "--destructive": "#ef4444",
      "--destructive-foreground": "#fafafa",
      "--border": "rgba(255,255,255,0.11)",
      "--input": "rgba(255,255,255,0.14)",
      "--ring": "#818cf8",
      "--surface-canvas": "#09090b",
      "--surface-elevated": "#111114",
      "--text-primary": "#fafafa",
      "--text-secondary": "#a1a1aa",
      "--accent-primary": "#818cf8",
    },
    extraCss: "",
  },
  {
    id: "porcelain",
    name: "瑞士瓷白",
    enName: "Porcelain Daylight",
    tagline: "明亮极净纸感 · 细腻中性灰",
    mode: "light",
    swatch: ["#ffffff", "#f4f4f5", "#18181b"],
    defaultRadiusPx: 10,
    fontFamily:
      'Inter, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
    cssVars: {
      "--background": "#ffffff",
      "--foreground": "#09090b",
      "--card": "#ffffff",
      "--card-foreground": "#09090b",
      "--popover": "#ffffff",
      "--popover-foreground": "#09090b",
      "--primary": "#18181b",
      "--primary-foreground": "#fafafa",
      "--secondary": "#f4f4f5",
      "--secondary-foreground": "#18181b",
      "--muted": "#f4f4f5",
      "--muted-foreground": "#71717a",
      "--accent": "#f4f4f5",
      "--accent-foreground": "#18181b",
      "--destructive": "#dc2626",
      "--destructive-foreground": "#fafafa",
      "--border": "#e4e4e7",
      "--input": "#e4e4e7",
      "--ring": "#18181b",
      "--surface-canvas": "#fafafa",
      "--surface-elevated": "#ffffff",
      "--text-primary": "#09090b",
      "--text-secondary": "#52525b",
      "--accent-primary": "#2563eb",
    },
    extraCss: "",
  },
  {
    id: "cyber-neon",
    name: "赛博霓虹",
    enName: "Cyber Neon",
    tagline: "深空暗紫 · 激光青紫高能描边",
    mode: "dark",
    swatch: ["#050214", "#22d3ee", "#d946ef"],
    defaultRadiusPx: 10,
    fontFamily:
      '"JetBrains Mono", ui-sans-serif, system-ui, -apple-system, sans-serif',
    cssVars: {
      "--background": "#050214",
      "--foreground": "#f0f9ff",
      "--card": "#0d0826",
      "--card-foreground": "#f0f9ff",
      "--popover": "#0d0826",
      "--popover-foreground": "#f0f9ff",
      "--primary": "#22d3ee",
      "--primary-foreground": "#050214",
      "--secondary": "#1e1248",
      "--secondary-foreground": "#e0e7ff",
      "--muted": "#160d36",
      "--muted-foreground": "#94a3b8",
      "--accent": "#d946ef",
      "--accent-foreground": "#ffffff",
      "--destructive": "#f43f5e",
      "--destructive-foreground": "#ffffff",
      "--border": "rgba(34,211,238,0.28)",
      "--input": "rgba(217,70,239,0.32)",
      "--ring": "#22d3ee",
      "--surface-canvas": "#050214",
      "--surface-elevated": "#0d0826",
      "--text-primary": "#f0f9ff",
      "--text-secondary": "#a5b4fc",
      "--accent-primary": "#22d3ee",
    },
    extraCss: `
      [data-uiux-theme="cyber-neon"] [class*="border"] {
        border-color: rgba(34, 211, 238, 0.28);
      }
      [data-uiux-theme="cyber-neon"] button:hover {
        box-shadow: 0 0 22px rgba(34, 211, 238, 0.35);
      }
    `,
  },
  {
    id: "liquid-glass",
    name: "液态极光玻璃",
    enName: "Liquid Glass",
    tagline: "弥散极光底色 · 冰透毛玻璃质感",
    mode: "dark",
    swatch: ["#0b1120", "#38bdf8", "#a855f7"],
    defaultRadiusPx: 18,
    fontFamily:
      'Inter, -apple-system, BlinkMacSystemFont, "SF Pro Display", sans-serif',
    cssVars: {
      "--background": "#0b1120",
      "--foreground": "#f8fafc",
      "--card": "rgba(255,255,255,0.07)",
      "--card-foreground": "#f8fafc",
      "--popover": "rgba(15,23,42,0.84)",
      "--popover-foreground": "#f8fafc",
      "--primary": "#38bdf8",
      "--primary-foreground": "#082f49",
      "--secondary": "rgba(255,255,255,0.10)",
      "--secondary-foreground": "#f1f5f9",
      "--muted": "rgba(255,255,255,0.06)",
      "--muted-foreground": "#cbd5e1",
      "--accent": "rgba(168,85,247,0.28)",
      "--accent-foreground": "#faf5ff",
      "--destructive": "#fb7185",
      "--destructive-foreground": "#ffffff",
      "--border": "rgba(255,255,255,0.18)",
      "--input": "rgba(255,255,255,0.20)",
      "--ring": "#38bdf8",
      "--surface-canvas": "#0b1120",
      "--surface-elevated": "rgba(255,255,255,0.08)",
      "--text-primary": "#f8fafc",
      "--text-secondary": "#cbd5e1",
      "--accent-primary": "#38bdf8",
    },
    extraCss: `
      [data-uiux-theme="liquid-glass"] body {
        background:
          radial-gradient(circle at 18% 18%, rgba(56,189,248,0.22), transparent 46%),
          radial-gradient(circle at 82% 24%, rgba(168,85,247,0.24), transparent 48%),
          radial-gradient(circle at 50% 88%, rgba(16,185,129,0.16), transparent 50%),
          #0b1120 !important;
      }
      [data-uiux-theme="liquid-glass"] [class*="bg-card"],
      [data-uiux-theme="liquid-glass"] [class*="rounded-xl"],
      [data-uiux-theme="liquid-glass"] [class*="rounded-2xl"] {
        backdrop-filter: blur(18px) saturate(160%);
      }
    `,
  },
  {
    id: "neo-brutal",
    name: "新粗野波普",
    enName: "Neo-Brutalist",
    tagline: "亮黄粗黑硬阴影 · 高辨识先锋感",
    mode: "light",
    swatch: ["#fef9c3", "#facc15", "#111111"],
    defaultRadiusPx: 4,
    fontFamily:
      '"Space Grotesk", ui-sans-serif, system-ui, -apple-system, sans-serif',
    cssVars: {
      "--background": "#fffbeb",
      "--foreground": "#111111",
      "--card": "#ffffff",
      "--card-foreground": "#111111",
      "--popover": "#ffffff",
      "--popover-foreground": "#111111",
      "--primary": "#facc15",
      "--primary-foreground": "#111111",
      "--secondary": "#fde047",
      "--secondary-foreground": "#111111",
      "--muted": "#fef3c7",
      "--muted-foreground": "#3f3f46",
      "--accent": "#fb7185",
      "--accent-foreground": "#111111",
      "--destructive": "#ef4444",
      "--destructive-foreground": "#ffffff",
      "--border": "#111111",
      "--input": "#111111",
      "--ring": "#111111",
      "--surface-canvas": "#fffbeb",
      "--surface-elevated": "#ffffff",
      "--text-primary": "#111111",
      "--text-secondary": "#27272a",
      "--accent-primary": "#f59e0b",
    },
    extraCss: `
      [data-uiux-theme="neo-brutal"] [class*="border"],
      [data-uiux-theme="neo-brutal"] button {
        border-color: #111111 !important;
        border-width: 2px;
        box-shadow: 4px 4px 0px #111111;
      }
    `,
  },
  {
    id: "editorial-paper",
    name: "高定杂志暖纸",
    enName: "Editorial Serif",
    tagline: "暖米棉纸肌理 · 墨黑砖红高级感",
    mode: "light",
    swatch: ["#f6f2ea", "#ebe4d8", "#9a3412"],
    defaultRadiusPx: 6,
    fontFamily:
      'Georgia, "Instrument Serif", "Noto Serif SC", "Songti SC", serif',
    cssVars: {
      "--background": "#f6f2ea",
      "--foreground": "#1c1917",
      "--card": "#fbf9f5",
      "--card-foreground": "#1c1917",
      "--popover": "#fbf9f5",
      "--popover-foreground": "#1c1917",
      "--primary": "#9a3412",
      "--primary-foreground": "#fafaf9",
      "--secondary": "#ece5d8",
      "--secondary-foreground": "#292524",
      "--muted": "#ede7dc",
      "--muted-foreground": "#57534e",
      "--accent": "#e7ded0",
      "--accent-foreground": "#1c1917",
      "--destructive": "#b91c1c",
      "--destructive-foreground": "#fafaf9",
      "--border": "#d6cdc0",
      "--input": "#d6cdc0",
      "--ring": "#9a3412",
      "--surface-canvas": "#f6f2ea",
      "--surface-elevated": "#fbf9f5",
      "--text-primary": "#1c1917",
      "--text-secondary": "#57534e",
      "--accent-primary": "#9a3412",
    },
    extraCss: "",
  },
  {
    id: "emerald-terminal",
    name: "矩阵极客终端",
    enName: "Emerald Matrix",
    tagline: "深墨等宽代码风 · 荧光祖母绿信号",
    mode: "dark",
    swatch: ["#020b07", "#062016", "#10b981"],
    defaultRadiusPx: 6,
    fontFamily:
      'ui-monospace, "Cascadia Code", "JetBrains Mono", Menlo, Consolas, monospace',
    cssVars: {
      "--background": "#020b07",
      "--foreground": "#ecfdf5",
      "--card": "#051710",
      "--card-foreground": "#d1fae5",
      "--popover": "#051710",
      "--popover-foreground": "#d1fae5",
      "--primary": "#10b981",
      "--primary-foreground": "#022c22",
      "--secondary": "#08291d",
      "--secondary-foreground": "#a7f3d0",
      "--muted": "#061f16",
      "--muted-foreground": "#6ee7b7",
      "--accent": "#0d3b2a",
      "--accent-foreground": "#ecfdf5",
      "--destructive": "#f43f5e",
      "--destructive-foreground": "#ffffff",
      "--border": "rgba(16,185,129,0.26)",
      "--input": "rgba(16,185,129,0.32)",
      "--ring": "#34d399",
      "--surface-canvas": "#020b07",
      "--surface-elevated": "#051710",
      "--text-primary": "#ecfdf5",
      "--text-secondary": "#6ee7b7",
      "--accent-primary": "#10b981",
    },
    extraCss: "",
  },
  {
    id: "sunset-clay",
    name: "落日暖陶",
    enName: "Sunset Clay",
    tagline: "柔和大圆角 · 珊瑚橙绯红温度感",
    mode: "dark",
    swatch: ["#160d0b", "#2a1714", "#f97316"],
    defaultRadiusPx: 20,
    fontFamily:
      '"Plus Jakarta Sans", ui-sans-serif, system-ui, -apple-system, sans-serif',
    cssVars: {
      "--background": "#160d0b",
      "--foreground": "#fff7ed",
      "--card": "#231411",
      "--card-foreground": "#fff7ed",
      "--popover": "#231411",
      "--popover-foreground": "#fff7ed",
      "--primary": "#f97316",
      "--primary-foreground": "#ffffff",
      "--secondary": "#331c17",
      "--secondary-foreground": "#fed7aa",
      "--muted": "#2c1814",
      "--muted-foreground": "#fdba74",
      "--accent": "#fb7185",
      "--accent-foreground": "#ffffff",
      "--destructive": "#ef4444",
      "--destructive-foreground": "#ffffff",
      "--border": "rgba(251,146,60,0.22)",
      "--input": "rgba(251,146,60,0.26)",
      "--ring": "#f97316",
      "--surface-canvas": "#160d0b",
      "--surface-elevated": "#231411",
      "--text-primary": "#fff7ed",
      "--text-secondary": "#fdba74",
      "--accent-primary": "#f97316",
    },
    extraCss: "",
  },
];

export function getAestheticUniverse(themeId?: string | null): AestheticUniverse {
  if (!themeId) return AESTHETIC_UNIVERSES[0]!;
  return (
    AESTHETIC_UNIVERSES.find((t) => t.id === themeId) ?? AESTHETIC_UNIVERSES[0]!
  );
}

/**
 * Shared semantic token aliases & Tailwind v4 base rules used in both server-side
 * preview compilation and client-side live theme hot-swapping (keeps Arc UI, Base UI,
 * shadcn, Magic UI, etc. visually cohesive across all 8 Aesthetic Universes).
 */
export function buildSharedTokenLines(
  mode: "dark" | "light",
  radiusPx: number,
): string {
  const isDark = mode === "dark";
  return `  --radius: ${radiusPx}px;
  --radius-control: ${radiusPx}px;
  --radius-panel: calc(${radiusPx}px + 6px);
  --radius-card: calc(${radiusPx}px + 4px);
  --radius-surface: calc(${radiusPx}px + 8px);
  --radius-pill: 9999px;
  --surface: var(--card);
  --surface-raised: var(--popover);
  --surface-muted: var(--muted);
  --text-muted: var(--muted-foreground);
  --border-subtle: var(--border);
  --border-strong: color-mix(in oklab, var(--foreground) ${isDark ? "28%" : "22%"}, transparent);
  --accent-strong: var(--primary);
  --accent-subtle: color-mix(in oklab, var(--primary) 13%, transparent);
  --control-on: var(--primary);
  --control-glyph: var(--primary-foreground);
  --control-track: ${isDark ? "rgba(255,255,255,0.18)" : "rgba(0,0,0,0.13)"};
  --control-track-hover: ${isDark ? "rgba(255,255,255,0.24)" : "rgba(0,0,0,0.18)"};
  --control-thumb: #ffffff;
  --control-thumb-on: var(--primary-foreground);
  --control-thumb-shadow: 0 1px 3px rgba(0, 0, 0, ${isDark ? "0.4" : "0.18"});
  --control-on-subtle: color-mix(in oklab, var(--primary) 12%, transparent);
  --control-fill: var(--primary);
  --focus-ring: transparent;
  --tone-teal: ${isDark ? "#2dd4bf" : "#0d9488"};
  --tone-sky: ${isDark ? "#38bdf8" : "#0284c7"};
  --tone-orchid: ${isDark ? "#e879f9" : "#c026d3"};
  --tone-violet: ${isDark ? "#a78bfa" : "#7c3aed"};
  --tone-rose: ${isDark ? "#fb7185" : "#e11d48"};
  --tone-amber: ${isDark ? "#fbbf24" : "#d97706"};
  --tone-green: ${isDark ? "#34d399" : "#059669"};
  --success: var(--tone-green);
  --warning: var(--tone-amber);
  --danger: var(--destructive);
  --info: var(--tone-sky);
  --control-height-sm: 32px;
  --control-height-md: 40px;
  --control-height-lg: 44px;
  --space-1: 0.25rem;
  --space-2: 0.5rem;
  --space-3: 0.75rem;
  --space-4: 1rem;
  --space-5: 1.125rem;
  --space-6: 1.25rem;
  --space-8: 1.5rem;
  --space-10: 2rem;
  --space-12: 2.5rem;
  --space-16: 3rem;
  --text-xs: 0.75rem;
  --text-sm: 0.8125rem;
  --text-base: 0.9375rem;
  --text-lg: 1.0625rem;
  --text-xl: 1.25rem;
  --text-2xl: 1.375rem;
  --text-3xl: 1.75rem;
  --text-field: 0.875rem;
  --tracking-display: -0.03em;
  --tracking-body: -0.01em;
  --leading-display: 1.1;
  --leading-body: 1.4;
  --ease-enter: cubic-bezier(0.16, 1, 0.3, 1);
  --ease-standard: cubic-bezier(0.22, 1, 0.36, 1);
  --ease-exit: cubic-bezier(0.7, 0, 0.84, 0);
  --ease-in-out: cubic-bezier(0.65, 0, 0.35, 1);
  --ease-spring: cubic-bezier(0.22, 1, 0.36, 1);
  --duration-instant: 100ms;
  --duration-fast: 150ms;
  --duration-normal: 200ms;
  --duration-standard: 200ms;
  --duration-considered: 360ms;
  --duration-spring: 440ms;
  --shadow-resting: 0 1px 2px rgba(0, 0, 0, ${isDark ? "0.24" : "0.06"});
  --shadow-raised: 0 6px 18px rgba(0, 0, 0, ${isDark ? "0.36" : "0.08"}), 0 1px 3px rgba(0, 0, 0, 0.05);
  --shadow-floating: 0 20px 48px rgba(0, 0, 0, ${isDark ? "0.48" : "0.12"}), 0 3px 10px rgba(0, 0, 0, 0.06);
  --arc-gradient: linear-gradient(100deg, color-mix(in oklab, var(--primary) 24%, var(--card)), color-mix(in oklab, var(--accent) 26%, var(--card)));
  --arc-gradient-foreground: var(--foreground);
  --arc-gradient-soft: linear-gradient(135deg, color-mix(in oklab, var(--primary) 8%, var(--background)), color-mix(in oklab, var(--accent) 8%, var(--background)));
  --arc-gradient-line: var(--border);
  --arc-gradient-ink: linear-gradient(100deg, var(--primary), var(--ring));`;
}

/**
 * Generates full Tailwind v4 `@theme inline` + `:root` CSS variable definitions
 * for the selected aesthetic universe.
 */
export function buildThemeCss(
  theme: AestheticUniverse,
  radiusOverridePx?: number,
  { fallbackLayer = false }: { fallbackLayer?: boolean } = {},
): string {
  const radius =
    typeof radiusOverridePx === "number" && Number.isFinite(radiusOverridePx)
      ? Math.max(0, Math.min(32, radiusOverridePx))
      : theme.defaultRadiusPx;

  const varLines = Object.entries(theme.cssVars)
    .map(([k, v]) => `  ${k}: ${v};`)
    .join("\n");

  const tokens = `${fallbackLayer ? ":root" : `:root, [data-uiux-theme="${theme.id}"]`} {
${varLines}
  --font-sans: ${theme.fontFamily};
  --font-display: ${theme.fontFamily};
  --font-body: ${theme.fontFamily};
${buildSharedTokenLines(theme.mode, radius)}
  color-scheme: ${theme.mode};
}`;

  return `
${fallbackLayer ? `@layer base {\n${tokens}\n}` : tokens}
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
  --color-destructive-foreground: var(--destructive-foreground);
  --color-border: var(--border);
  --color-input: var(--input);
  --color-ring: var(--ring);
  --radius-sm: calc(var(--radius) - 4px);
  --radius-md: calc(var(--radius) - 2px);
  --radius-lg: var(--radius);
  --radius-xl: calc(var(--radius) + 4px);
  --radius-2xl: calc(var(--radius) + 8px);
}
@layer base {
  *, *::before, *::after {
    border-color: var(--border);
    outline-color: color-mix(in oklab, var(--ring) 50%, transparent);
  }
}
${theme.extraCss}
`;
}
