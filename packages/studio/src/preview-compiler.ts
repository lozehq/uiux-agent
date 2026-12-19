import { createHash } from "node:crypto";
import path from "node:path";
import * as esbuild from "esbuild";
import type {
  StyleCatalogStore,
  StyleComponentDetail,
  StyleComponentFile,
} from "./catalog.js";
import { type AestheticUniverse, getAestheticUniverse } from "./themes.js";
import { getLocalPreviewVendorUrl, getSharedBrowserVendorUrl, NPM_PROXY_PREFIX, PREVIEW_IMPORT_MAP, VENDOR_CACHE_TAG } from "./vendor-bundler.js";
import { buildShakenLucideModule, extractShakenLucideImports, LUCIDE_SHAKEN_RUNTIME_SOURCE } from "./preview-lucide-shaker.js";
import {
  isRegistryImport,
  normalizeRegistryPath,
  registryImportCandidates,
  registryVirtualPath,
} from "./preview-paths.js";
import {
  type ComponentPreviewControls,
  type PreviewPropField,
  getPreviewControlPreset,
} from "./preview-controls.js";
import { getReactPreviewFixture, needsCollectionScrollStage, type ReactPreviewFixture } from "./preview-fixtures.js";
import { adaptRadixPreviewModule, needsRadixScrollStage } from "./preview-radix-fixtures.js";
import { adaptBlocksPreviewModule, blocksPreviewPrimitive } from "./preview-blocks-fixtures.js";
import { watermelonPreviewPrimitive } from "./preview-watermelon-fixtures.js";
import { adaptWatermelonAssets } from "./preview-watermelon-assets.js";
import { animateMotionImport } from "./preview-animate-runtime.js";
import { hasGsapRuntimeConflict, isGsapImport } from "./preview-gsap-runtime.js";
import { hasHeadlessTreeConflict, isHeadlessTreeImport } from "./preview-tree-runtime.js";
import { hasPaymentInputsConflict, isPaymentInputsImport } from "./preview-payment-inputs-runtime.js";
import {
  hasEmblaGraphConflict,
  hasFormischGraphConflict,
  hasJotaiConflict,
  hasLenisConflict,
  hasPlopUiConflict,
  hasStatelyGraphConflict,
  hasTsParticlesConflict,
  hasXyflowConflict,
  hasZustandConflict,
  isEmblaGraphImport,
  isFormischGraphImport,
  isJotaiImport,
  isLenisImport,
  isStatelyGraphImport,
  isTsParticlesImport,
  isZustandImport,
} from "./preview-form-runtime.js";
import { adaptOriginTableData, needsOriginTableScroll, originTablePreviewCss } from "./preview-originui-table-data.js";
import { adaptOriginCropperAssets } from "./preview-cropper-assets.js";
import { adaptAssistantQuickStart } from "./preview-assistant-runtime-fixtures.js";
import { adaptPromptKitTransport } from "./preview-promptkit-transport.js";
import { needsTuffuiScrollStage, tuffuiPreviewCss } from "./preview-tuffui-fixtures.js";
import { compileVueSingleFile, createVuePreviewTypeScope } from "./vue-preview.js";
import { adaptGoopVueSidebar, goopVueAssembly } from "./preview-goop-vue-fixtures.js";
import {
  buildPreviewAppearanceCss,
  getAuthoredHtmlAttributes,
  resolveComponentAppearance,
  type PreviewAppearance,
  type PreviewRenderMode,
} from "./preview-themes.js";

export type { PreviewRenderMode } from "./preview-themes.js";

export interface PreviewCompileOptions {
  themeId?: string;
  radiusPx?: number;
  mode?: PreviewRenderMode;
  embed?: boolean;
  accentOverride?: string;
  useLocalTailwind?: boolean;
}

export interface CompiledPreviewResult {
  html: string;
  framework: string;
  usedDemo: boolean;
  usedComponentId: string;
  warnings: string[];
  compileError: string | null;
}

interface CachedReactCompilation {
  entryJs: string;
  extraCss: string;
  warnings: string[];
  usedDemo: boolean;
  usedComponentId: string;
  compileError: string | null;
  propHints: string[];
  targetExportHint: string;
}

const CORE_LOCAL_IMPORTS = new Set([
  "react",
  "react-dom",
  "react-dom/client",
  "react/jsx-runtime",
  "react/jsx-dev-runtime",
  "vue",
  "clsx",
  "tailwind-merge",
  "class-variance-authority",
  "lucide-react",
  "motion/react",
  "motion/react-client",
  "framer-motion",
  "motion",
]);

const BUILTIN_SHIMS: Record<string, string> = {
  "__shim__/shadcn-icon": `
    import React from "react";
    import * as icons from "lucide-react";
    export function IconPlaceholder({ lucide, tabler, hugeicons, phosphor, remixicon, ...props }) {
      const Icon = typeof lucide === "string" && Object.hasOwn(icons, lucide) ? icons[lucide] : null;
      return Icon ? React.createElement(Icon, props) : null;
    }
  `,
  "__shim__/cn": `
    import { clsx } from "clsx";
    import { twJoin, twMerge } from "tailwind-merge";
    export function cn(...inputs) { return twMerge(clsx(inputs)); }
    export function wait(ms) { return new Promise((resolve) => setTimeout(resolve, ms)); }
    export { clsx, twJoin, twMerge };
    export default cn;
  `,
  "__shim__/next-link": `
    import React from "react";
    const Link = React.forwardRef(function Link({ href = "#", onClick, children, ...props }, ref) {
      const safeHref = typeof href === "string" ? href : (href?.pathname || "#");
      return React.createElement("a", {
        ref,
        href: safeHref,
        onClick: (e) => {
          if (safeHref.startsWith("#") || safeHref.startsWith("/")) e.preventDefault();
          if (typeof onClick === "function") onClick(e);
        },
        ...props
      }, children);
    });
    export default Link;
    export { Link };
  `,
  "__shim__/next-image": `
    import React from "react";
    function placeholderSvg(label) {
      const text = encodeURIComponent((label || "UIUX").slice(0, 22));
      return "data:image/svg+xml;utf8," +
        "<svg xmlns='http://www.w3.org/2000/svg' width='800' height='500' viewBox='0 0 800 500'>" +
        "<defs><linearGradient id='g' x1='0' y1='0' x2='1' y2='1'>" +
        "<stop offset='0%' stop-color='%23312e81'/><stop offset='50%' stop-color='%231e1b4b'/><stop offset='100%' stop-color='%230f172a'/>" +
        "</linearGradient></defs><rect width='800' height='500' fill='url(%23g)'/>" +
        "<circle cx='620' cy='140' r='130' fill='%236366f1' fill-opacity='0.22'/>" +
        "<circle cx='180' cy='380' r='160' fill='%2322d3ee' fill-opacity='0.14'/>" +
        "<text x='50%' y='50%' dominant-baseline='middle' text-anchor='middle' fill='%23e2e8f0' font-family='system-ui,sans-serif' font-size='28' font-weight='600'>" + text + "</text>" +
        "</svg>";
    }
    const Image = React.forwardRef(function Image({ src, alt = "Preview", fill, priority, quality, unoptimized, blurDataURL, placeholder, loader, style, className, width, height, ...props }, ref) {
      const resolvedSrc = typeof src === "string"
        ? (/^(https?:|data:|blob:)/.test(src) ? src : placeholderSvg(alt || src))
        : (src?.src || placeholderSvg(alt));
      const fillStyle = fill ? { position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "cover", ...style } : style;
      return React.createElement("img", {
        ref,
        src: resolvedSrc,
        alt,
        width: fill ? undefined : width,
        height: fill ? undefined : height,
        style: fillStyle,
        className,
        loading: "lazy",
        onError: (e) => { e.currentTarget.src = placeholderSvg(alt); },
        ...props
      });
    });
    export default Image;
    export { Image };
  `,
  "__shim__/next-navigation": `
    import { useState } from "react";
    export function useRouter() {
      return { push: () => {}, replace: () => {}, back: () => {}, forward: () => {}, refresh: () => {}, prefetch: () => Promise.resolve() };
    }
    export function usePathname() { return "/"; }
    export function useSearchParams() { return new URLSearchParams(); }
    export function useParams() { return {}; }
    export function useSelectedLayoutSegment() { return null; }
    export function useSelectedLayoutSegments() { return []; }
    export function redirect() {}
    export function notFound() {}
    export function permanentRedirect() {}
  `,
  "__shim__/next-themes": `
    import React, { useEffect, useState } from "react";
    function readDocMode() {
      if (typeof document === "undefined") return "dark";
      return document.documentElement.classList.contains("dark") ? "dark" : "light";
    }
    export function useTheme() {
      const [theme, setThemeState] = useState(readDocMode);
      useEffect(() => {
        const sync = () => setThemeState(readDocMode());
        window.addEventListener("uiux-theme-changed", sync);
        return () => window.removeEventListener("uiux-theme-changed", sync);
      }, []);
      const setTheme = (next) => {
        const resolved = next === "system"
          ? (window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light")
          : next;
        setThemeState(resolved);
        const root = document.documentElement;
        root.classList.toggle("dark", resolved === "dark");
        root.classList.toggle("light", resolved === "light");
        root.dataset.theme = resolved;
        window.dispatchEvent(new CustomEvent("uiux-theme-changed"));
      };
      return { theme, resolvedTheme: theme, systemTheme: theme, setTheme, themes: ["light", "dark"] };
    }
    export function ThemeProvider({ children }) {
      return React.createElement(React.Fragment, null, children);
    }
  `,
  "__shim__/next-font": `
    const fontProxy = new Proxy({}, {
      get: () => () => ({ className: "", variable: "--font-sans", style: { fontFamily: "var(--font-sans)" } })
    });
    export default function localFont() {
      return { className: "", variable: "--font-sans", style: { fontFamily: "var(--font-sans)" } };
    }
    export const Inter = () => ({ className: "", variable: "--font-inter", style: {} });
    export const JetBrains_Mono = () => ({ className: "", variable: "--font-mono", style: {} });
    export const Space_Grotesk = () => ({ className: "", variable: "--font-display", style: {} });
    export const Geist = () => ({ className: "", variable: "--font-geist-sans", style: {} });
    export const Geist_Mono = () => ({ className: "", variable: "--font-geist-mono", style: {} });
    export const Plus_Jakarta_Sans = () => ({ className: "", variable: "--font-jakarta", style: {} });
    export const Instrument_Serif = () => ({ className: "", variable: "--font-serif", style: {} });
    export const Vazirmatn = () => ({ className: "[font-family:Vazirmatn,system-ui,sans-serif]", variable: "--font-vazirmatn", style: {} });
    export { fontProxy };
  `,
  "__shim__/next-dynamic": `
    import React from "react";
    export default function dynamic(loader, options) {
      const Lazy = React.lazy(async () => {
        const mod = await loader();
        return mod && mod.default ? mod : { default: mod };
      });
      return function DynamicWrapper(props) {
        const Fallback = options?.loading;
        return React.createElement(
          React.Suspense,
          { fallback: Fallback ? React.createElement(Fallback) : null },
          React.createElement(Lazy, props)
        );
      };
    }
  `,
  "__shim__/use-mobile": `
    import { useEffect, useState } from "react";
    export function useIsMobile(breakpoint = 768) {
      const [isMobile, setIsMobile] = useState(false);
      useEffect(() => {
        const check = () => setIsMobile(window.innerWidth < breakpoint);
        check();
        window.addEventListener("resize", check);
        return () => window.removeEventListener("resize", check);
      }, [breakpoint]);
      return isMobile;
    }
    export const useMobile = useIsMobile;
    export default useIsMobile;
  `,
  "__shim__/use-reduced-motion": `
    import { useEffect, useState } from "react";
    export function useReducedMotion() {
      const [reduced, setReduced] = useState(false);
      useEffect(() => {
        const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
        setReduced(mq.matches);
        const onChange = (e) => setReduced(e.matches);
        mq.addEventListener?.("change", onChange);
        return () => mq.removeEventListener?.("change", onChange);
      }, []);
      return reduced;
    }
    export default useReducedMotion;
  `,
  "__shim__/use-visibility-pause": `
    import { useEffect, useState } from "react";
    export function useVisibilityPause() {
      const [paused, setPaused] = useState(false);
      useEffect(() => {
        const onVis = () => setPaused(document.hidden);
        document.addEventListener("visibilitychange", onVis);
        return () => document.removeEventListener("visibilitychange", onVis);
      }, []);
      return paused;
    }
    export default useVisibilityPause;
  `,
  "__shim__/use-media-query": `
    import { useEffect, useState } from "react";
    export function useMediaQuery(query) {
      const [matches, setMatches] = useState(false);
      useEffect(() => {
        const mq = window.matchMedia(query);
        setMatches(mq.matches);
        const fn = (e) => setMatches(e.matches);
        mq.addEventListener?.("change", fn);
        return () => mq.removeEventListener?.("change", fn);
      }, [query]);
      return matches;
    }
    export default useMediaQuery;
  `,
  "__shim__/use-mounted": `
    import { useEffect, useState } from "react";
    export function useMounted() {
      const [m, setM] = useState(false);
      useEffect(() => { setM(true); }, []);
      return m;
    }
    export default useMounted;
  `,
  "__shim__/ease": `
    export const ease = [0.22, 1, 0.36, 1];
    export const easeOut = [0.16, 1, 0.3, 1];
    export const easeInOut = [0.65, 0, 0.35, 1];
    export const spring = { type: "spring", stiffness: 320, damping: 28 };
    export default ease;
  `,
};

