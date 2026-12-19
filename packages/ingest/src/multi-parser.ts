import path from "node:path";
import type { PropContract, SlotContract, StyleSystem } from "@uiux-agent/schema";
import {
  type AstExtractionResult,
  extractReactTsxAst,
} from "./ast-parser.js";

const CSS_VAR_REGEX = /var\((--[a-zA-Z0-9_-]+)\)/g;

function extractVueSfc(
  entryRelPath: string,
  content: string,
  knownFiles: Set<string>,
): AstExtractionResult {
  const stem = path.posix.basename(entryRelPath, ".vue");
  const propsContract: PropContract[] = [];
  const events: string[] = [];
  const slots: SlotContract[] = [];
  const internalDeps: string[] = [];
  const externalDeps: Record<string, string> = {};
  const tokenRefs = new Set<string>();

  // Extract defineProps<{ ... }>()
  const propsBlock = content.match(/defineProps<\{([\s\S]*?)\}>/);
  if (propsBlock?.[1]) {
    const lines = propsBlock[1].split("\n");
    for (const line of lines) {
      const m = line.trim().match(/^(\w+)(\??):\s*([^;]+);?/);
      if (m?.[1] && m[3]) {
        propsContract.push({
          name: m[1],
          type: m[3].trim(),
          required: m[2] !== "?",
        });
      }
    }
  }

  // Extract defineEmits
  const emitsBlock = content.match(/defineEmits<\{([\s\S]*?)\}>/);
  if (emitsBlock?.[1]) {
    for (const m of emitsBlock[1].matchAll(/['"]([\w:-]+)['"]/g)) {
      if (m[1]) events.push(m[1]);
    }
  }

  // Extract <slot name="...">
  for (const m of content.matchAll(/<slot(?:\s+name=["']([^"']+)["'])?/g)) {
    slots.push({ name: m[1] ?? "default" });
  }

  // Extract imports
  for (const m of content.matchAll(/import\s+[\s\S]*?\s+from\s+["']([^"']+)["']/g)) {
    const spec = m[1];
    if (!spec) continue;
    if (spec.startsWith(".")) {
      const joined = path.posix.normalize(
        path.posix.join(path.posix.dirname(entryRelPath), spec),
      );
      internalDeps.push(knownFiles.has(joined) ? joined : joined);
    } else {
      const pkg = spec.startsWith("@")
        ? spec.split("/").slice(0, 2).join("/")
        : (spec.split("/")[0] ?? spec);
      externalDeps[pkg] = "latest";
    }
  }

  for (const m of content.matchAll(CSS_VAR_REGEX)) {
    if (m[1]) tokenRefs.add(m[1]);
  }

  const styleSystem: StyleSystem = /lang=["']scss["']/.test(content)
    ? "scss"
    : /class=["'][^"']*(?:flex|grid|px-|py-|rounded-)/.test(content)
      ? "tailwind"
      : "vanilla-css";

  return {
    componentName: stem,
    framework: "vue-sfc",
    styleSystem,
    exports: ["default"],
    propsContract,
    events,
    slots,
    internalDeps,
    externalDeps,
    designTokenRefs: Array.from(tokenRefs).sort(),
    motionProfile: {
      library: /transition|@keyframes/.test(content) ? "css" : "none",
      intensity: /@keyframes/.test(content) ? "expressive" : "subtle",
      supportsReducedMotion: /prefers-reduced-motion/.test(content),
    },
    detectedInteractions: [],
    variants: [],
  };
}

function extractVanillaHtml(
  entryRelPath: string,
  content: string,
  companionCss: string,
): AstExtractionResult {
  const stem = path.posix.basename(entryRelPath, ".html");
  const combined = `${content}\n${companionCss}`;
  const tokenRefs = new Set<string>();
  for (const m of combined.matchAll(CSS_VAR_REGEX)) {
    if (m[1]) tokenRefs.add(m[1]);
  }

  const propsContract: PropContract[] = [];
  const dataAttrs = new Set<string>();
  for (const m of content.matchAll(/data-([a-z0-9-]+)=/gi)) {
    if (m[1]) dataAttrs.add(m[1]);
  }
  for (const attr of dataAttrs) {
    propsContract.push({
      name: `data-${attr}`,
      type: "string",
      required: false,
      description: `HTML data attribute for customizing ${attr}`,
    });
  }

  return {
    componentName: stem,
    framework: "html-css-js",
    styleSystem: "vanilla-css",
    exports: ["default"],
    propsContract,
    events: [],
    slots: [],
    internalDeps: [],
    externalDeps: {},
    designTokenRefs: Array.from(tokenRefs).sort(),
    motionProfile: {
      library: /@keyframes|transition/.test(combined) ? "css" : "none",
      intensity: /@keyframes/.test(combined) ? "expressive" : "subtle",
      supportsReducedMotion: /prefers-reduced-motion/.test(combined),
    },
    detectedInteractions: [],
    variants: [],
  };
}

export function parseComponentSource(params: {
  entryRelPath: string;
  content: string;
  companionCss?: string;
  knownFiles: Set<string>;
}): AstExtractionResult {
  const ext = path.posix.extname(params.entryRelPath).toLowerCase();
  if (ext === ".vue") {
    return extractVueSfc(params.entryRelPath, params.content, params.knownFiles);
  }
  if (ext === ".html") {
    return extractVanillaHtml(
      params.entryRelPath,
      params.content,
      params.companionCss ?? "",
    );
  }
  return extractReactTsxAst(params);
}