function escapeHtml(text: string): string {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function guessLoader(filePath: string): esbuild.Loader {
  const lower = filePath.toLowerCase();
  if (lower.endsWith(".tsx")) return "tsx";
  if (lower.endsWith(".ts")) return "ts";
  if (lower.endsWith(".jsx")) return "jsx";
  if (lower.endsWith(".json")) return "json";
  if (lower.endsWith(".css")) return "css";
  return "tsx";
}

function resolveBuiltinShim(specifier: string): string | null {
  const s = specifier.trim();
  if (s === "cn" || s === "utils") return "__shim__/cn";
  if (s === "next/link") return "__shim__/next-link";
  if (s === "next/image") return "__shim__/next-image";
  if (s === "next/navigation" || s === "next/router") {
    return "__shim__/next-navigation";
  }
  if (s === "next-themes" || s === "next/themes") return "__shim__/next-themes";
  if (s === "next/font/google" || s === "next/font/local") {
    return "__shim__/next-font";
  }
  if (s === "next/dynamic") return "__shim__/next-dynamic";

  const lower = normalizeRegistryPath(s.toLowerCase()).replace(/\.(tsx|ts|jsx|js)$/, "");
  if (/^app\/(?:\(app\)\/)?(?:\(create\)|create)\/components\/icon-placeholder$/.test(lower)) return "__shim__/shadcn-icon";
  if (/^components\/(?:site\/)?theme-?provider$/.test(lower)) return "__shim__/next-themes";
  if (
    /(?:^|\/)(?:lib\/utils|utils\/cn|lib\/cn|utils\/utils|helpers\/cn|cn)$/.test(
      lower,
    )
  ) {
    return "__shim__/cn";
  }
  if (/(?:^|\/)use-?(?:is-?)?mobile$/.test(lower)) return "__shim__/use-mobile";
  if (/(?:^|\/)use-?reduced-?motion$/.test(lower)) {
    return "__shim__/use-reduced-motion";
  }
  if (/(?:^|\/)use-?visibility-?pause$/.test(lower)) {
    return "__shim__/use-visibility-pause";
  }
  if (/(?:^|\/)use-?media-?query$/.test(lower)) {
    return "__shim__/use-media-query";
  }
  if (/(?:^|\/)use-?mounted$/.test(lower)) return "__shim__/use-mounted";
  if (/(?:^|\/)lib\/ease$/.test(lower)) return "__shim__/ease";
  return null;
}

interface TypedPropDef {
  name: string;
  optional: boolean;
  kind:
    | "string"
    | "number"
    | "boolean"
    | "date"
    | "function"
    | "string-array"
    | "number-array"
    | "array"
    | "node"
    | "union"
    | "object";
  firstLiteral?: string;
  rawType?: string;
}

/**
 * Parses the component's main `*Props` TypeScript interface/type block so our preview
 * harness automatically supplies crash-proof, richly typed default values for EVERY
 * required prop (eliminating `reading 'trim'`, `reading 'length'`, `reading '0'`,
 * `reading 'map'` crashes on demo-less components across all 30 libraries).
 */
function extractTypedProps(code: string, slug?: string): TypedPropDef[] {
  const defs = new Map<string, TypedPropDef>();
  const skipNames = new Set([
    "className",
    "style",
    "ref",
    "key",
    "id",
    "asChild",
    "slot",
    "dir",
  ]);

  // Resolve same-file string literal union aliases (single- or multi-line, e.g. `export type IconMorphName = "menu" | "play" | ...`)
  const literalUnionAliases = new Map<string, string>();
  const aliasRe =
    /(?:export\s+)?type\s+([A-Za-z_$][A-Za-z0-9_$]*)\s*=\s*(?:\|\s*)?["']([^"']+)["'](?:\s*\||;|\r?\n)/g;
  for (const m of code.matchAll(aliasRe)) {
    const aliasName = m[1] ?? "";
    const firstLit = m[2] ?? "";
    if (aliasName && firstLit) {
      literalUnionAliases.set(aliasName, firstLit);
    }
  }

  // Collect all interface/type blocks whose name ends with Props (preferring exported ones)
  const blocks: Array<{ name: string; exported: boolean; body: string }> = [];
  const headerRe =
    /(export\s+)?(?:interface|type)\s+([A-Za-z0-9_]*Props[A-Za-z0-9_]*)[^{=]*?(?:=\s*)?\{/g;

  for (const match of code.matchAll(headerRe)) {
    const startIdx = (match.index ?? 0) + match[0].length;
    let depth = 1;
    let i = startIdx;
    while (i < code.length && depth > 0) {
      const ch = code[i];
      if (ch === "{") depth++;
      else if (ch === "}") depth--;
      i++;
    }
    if (depth === 0) {
      blocks.push({
        name: match[2] ?? "",
        exported: Boolean(match[1]),
        body: code.slice(startIdx, i - 1),
      });
    }
  }

  // Fallback for components that declare inline parameter object types without a named `*Props`
  // interface/type (e.g. `export function CollabAvatar({ name, color }: { name: string; color: string })`).
  if (blocks.length === 0) {
    const inlineFnRe =
      /(export\s+)?(?:default\s+)?(?:function\s+([A-Z][A-Za-z0-9_]*)\s*\(|const\s+([A-Z][A-Za-z0-9_]*)\s*=\s*\()/g;
    for (const match of code.matchAll(inlineFnRe)) {
      const fnName = match[2] ?? match[3] ?? "";
      const exported = Boolean(match[1]);
      let i = (match.index ?? 0) + match[0].length;
      while (i < code.length && /\s/.test(code[i]!)) i++;
      if (code[i] !== "{") continue;
      // Skip balanced destructuring pattern `{ ... }`
      let depth = 1;
      i++;
      while (i < code.length && depth > 0) {
        if (code[i] === "{") depth++;
        else if (code[i] === "}") depth--;
        i++;
      }
      if (depth !== 0) continue;
      while (i < code.length && /\s/.test(code[i]!)) i++;
      if (code[i] !== ":") continue;
      i++;
      while (i < code.length && /\s/.test(code[i]!)) i++;
      if (code[i] !== "{") continue;
      const typeStart = i + 1;
      depth = 1;
      i = typeStart;
      while (i < code.length && depth > 0) {
        if (code[i] === "{") depth++;
        else if (code[i] === "}") depth--;
        i++;
      }
      if (depth === 0) {
        blocks.push({
          name: `${fnName}Props`,
          exported,
          body: code.slice(typeStart, i - 1),
        });
      }
    }
  }

  // Prefer the Props interface matching the component slug (e.g. FilterToolbarProps for filter-toolbar,
  // IconMorphProps for icon-morph, ChatThreadProps for chat-thread), then exported top-level Props.
  const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
  const slugKey = slug ? norm(slug.replace(/-ts-tw$/i, "")) : "";
  const exactSlugBlock = slugKey
    ? blocks.find((b) => {
        const bn = norm(b.name.replace(/props$/i, ""));
        return bn === slugKey || (bn.length > 2 && slugKey === bn);
      })
    : undefined;

  const exportedBlocks = blocks.filter((b) => b.exported);
  const chosen = exactSlugBlock
    ? [exactSlugBlock]
    : exportedBlocks.length > 0
      ? exportedBlocks.slice(0, 1)
      : blocks
          .filter(
            (b) =>
              blocks.length === 1 ||
              !/^(?:Item|Row|Cell|Node|Glyph|Phase|Bubble)Props$/i.test(b.name),
          )
          .slice(0, 1);

  for (const block of chosen) {
    // Strip block & line comments cleanly
    const clean = block.body
      .replace(/\/\*[\s\S]*?\*\//g, "")
      .replace(/\/\/[^\n]*/g, "");

    // Split top-level fields by newline or semicolon (tracking brace/bracket/angle/paren depth)
    const fields: string[] = [];
    let cur = "";
    let dBrace = 0;
    let dAngle = 0;
    let dParen = 0;
    let dBrack = 0;
    for (let i = 0; i < clean.length; i++) {
      const ch = clean[i]!;
      if (ch === "{") dBrace++;
      else if (ch === "}") dBrace = Math.max(0, dBrace - 1);
      else if (ch === "<") dAngle++;
      else if (ch === ">" && clean[i - 1] !== "=") dAngle = Math.max(0, dAngle - 1);
      else if (ch === "(") dParen++;
      else if (ch === ")") dParen = Math.max(0, dParen - 1);
      else if (ch === "[") dBrack++;
      else if (ch === "]") dBrack = Math.max(0, dBrack - 1);

      if (
        (ch === ";" || ch === "\n") &&
        dBrace === 0 &&
        dAngle === 0 &&
        dParen === 0 &&
        dBrack === 0
      ) {
        if (cur.trim()) fields.push(cur.trim());
        cur = "";
      } else {
        cur += ch;
      }
    }
    if (cur.trim()) fields.push(cur.trim());

    for (const rawField of fields) {
      const fMatch = rawField.match(
        /^(?:readonly\s+)?([A-Za-z_$][A-Za-z0-9_$]*)\s*(\?)?\s*:\s*([\s\S]+)$/,
      );
      if (!fMatch) continue;
      const name = fMatch[1]!;
      if (skipNames.has(name) || defs.has(name)) continue;
      const optional = Boolean(fMatch[2]);
      const typeStr = fMatch[3]!.replace(/,\s*$/, "").trim();
      const baseTypeName = typeStr.replace(/\s*\|\s*(?:null|undefined)/g, "").trim();

      let kind: TypedPropDef["kind"] = "object";
      let firstLiteral: string | undefined;

      if (/^on[A-Z]/.test(name) || /=>/.test(typeStr) || /^Function\b/.test(typeStr)) {
        kind = "function";
      } else if (
        /(?:readonly\s+)?(?:string\s*\[\]|(?:Readonly)?Array<\s*string\s*>)/i.test(typeStr)
      ) {
        kind = "string-array";
      } else if (
        /(?:readonly\s+)?(?:number\s*\[\]|(?:Readonly)?Array<\s*number\s*>)/i.test(typeStr)
      ) {
        kind = "number-array";
      } else if (/\[\]\s*(?:\|\s*undefined)?$/.test(typeStr) || /\b(?:Readonly)?Array\s*</.test(typeStr)) {
        kind = "array";
      } else if (/^["']([^"']+)["'](?:\s*\||$)/.test(typeStr)) {
        kind = "union";
        firstLiteral = typeStr.match(/^["']([^"']+)["']/)?.[1];
      } else if (literalUnionAliases.has(baseTypeName)) {
        kind = "union";
        firstLiteral = literalUnionAliases.get(baseTypeName);
      } else if (/^Date(?:\s*\|\s*(?:null|undefined|number|string))?$/.test(typeStr)) {
        kind = "date";
      } else if (/^(?:React\.)?(?:ReactNode|ReactElement|JSX\.Element)\b/.test(typeStr)) {
        kind = "node";
      } else if (/^string(?:\s*\|\s*(?:null|undefined))?$/.test(typeStr)) {
        kind = "string";
      } else if (/^number(?:\s*\|\s*(?:null|undefined))?$/.test(typeStr)) {
        kind = "number";
      } else if (/^boolean(?:\s*\|\s*(?:null|undefined))?$/.test(typeStr)) {
        kind = "boolean";
      } else {
        kind = "object";
      }

      defs.set(name, {
        name,
        optional,
        kind,
        firstLiteral,
        rawType: typeStr.slice(0, 60),
      });
    }
  }

  return Array.from(defs.values());
}

function reactSourcePath(file: StyleComponentFile): string {
  // Some registries install an extensionless target (e.g. Spectrum's Event Calendar)
  // while still publishing the original .tsx path and body.
  return [file.fileName, file.sourcePath, file.originalPath].find((name) => name && /\.(tsx?|jsx?)$/i.test(name)) ?? file.fileName;
}

function selectReactEntryFile(detail: StyleComponentDetail): StyleComponentFile | undefined {
  const codeFiles = detail.sourceFiles.filter((file) => /\.(tsx?|jsx?)$/i.test(reactSourcePath(file)));
  const configuredEntry = getReactPreviewFixture(detail)?.entryFile;
  const slugKey = detail.slug.toLowerCase().replace(/[^a-z0-9]/g, "");
  const isTsx = (file: StyleComponentFile) => /\.tsx$/i.test(reactSourcePath(file));
  return codeFiles.find((file) => file.fileName === configuredEntry) ?? codeFiles.find((file) => {
    const stem = path.posix.basename(file.fileName, path.posix.extname(file.fileName));
    return isTsx(file) && stem.toLowerCase().replace(/[^a-z0-9]/g, "") === slugKey;
  }) ?? codeFiles.find((file) => isTsx(file) && !/provider|context|types/i.test(reactSourcePath(file)))
    ?? codeFiles.find(isTsx)
    ?? codeFiles.find((file) => /\.jsx$/i.test(reactSourcePath(file)))
    ?? codeFiles[0];
}

/** Expose only editable scalars with statically known defaults, never implementation code. */
export function getComponentPreviewControls(detail: StyleComponentDetail): ComponentPreviewControls | null {
  if (detail.framework !== "react" || detail.kind === "example") return null;
  const preset = getPreviewControlPreset(detail.id);
  if (preset) return { componentName: preset.componentName, fields: preset.fields };
  const entry = selectReactEntryFile(detail);
  if (!entry) return null;

  const slugKey = detail.slug.replace(/-(?:ts|js)-(?:tw|css)$/i, "").toLowerCase().replace(/[^a-z0-9]/g, "");
  const match = [...entry.content.matchAll(/\bexport\s+(?:default\s+)?function\s+([A-Z]\w*)\s*\(\s*\{([^{}]*)\}\s*:/g)]
    .find(([, name]) => name?.toLowerCase() === slugKey);
  const componentName = match?.[1];
  if (!componentName || !match?.[2]) return null;
  // Compound samples are assembled by the harness rather than a single component call.
  if (/^(?:Accordion|Alert|Badge|Button|Card|Popover|Tabs|ToastStack)$/.test(componentName)) return null;
  const definitions = new Map(extractTypedProps(entry.content, detail.slug).map((p) => [p.name, p]));
  const fields: PreviewPropField[] = [];
  for (const [, name, literal] of match[2].matchAll(/(?:^|,)\s*([a-z]\w*)\s*=\s*("[^"\\\n]*"|'[^'\\\n]*'|true|false|-?(?:\d+(?:\.\d+)?|\.\d+))\s*(?=,|$)/g)) {
    if (!name || !literal || /^(?:theme|as|children|src|href|url|html|action|formAction|innerHTML)$/i.test(name)) continue;
    const def = definitions.get(name);
    if (!def?.optional || !["number", "boolean", "string"].includes(def.kind)) continue;
    const value = /^['"]/.test(literal) ? literal.slice(1, -1)
      : literal === "true" ? true : literal === "false" ? false : Number(literal);
    const type = typeof value === "string" ? "string" : typeof value === "number" ? "number" : "boolean";
    if (type !== def.kind || (typeof value === "string" && value.length > 240) ||
        (typeof value === "number" && (!Number.isFinite(value) || Math.abs(value) > 1e6))) continue;
    fields.push({ name, label: name, type, defaultValue: value });
  }
  return fields.length ? { componentName, fields: fields.slice(0, 10) } : null;
}

/**
 * Compiles a CSS Module (`*.module.css`) into scoped class selectors + JS export map,
 * preserving `@media`/`@supports`/`@layer`/`@keyframes`, attribute selectors `[...]`,
 * strings, comments, and numeric decimals (like `.52` or `.7s`).
 */
function compileCssModule(
  css: string,
  modulePath: string,
): { scopedCss: string; classMap: Record<string, string> } {
  const hash = createHash("sha1").update(modulePath).digest("hex").slice(0, 6);
  const prefix = `cm_${hash}_`;
  const classMap: Record<string, string> = {};

  const blockStack: Array<"at-group" | "keyframes" | "decl"> = [];
  let out = "";
  let headerBuf = "";
  let inComment = false;
  let stringQuote: string | null = null;
  let bracketDepth = 0;
  let atPrelude = false;
  let globalParenDepth = 0;

  const inSelectorMode = () =>
    blockStack.length === 0 || blockStack[blockStack.length - 1] === "at-group";

  for (let i = 0; i < css.length; i++) {
    const ch = css[i]!;
    const next = css[i + 1] ?? "";

    if (inComment) {
      out += ch;
      if (ch === "*" && next === "/") {
        out += "/";
        i++;
        inComment = false;
      }
      continue;
    }

    if (stringQuote) {
      out += ch;
      if (ch === "\\" && i + 1 < css.length) {
        out += css[++i]!;
      } else if (ch === stringQuote) {
        stringQuote = null;
      }
      continue;
    }

    if (ch === "/" && next === "*") {
      out += "/*";
      i++;
      inComment = true;
      continue;
    }

    if (ch === '"' || ch === "'") {
      stringQuote = ch;
      out += ch;
      continue;
    }

    if (ch === "[") {
      bracketDepth++;
      out += ch;
      if (inSelectorMode()) headerBuf += ch;
      continue;
    }
    if (ch === "]") {
      bracketDepth = Math.max(0, bracketDepth - 1);
      out += ch;
      if (inSelectorMode()) headerBuf += ch;
      continue;
    }

    if (bracketDepth === 0) {
      if (ch === "{") {
        const trimmed = headerBuf.trim();
        if (
          /^@(?:media|supports|layer|container|scope|document|starting-style)\b/i.test(
            trimmed,
          )
        ) {
          blockStack.push("at-group");
        } else if (
          /^@(?:-webkit-)?(?:keyframes|font-face|property|page|counter-style)\b/i.test(
            trimmed,
          )
        ) {
          blockStack.push("keyframes");
        } else {
          blockStack.push("decl");
        }
        headerBuf = "";
        atPrelude = false;
        globalParenDepth = 0;
        out += ch;
        continue;
      }

      if (ch === "}") {
        blockStack.pop();
        headerBuf = "";
        atPrelude = false;
        globalParenDepth = 0;
        out += ch;
        continue;
      }

      if (ch === ";" && inSelectorMode()) {
        headerBuf = "";
        atPrelude = false;
        out += ch;
        continue;
      }
    }

    if (inSelectorMode() && bracketDepth === 0) {
      if (ch === "@") {
        atPrelude = true;
      }
      if (!atPrelude) {
        if (css.startsWith(":global(", i)) {
          globalParenDepth++;
          out += ":global(";
          headerBuf += ":global(";
          i += 7;
          continue;
        }
        if (globalParenDepth > 0) {
          if (ch === "(") globalParenDepth++;
          else if (ch === ")") globalParenDepth = Math.max(0, globalParenDepth - 1);
        }
        if (
          globalParenDepth === 0 &&
          ch === "." &&
          /[A-Za-z_]/.test(next)
        ) {
          let end = i + 1;
          while (end < css.length && /[A-Za-z0-9_-]/.test(css[end]!)) {
            end++;
          }
          const cls = css.slice(i + 1, end);
          const scoped = `${prefix}${cls}`;
          classMap[cls] = scoped;
          out += `.${scoped}`;
          headerBuf += `.${scoped}`;
          i = end - 1;
          continue;
        }
      }
      headerBuf += ch;
    }

    out += ch;
  }

  return { scopedCss: out, classMap };
}

/**
 * Extracts likely prop names from a component's TypeScript interface/signature
 * so our smart preview harness supplies rich realistic defaults when no demo exists.
 */
function extractPropHints(code: string): string[] {
  const hints = new Set<string>();
  const propNames = [
    "text",
    "words",
    "title",
    "heading",
    "subtitle",
    "description",
    "label",
    "placeholder",
    "children",
    "items",
    "cards",
    "data",
    "options",
    "tabs",
    "slides",
    "images",
    "messages",
    "value",
    "defaultValue",
    "plans",
    "tiers",
    "features",
    "steps",
    "states",
    "testimonials",
    "links",
    "navItems",
    "commands",
    "actions",
    "buttons",
    "avatars",
    "color",
    "colors",
    "speed",
    "count",
    "progress",
    "percentage",
    "open",
    "isOpen",
  ];
  for (const name of propNames) {
    const re = new RegExp(`\\b${name}\\s*[?:=,]`);
    if (re.test(code)) hints.add(name);
  }
  return Array.from(hints);
}

/**
 * Build an esbuild virtual plugin that compiles arbitrary registry components
 * together with their local dependencies and cross-registry shadcn/base primitives.
 */
export interface StudioVirtualFile {
  content: string;
  sourceId: string;
  originalPath?: string;
  sourcePath?: string;
  dependencies?: readonly string[];
}

// Only these reviewed wrappers consume the legacy PanelGroup and
// PanelResizeHandle exports. Other entries retain the modern Group API.
const legacyPanelImporters = new Set([
  "/vault/shadcn-default/resizable/resizable.tsx",
  "/vault/shadcn-new-york/resizable/resizable.tsx",
  "/vault/obsidianui/resizable/resizable.tsx",
]);

const watermelonIconIndexImporters = new Set([
  "/vault/watermelon/inline-edit-base/inline-edit.tsx",
  "/vault/watermelon/inline-edit/inline-edit.tsx",
]);

// These six registry modules use the v8 useReactTable / getCoreRowModel API.
// flexRender alone is not a discriminator: both table generations export it.
const legacyTableImporters = new Set([
  "/vault/blocks-so/table-05/table-05.tsx",
  "/vault/kibo-ui/table/index.tsx",
  "/vault/shadcn-default/dashboard-01/data-table.tsx",
  "/vault/shadcn-default/data-table-demo/data-table-demo.tsx",
  "/vault/shadcn-new-york/dashboard-01/data-table.tsx",
  "/vault/shadcn-new-york/data-table-demo/data-table-demo.tsx",
]);

// These two registry modules use the cobe v0.6 onRender(state) API; newer cult-ui globes use cobe v2.
const legacyCobeImporters = new Set([
  "/vault/magicui/globe/globe.tsx",
  "/vault/aceternity/features-section-demo-3/features-section-demo-3.tsx",
]);

// These Blocks.so entries consume the Shadcn chart provider pinned to 3.8.0.
const blocksChartImporters = new Set([
  "/vault/blocks-so/dashboard-01/dashboard-charts.tsx",
  ...["07", "08", "10", "12"].map(n => `/vault/blocks-so/stats-${n}/stats-${n}.tsx`),
]);

function resolvePinnedNpmImport(specifier: string, dependencies: readonly string[] = []): string {
  const packageName = /^(?:@[^/]+\/)?[^/@]+(?=\/|$)/.exec(specifier)?.[0];
  if (!packageName) return specifier;
  const prefix = `${packageName}@`;
  const declaration = dependencies.find((dependency) => dependency.startsWith(prefix) &&
    /^\d+\.\d+\.\d+(?:-[\w.-]+)?$/.test(dependency.slice(prefix.length)),
  );
  return declaration ? declaration + specifier.slice(packageName.length) : specifier;
}

function addReactPreviewFiles(
  virtualFiles: Map<string, StudioVirtualFile>,
  collectedCss: string[],
  detail: StyleComponentDetail,
  edit?: { fileName: string; code: string },
): void {
  for (const file of detail.sourceFiles) {
    const content = file.fileName === edit?.fileName ? edit.code : file.content;
    if (/\.css$/i.test(file.fileName) && !/\.module\.css$/i.test(file.fileName)) {
      collectedCss.push(content);
    }
    virtualFiles.set(registryVirtualPath(detail.sourceId, detail.slug, file.fileName), {
      content,
      sourceId: detail.sourceId,
      originalPath: file.originalPath || file.fileName,
      sourcePath: file.sourcePath,
      dependencies: detail.dependencies,
    });
  }
}

/** Add only this adapter's local resources and runtime pins to the request's virtual map. */
function addReactPreviewFixtureFiles(
  virtualFiles: Map<string, StudioVirtualFile>,
  detail: StyleComponentDetail,
  fixture: ReactPreviewFixture | undefined,
): void {
  if (!fixture) return;
  const dependencies = Object.entries(fixture.dependencies ?? {}).map(([name, version]) => `${name}@${version}`);
  if (dependencies.length) {
    const pins = new Set(Object.keys(fixture.dependencies!));
    for (const [key, file] of virtualFiles) {
      if (file.sourceId !== detail.sourceId) continue;
      const original = (file.dependencies ?? []).filter(dependency =>
        ![...pins].some(name => dependency === name || dependency.startsWith(`${name}@`)));
      virtualFiles.set(key, { ...file, dependencies: [...original, ...dependencies] });
    }
  }
  for (const file of fixture.files ?? []) {
    const key = registryVirtualPath(detail.sourceId, detail.slug, `_preview/${file.path}`);
    virtualFiles.set(key, { content: file.content, sourceId: detail.sourceId, originalPath: file.path, dependencies });
  }
}

export function createStudioVirtualPlugin(params: {
  catalog: StyleCatalogStore;
  initialFiles: Map<string, StudioVirtualFile>;
  defaultSourceId: string;
  collectedCss: string[];
  warnings: string[];
  preferLocalPreviewDependencies?: boolean;
  /** Set only for original catalog compilation, never for source-editor previews. */
  originalComponentId?: string;
  forceProxyGraphs?: ReadonlySet<string>;
  lateConflictGraphs?: Set<string>;
}): esbuild.Plugin {
  const { catalog, initialFiles, defaultSourceId, collectedCss, warnings, preferLocalPreviewDependencies } = params;
  const files = new Map(initialFiles);
  const gsapRuntimeConflict = hasGsapRuntimeConflict(initialFiles.values());
  const headlessTreeConflict = hasHeadlessTreeConflict(initialFiles.values());
  const coupledGraphs = [
    { key: "payment", matches: isPaymentInputsImport, hasConflict: hasPaymentInputsConflict },
    { key: "formisch", matches: isFormischGraphImport, hasConflict: hasFormischGraphConflict },
    { key: "embla", matches: isEmblaGraphImport, hasConflict: hasEmblaGraphConflict },
    { key: "zustand", matches: isZustandImport, hasConflict: hasZustandConflict },
    { key: "jotai", matches: isJotaiImport, hasConflict: hasJotaiConflict },
    { key: "stately", matches: isStatelyGraphImport, hasConflict: hasStatelyGraphConflict },
    { key: "lenis", matches: isLenisImport, hasConflict: hasLenisConflict },
    { key: "tsparticles", matches: isTsParticlesImport, hasConflict: hasTsParticlesConflict },
  ].map((graph) => ({
    ...graph,
    conflict: Boolean(params.forceProxyGraphs?.has(graph.key)) || graph.hasConflict(initialFiles.entries()),
    usedLocal: false,
  }));
  const animateRouterPackage = defaultSourceId !== "animate-ui" ? undefined
    : params.originalComponentId === "animate-ui/components-page-transition-react-router" ? "react-router"
    : params.originalComponentId === "animate-ui/components-page-transition-tanstack-router" ? "@tanstack/react-router"
    : undefined;
  const originals = new Map<string, string[]>();
  const visitedCatalogSpecs = new Map<string, string | null>();
  const pushedCssKeys = new Set<string>();
  const cssModuleJs = new Map<string, string>();
  const loadedVirtualSource = new Map<string, string>();

  function indexFile(key: string, file: StudioVirtualFile) {
    for (const upstreamPath of new Set([file.originalPath, file.sourcePath])) {
      if (!upstreamPath) continue;
      const originalKey = `${file.sourceId}:${normalizeRegistryPath(upstreamPath)}`;
      const matches = originals.get(originalKey) ?? [];
      matches.push(key);
      originals.set(originalKey, matches);
    }
  }

  for (const [key, file] of files) indexFile(key, file);

  function findInVirtualMap(specifier: string, importer: string, sourceId: string): string | null {
    const file = files.get(importer);
    const importerDir = path.posix.dirname(importer);
    const candidates = registryImportCandidates(specifier, file?.originalPath);
    if (file?.sourcePath && file.sourcePath !== file.originalPath) {
      candidates.push(...registryImportCandidates(specifier, file.sourcePath));
    }
    for (const candidate of candidates) {
      const matches = originals.get(`${sourceId}:${candidate}`);
      if (matches?.length) {
        return matches.find((key) => path.posix.dirname(key) === importerDir) ?? matches[0]!;
      }
    }
    // Generated entries and custom code can also import explicit virtual paths.
    for (const candidate of registryImportCandidates(specifier, importer)) {
      if (files.has(`/${candidate}`)) return `/${candidate}`;
    }
    return null;
  }

  function findInCatalog(specifier: string, importer: string, sourceId: string, originalOnly: boolean) {
    const file = files.get(importer);
    const importerPath = file?.originalPath;
    const sourcePath = file?.sourcePath;
    const cacheKey = JSON.stringify([sourceId, importerPath, sourcePath, specifier, originalOnly]);
    if (!visitedCatalogSpecs.has(cacheKey)) {
      const match = catalog.findLocalComponentFile(sourceId, specifier, { importerPath, sourcePath, originalOnly });
      if (match) {
        for (const file of [match, ...match.siblingFiles]) {
          if (!files.has(file.virtualPath)) {
            files.set(file.virtualPath, file);
            indexFile(file.virtualPath, file);
            for (const graph of coupledGraphs) {
              if (!graph.conflict && graph.hasConflict([[file.virtualPath, file]])) {
                graph.conflict = true;
                if (graph.usedLocal) params.lateConflictGraphs?.add(graph.key);
              }
            }
          }
        }
      }
      visitedCatalogSpecs.set(cacheKey, match?.virtualPath ?? null);
    }
    return visitedCatalogSpecs.get(cacheKey) ?? null;
  }

  const vueTypeScope = defaultSourceId === "goopui-vue" ? createVuePreviewTypeScope((relative) => {
    const specifier = `@/${relative}`;
    const match = findInVirtualMap(specifier, "", defaultSourceId) ??
      findInCatalog(specifier, "", defaultSourceId, true);
    return match ? files.get(match)?.content : undefined;
  }) : undefined;

  return {
    name: "uiux-studio-virtual-resolver",
    setup(build) {
      // 1. Entry & virtual files
      build.onResolve({ filter: /.*/ }, (args) => {
        const spec = args.path;

        // Pass through already-external URLs
        if (/^(https?:|data:|blob:)/.test(spec)) {
          return { path: spec, external: true };
        }

        // Virtual entry point
        if (files.has(spec)) {
          return { path: spec, namespace: "studio-virtual" };
        }

        const activeSourceId = files.get(args.importer)?.sourceId ?? defaultSourceId;
        if (preferLocalPreviewDependencies && defaultSourceId === "animate-ui" && activeSourceId === "animate-ui") {
          const motionImport = animateMotionImport(spec);
          if (motionImport) return { path: getLocalPreviewVendorUrl(motionImport)!, external: true };
        }

        // Tree-shake static named `lucide-react` imports into tiny per-icon modules
        // so card previews skip downloading the 620KB full icon vendor bundle.
        if (spec === "studio-lucide-runtime") {
          return { path: "runtime", namespace: "studio-lucide-runtime" };
        }
        if (spec === "lucide-react" && args.kind === "import-statement") {
          const importerSource = loadedVirtualSource.get(args.importer) ?? files.get(args.importer)?.content;
          if (importerSource) {
            const symbols = extractShakenLucideImports(importerSource, args.importer);
            if (symbols && buildShakenLucideModule(symbols)) {
              return { path: symbols.join(","), namespace: "studio-lucide-shaken" };
            }
          }
        }

        // Core local vendor singletons (resolved via browser importmap)
        if (CORE_LOCAL_IMPORTS.has(spec)) {
          return { path: spec, external: true };
        }

        // Kibo's default Spinner delegates to Shadcn. A same-name lookup within
        // Kibo resolves back to this very module and recurses during rendering.
        if (preferLocalPreviewDependencies && defaultSourceId === "kibo-ui" && activeSourceId === "kibo-ui" &&
            args.importer === "/vault/kibo-ui/spinner/index.tsx" && spec === "@repo/shadcn-ui/components/ui/spinner") {
          const resolved = findInCatalog("@/registry/new-york-v4/ui/spinner", args.importer, "shadcn", true);
          if (resolved !== "/vault/shadcn/spinner/spinner.tsx") {
            return { errors: [{ text: "Missing independent Shadcn spinner for kibo-ui/spinner" }] };
          }
          return { path: resolved, namespace: "studio-virtual" };
        }
        // GitHubStars uses Base UI's render prop with its native Base UI Button.
        // The generic Radix fallback cannot compose that trigger into the link.
        if (preferLocalPreviewDependencies && defaultSourceId === "chanhdai" && activeSourceId === "chanhdai" &&
            args.importer === "/vault/chanhdai/github-stars/github-stars.tsx" && spec === "@/components/ui/tooltip") {
          const resolved = findInCatalog("@/registry/base-maia/ui/tooltip", args.importer, "shadcn-base-maia", true);
          if (!resolved) return { errors: [{ text: "Missing Base UI tooltip for chanhdai/github-stars" }] };
          return { path: resolved, namespace: "studio-virtual" };
        }
        if (preferLocalPreviewDependencies && defaultSourceId === "watermelon" && activeSourceId === "watermelon") {
          const primitive = watermelonPreviewPrimitive(args.importer, spec);
          if (primitive) {
            const resolved = findInCatalog(primitive.specifier, args.importer, primitive.sourceId, true);
            if (!resolved || !resolved.startsWith(`/vault/${primitive.sourceId}/`)) {
              return { errors: [{ text: `Missing reviewed Watermelon preview dependency: ${spec}` }] };
            }
            return { path: resolved, namespace: "studio-virtual" };
          }
        }
        if (preferLocalPreviewDependencies && defaultSourceId === "blocks-so" && activeSourceId === "blocks-so") {
          const primitive = blocksPreviewPrimitive(args.importer, spec);
          if (primitive) {
            const resolved = findInCatalog(primitive, args.importer, "shadcn-base-maia", true);
            if (!resolved) return { errors: [{ text: `Missing reviewed Blocks.so preview dependency: ${spec}` }] };
            return { path: resolved, namespace: "studio-virtual" };
          }
        }
        const shadcnStyle = /^shadcn-(?:base|radix|aria)-([a-z]+)$/.exec(activeSourceId)?.[1];
        if (shadcnStyle && /^app\/(?:\(app\)\/)?(?:\(create\)|create)\/lib\/search-params$/.test(normalizeRegistryPath(spec))) {
          return { path: shadcnStyle, namespace: "studio-shadcn-preview-params" };
        }
        if (spec === "@goopui/core" && (activeSourceId === "goopui-vue" || activeSourceId === "goopui-react")) {
          const pinned = resolvePinnedNpmImport(spec, files.get(args.importer)?.dependencies);
          if (pinned === spec || pinned === "@goopui/core@0.1.0-alpha.2") {
            const engine = findInCatalog(spec, args.importer, activeSourceId, true);
            if (engine) return { path: engine, namespace: "studio-virtual" };
          }
        }

        // CSS & CSS Modules use the same registry resolution as code.
        if (/\.css(?:\?.*)?$/i.test(spec)) {
          const cleanCss = spec.split("?")[0]!;
          const cssPath = findInVirtualMap(cleanCss, args.importer, activeSourceId) ??
            findInCatalog(cleanCss, args.importer, activeSourceId, true);
          const cssHit = cssPath ? files.get(cssPath) : undefined;
          const cssKey = cssPath ?? `${args.importer}:${cleanCss}`;

          if (/\.module\.css$/i.test(cleanCss)) {
            const modKey = cssKey;
            if (!cssModuleJs.has(modKey)) {
              if (cssHit) {
                const { scopedCss, classMap } = compileCssModule(
                  cssHit.content,
                  modKey,
                );
                if (!pushedCssKeys.has(modKey)) {
                  pushedCssKeys.add(modKey);
                  collectedCss.push(scopedCss);
                }
                cssModuleJs.set(
                  modKey,
                  `const __styles = ${JSON.stringify(classMap)};\n` +
                    `export default new Proxy(__styles, {\n` +
                    `  get(target, prop) {\n` +
                    `    if (typeof prop === "string" && prop in target) return target[prop];\n` +
                    `    return typeof prop === "string" ? prop : undefined;\n` +
                    `  }\n` +
                    `});`,
                );
              } else {
                cssModuleJs.set(
                  modKey,
                  `export default new Proxy({}, { get: (_t, p) => (typeof p === "string" ? p : undefined) });`,
                );
              }
            }
            return { path: modKey, namespace: "studio-css-module" };
          }

          if (cssHit && !pushedCssKeys.has(cssKey)) {
            pushedCssKeys.add(cssKey);
            if (!collectedCss.includes(cssHit.content)) collectedCss.push(cssHit.content);
          }
          return { path: cssKey, namespace: "studio-css-noop" };
        }

        // Static assets (images/svg/fonts/json) -> inline placeholder or data URI
        if (/\.(png|jpe?g|webp|gif|avif|ico|mp4|webm|woff2?)$/i.test(spec)) {
          return { path: spec, namespace: "studio-asset-stub" };
        }

        const directShim = resolveBuiltinShim(spec);
        if (isRegistryImport(spec) || (spec === "@shadcn/helpers/ai-sdk" && /^shadcn-(base|radix|aria)-/.test(activeSourceId))) {
          const virtualMatch = findInVirtualMap(spec, args.importer, activeSourceId) ??
            findInCatalog(spec, args.importer, activeSourceId, Boolean(directShim));
          if (virtualMatch) return { path: virtualMatch, namespace: "studio-virtual" };
          if (directShim) return { path: directShim, namespace: "studio-shim" };

          warnings.push(`Unresolved local import "${spec}" -> fallback stub`);
          return { path: spec, namespace: "studio-missing-stub" };
        }
        if (directShim) return { path: directShim, namespace: "studio-shim" };

        // Bare npm packages -> esm.sh with shared React/Motion/Lucide externals
        if (spec.startsWith("node:")) {
          warnings.push(`Node builtin "${spec}" stubbed in browser preview`);
          return { path: spec, namespace: "studio-missing-stub" };
        }

        // Map `framer-motion/*` or `motion/*` subpaths cleanly
        if (spec === "motion/react-m" || spec === "motion/mini") {
          return { path: "motion/react", external: true };
        }

        // Route third-party npm packages through our localhost disk-cached ESM proxy
        // (jsDelivr primary + automatic singleton React rewriting + esm.sh fallback)
        const dependencies = files.get(args.importer)?.dependencies;
        let npmImport = resolvePinnedNpmImport(spec, dependencies);
        if (preferLocalPreviewDependencies && npmImport === spec &&
            spec === "react-resizable-panels" && legacyPanelImporters.has(args.importer) &&
            args.importer.startsWith(`/vault/${activeSourceId}/`) &&
            !dependencies?.some(dep => dep.startsWith("react-resizable-panels@"))) {
          npmImport = "react-resizable-panels@3.0.6";
        }
        // The installed Hugeicons root provides all eight audited index exports.
        if (preferLocalPreviewDependencies && npmImport === spec &&
            activeSourceId === "watermelon" && defaultSourceId === "watermelon" &&
            spec === "@hugeicons/core-free-icons/index" &&
            watermelonIconIndexImporters.has(args.importer)) {
          npmImport = "@hugeicons/core-free-icons";
        }
        if (preferLocalPreviewDependencies && npmImport === spec &&
            spec === "@tanstack/react-table" && legacyTableImporters.has(args.importer) &&
            args.importer.startsWith(`/vault/${activeSourceId}/`)) {
          npmImport = "@tanstack/react-table@8.21.3";
        }
        if (preferLocalPreviewDependencies && npmImport === spec &&
            spec === "cobe" && legacyCobeImporters.has(args.importer) &&
            args.importer.startsWith(`/vault/${activeSourceId}/`)) {
          npmImport = "cobe@0.6.5";
        }
        if (preferLocalPreviewDependencies && npmImport === spec && spec === "recharts" &&
            activeSourceId === "blocks-so" && blocksChartImporters.has(args.importer)) {
          npmImport = resolvePinnedNpmImport(spec, catalog.getComponentRecord("shadcn/chart")?.dependencies);
        }
        if ((activeSourceId === "shadcn" || activeSourceId.startsWith("shadcn-")) && spec === "recharts" && npmImport === spec) {
          // The dashboard's charts and ResponsiveContainer share Recharts context.
          npmImport = resolvePinnedNpmImport(spec, catalog.getComponentRecord(`${activeSourceId}/chart`)?.dependencies);
        }
        // DayPicker v10 moves the Jalali calendar to a separate package. Only
        // adapt the reviewed registry import, never a generic calendar request.
        if (preferLocalPreviewDependencies && defaultSourceId === "shadcn" && activeSourceId === "shadcn" &&
            args.importer === "/vault/shadcn/calendar-hijri/calendar-hijri.tsx" &&
            spec === "react-day-picker/persian" && npmImport === spec) {
          npmImport = "@daypicker/persian";
        }
        // Freeze the reviewed Shadcn calendar's floating registry declaration
        // to the installed release version, without accepting arbitrary latest tags.
        const reviewedCalendar = preferLocalPreviewDependencies &&
          /^shadcn(?:-default|-new-york|-(?:aria|base|radix)-(?:luma|lyra|maia|mira|nova|rhea|sera|vega))?$/.test(activeSourceId) &&
          args.importer === `/vault/${activeSourceId}/calendar/calendar.tsx` &&
          (spec === "react-day-picker" || spec === "react-day-picker/locale") &&
          dependencies?.includes("react-day-picker@latest");
        const localDependencies = reviewedCalendar
          ? dependencies?.map(dep => dep === "react-day-picker@latest" ? "react-day-picker@10.0.2" : dep)
          : dependencies;
        const narrowRouter = /^(?:react-router|@tanstack\/react-router)(?:@[^/]+)?$/.test(npmImport);
        const reviewedRouter = spec === animateRouterPackage && activeSourceId === "animate-ui";
        const candidateLocalUrl = preferLocalPreviewDependencies
          ? getLocalPreviewVendorUrl(npmImport, localDependencies) : undefined;
        // Static import/export declarations are checked via TS AST (to ignore erased
        // `export type` / `declare` blocks that esbuild still resolves); dynamic imports
        // are always runtime and esbuild has already constant-folded their specifier.
        if (preferLocalPreviewDependencies && args.kind === "dynamic-import" && !candidateLocalUrl) {
          for (const graph of coupledGraphs) {
            if (graph.matches(npmImport)) {
              graph.conflict = true;
              if (graph.usedLocal) params.lateConflictGraphs?.add(graph.key);
            }
          }
        }
        const localPreviewUrl = preferLocalPreviewDependencies && (!narrowRouter || reviewedRouter) &&
          (!isGsapImport(npmImport) || !gsapRuntimeConflict) &&
          (!isHeadlessTreeImport(npmImport) || !headlessTreeConflict) &&
          coupledGraphs.every((graph) => !graph.matches(npmImport) || !graph.conflict)
          ? candidateLocalUrl : undefined;
        if (localPreviewUrl) {
          for (const graph of coupledGraphs) {
            if (graph.matches(npmImport)) graph.usedLocal = true;
          }
        }
        const url = getSharedBrowserVendorUrl(npmImport) ?? localPreviewUrl ?? `${NPM_PROXY_PREFIX}${npmImport}/+esm`;
        return { path: url, external: true };
      });

      build.onLoad({ filter: /.*/, namespace: "studio-lucide-runtime" }, () => ({
        contents: LUCIDE_SHAKEN_RUNTIME_SOURCE,
        loader: "js",
      }));

      build.onLoad({ filter: /.*/, namespace: "studio-lucide-shaken" }, (args) => {
        const symbols = args.path.split(",").filter(Boolean);
        const contents = buildShakenLucideModule(symbols);
        return {
          contents: contents ?? 'export * from "lucide-react";',
          loader: "js",
        };
      });

      build.onLoad({ filter: /.*/, namespace: "studio-virtual" }, (args) => {
        const entry = files.get(args.path);
        if (!entry) {
          return { contents: "export default null;", loader: "js" };
        }
        if (/\.vue$/i.test(args.path)) {
          const filename = entry.sourcePath || entry.originalPath || args.path;
          const source = preferLocalPreviewDependencies && defaultSourceId === "goopui-vue" && entry.sourceId === "goopui-vue"
            ? adaptGoopVueSidebar(args.path, entry.content)
            : entry.content;
          const compiled = compileVueSingleFile(source, vueTypeScope?.filename(filename) ?? filename, vueTypeScope?.fs);
          if (compiled.css) collectedCss.push(compiled.css);
          const vueContents = `${compiled.entry}\nexport default __StudioVue;`;
          loadedVirtualSource.set(args.path, vueContents);
          return { contents: vueContents, loader: "ts" };
        }
        let contents = entry.content;
        if (preferLocalPreviewDependencies) {
          if (defaultSourceId === "assistant-ui" && entry.sourceId === "assistant-ui") {
            contents = adaptAssistantQuickStart(args.path, contents);
          }
          if (defaultSourceId === "promptkit" && entry.sourceId === "promptkit") {
            contents = adaptPromptKitTransport(args.path, contents);
          }
          if (defaultSourceId === "blocks-so" && entry.sourceId === "blocks-so") {
            contents = adaptBlocksPreviewModule(args.path, contents);
          }
          if (defaultSourceId === "watermelon" && entry.sourceId === "watermelon") {
            contents = adaptWatermelonAssets(args.path, contents);
          }
          if (defaultSourceId === "originui" && entry.sourceId === "originui") {
            contents = adaptOriginTableData(args.path, contents);
            contents = adaptOriginCropperAssets(args.path, contents);
          }
          const sharedSidebar =
            (defaultSourceId === "blocks-so" && entry.sourceId === "shadcn-base-maia" &&
              args.path === "/vault/shadcn-base-maia/sidebar/sidebar.tsx") ||
            ((defaultSourceId === "blocks-so" || defaultSourceId === "assistant-ui") &&
              entry.sourceId === "shadcn" && args.path === "/vault/shadcn/sidebar/sidebar.tsx");
          if (entry.sourceId === defaultSourceId || sharedSidebar) {
            contents = adaptRadixPreviewModule(entry.sourceId, args.path, contents);
          }
        }
        loadedVirtualSource.set(args.path, contents);
        return { contents, loader: guessLoader(args.path) };
      });

      // The original hook requires the shadcn website's Next router. Its demo cards only read the settings.
      build.onLoad({ filter: /.*/, namespace: "studio-shadcn-preview-params" }, ({ path: style }) => ({
        contents: `const settings = ${JSON.stringify({ style, font: "geist", fontHeading: "inherit", iconLibrary: "lucide" })};
          export function useDesignSystemSearchParams() { return [settings]; }`,
        loader: "js",
      }));

      build.onLoad({ filter: /.*/, namespace: "studio-shim" }, (args) => ({
        contents: BUILTIN_SHIMS[args.path] ?? "export default {};",
        loader: "jsx",
      }));

      build.onLoad({ filter: /.*/, namespace: "studio-css-module" }, (args) => ({
        contents:
          cssModuleJs.get(args.path) ??
          "export default new Proxy({}, { get: (_t, p) => (typeof p === 'string' ? p : undefined) });",
        loader: "js",
      }));

      build.onLoad({ filter: /.*/, namespace: "studio-css-noop" }, () => ({
        contents: "export default {};",
        loader: "js",
      }));

      build.onLoad({ filter: /.*/, namespace: "studio-asset-stub" }, (args) => {
        const label = encodeURIComponent(path.posix.basename(args.path).slice(0, 20));
        const svgData = `data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='640' height='400'><rect width='640' height='400' fill='%231e293b'/><text x='50%' y='50%' dominant-baseline='middle' text-anchor='middle' fill='%2394a3b8' font-family='sans-serif' font-size='22'>${label}</text></svg>`;
        return {
          contents: `export default ${JSON.stringify(svgData)};`,
          loader: "js",
        };
      });

      build.onLoad({ filter: /.*/, namespace: "studio-missing-stub" }, (args) => {
        const stubName = JSON.stringify(args.path);
        return {
          contents: `
            import React from "react";
            const Fallback = React.forwardRef(function StubComp({ children, className = "", ...rest }, ref) {
              return React.createElement("div", { ref, className, "data-uiux-stub": ${stubName}, ...rest }, children ?? null);
            });
            export default Fallback;
            export const cn = (...a) => a.filter(Boolean).join(" ");
            export const Button = Fallback;
            export const Card = Fallback;
            export const Badge = Fallback;
            export const Input = (p) => React.createElement("input", p);
            export const Textarea = (p) => React.createElement("textarea", p);
          `,
          loader: "jsx",
        };
      });
    },
  };
}

/**
 * Generates the interactive React preview harness entry code that mounts ANY
 * exported component cleanly, provides smart default props when no official demo
 * exists, supports compound primitives (Card/Tabs/Accordion/Dialog/Button), and
 * wraps everything inside an ErrorBoundary with parent-frame telemetry.
 */
function buildReactHarnessEntry(params: {
  entryVirtualPath: string;
  isOfficialDemo: boolean;
  title: string;
  slug: string;
  propHints: string[];
  typedProps?: TypedPropDef[];
  controls?: ComponentPreviewControls | null;
  useAuthoredProps?: boolean;
  fixture?: ReactPreviewFixture;
}): string {
  const {
    entryVirtualPath,
    isOfficialDemo,
    title,
    slug,
    propHints,
    typedProps = [],
    controls,
    useAuthoredProps = false,
  } = params;
  const fixture = !isOfficialDemo || params.fixture?.runInDemo ? params.fixture : undefined;
  // Connectors render nothing until all three refs point to measured DOM elements.
  const needsConnectorAnchors = !isOfficialDemo && ["containerRef", "fromRef", "toRef"].every((name) =>
    typedProps.some((prop) => prop.name === name && !prop.optional &&
      /^(?:React\.)?RefObject\s*<\s*HTML(?:Div)?Element(?:\s*\|\s*null)?\s*>$/.test(prop.rawType ?? "")),
  );
  return `
import React from "react";
import { createRoot } from "react-dom/client";
import * as TargetMod from ${JSON.stringify(entryVirtualPath)};
${fixture?.setup ?? ""}
${fixture?.render ? `function PreviewFixture({ Component, props }) { return (${fixture.render}); }` : ""}

const FIXTURE_EXPORT = ${JSON.stringify(fixture?.exportName ?? null)};
const FIXTURE_PROPS = ${JSON.stringify(fixture ? fixture.props ?? {} : null)};
const IS_DEMO = ${JSON.stringify(isOfficialDemo)};
const COMP_TITLE = ${JSON.stringify(title)};
const COMP_SLUG = ${JSON.stringify(slug)};
const PROP_HINTS = new Set(${JSON.stringify(propHints)});
const TYPED_PROPS = ${JSON.stringify(typedProps)};
const TYPED_PROP_MAP = new Map(TYPED_PROPS.map((d) => [d.name, d]));
const EDITABLE_FIELDS = ${JSON.stringify(controls?.fields.map(({ name, type, min, max, options, defaultValue }) => ({
  name, type, min, max, options, defaultValue,
})) ?? [])};
const USE_AUTHORED_PROPS = ${JSON.stringify(useAuthoredProps)};

function sampleIcon(pathD) {
  return React.createElement(
    "svg",
    {
      width: 16,
      height: 16,
      viewBox: "0 0 24 24",
      fill: "none",
      stroke: "currentColor",
      strokeWidth: 1.85,
      strokeLinecap: "round",
      strokeLinejoin: "round",
      "aria-hidden": true,
    },
    React.createElement("path", { d: pathD })
  );
}

function isReactComponent(val) {
  if (!val) return false;
  if (typeof val === "function") return true;
  if (typeof val === "object" && val.$$typeof) return true;
  return false;
}

function normKey(s) {
  return String(s || "").toLowerCase().replace(/[^a-z0-9]/g, "");
}

function pickPrimaryComponent(mod) {
  if (FIXTURE_EXPORT && isReactComponent(mod[FIXTURE_EXPORT])) {
    return { name: FIXTURE_EXPORT, Comp: mod[FIXTURE_EXPORT] };
  }
  if (isReactComponent(mod.default)) return { name: "default", Comp: mod.default };
  const slugKey = normKey(COMP_SLUG.replace(/-(?:ts|js)-(?:tw|css)$/i, ""));
  const entries = Object.entries(mod).filter(([k, v]) => k !== "default" && /^[A-Z]/.test(k) && isReactComponent(v));
  const exact = entries.find(([name]) => normKey(name) === slugKey);
  const related = entries.find(([name]) => normKey(name).includes(slugKey) || slugKey.includes(normKey(name)));
  const selected = exact ?? related ?? entries[0];
  return selected ? { name: selected[0], Comp: selected[1] } : null;
}

function hasProp(name) {
  return PROP_HINTS.has(name) || TYPED_PROP_MAP.has(name);
}

function buildSmartProps(compName) {
  if (IS_DEMO) return {};
  const p = {};
  const lower = (compName + " " + COMP_SLUG).toLowerCase();

  const iconSpark = sampleIcon("M12 3l1.9 5.8L20 11l-6.1 2.2L12 19l-1.9-5.8L4 11l6.1-2.2z");
  const iconLayers = sampleIcon("M12 2L2 7l10 5 10-5-10-5zM2 17l10 5 10-5M2 12l10 5 10-5");
  const iconCheck = sampleIcon("M20 6L9 17l-5-5");

  if (hasProp("text")) p.text = COMP_TITLE || "千变万化 UIUX Studio";
  if (hasProp("words")) p.words = ["千变万化", "灵动交互", "极速定制", "高定美学"];
  if (hasProp("title")) p.title = COMP_TITLE || "UIUX Studio Component";
  if (hasProp("heading")) p.heading = COMP_TITLE || "Crafted Interface";
  if (hasProp("subtitle")) p.subtitle = "实时预览 · 多风格宇宙一键换肤";
  if (hasProp("description")) p.description = "从 30+ 开源高质感组件库中即时拼装、换肤与再创造。";
  if (hasProp("label")) p.label = COMP_TITLE || "Action";
  if (hasProp("name")) {
    const nameDef = TYPED_PROP_MAP.get("name");
    p.name = nameDef?.kind === "union" && nameDef.firstLiteral ? nameDef.firstLiteral : "Elena Vance";
  }
  if (hasProp("placeholder")) p.placeholder = "输入关键词或指令...";
  if (hasProp("period")) p.period = "Last 90 days";
  if (hasProp("startLabel")) p.startLabel = "2025";
  if (hasProp("endLabel")) p.endLabel = "2026";
  if (hasProp("shortcut")) p.shortcut = "Mod+K";
  if (hasProp("href")) p.href = "#";
  if (hasProp("limit")) p.limit = 100;
  if (hasProp("current")) p.current = 1;
  if (hasProp("amount")) p.amount = 49;
  if (hasProp("target")) p.target = new Date(Date.now() + 86400000 * 3 + 3600000 * 5).toISOString();
  if (hasProp("progress")) p.progress = 76;
  if (hasProp("percentage")) p.percentage = 84;
  if (hasProp("count")) p.count = 1280;

  if (hasProp("options")) {
    p.options = [
      { id: "obsidian", label: "曜石深邃", value: "obsidian", description: "极简微光暗黑" },
      { id: "liquid-glass", label: "液态极光", value: "liquid-glass", description: "冰透毛玻璃质感" },
      { id: "porcelain", label: "瑞士瓷白", value: "porcelain", description: "明亮极净纸感" },
    ];
  }

  const computeSmartValue = (valDef) => {
    if (valDef?.kind === "date") return new Date();
    if (valDef?.kind === "string-array") {
      return Array.isArray(p.options) && p.options[0]?.value ? [p.options[0].value] : ["obsidian"];
    }
    if (valDef?.kind === "number-array") return [25, 75];
    if (valDef?.kind === "number" || (!valDef && /progress|slider|gauge|percent|number|ticker|counter|metric/.test(lower))) {
      return 78;
    }
    if (Array.isArray(p.options) && p.options[0]?.value) return p.options[0].value;
    return "UIUX-Agent Studio";
  };

  if (hasProp("value") && !TYPED_PROP_MAP.has("defaultValue") && !PROP_HINTS.has("defaultValue")) {
    p.value = computeSmartValue(TYPED_PROP_MAP.get("value"));
  } else if (TYPED_PROP_MAP.get("value") && !TYPED_PROP_MAP.get("value").optional) {
    p.value = computeSmartValue(TYPED_PROP_MAP.get("value"));
  }

  if (hasProp("items")) {
    p.items = [
      {
        id: "1",
        key: "1",
        title: "极光微光 Bento",
        question: "如何实现千变万化风格切换？",
        name: "极光微光 Bento",
        label: "Deploy",
        doneLabel: "Deployed",
        description: "指针追踪聚光灯与精致网格",
        content: "通过统一设计令牌层与虚拟编译器，实时切换美学宇宙、圆角与动效张力。",
        answer: "通过统一设计令牌层与虚拟编译器，实时切换美学宇宙、圆角与动效张力。",
        summary: "实时无刷新切换 8 大美学宇宙",
        badge: "Motion",
        value: "99.9%",
        href: "#",
        icon: iconSpark,
        onSelect: () => {},
      },
      {
        id: "2",
        key: "2",
        title: "AI 智能体编排器",
        question: "是否支持跨库自由拼装？",
        name: "AI 智能体编排器",
        label: "Share",
        doneLabel: "Copied",
        description: "工具调用流与人工审批卡片",
        content: "支持将 shadcn、Magic UI、Arc UI、React Bits 等 30 个开源库自由组合。",
        answer: "支持将 shadcn、Magic UI、Arc UI、React Bits 等 30 个开源库自由组合。",
        summary: "支持 30 个开源高质量组件库",
        badge: "Agent",
        value: "42ms",
        href: "#",
        icon: iconLayers,
        onSelect: () => {},
      },
      {
        id: "3",
        key: "3",
        title: "多宇宙设计令牌",
        question: "能否导出独立可运行代码？",
        name: "多宇宙设计令牌",
        label: "Verify",
        doneLabel: "Verified",
        description: "8 大美学宇宙实时无刷新切换",
        content: "一键复制纯净 React TSX 源码，或导出离线单文件 HTML 交互原型。",
        answer: "一键复制纯净 React TSX 源码，或导出离线单文件 HTML 交互原型。",
        summary: "支持 TSX 与单文件 HTML 导出",
        badge: "Morph",
        value: "8 Themes",
        href: "#",
        icon: iconCheck,
        onSelect: () => {},
      },
    ];
  }

  if (hasProp("states")) {
    p.states = [
      { id: "save", label: "Save Changes", icon: iconSpark, tone: "neutral", pendingLabel: "Saving", holdFor: 800 },
      { id: "saved", label: "Saved", icon: iconCheck, tone: "success", holdFor: 1200 },
      { id: "sync", label: "Sync Tokens", icon: iconLayers, tone: "accent", pendingLabel: "Syncing" },
    ];
  }

  if (hasProp("members")) {
    p.members = [
      { id: "1", name: "Elena Vance", role: "Design Lead", status: "online" },
      { id: "2", name: "Marcus Chen", role: "Motion Craft", status: "online" },
      { id: "3", name: "Sora Takahashi", role: "Frontend Architect", status: "offline" },
      { id: "4", name: "Liam Brooks", role: "AI Systems", status: "online" },
    ];
  }

  if (hasProp("participants")) {
    p.participants = [
      { id: "u1", name: "Elena Vance" },
      { id: "u2", name: "Marcus Chen" },
    ];
  }
  if (hasProp("currentUserId")) {
    p.currentUserId = "u1";
  }

  if (hasProp("messages")) {
    const nowMs = Date.now();
    p.messages = [
      { id: "m1", authorId: "u2", createdAt: new Date(nowMs - 3600000).toISOString(), text: "UIUX-Agent 样式库已接入 5,976 个高质感组件，支持 8 大风格宇宙实时换肤。", label: "NEW", href: "#" },
      { id: "m2", authorId: "u1", createdAt: new Date(nowMs - 1200000).toISOString(), text: "支持跨库自由拼装，一键导出 React TSX 与离线单文件 HTML。", label: "MORPH", href: "#" },
    ];
  }

  if (hasProp("days")) {
    const days = [];
    const now = Date.now();
    for (let i = 83; i >= 0; i--) {
      const d = new Date(now - i * 86400000);
      days.push({
        date: d.toISOString().slice(0, 10),
        count: (i * 7 + (i % 5) * 3) % 11,
      });
    }
    p.days = days;
  }

  if (hasProp("steps")) {
    p.steps = [
      { id: "s1", title: "挑选灵感组件", label: "挑选组件", description: "从 30 个开源高质感组件库筛选" },
      { id: "s2", title: "切换美学宇宙", label: "美学换肤", description: "8 种视觉风格令牌实时注入" },
      { id: "s3", title: "导出纯净源码", label: "源码导出", description: "一键复制 TSX 或单文件 HTML" },
    ];
  }

  if (hasProp("events")) {
    const nowMs = Date.now();
    p.events = [
      { id: "e1", at: nowMs - 3600000 * 5, actor: "Elena Vance", title: "Design Tokens Synced", label: "Tokens", description: "Updated 8 aesthetic universes across 30 registries.", timestamp: nowMs - 3600000 * 5, date: "2h ago", status: "done", tone: "success" },
      { id: "e2", at: nowMs - 3600000 * 2, actor: "Marcus Chen", title: "Morph Engine Compiled", label: "Build", description: "Bundled React 19 + Tailwind v4 live preview.", timestamp: nowMs - 3600000 * 2, date: "35m ago", status: "active", tone: "neutral" },
      { id: "e3", at: nowMs - 600000, actor: "Sora Takahashi", title: "Ready for Export", label: "Ship", description: "Standalone HTML & TSX bundle verified.", timestamp: nowMs - 600000, date: "Just now", status: "upcoming", tone: "success" },
    ];
    if (hasProp("now")) p.now = nowMs;
  }

  if (hasProp("filters")) {
    p.filters = [
      { id: "f1", label: "Theme", value: "Obsidian" },
      { id: "f2", label: "Library", value: "Arc UI" },
      { id: "f3", label: "Motion", value: "Spring" },
    ];
  }

  if (hasProp("nodes")) {
    p.nodes = [
      {
        id: "src",
        label: "src",
        name: "src",
        children: [
          { id: "comp", label: "components", name: "components", children: [{ id: "btn", label: "Button.tsx", name: "Button.tsx" }, { id: "card", label: "BentoCard.tsx", name: "BentoCard.tsx" }] },
          { id: "tokens", label: "themes.css", name: "themes.css" },
        ],
      },
      { id: "pkg", label: "package.json", name: "package.json" },
    ];
  }

  if (hasProp("segments")) {
    p.segments = [
      { id: "ui", label: "Components", value: 42, color: "var(--tone-sky, #38bdf8)" },
      { id: "motion", label: "Motion FX", value: 28, color: "var(--tone-violet, #a78bfa)" },
      { id: "tokens", label: "Tokens", value: 16, color: "var(--tone-teal, #2dd4bf)" },
    ];
  }

  if (hasProp("groups")) {
    p.groups = [
      {
        id: "g1",
        label: "Workspace",
        title: "Workspace",
        items: [
          { id: "k1", label: "Open Command Palette", shortcut: "Mod+K" },
          { id: "k2", label: "Switch Aesthetic Theme", shortcut: "Mod+Shift+T" },
        ],
      },
      {
        id: "g2",
        label: "Preview",
        title: "Preview",
        items: [
          { id: "k3", label: "Run Live Sandbox", shortcut: "Mod+Enter" },
        ],
      },
    ];
  }

  if (hasProp("rows")) {
    p.rows = [
      {
        id: "r1",
        name: "Magic UI",
        category: "Motion FX",
        count: 152,
        status: "Synced",
        latency: "14ms",
        data: { name: "Magic UI", category: "Motion FX", count: 152, status: "Synced" },
        children: [
          { id: "r1-1", name: "Animated Grid", category: "Backdrop", count: 1, data: { name: "Animated Grid", category: "Backdrop", count: 1, status: "Synced" } },
          { id: "r1-2", name: "Border Beam", category: "Effect", count: 1, data: { name: "Border Beam", category: "Effect", count: 1, status: "Synced" } },
        ],
      },
      { id: "r2", name: "Arc UI", category: "Micro UI", count: 144, status: "Synced", latency: "11ms", data: { name: "Arc UI", category: "Micro UI", count: 144, status: "Synced" } },
      { id: "r3", name: "shadcn/ui", category: "Primitives", count: 446, status: "Synced", latency: "9ms", data: { name: "shadcn/ui", category: "Primitives", count: 446, status: "Synced" } },
      { id: "r4", name: "React Bits", category: "Shaders", count: 135, status: "Synced", latency: "18ms", data: { name: "React Bits", category: "Shaders", count: 135, status: "Synced" } },
    ];
  }
  if (hasProp("columns")) {
    p.columns = [
      { id: "name", key: "name", label: "Library", header: "Library", accessor: (r) => r.name, cell: (d) => d?.name ?? "" },
      { id: "category", key: "category", label: "Category", header: "Category", accessor: (r) => r.category, cell: (d) => d?.category ?? "" },
      { id: "count", key: "count", label: "Components", header: "Components", align: "end", numeric: true, accessor: (r) => r.count, cell: (d) => String(d?.count ?? 0) },
    ];
  }
  if (hasProp("rowKey")) p.rowKey = "id";

  if (hasProp("series")) {
    p.series = [
      { id: "s1", key: "desktop", name: "Desktop", label: "Desktop", color: "var(--tone-sky, #38bdf8)", values: [22, 34, 48, 41, 62, 74, 68], data: [22, 34, 48, 41, 62, 74, 68] },
      { id: "s2", key: "mobile", name: "Mobile", label: "Mobile", color: "var(--tone-violet, #a78bfa)", values: [14, 24, 30, 38, 46, 52, 60], data: [14, 24, 30, 38, 46, 52, 60] },
      { id: "s3", key: "tablet", name: "Tablet", label: "Tablet", color: "var(--tone-teal, #2dd4bf)", values: [8, 12, 16, 15, 22, 26, 29], data: [8, 12, 16, 15, 22, 26, 29] },
    ];
  }

  if (hasProp("user")) {
    p.user = { name: "Elena Vance", email: "elena@uiux.studio", role: "Design Systems Lead" };
  }

  if (hasProp("getKey")) {
    p.getKey = (item, idx) => (item && (item.id ?? item.key ?? item.name)) ?? String(idx);
  }
  if (hasProp("renderCard") || hasProp("renderItem")) {
    const renderer = (item) =>
      React.createElement(
        "div",
        { className: "p-4 rounded-xl border bg-card text-card-foreground space-y-1 shadow-sm" },
        React.createElement("div", { className: "text-sm font-semibold" }, item?.title || item?.label || item?.name || COMP_TITLE),
        React.createElement("div", { className: "text-xs opacity-75" }, item?.description || item?.content || "UIUX Studio · 实时预览")
      );
    if (hasProp("renderCard")) p.renderCard = renderer;
    if (hasProp("renderItem")) p.renderItem = renderer;
  }

  if (hasProp("cards")) {
    p.cards = [
      { id: 1, title: "Obsidian Pro", name: "Obsidian Pro", designation: "Dark Craft", content: "极简微光暗黑美学", description: "精密对比度与微边框层次" },
      { id: 2, title: "Liquid Glass", name: "Liquid Glass", designation: "Aurora Blur", content: "弥散极光毛玻璃", description: "柔和光影折射与冰透浮层" },
      { id: 3, title: "Neo-Brutal", name: "Neo-Brutal", designation: "Pop Graphic", content: "高辨识粗黑描边", description: "先锋几何硬阴影风格" },
    ];
  }
  if (hasProp("tabs")) {
    p.tabs = [
      { id: "design", value: "design", title: "视觉宇宙", label: "视觉宇宙", content: "8 种高定美学主题实时切换" },
      { id: "motion", value: "motion", title: "微交互动效", label: "微交互动效", content: "物理弹簧与指针光效" },
      { id: "code", value: "code", title: "源码导出", label: "源码导出", content: "纯净 React + Tailwind v4 代码" },
    ];
  }
  if (hasProp("open")) {
    p.open = true;
    p.onOpenChange = () => {};
  }
  if (hasProp("isOpen")) {
    p.isOpen = true;
    p.onClose = () => {};
  }
  if (hasProp("actions") || hasProp("commands")) {
    const actionsDef = TYPED_PROP_MAP.get("actions");
    const sampleActions = [
      { id: "switch-theme", label: "切换美学宇宙 · Liquid Glass", group: "外观", shortcut: "⌘ T", keywords: ["theme", "glass"], icon: iconSpark, onSelect: () => {} },
      { id: "morph-ui", label: "加入千变万化工作台", group: "合成", shortcut: "⌘ M", keywords: ["morph", "remix"], icon: iconLayers, onSelect: () => {} },
      { id: "copy-tsx", label: "复制纯净 React TSX 源码", group: "导出", shortcut: "⌘ C", keywords: ["code", "copy"], icon: iconCheck, onSelect: () => {} },
    ];
    if (hasProp("actions") && actionsDef?.kind !== "node") p.actions = sampleActions;
    if (hasProp("commands")) p.commands = sampleActions;
    p.onExecuteAction = () => {};
  }
  if (hasProp("onAction")) {
    p.onAction = async () => {
      await new Promise((r) => setTimeout(r, 420));
    };
  }
  if (hasProp("tiers") || hasProp("plans")) {
    const sampleTiers = [
      {
        id: "starter",
        name: "Starter",
        title: "Starter",
        price: "$19",
        monthlyPrice: 19,
        yearlyPrice: 15,
        description: "适合独立开发者与快速原型",
        features: ["1,000+ 开放组件预览", "8 大风格宇宙令牌", "React + Tailwind v4 导出"],
      },
      {
        id: "pro",
        name: "Studio Pro",
        title: "Studio Pro",
        price: "$49",
        monthlyPrice: 49,
        yearlyPrice: 39,
        highlighted: true,
        popular: true,
        description: "完整千变万化跨库合成工作台",
        features: ["5,976 全量组件金库", "跨库实时融合引擎", "单文件 HTML 离线交付", "Claude Opus 5.5 深度改写"],
      },
      {
        id: "enterprise",
        name: "Enterprise",
        title: "Enterprise",
        price: "$149",
        monthlyPrice: 149,
        yearlyPrice: 119,
        description: "私有云金库与防泄露租户隔离",
        features: ["双平面零源码 API", "反爬虫限流与审计", "HMAC 签名预览票据"],
      },
    ];
    if (hasProp("tiers")) p.tiers = sampleTiers;
    if (hasProp("plans")) p.plans = sampleTiers;
  }
  if (hasProp("images")) {
    p.images = [
      "data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='640' height='420'><defs><linearGradient id='a' x1='0' y1='0' x2='1' y2='1'><stop offset='0%' stop-color='%234f46e5'/><stop offset='100%' stop-color='%230ea5e9'/></linearGradient></defs><rect width='640' height='420' fill='url(%23a)'/></svg>",
      "data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='640' height='420'><defs><linearGradient id='b' x1='0' y1='0' x2='1' y2='1'><stop offset='0%' stop-color='%23ec4899'/><stop offset='100%' stop-color='%238b5cf6'/></linearGradient></defs><rect width='640' height='420' fill='url(%23b)'/></svg>",
      "data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='640' height='420'><defs><linearGradient id='c' x1='0' y1='0' x2='1' y2='1'><stop offset='0%' stop-color='%2310b981'/><stop offset='100%' stop-color='%2306b6d4'/></linearGradient></defs><rect width='640' height='420' fill='url(%23c)'/></svg>",
    ];
  }
  if (hasProp("data")) {
    const dataDef = TYPED_PROP_MAP.get("data");
    if (dataDef?.kind === "number-array") {
      p.data = [18, 26, 22, 39, 34, 52, 48, 67, 61, 84, 79, 95];
    } else if (dataDef?.kind === "object" && /treemap/i.test(String(dataDef.rawType || lower))) {
      p.data = {
        id: "root",
        label: "UIUX Vault",
        name: "UIUX Vault",
        children: [
          { id: "motion", label: "Motion FX", name: "Motion FX", value: 42, color: 0.85 },
          { id: "primitives", label: "Primitives", name: "Primitives", value: 34, color: 0.62 },
          { id: "blocks", label: "Blocks", name: "Blocks", value: 24, color: 0.44 },
          { id: "charts", label: "Charts", name: "Charts", value: 18, color: 0.28 },
        ],
      };
    } else if (/brush/i.test(lower) || hasProp("overviewHeight") || hasProp("formatDate")) {
      const baseMs = Date.now();
      const vals = [34, 48, 42, 61, 57, 74, 68, 86, 79, 92, 88, 104];
      p.data = vals.map((v, idx) => ({
        date: new Date(baseMs - (vals.length - 1 - idx) * 86400000),
        value: v,
      }));
    } else {
      p.data = [
        { id: "1", key: "mon", name: "Mon", label: "Mon", date: "2026-11-01", start: 42, end: 68, value: 42, count: 42, total: 42, desktop: 186, mobile: 80, tablet: 45, values: { desktop: 186, mobile: 80, tablet: 45 }, color: "var(--tone-sky, #38bdf8)" },
        { id: "2", key: "tue", name: "Tue", label: "Tue", date: "2026-11-02", start: 58, end: 84, value: 68, count: 68, total: 68, desktop: 305, mobile: 200, tablet: 64, values: { desktop: 305, mobile: 200, tablet: 64 }, color: "var(--tone-violet, #a78bfa)" },
        { id: "3", key: "wed", name: "Wed", label: "Wed", date: "2026-11-03", start: 35, end: 72, value: 55, count: 55, total: 55, desktop: 237, mobile: 120, tablet: 52, values: { desktop: 237, mobile: 120, tablet: 52 }, color: "var(--tone-teal, #2dd4bf)" },
        { id: "4", key: "thu", name: "Thu", label: "Thu", date: "2026-11-04", start: 61, end: 94, value: 89, count: 89, total: 89, desktop: 373, mobile: 190, tablet: 81, values: { desktop: 373, mobile: 190, tablet: 81 }, color: "var(--tone-amber, #fbbf24)" },
        { id: "5", key: "fri", name: "Fri", label: "Fri", date: "2026-11-05", start: 70, end: 96, value: 94, count: 94, total: 94, desktop: 410, mobile: 240, tablet: 92, values: { desktop: 410, mobile: 240, tablet: 92 }, color: "var(--tone-green, #34d399)" },
      ];
    }
  }

  // Provide children for container/button/badge/text/trigger wrappers when not given
  const childDef = TYPED_PROP_MAP.get("children");
  const isVoidControl = /combobox|textbox|listbox|checkbox|searchbox|spinbox|input|datepicker|calendar/i.test(lower);
  const hasExplicitChildren = TYPED_PROP_MAP.has("children") || (TYPED_PROPS.length === 0 && PROP_HINTS.has("children"));
  if (
    !isVoidControl &&
    (hasExplicitChildren ||
      /button|badge|card|pill|alert|marquee|box|wrapper|frame|border|glow|spotlight|text|title|shiny|shimmer|magnetic|rainbow/.test(lower))
  ) {
    if (childDef && /ReactElement/i.test(String(childDef.rawType || ""))) {
      p.children = React.createElement(
        "button",
        {
          type: "button",
          className: "px-3.5 py-2 rounded-lg border text-sm font-medium bg-card text-card-foreground cursor-pointer",
        },
        COMP_TITLE || "Hover / Trigger"
      );
    } else if (/button|badge|pill|link|copy|toggle|morph|shimmer/.test(lower)) {
      p.children = COMP_TITLE || "立即体验";
    } else if (/card|box|border|glow|spotlight|marquee/.test(lower)) {
      p.children = React.createElement(
        "div",
        { className: "p-6 text-center space-y-2" },
        React.createElement("div", { className: "text-base font-semibold tracking-tight" }, COMP_TITLE),
        React.createElement("p", { className: "text-xs opacity-75" }, "UIUX Studio · 实时交互预览")
      );
    } else {
      p.children = COMP_TITLE || "UIUX Studio";
    }
  }

  // Automatic safety net: satisfy EVERY remaining required prop declared in *Props
  for (const def of TYPED_PROPS) {
    if (def.optional || def.name in p) continue;
    switch (def.kind) {
      case "string":
        p[def.name] = /email/i.test(def.name)
          ? "elena@uiux.studio"
          : /color|tint|accent|stroke|fill/i.test(def.name)
            ? "#0070F3"
            : /url|href|src/i.test(def.name)
              ? "#"
              : /date|target/i.test(def.name)
                ? "2027-01-01T00:00:00Z"
                : COMP_TITLE || "UIUX Studio";
        break;
      case "number":
        p[def.name] = /min|index|current/i.test(def.name) ? 0 : /max|limit/i.test(def.name) ? 100 : 42;
        break;
      case "boolean":
        p[def.name] = /open|active|checked|visible/i.test(def.name);
        break;
      case "date":
        p[def.name] = new Date();
        break;
      case "function":
        p[def.name] = () => {};
        break;
      case "union":
        p[def.name] = def.firstLiteral ?? "default";
        break;
      case "string-array":
        p[def.name] = ["UIUX Studio", "Design Tokens", "Motion Craft"];
        break;
      case "number-array":
        p[def.name] = [18, 28, 24, 42, 38, 56, 64, 78];
        break;
      case "node":
        p[def.name] = React.createElement("span", null, COMP_TITLE || "Preview");
        break;
      case "array":
        p[def.name] = [
          { id: "1", key: "1", name: "Item One", title: "Item One", label: "Item One", value: 42, count: 42, text: "Sample entry one", content: "Sample entry one", description: "UIUX Studio preview item", icon: iconSpark },
          { id: "2", key: "2", name: "Item Two", title: "Item Two", label: "Item Two", value: 68, count: 68, text: "Sample entry two", content: "Sample entry two", description: "UIUX Studio preview item", icon: iconLayers },
          { id: "3", key: "3", name: "Item Three", title: "Item Three", label: "Item Three", value: 91, count: 91, text: "Sample entry three", content: "Sample entry three", description: "UIUX Studio preview item", icon: iconCheck },
        ];
        break;
      default:
        p[def.name] = {
          id: "1",
          name: "Elena Vance",
          title: COMP_TITLE || "UIUX Studio",
          label: "Preview",
          value: 78,
          email: "elena@uiux.studio",
          children: [],
        };
        break;
    }
  }

  return p;
}

function renderCompoundIfRecognized(mod) {
  if (IS_DEMO) return null;
  if (mod.Card && mod.CardHeader && mod.CardTitle && mod.CardContent) {
    const { Card, CardHeader, CardTitle, CardDescription, CardContent, CardFooter } = mod;
    return React.createElement(
      Card,
      { className: "w-full max-w-sm shadow-lg" },
      React.createElement(
        CardHeader,
        null,
        React.createElement(CardTitle, null, COMP_TITLE),
        CardDescription ? React.createElement(CardDescription, null, "可实时换肤与扩展的高定组件卡片") : null
      ),
      React.createElement(
        CardContent,
        null,
        React.createElement("p", { className: "text-sm opacity-80 leading-relaxed" }, "支持 8 大美学宇宙、动态圆角与 Tailwind v4 设计令牌，一键组合进千变万化工作台。")
      ),
      CardFooter ? React.createElement(CardFooter, { className: "text-xs opacity-65" }, "UIUX-Agent Style Vault") : null
    );
  }
  if (mod.Tabs && mod.TabsList && mod.TabsTrigger && mod.TabsContent) {
    const { Tabs, TabsList, TabsTrigger, TabsContent } = mod;
    return React.createElement(
      Tabs,
      { defaultValue: "t1", className: "w-full max-w-md" },
      React.createElement(
        TabsList,
        null,
        React.createElement(TabsTrigger, { value: "t1" }, "视觉预览"),
        React.createElement(TabsTrigger, { value: "t2" }, "动效曲线"),
        React.createElement(TabsTrigger, { value: "t3" }, "设计令牌")
      ),
      React.createElement(TabsContent, { value: "t1", className: "p-4 rounded-lg border mt-2 text-sm" }, "即时切换 8 种美学宇宙，查看真实组件交互反馈。"),
      React.createElement(TabsContent, { value: "t2", className: "p-4 rounded-lg border mt-2 text-sm" }, "基于 Motion 弹簧物理引擎，告别生硬线性动画。"),
      React.createElement(TabsContent, { value: "t3", className: "p-4 rounded-lg border mt-2 text-sm" }, "标准 CSS 变量注入，无缝适配任意品牌色与圆角。")
    );
  }
  if (mod.Accordion && mod.AccordionItem && mod.AccordionTrigger && (mod.AccordionContent || mod.AccordionPanel)) {
    const { Accordion, AccordionItem, AccordionTrigger } = mod;
    const Content = mod.AccordionContent || mod.AccordionPanel;
    const isBaseUi = Boolean(mod.AccordionPanel || mod.AccordionPrimitive || mod.accordionVariants);
    const rootProps = isBaseUi
      ? { defaultValue: ["item-1"], className: "w-full max-w-md" }
      : { type: "single", collapsible: true, defaultValue: "item-1", className: "w-full max-w-md" };
    return React.createElement(
      Accordion,
      rootProps,
      React.createElement(
        AccordionItem,
        { value: "item-1" },
        React.createElement(AccordionTrigger, null, "如何实现千变万化风格切换？"),
        React.createElement(Content, null, "通过统一设计令牌层与虚拟编译器，实时切换美学宇宙、圆角与动效张力。")
      ),
      React.createElement(
        AccordionItem,
        { value: "item-2" },
        React.createElement(AccordionTrigger, null, "是否支持跨库自由拼装？"),
        React.createElement(Content, null, "支持将 shadcn、Magic UI、React Bits、affectUI 等 30 个开源库组件组合到同一页面。")
      )
    );
  }
  if (mod.Popover && mod.PopoverTrigger && mod.PopoverContent) {
    const { Popover, PopoverTrigger, PopoverContent } = mod;
    return React.createElement(
      Popover,
      { defaultOpen: true },
      React.createElement(
        PopoverTrigger,
        {
          className: "px-3.5 py-2 rounded-lg border text-sm font-medium bg-card text-card-foreground shadow-sm cursor-pointer",
        },
        COMP_TITLE || "Open Popover"
      ),
      React.createElement(
        PopoverContent,
        { className: "w-64 p-4 space-y-1.5 text-sm" },
        React.createElement("div", { className: "font-semibold" }, COMP_TITLE || "Popover"),
        React.createElement("p", { className: "text-xs opacity-75 leading-relaxed" }, "支持 8 大美学宇宙实时换肤、键盘导航与物理动效。")
      )
    );
  }
  if (mod.ToastStackProvider && mod.ToastStack) {
    const { ToastStackProvider, ToastStack, useToastStack } = mod;
    function ToastStackDemo() {
      const api = typeof useToastStack === "function" ? useToastStack() : null;
      React.useEffect(() => {
        if (api && typeof api.toast === "function") {
          api.toast({
            type: "success",
            title: "Design Tokens Synced",
            description: "8 大美学宇宙令牌已实时生效。",
          });
        }
      }, []);
      return React.createElement(
        "div",
        { className: "relative w-full max-w-md min-h-[240px] flex flex-col items-center justify-center gap-3 p-6 rounded-xl border bg-card/40" },
        React.createElement(
          "div",
          { className: "flex items-center gap-2" },
          React.createElement(
            "button",
            {
              type: "button",
              className: "px-3.5 py-2 rounded-lg border text-xs font-medium bg-primary text-primary-foreground cursor-pointer",
              onClick: () => api?.toast?.({ type: "success", title: "Saved Changes", description: "Component tokens updated." }),
            },
            "Trigger Success Toast"
          ),
          React.createElement(
            "button",
            {
              type: "button",
              className: "px-3.5 py-2 rounded-lg border text-xs font-medium bg-card text-card-foreground cursor-pointer",
              onClick: () => api?.toast?.({ type: "info", title: "Morph Ready", description: "Cross-library synthesis active." }),
            },
            "Trigger Info Toast"
          )
        ),
        React.createElement(ToastStack, { contained: true, position: "bottom-center" })
      );
    }
    return React.createElement(
      ToastStackProvider,
      null,
      React.createElement(ToastStackDemo)
    );
  }
  if (mod.Alert && mod.AlertTitle) {
    const { Alert, AlertTitle, AlertDescription } = mod;
    return React.createElement(
      Alert,
      { className: "max-w-md" },
      React.createElement(AlertTitle, null, COMP_TITLE),
      AlertDescription ? React.createElement(AlertDescription, null, "组件已从本地样式库实时编译并挂载完成。") : null
    );
  }
  if (mod.Button && !mod.default && Object.keys(mod).length <= 4) {
    const { Button } = mod;
    return React.createElement(
      "div",
      { className: "flex flex-wrap items-center justify-center gap-3" },
      React.createElement(Button, null, "Primary Action"),
      React.createElement(Button, { variant: "secondary" }, "Secondary"),
      React.createElement(Button, { variant: "outline" }, "Outline"),
      React.createElement(Button, { variant: "ghost" }, "Ghost")
    );
  }
  if (mod.Badge && !mod.default && Object.keys(mod).length <= 4) {
    const { Badge } = mod;
    return React.createElement(
      "div",
      { className: "flex flex-wrap items-center justify-center gap-2.5" },
      React.createElement(Badge, null, "UIUX Studio"),
      React.createElement(Badge, { variant: "secondary" }, "5,978 Components"),
      React.createElement(Badge, { variant: "outline" }, "Morph Ready")
    );
  }
  return null;
}

class PreviewErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { error: null, overrides: props.overrides };
  }
  static getDerivedStateFromError(error) {
    return { error };
  }
  static getDerivedStateFromProps(props, state) {
    return props.overrides === state.overrides ? null : { error: null, overrides: props.overrides };
  }
  componentDidCatch(error) {
    window.parent?.postMessage({ type: "uiux-preview-status", status: "error", message: String(error?.message || error) }, "*");
  }
  render() {
    if (this.state.error) {
      return React.createElement(
        "div",
        { className: "max-w-lg w-full rounded-xl border border-amber-500/35 bg-amber-500/10 p-5 text-left space-y-2" },
        React.createElement("div", { role: "alert", className: "text-sm font-semibold text-amber-300" }, "预览运行时错误"),
        React.createElement("pre", { className: "text-xs opacity-80 whitespace-pre-wrap break-all font-mono" }, String(this.state.error?.message || this.state.error))
      );
    }
    return this.props.children;
  }
}

${needsConnectorAnchors ? `
function ConnectorPreview({ Component, props }) {
  const containerRef = React.useRef(null);
  const fromRef = React.useRef(null);
  const toRef = React.useRef(null);
  const nodeStyle = {
    position: "relative", zIndex: 1, display: "grid", placeItems: "center", flexShrink: 0,
    width: 44, height: 44, borderRadius: "50%", border: "1px solid var(--border)",
    background: "var(--card)", color: "var(--card-foreground)",
  };
  return React.createElement("div", {
    ref: containerRef, "data-preview-fixture": "dom-connector",
    style: {
      position: "relative", isolation: "isolate", display: "flex", alignItems: "center",
      justifyContent: "space-between", width: "min(100%, 520px)", height: "min(180px, 70dvh)",
      paddingInline: "8%",
    },
  },
    React.createElement(Component, { ...props, containerRef, fromRef, toRef }),
    React.createElement("div", { ref: fromRef, style: nodeStyle, role: "img", "aria-label": "光束起点" },
      sampleIcon("M3 7h18v10H3zM6 11h4m-2-2v4m6-2h4")),
    React.createElement("div", { ref: toRef, style: nodeStyle, role: "img", "aria-label": "光束终点" },
      sampleIcon("M3 7h18v10H3zM7 12l3 3 6-6")),
  );
}
` : ""}
function StudioStage({ overrides }) {
  const picked = pickPrimaryComponent(TargetMod);
  const hasFixture = FIXTURE_PROPS !== null && (!FIXTURE_EXPORT || picked?.name === FIXTURE_EXPORT);
  if (!hasFixture && EDITABLE_FIELDS.length === 0) {
    const compound = renderCompoundIfRecognized(TargetMod);
    if (compound) return compound;
  }
  ${fixture?.render ? 'if (!picked && hasFixture) return React.createElement(PreviewFixture, { Component: null, props: FIXTURE_PROPS });' : ""}
  if (!picked) {
    const exportedKeys = Object.keys(TargetMod);
    return React.createElement(
      "div",
      { className: "max-w-md rounded-xl border border-white/15 bg-white/5 p-5 text-center space-y-2" },
      React.createElement("div", { className: "text-sm font-semibold" }, COMP_TITLE),
      React.createElement("div", { className: "text-xs opacity-70" }, "该模块为工具库 / Hook 导出（" + (exportedKeys.join(", ") || "no exports") + "），请切换至「源码」标签查看与复制。")
    );
  }

  const props = hasFixture ? FIXTURE_PROPS : USE_AUTHORED_PROPS ? {} : buildSmartProps(picked.name);
  const previewProps = { ...props, ...declaredDefaults, ...overrides };
  ${fixture?.render ? 'if (hasFixture) return React.createElement(PreviewFixture, { Component: picked.Comp, props: previewProps });' : ""}
  ${needsConnectorAnchors
    ? 'return React.createElement(ConnectorPreview, { Component: picked.Comp, props: previewProps });'
    : 'return React.createElement(picked.Comp, previewProps);'}
}

function validatePreviewProps(values) {
  const valid = Object.create(null);
  if (!values || typeof values !== "object" || Array.isArray(values)) return valid;
  for (const field of EDITABLE_FIELDS) {
    if (!Object.hasOwn(values, field.name)) continue;
    const value = values[field.name];
    if (field.type === "boolean" && typeof value === "boolean" ||
        field.type === "number" && Number.isFinite(value) && value >= (field.min ?? -1000000) && value <= (field.max ?? 1000000) ||
        field.type === "string" && typeof value === "string" && value.length <= 240 ||
        field.type === "select" && field.options?.includes(value) ||
        field.type === "colors" && Array.isArray(value) && value.length === 3 &&
          value.every((color) => typeof color === "string" && /^#[0-9a-f]{6}$/i.test(color))) {
      valid[field.name] = value;
    }
  }
  return valid;
}

const urlParams = new URLSearchParams(location.search);
const declaredDefaults = urlParams.get("mode") === "raw"
  ? Object.fromEntries(EDITABLE_FIELDS.filter((field) => field.defaultValue !== undefined).map((field) => [field.name, field.defaultValue]))
  : {};
let initialOverrides = {};
const serialized = urlParams.get("props");
if (EDITABLE_FIELDS.length && serialized && serialized.length <= 4096) {
  try { initialOverrides = validatePreviewProps(JSON.parse(serialized)); } catch {}
}

function MountedStage({ overrides }) {
  React.useEffect(() => {
    window.parent?.postMessage({ type: "uiux-preview-status", status: "ok" }, "*");
  }, [overrides]);
  return React.createElement(StudioStage, { overrides });
}

const rootEl = document.getElementById("root");
if (rootEl) {
  const root = createRoot(rootEl);
  const renderStage = (overrides) => root.render(React.createElement(
    PreviewErrorBoundary, { overrides }, React.createElement(MountedStage, { overrides })
  ));
  renderStage(initialOverrides);
  if (EDITABLE_FIELDS.length && window.parent !== window && location.origin !== "null") {
    window.addEventListener("message", (event) => {
      if (event.source !== window.parent || event.origin !== location.origin ||
          event.data?.type !== "uiux-set-preview-props") return;
      renderStage(validatePreviewProps(event.data.values));
    });
    window.parent.postMessage({ type: "uiux-preview-props-ready" }, location.origin);
  }
}
`;
}

/**
 * Shared live theme hot-swap listener injected into every preview iframe.
 */
function buildThemeBridgeScript(allowThemeOverrides: boolean): string {
  return `
<script>
  (function() {
    function showFallbackError(title, detail) {
      var root = document.getElementById("root") || document.getElementById("vue-root");
      if (!root || root.childElementCount > 0) return;
      root.innerHTML =
        '<div style="max-width:520px;width:100%;margin:auto;padding:18px 20px;border-radius:14px;border:1px solid rgba(245,158,11,0.38);background:rgba(245,158,11,0.1);color:var(--foreground,#e2e8f0);font-family:ui-monospace,SFMono-Regular,monospace;font-size:12px;line-height:1.55;text-align:left;">' +
        '<div style="font-weight:700;margin-bottom:6px;color:#fbbf24;">' + String(title).replace(/</g, "&lt;") + '</div>' +
        '<div style="opacity:0.85;word-break:break-word;">' + String(detail || "").slice(0, 420).replace(/</g, "&lt;") + '</div>' +
        '</div>';
    }
    window.__uiuxModuleLoadFailed = function() {
      // srcdoc imports resolve relative to the Studio document, not location.origin.
      var previewOrigin = location.origin;
      if (previewOrigin === "null") {
        var base = new URL(document.baseURI);
        if (base.protocol === "http:" || base.protocol === "https:") previewOrigin = base.origin;
      }
      var failedDependency = "";
      for (var entry of performance.getEntriesByType("resource")) {
        if (!(entry.responseStatus >= 400 && entry.responseStatus <= 599)) continue;
        var url = new URL(entry.name);
        if (url.origin === previewOrigin && url.pathname.startsWith("/vendor/")) {
          failedDependency = url.pathname + " (HTTP " + entry.responseStatus + ")";
        }
      }
      var detail = failedDependency
        ? failedDependency + " 未能加载。可以重试当前预览。"
        : "浏览器未报告具体失败的模块。可以重试当前预览，或查看控制台的首条错误。";
      showFallbackError(failedDependency ? "预览依赖请求失败" : "预览模块加载失败", detail);
      try {
        window.parent.postMessage({ type: "uiux-preview-status", status: "error", message: "Module load failed", detail: detail }, "*");
      } catch (_) {}
    };
    ${allowThemeOverrides ? `window.addEventListener("message", function(ev) {
      if (ev.source !== window.parent || ev.origin !== location.origin) return;
      var data = ev.data;
      if (!data || data.type !== "uiux-set-theme") return;
      var styleEl = document.getElementById("uiux-theme-vars");
      if (styleEl && typeof data.css === "string") {
        styleEl.textContent = data.css;
      }
      if (data.themeId) {
        document.documentElement.setAttribute("data-uiux-theme", data.themeId);
      }
      if (data.mode) {
        document.documentElement.classList.toggle("dark", data.mode === "dark");
      }
      window.dispatchEvent(new CustomEvent("uiux-theme-changed", { detail: data }));
    });` : ""}
    if (window.parent !== window && location.origin !== "null" && location.pathname.startsWith("/preview/")) {
      document.addEventListener("keydown", function(e) {
        if (e.isComposing || e.defaultPrevented) return;
        var key = e.key === "Escape" ? "Escape" :
          ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k" ? "search" : "");
        if (!key) return;
        e.preventDefault();
        window.parent.postMessage({ type: "uiux-preview-shortcut", key: key }, location.origin);
      });
    }
    window.addEventListener("error", function(e) {
      var msg = String(e.message || "Runtime error");
      // Browsers can defer ResizeObserver delivery to the next frame after layout changes.
      if (!e.error && (msg === "ResizeObserver loop completed with undelivered notifications." ||
          msg === "ResizeObserver loop limit exceeded")) return;
      showFallbackError("预览运行时错误", msg);
      try {
        window.parent.postMessage({ type: "uiux-preview-status", status: "error", message: msg }, "*");
      } catch (_) {}
    });
    window.addEventListener("unhandledrejection", function(e) {
      var msg = String((e.reason && e.reason.message) || e.reason || "Unhandled rejection");
      showFallbackError("异步依赖加载提示", msg);
      try {
        window.parent.postMessage({ type: "uiux-preview-status", status: "error", message: msg }, "*");
      } catch (_) {}
    });
  })();
</script>
`;
}

function previewScrollbarCss(embedded: boolean): string {
  return embedded
    ? `:where(html, body, *) { scrollbar-width: none !important; }
       ::-webkit-scrollbar { display: none !important; }`
    : `:where(html, body, *) {
         scrollbar-width: thin;
         scrollbar-color: color-mix(in srgb, var(--foreground, #a1a1aa) 32%, transparent) transparent;
       }
       @media (forced-colors: active) { :where(html, body, *) { scrollbar-color: auto; } }`;
}

function applyAccentOverride(
  theme: AestheticUniverse,
  accentOverride?: string,
): AestheticUniverse {
  if (!accentOverride || !/^#[0-9a-fA-F]{3,8}$/.test(accentOverride.trim())) {
    return theme;
  }
  const c = accentOverride.trim();
  return {
    ...theme,
    cssVars: {
      ...theme.cssVars,
      "--primary": c,
      "--ring": c,
      "--accent-primary": c,
    },
  };
}

export class LivePreviewCompiler {
  private readonly catalog: StyleCatalogStore;
  private readonly compileCache = new Map<string, CachedReactCompilation>();
  private readonly inFlightCompiles = new Map<string, Promise<CachedReactCompilation>>();
  private readonly maxCacheSize = 180;
  private readonly maxConcurrentCompiles = 3;
  private activeCompiles = 0;
  private readonly compileWaiters: Array<() => void> = [];

  constructor(catalog: StyleCatalogStore) {
    this.catalog = catalog;
  }

  public clearCache(): void {
    this.compileCache.clear();
  }

  private async runBoundedCompile<T>(fn: () => Promise<T>): Promise<T> {
    if (this.activeCompiles >= this.maxConcurrentCompiles) {
      await new Promise<void>((resolve) => {
        this.compileWaiters.push(resolve);
      });
    }
    this.activeCompiles++;
    try {
      return await fn();
    } finally {
      this.activeCompiles--;
      const next = this.compileWaiters.shift();
      if (next) next();
    }
  }

  private setCache(key: string, val: CachedReactCompilation): void {
    if (this.compileCache.size >= this.maxCacheSize) {
      const oldest = this.compileCache.keys().next().value;
      if (oldest) this.compileCache.delete(oldest);
    }
    this.compileCache.set(key, val);
  }

  public async compileComponentPreview(
    detail: StyleComponentDetail,
    options: PreviewCompileOptions = {},
  ): Promise<CompiledPreviewResult> {
    if (detail.sourceOnly) throw new Error(`${detail.id} requires its upstream runtime`);
    // Legacy mode values remain accepted, but never substitute a paired demo.
    const appearance = resolveComponentAppearance(this.catalog, detail, detail, options.themeId);

    if (detail.framework === "html-css") {
      return this.renderHtmlCssPreview(detail, appearance, options);
    }
    if (detail.framework === "vue") {
      return this.renderVuePreview(detail, appearance, options);
    }

    const cacheKey = `${detail.id}::${detail.contentHash}`;

    let compiled = this.compileCache.get(cacheKey);
    if (!compiled) {
      let pending = this.inFlightCompiles.get(cacheKey);
      if (!pending) {
        pending = this.runBoundedCompile(() => this.compileReactTarget(detail))
          .then((result) => {
            this.setCache(cacheKey, result);
            return result;
          })
          .finally(() => {
            this.inFlightCompiles.delete(cacheKey);
          });
        this.inFlightCompiles.set(cacheKey, pending);
      }
      compiled = await pending;
    }

    const html = this.wrapModulePreviewHtml({
      title: detail.title,
      appearance,
      embed: Boolean(options.embed),
      useLocalTailwind: options.useLocalTailwind ?? true,
      entryJs: compiled.entryJs,
      extraCss: [compiled.extraCss, tuffuiPreviewCss(detail.id), originTablePreviewCss(detail.id)].filter(Boolean).join("\n"),
      compileError: compiled.compileError,
      category: detail.category,
      fillStage: getPreviewControlPreset(detail.id)?.fillStage,
      scrollStage: Boolean(options.embed) && (
        needsRadixScrollStage(detail.sourceId, detail.slug) || needsTuffuiScrollStage(detail.id) ||
        needsCollectionScrollStage(detail.id) || needsOriginTableScroll(detail.id)
      ),
    });

    return {
      html,
      framework: "react",
      usedDemo: compiled.usedDemo,
      usedComponentId: compiled.usedComponentId,
      warnings: compiled.warnings,
      compileError: compiled.compileError,
    };
  }

  /**
   * Compiles arbitrary edited React TSX/JSX or HTML code live in the Studio playground.
   */
  public async compileCustomCodePreview(params: {
    code: string;
    css?: string;
    framework?: "react" | "vue" | "html-css";
    sourceId?: string;
    previewSource?: StyleComponentDetail;
    fileName?: string;
    mode?: PreviewRenderMode;
    title?: string;
    themeId?: string;
    radiusPx?: number;
    accentOverride?: string;
    useLocalTailwind?: boolean;
  }): Promise<CompiledPreviewResult> {
    const original = params.previewSource;
    if (original?.sourceOnly) throw new Error(`${original.id} requires its upstream runtime`);
    const target = original;
    const legacyTheme = applyAccentOverride(getAestheticUniverse(params.themeId), params.accentOverride);
    const appearance: PreviewAppearance = original && target
      ? resolveComponentAppearance(this.catalog, original, target, params.themeId)
      : { theme: legacyTheme, rootClass: legacyTheme.mode === "dark" ? "dark" : "" };
    const title = params.title || original?.title || "Live Custom Preview";
    const sourceId = original?.sourceId ?? params.sourceId;

    if (params.framework === "html-css" || params.framework === "vue") {
      const fileName = params.framework === "vue" ? "Playground.vue" : "index.html";
      const sourceFile = target?.sourceFiles.find(({ fileName }) => params.framework === "vue" ? /\.vue$/i.test(fileName) : /\.html?$/i.test(fileName));
      const syntheticDetail: StyleComponentDetail = {
        id: "custom/live",
        code: original?.code ?? "MOT-CUSTOM-0001",
        sourceId: sourceId ?? "custom",
        sourceName: "Custom",
        sourceGroup: "custom",
        name: "custom",
        slug: "custom",
        title,
        description: "",
        registryType: "registry:component",
        kind: "component",
        category: "motion-micro",
        framework: params.framework,
        tags: [],
        dependencies: [],
        registryDependencies: [],
        files: [],
        demoId: null,
        homepage: "",
        license: "",
        fileCount: 1,
        totalBytes: params.code.length,
        contentHash: "custom",
        pulledAt: "",
        sourceFiles: [
          {
            fileName,
            originalPath: sourceFile?.originalPath || fileName,
            type: "registry:component",
            bytes: params.code.length,
            content: params.code,
          },
          ...(params.css
            ? [
                {
                  fileName: "style.css",
                  originalPath: "style.css",
                  type: "registry:style",
                  bytes: params.css.length,
                  content: params.css,
                },
              ]
            : []),
        ],
        demoComponent: null,
      };
      return params.framework === "vue"
        ? this.renderVuePreview(syntheticDetail, appearance, params)
        : this.renderHtmlCssPreview(syntheticDetail, appearance, params);
    }

    const virtualFiles = new Map<string, StudioVirtualFile>();
    const collectedCss: string[] = params.css ? [params.css] : [];
    const warnings: string[] = [];
    const entryFile = target ? selectReactEntryFile(target) : undefined;
    const editedFile = target?.sourceFiles.find((file) => file.fileName === params.fileName) ?? entryFile;
    let entryPath = "/custom/Playground.tsx";
    if (target && entryFile && editedFile) {
      addReactPreviewFiles(virtualFiles, collectedCss, target, { fileName: editedFile.fileName, code: params.code });
      entryPath = registryVirtualPath(target.sourceId, target.slug, entryFile.fileName);
    } else {
      virtualFiles.set(entryPath, { content: params.code, sourceId: sourceId ?? "shadcn" });
    }

    const rawFixture = target ? getReactPreviewFixture(target) : undefined;
    const fixture =
      rawFixture &&
      ((target?.sourceId === "plopui" && hasPlopUiConflict(virtualFiles.entries())) ||
        (target?.sourceId === "ai-elements" && hasXyflowConflict(virtualFiles.entries())))
        ? undefined
        : rawFixture;
    if (target) addReactPreviewFixtureFiles(virtualFiles, target, fixture);
    const entryCode = virtualFiles.get(entryPath)?.content ?? params.code;
    const slug = target?.slug ?? "playground";
    const harnessPath = "/__studio_entry__.tsx";
    virtualFiles.set(harnessPath, {
      content: buildReactHarnessEntry({
        entryVirtualPath: entryPath,
        isOfficialDemo: target?.kind === "example",
        title,
        slug,
        propHints: extractPropHints(entryCode),
        typedProps: extractTypedProps(entryCode, slug),
        fixture,
      }),
      sourceId: sourceId ?? "shadcn",
      dependencies: virtualFiles.get(entryPath)?.dependencies,
    });

    try {
      const buildBundle = async (forceProxyGraphs: ReadonlySet<string>) => {
        const lateConflictGraphs = new Set<string>();
        const res = await esbuild.build({
          entryPoints: [harnessPath],
          bundle: true,
          write: false,
          format: "esm",
          platform: "browser",
          target: ["es2022"],
          jsx: "automatic",
          logLevel: "silent",
          plugins: [
            createStudioVirtualPlugin({
              catalog: this.catalog,
              initialFiles: virtualFiles,
              defaultSourceId: sourceId ?? "shadcn",
              preferLocalPreviewDependencies: true,
              forceProxyGraphs,
              lateConflictGraphs,
              collectedCss,
              warnings,
            }),
          ],
        });
        return { res, lateConflictGraphs };
      };
      const baseCssCount = collectedCss.length;
      const baseWarnCount = warnings.length;
      let { res: result, lateConflictGraphs } = await buildBundle(new Set());
      if (lateConflictGraphs.size > 0) {
        collectedCss.length = baseCssCount;
        warnings.length = baseWarnCount;
        ({ res: result } = await buildBundle(lateConflictGraphs));
      }

      const entryJs = result.outputFiles?.[0]?.text ?? "";
      const html = this.wrapModulePreviewHtml({
        title,
        appearance,
        radiusPx: params.radiusPx,
        embed: false,
        useLocalTailwind: params.useLocalTailwind ?? true,
        entryJs,
        extraCss: [collectedCss.join("\n"), target ? tuffuiPreviewCss(target.id) : "", target ? originTablePreviewCss(target.id) : ""].filter(Boolean).join("\n"),
        compileError: null,
        category: "custom",
      });
      return {
        html,
        framework: "react",
        usedDemo: false,
        usedComponentId: "custom/live",
        warnings,
        compileError: null,
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      const html = this.wrapModulePreviewHtml({
        title,
        appearance,
        radiusPx: params.radiusPx,
        embed: false,
        useLocalTailwind: params.useLocalTailwind ?? true,
        entryJs: "",
        extraCss: collectedCss.join("\n"),
        compileError: msg,
        category: "custom",
      });
      return {
        html,
        framework: "react",
        usedDemo: false,
        usedComponentId: "custom/live",
        warnings,
        compileError: msg,
      };
    }
  }

  private async compileReactTarget(targetComp: StyleComponentDetail): Promise<CachedReactCompilation> {
    const virtualFiles = new Map<string, StudioVirtualFile>();
    const collectedCss: string[] = [];
    const warnings: string[] = [];

    addReactPreviewFiles(virtualFiles, collectedCss, targetComp);

    const fixture = getReactPreviewFixture(targetComp);
    addReactPreviewFixtureFiles(virtualFiles, targetComp, fixture);
    const entryFile = selectReactEntryFile(targetComp);

    if (!entryFile) {
      return {
        entryJs: "",
        extraCss: collectedCss.join("\n"),
        warnings: ["No JS/TS entry file found"],
        usedDemo: false,
        usedComponentId: targetComp.id,
        compileError: "该条目不含可执行 TSX/JS 组件入口文件（可能为纯样式/配置块）。",
        propHints: [],
        targetExportHint: targetComp.slug,
      };
    }

    const entryVirtualPath = registryVirtualPath(targetComp.sourceId, targetComp.slug, entryFile.fileName);
    const propHints = extractPropHints(entryFile.content);
    const typedProps = extractTypedProps(entryFile.content, targetComp.slug);
    const isOfficialDemo = targetComp.kind === "example";
    const harnessPath = "/__studio_entry__.tsx";

    virtualFiles.set(harnessPath, {
      content: buildReactHarnessEntry({
        entryVirtualPath,
        isOfficialDemo,
        title: targetComp.title,
        slug: targetComp.slug,
        propHints,
        typedProps,
        controls: isOfficialDemo ? null : getComponentPreviewControls(targetComp),
        useAuthoredProps: !isOfficialDemo && getPreviewControlPreset(targetComp.id)?.fillStage,
        fixture,
      }),
      sourceId: targetComp.sourceId,
    });

    try {
      const buildBundle = async (forceProxyGraphs: ReadonlySet<string>) => {
        const lateConflictGraphs = new Set<string>();
        const res = await esbuild.build({
          entryPoints: [harnessPath],
          bundle: true,
          write: false,
          format: "esm",
          platform: "browser",
          target: ["es2022"],
          jsx: "automatic",
          logLevel: "silent",
          plugins: [
            createStudioVirtualPlugin({
              catalog: this.catalog,
              initialFiles: virtualFiles,
              defaultSourceId: targetComp.sourceId,
              originalComponentId: targetComp.id,
              preferLocalPreviewDependencies: true,
              forceProxyGraphs,
              lateConflictGraphs,
              collectedCss,
              warnings,
            }),
          ],
        });
        return { res, lateConflictGraphs };
      };
      const baseCssCount = collectedCss.length;
      const baseWarnCount = warnings.length;
      let { res: result, lateConflictGraphs } = await buildBundle(new Set());
      if (lateConflictGraphs.size > 0) {
        collectedCss.length = baseCssCount;
        warnings.length = baseWarnCount;
        ({ res: result } = await buildBundle(lateConflictGraphs));
      }

      const entryJs = result.outputFiles?.[0]?.text ?? "";
      return {
        entryJs,
        extraCss: collectedCss.join("\n"),
        warnings,
        usedDemo: false,
        usedComponentId: targetComp.id,
        compileError: null,
        propHints,
        targetExportHint: targetComp.slug,
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      return {
        entryJs: "",
        extraCss: collectedCss.join("\n"),
        warnings,
        usedDemo: false,
        usedComponentId: targetComp.id,
        compileError: msg,
        propHints,
        targetExportHint: targetComp.slug,
      };
    }
  }

  private wrapModulePreviewHtml(params: {
    title: string;
    appearance: PreviewAppearance;
    radiusPx?: number;
    embed: boolean;
    useLocalTailwind: boolean;
    entryJs: string;
    extraCss: string;
    compileError: string | null;
    category: string;
    fillStage?: boolean;
    scrollStage?: boolean;
    rootId?: "root" | "vue-root";
  }): string {
    const {
      title,
      appearance,
      radiusPx,
      embed,
      useLocalTailwind,
      entryJs,
      extraCss,
      compileError,
      category,
      fillStage,
      scrollStage = false,
      rootId = "root",
    } = params;

    const themeCss = buildPreviewAppearanceCss(appearance, radiusPx);
    const { theme, rootClass } = appearance;
    const canOverrideTheme = appearance.nativeCss === undefined;
    const dataTheme = theme.id === "light" || theme.id === "dark" ? ` data-theme="${theme.id}"` : "";
    const tailwindScriptTag = useLocalTailwind
      ? `<script src="/vendor/tailwindcss-browser.js?v=${VENDOR_CACHE_TAG}"></script>`
      : `<script src="https://cdn.jsdelivr.net/npm/@tailwindcss/browser@4"></script>`;
    const safeJs = entryJs.replaceAll("</script", "<\\/script");
    const safeExtraCss = [appearance.foundationCss, extraCss].filter(Boolean).join("\n").replaceAll("</style", "<\\/style");
    const isFullStage =
      category === "backgrounds-fx" ||
      category === "blocks-layouts" ||
      category === "hero-landing" ||
      category === "feature-showcase";
    const isBackdropDemo = category === "backgrounds-fx";

    const stagePadding = scrollStage || fillStage || (isFullStage && (embed || !isBackdropDemo))
      ? "0" : embed ? "14px" : isBackdropDemo ? "20px" : "32px 24px";
    const stageClass = scrollStage
      ? "w-full min-w-0 min-h-full"
      : fillStage
      ? "relative w-full h-dvh overflow-hidden"
      : embed
        ? isFullStage ? "w-full h-full flex items-center justify-center overflow-hidden" : "w-full min-w-0 flex items-center-safe justify-center-safe"
        : isFullStage && !isBackdropDemo ? "w-full min-h-screen flex flex-col" : "w-full min-w-0 flex items-center-safe justify-center-safe";

    const bodyContent = compileError
      ? `<div data-preview-status="compile-error" class="preview-diagnostic">
          <strong>编译提示 (${escapeHtml(title)})</strong>
          ${embed ? '<p>此组件未能编译。可打开检视器查看详细信息。</p>' : ""}
          <pre>${escapeHtml(compileError.slice(0, embed ? 550 : 4000))}</pre>
        </div>`
      : `<div id="${rootId}" class="${stageClass}"${scrollStage ? ' data-preview-layout="scroll"' : ""}></div>
         ${buildThemeBridgeScript(canOverrideTheme)}
         <script type="module" onerror="window.__uiuxModuleLoadFailed && window.__uiuxModuleLoadFailed()">${safeJs}</script>`;

    return `<!doctype html>
<html lang="zh-CN" class="${rootClass}" data-uiux-theme="${escapeHtml(theme.id)}"${dataTheme}>
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${escapeHtml(title)} · UIUX Studio Preview</title>
  <script type="importmap">${JSON.stringify(entryJs.includes(`${NPM_PROXY_PREFIX}@assistant-ui/react-markdown/`)
    ? PREVIEW_IMPORT_MAP
    : { imports: PREVIEW_IMPORT_MAP.imports })}</script>
  ${tailwindScriptTag}
  <style type="text/tailwindcss" id="uiux-theme-vars">${themeCss}</style>
  <style>
    *, *::before, *::after { box-sizing: border-box; }
    html, body {
      margin: 0;
      padding: 0;
      width: 100%;
      ${embed ? "height: 100%; overflow: hidden;" : "min-height: 100vh; overflow-x: hidden;"}
      background: var(--background);
      color: var(--foreground);
      font-family: var(--font-sans, Inter, system-ui, sans-serif);
      -webkit-font-smoothing: antialiased;
    }
    body {
      display: flex;
      align-items: safe center;
      justify-content: safe center;
      padding: ${stagePadding};
    }
    .preview-diagnostic {
      width: min(100%, 560px);
      ${embed ? "max-height: 100%; overflow: auto;" : ""}
      padding: 14px;
      border-radius: 10px;
      border: 1px solid color-mix(in srgb, var(--foreground) 18%, transparent);
      background: var(--card, var(--background));
      color: var(--foreground);
      font: 12px/1.5 ui-monospace, monospace;
    }
    .preview-diagnostic p { margin: 4px 0; }
    .preview-diagnostic pre { margin: 8px 0 0; white-space: pre-wrap; overflow-wrap: anywhere; opacity: 0.8; }
    ${safeExtraCss}
    ${scrollStage ? `
    html { height: 100%; overflow-x: hidden; overflow-y: auto; }
    body { display: block; height: auto; min-height: 100%; overflow: visible; }
    #root[data-preview-layout="scroll"] { min-height: 100dvh; width: 100%; }
    ` : ""}
    ${previewScrollbarCss(embed && !scrollStage)}
  </style>
</head>
<body>
  ${bodyContent}
  ${compileError && canOverrideTheme ? buildThemeBridgeScript(true) : ""}
</body>
</html>`;
  }

  private renderHtmlCssPreview(
    detail: StyleComponentDetail,
    appearance: PreviewAppearance,
    options: PreviewCompileOptions,
  ): CompiledPreviewResult {
    const htmlFile = detail.sourceFiles.find((f) => /\.html?$/i.test(f.fileName));
    const cssFiles = detail.sourceFiles.filter((f) => /\.css$/i.test(f.fileName));
    const rawHtml = htmlFile?.content ?? "";
    const extraCss = cssFiles.map((f) => f.content).join("\n");
    const themeCss = buildPreviewAppearanceCss(appearance, options.radiusPx);
    const { theme, rootClass } = appearance;
    const attrs = getAuthoredHtmlAttributes(rawHtml, "html");
    if (!attrs.has("lang")) attrs.set("lang", "zh-CN");
    const classes = new Set((attrs.get("class") ?? "").split(/\s+/).filter(Boolean));
    if (theme.id === "light" || theme.id === "dark") {
      classes.delete("light");
      classes.delete("dark");
      attrs.set("data-theme", theme.id);
      if (attrs.has("data-color-scheme")) attrs.set("data-color-scheme", theme.id);
    }
    if (rootClass) classes.add(rootClass);
    attrs.set("class", [...classes].join(" "));
    attrs.set("data-uiux-theme", theme.id);
    const serializeAttrs = (values: Map<string, string>) => [...values]
      .map(([key, value]) => ` ${key}="${escapeHtml(value)}"`).join("");
    const tailwindScriptTag =
      options.useLocalTailwind ?? true
        ? `<script src="/vendor/tailwindcss-browser.js?v=${VENDOR_CACHE_TAG}"></script>`
        : `<script src="https://cdn.jsdelivr.net/npm/@tailwindcss/browser@4"></script>`;

    const bodyAttrs = getAuthoredHtmlAttributes(rawHtml, "body");
    const bodyInner = rawHtml.match(/<body(?=[\s>])(?:[^>"']|"[^"]*"|'[^']*')*>([\s\S]*?)<\/body>/i)?.[1] ?? rawHtml;
    const head = rawHtml.match(/<head\b[^>]*>([\s\S]*?)<\/head>/i)?.[1] ?? "";
    const extractedHeadStyles = (head.match(/<style[\s\S]*?<\/style>/gi) ?? []).join("\n");

    const html = `<!doctype html>
<html${serializeAttrs(attrs)}>
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${escapeHtml(detail.title)} · UIUX Studio Preview</title>
  ${tailwindScriptTag}
  <style type="text/tailwindcss" id="uiux-theme-vars">${themeCss}</style>
  <style>
    *, *::before, *::after { box-sizing: border-box; }
    html, body {
      margin: 0;
      padding: 0;
      ${options.embed ? "height: 100%; overflow: hidden;" : "min-height: 100vh; overflow-x: hidden;"}
      width: 100%;
      background: var(--background);
      color: var(--foreground);
      font-family: var(--font-sans, Inter, system-ui, sans-serif);
    }
    body {
      display: flex;
      align-items: safe center;
      justify-content: safe center;
      padding: ${options.embed ? "14px" : "32px"};
    }
    ${extraCss.replaceAll("</style", "<\\/style")}
  </style>
  ${extractedHeadStyles}
  <style>${previewScrollbarCss(Boolean(options.embed))}</style>
</head>
<body${serializeAttrs(bodyAttrs)}>
  ${bodyInner}
  ${buildThemeBridgeScript(appearance.nativeCss === undefined)}
  <script>window.parent?.postMessage({ type: "uiux-preview-status", status: "ok" }, "*");</script>
</body>
</html>`;

    return {
      html,
      framework: "html-css",
      usedDemo: false,
      usedComponentId: detail.id,
      warnings: [],
      compileError: null,
    };
  }

  private async renderVuePreview(
    detail: StyleComponentDetail,
    appearance: PreviewAppearance,
    options: PreviewCompileOptions,
  ): Promise<CompiledPreviewResult> {
    const embed = Boolean(options.embed);
    const warnings: string[] = [];
    const collectedCss = detail.sourceFiles.filter((file) => /\.css$/i.test(file.fileName)).map((file) => file.content);
    let entryJs = "";
    let compileError: string | null = null;
    try {
      const vueFile = detail.sourceFiles.find((file) => /\.vue$/i.test(file.fileName));
      if (!vueFile) throw new Error("未找到可编译的 Vue 单文件组件。");
      collectedCss.push(`
        #vue-root { display: block; width: 100%; min-width: 0; }
        .kanban-col { background: var(--card); border: 1px solid var(--border); min-width: 210px; flex: 1; }
        .kanban-col article { background: var(--secondary); border: 1px solid var(--border); font-size: 13px; }
        ${embed ? ".kanban-col { flex: 0 0 clamp(114px, 47%, 190px); min-width: 0; padding: 12px; }" : ""}
      `);
      const demoProps = detail.sourceId === "uiux-native" ? {
        title: detail.title,
        allowInlineCreate: true,
        columns: [
          { id: "todo", title: "设计灵感", cards: [
            { id: "c1", title: "极光微光 Bento 卡片", tag: "Motion" },
            { id: "c2", title: "8 大风格宇宙令牌", tag: "Tokens" },
          ] },
          { id: "doing", title: "实时合成", cards: [
            { id: "c3", title: "跨库组件千变万化引擎", tag: "Studio" },
            { id: "c4", title: "AI 智能体交互工作台", tag: "Agent" },
          ] },
          { id: "done", title: "已交付", cards: [
            { id: "c5", title: "独立单文件 HTML 导出", tag: "Export" },
          ] },
        ],
      } : {};
      const entryPath = registryVirtualPath(detail.sourceId, detail.slug, "__preview__.ts");
      const initialFiles = new Map<string, StudioVirtualFile>(detail.sourceFiles.map((file) => [
        registryVirtualPath(detail.sourceId, detail.slug, file.fileName),
        { sourceId: detail.sourceId, content: file.content, originalPath: file.originalPath || file.fileName, sourcePath: file.sourcePath, dependencies: detail.dependencies },
      ]));
      const assembly = detail.sourceId === "goopui-vue" && detail.id === `${detail.sourceId}/${detail.slug}`
        ? goopVueAssembly(detail.id)
        : undefined;
      let mountPath = registryVirtualPath(detail.sourceId, detail.slug, vueFile.fileName);
      if (assembly) {
        mountPath = registryVirtualPath(detail.sourceId, detail.slug, "__studio_slots__.vue");
        if (initialFiles.has(mountPath)) throw new Error("GoopUI preview entry collision");
        initialFiles.set(mountPath, {
          sourceId: detail.sourceId,
          content: assembly.source,
          originalPath: path.posix.join(path.posix.dirname(vueFile.originalPath || vueFile.fileName), "__studio_slots__.vue"),
          dependencies: detail.dependencies,
        });
        if (assembly.css) collectedCss.push(assembly.css);
      }
      const app = detail.id === "goopui-vue/button"
        ? '__studioCreateApp({ render: () => __studioH(__StudioVue, __studioProps, { default: () => "Goop Button" }) })'
        : "__studioCreateApp(__StudioVue, __studioProps)";
      initialFiles.set(entryPath, {
        sourceId: detail.sourceId,
        originalPath: vueFile.originalPath || vueFile.fileName,
        sourcePath: vueFile.sourcePath,
        dependencies: detail.dependencies,
        content: `import __StudioVue from ${JSON.stringify(mountPath)};
          import { createApp as __studioCreateApp, h as __studioH } from "vue";
          const __studioProps = Object.fromEntries(Object.entries(${JSON.stringify(demoProps)}).filter(([name]) => {
            const declared = __StudioVue.props;
            return Array.isArray(declared) ? declared.includes(name) : Object.hasOwn(declared ?? {}, name);
          }));
          ${app}.mount("#vue-root");
          window.parent?.postMessage({ type: "uiux-preview-status", status: "ok" }, "*");`,
      });
      const build = await esbuild.build({
        entryPoints: [entryPath],
        bundle: true,
        write: false,
        format: "esm",
        platform: "browser",
        target: "es2022",
        logLevel: "silent",
        plugins: [createStudioVirtualPlugin({
          catalog: this.catalog,
          initialFiles,
          defaultSourceId: detail.sourceId,
          preferLocalPreviewDependencies: true,
          collectedCss,
          warnings,
        })],
      });
      entryJs = build.outputFiles[0]?.text ?? "";
    } catch (error) {
      compileError = error instanceof Error ? error.message : String(error);
    }
    const html = this.wrapModulePreviewHtml({
      title: detail.title,
      appearance,
      radiusPx: options.radiusPx,
      embed,
      useLocalTailwind: options.useLocalTailwind ?? true,
      entryJs,
      extraCss: collectedCss.join("\n"),
      compileError,
      category: detail.category,
      rootId: "vue-root",
    });
    return { html, framework: "vue", usedDemo: false, usedComponentId: detail.id, warnings, compileError };
  }
}
