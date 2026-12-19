#!/usr/bin/env node
/**
 * UIUX-Agent style library sync
 *
 * Indexes configured registry items and pinned repository snapshots in the
 * internal style-library vault. The bookmark inventory includes reference sites.
 *
 * Usage:
 *   node scripts/sync-style-library.mjs
 *   node scripts/sync-style-library.mjs --sources shadcn,magicui,reactbits
 *   node scripts/sync-style-library.mjs --force
 *   node scripts/sync-style-library.mjs --all-icons
 */

import { createHash } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, "..");
const STYLE_LIB_DIR = path.resolve(process.env.UIUX_STYLE_LIBRARY_DIR || path.join(ROOT_DIR, "style-library"));
const SOURCES_OUT_DIR = path.join(STYLE_LIB_DIR, "sources");
const CATALOG_DB_PATH = path.join(STYLE_LIB_DIR, "catalog.sqlite");
const REPORT_PATH = path.join(STYLE_LIB_DIR, "sync-report.json");
const WEB_FRAMEWORKS = new Set(["react", "vue", "html-css"]);

const { values: args } = parseArgs({ options: {
  sources: { type: "string" },
  force: { type: "boolean" },
  "all-icons": { type: "boolean" },
  "all-variants": { type: "boolean" },
  "max-per-source": { type: "string" },
  snapshot: { type: "string", multiple: true },
} });
const forceRefresh = Boolean(args.force);
const includeAllVariants = Boolean(args["all-variants"]);
const includeAllIcons = Boolean(args["all-icons"]);
const filterSources = args.sources ? new Set(args.sources.split(",").map((id) => id.trim()).filter(Boolean)) : null;
const maxPerSource = Number(args["max-per-source"] ?? 0);
if (!Number.isSafeInteger(maxPerSource) || maxPerSource < 0) throw new Error("Invalid --max-per-source");

const SHADCN_REPOSITORY = "shadcn-ui/ui";
const SHADCN_REVISION = "055aa6b7837b1808456a24beb4c97a677864aa82";
const SHADCN_LICENSE = `https://raw.githubusercontent.com/${SHADCN_REPOSITORY}/${SHADCN_REVISION}/LICENSE.md`;
const GOOPUI_REVISION = "4859a8b5e8272b479ac2c22899234065ff626fe4";
const CULT_UI_REVISION = "d71b1428b811c2779d46ea41b7ef8c9f9c9991c2";
const KIBO_UI_REVISION = "3d63cdb15b79d972e3dc38a10997987672f9b263";
const SHADCN_STYLES = [
  ...["base", "radix", "aria"].flatMap((base) =>
    ["vega", "nova", "maia", "lyra", "mira", "luma", "rhea", "sera"].map((style) => `${base}-${style}`)),
  "default",
  "new-york",
];

const ARCHIVE_SOURCES = [
  { id: "plopui", name: "PlopUI", group: "base-ui", groupLabel: "基础原语与设计系统", homepage: "https://plopui.com/", license: "MIT", repository: "Snorlark/plop-ui", revision: "f3fdec2bf03c1590833b0b20aee7eca72d6d43f2" },
  { id: "boardui", name: "BoardUI", group: "blocks", groupLabel: "聚合组件与页面区块", homepage: "https://www.boardui.com/", license: "MIT", repository: "BoardUI/boardui", revision: "ec5c5eb3e29c2441be63b9422cd54f411ef23466" },
  { id: "obsidian-project-one", name: "ObsidianUI · Project One", group: "blocks", groupLabel: "聚合组件与页面区块", homepage: "https://www.obsidianui.dev/project-one", license: "MIT", repository: "Atharvsinh-codez/Project-1", revision: "7f0d2406cf7af012386ebbea0ee47e0383251cb8" },
  { id: "transitions-dev", name: "Transitions.dev · Free Recipes", group: "motion", groupLabel: "高质感动效与微交互", framework: "html-css", homepage: "https://transitions.dev/", license: "Transitions Snippet License", repository: "Jakubantalik/transitions.dev", revision: "add5b467b13be16664d10fd888330ce2f3288b07" },
  { id: "originui", name: "Origin UI", group: "base-ui", groupLabel: "基础原语与设计系统", homepage: "https://coss.com/origin", license: "MIT", repository: "origin-space/originui", revision: "66b96c8463c8e50ca65e543babae5607cf21c92f" },
  { id: "motion-primitives", name: "Motion Primitives", group: "motion", groupLabel: "高质感动效与微交互", homepage: "https://motion-primitives.com", license: "MIT", repository: "ibelick/motion-primitives", revision: "120f64f6ca60348e251f929e9c81f11ccbe45eda" },
  { id: "prestigeui", name: "Prestige UI", group: "motion", groupLabel: "高质感动效与微交互", homepage: "https://prestigeui.com/", license: "MIT (public source)", repository: "vora-aryan/Prestige-UI", revision: "42953e9d0ebed159f20700b78827cdd29925d0dd" },
  { id: "chanhdai", name: "Chánh Đại", group: "base-ui", groupLabel: "基础原语与设计系统", homepage: "https://chanhdai.com/components", license: "MIT", repository: "ncdai/chanhdai.com", revision: "e812f32f1212e8f5d8d2e1e00a1f005894e8edab" },
  { id: "threeui", name: "ThreeUI Community", group: "css-fx", groupLabel: "纯 CSS 与独立视觉特效", framework: "html-css", homepage: "https://threeui.com/css/performance-gauges/speedometer", license: "MIT (Community code)", repository: "MengTo/threeui", revision: "68802d5428071ada5c20db8094b1649e6bb770ed" },
  { id: "uiverse-css", name: "Uiverse 纯 CSS", group: "css-fx", groupLabel: "纯 CSS 与独立视觉特效", homepage: "https://uiverse.io/", license: "MIT", repository: "uiverse-io/galaxy" },
  { id: "meraki-ui", name: "Meraki UI", group: "base-ui", groupLabel: "基础原语与设计系统", homepage: "https://merakiui.com/components", license: "MIT", repository: "merakiuilabs/merakiui" },
  { id: "libraries-dev", name: "Libraries.dev", group: "ai-agent", groupLabel: "AI 原生与 Agent 组件", homepage: "https://libraries.dev/", license: "MIT", repository: "Jakubantalik/Libraries.dev" },
  { id: "untitled-ui", name: "Untitled UI React", group: "base-ui", groupLabel: "基础原语与设计系统", homepage: "https://www.untitledui.com/react", license: "MIT (public React source)", repository: "untitleduico/react" },
  { id: "heroui", name: "HeroUI v3", group: "base-ui", groupLabel: "基础原语与设计系统", homepage: "https://heroui.com/en/docs/react", license: "Apache-2.0", repository: "heroui-inc/heroui" },
  { id: "sakaniui", name: "SakaniUI", group: "base-ui", groupLabel: "基础原语与设计系统", homepage: "https://www.sakaniui.com/docs", license: "MIT", repository: "samzydd/Sakaniui" },
  { id: "appica-ui", name: "Appica UI", group: "base-ui", groupLabel: "基础原语与设计系统", homepage: "https://appica.dev/ui/docs/react", license: "MIT (React package)", repository: "appica-dev/appica-ui" },
  { id: "astryx", name: "Astryx", group: "base-ui", groupLabel: "基础原语与设计系统", homepage: "https://astryx.atmeta.com/", license: "MIT (core source)", repository: "meta/astryx" },
  { id: "ant-design-x", name: "Ant Design X", group: "ai-agent", groupLabel: "AI 原生与 Agent 组件", homepage: "https://ant-design-x.antgroup.com/", license: "MIT", repository: "ant-design/x" },
  { id: "ai-elements", name: "AI Elements", group: "ai-agent", groupLabel: "AI 原生与 Agent 组件", homepage: "https://elements.ai-sdk.dev/", license: "Apache-2.0", repository: "vercel/ai-elements" },
  { id: "pin-ui", name: "Pin UI", group: "motion", groupLabel: "高质感动效与微交互", homepage: "https://www.pinui.xyz/", license: "MIT (component source)", repository: "shadcn-labs/pin-ui" },
  { id: "ai-canvas", name: "AI Canvas", group: "ai-agent", groupLabel: "AI 原生与 Agent 组件", homepage: "https://aicanvas.me/", license: "MIT (free component source)", repository: "aicanvas-me/aicanvas" },
  { id: "halaska-ui", name: "UI by Halaska", group: "ai-agent", groupLabel: "AI 原生与 Agent 组件", homepage: "https://ui.halaska.com/", license: "MIT", repository: "Halaska-Studio/ui" },
  { id: "lobe-mygo", name: "Lobe MyGo", group: "native-go", groupLabel: "Go 原生 UI", framework: "go", homepage: "https://mygo.lobehub.com/", license: "MIT", repository: "lobehub/lobe-mygo" },
];

/**
 * Source definitions covering all verified open registries & GitHub sources
 * from docs/component-sources.json.
 */
export const REGISTRY_SOURCES = [
  {
    id: "shadcn",
    name: "shadcn/ui",
    group: "base-ui",
    groupLabel: "基础原语与设计系统",
    homepage: "https://ui.shadcn.com/docs/components",
    license: "MIT",
    repository: SHADCN_REPOSITORY,
    revision: SHADCN_REVISION,
    licenseUrl: SHADCN_LICENSE,
    indexUrl: "https://ui.shadcn.com/r/styles/new-york-v4/registry.json",
    itemUrl: (name) => `https://ui.shadcn.com/r/styles/new-york-v4/${name}.json`,
    concurrency: 10,
  },
  ...SHADCN_STYLES.map((style) => {
    const registry = `https://ui.shadcn.com/r/styles/${style}`;
    const label = style.split("-").map((word) => word[0].toUpperCase() + word.slice(1)).join(" ");
    const legacy = style === "default" || style === "new-york";
    return {
      id: `shadcn-${style}`,
      name: `shadcn/ui · ${label}${legacy ? " (Legacy)" : ""}`,
      legacyPathPrefix: legacy ? `registry/${style}/` : undefined,
      group: "base-ui",
      groupLabel: "基础原语与设计系统",
      homepage: "https://ui.shadcn.com/docs/components",
      license: "MIT",
      licenseUrl: SHADCN_LICENSE,
      indexUrl: `${registry}/registry.json`,
      itemUrl: (name) => `${registry}/${name}.json`,
      concurrency: 6,
    };
  }),
  ...["vue", "react"].map((framework) => {
    const registry = `https://goop.timmcmasters.work/r/${framework}`;
    return {
      id: `goopui-${framework}`,
      name: `goopUI · ${framework === "vue" ? "Vue" : "React"}`,
      group: "base-ui",
      groupLabel: "基础原语与设计系统",
      framework,
      homepage: `https://goop.timmcmasters.work/${framework === "vue" ? "" : "react/"}docs/components`,
      license: "MIT",
      repository: "Tmmcmasters/goopui",
      revision: GOOPUI_REVISION,
      licenseUrl: `https://raw.githubusercontent.com/Tmmcmasters/goopui/${GOOPUI_REVISION}/LICENSE`,
      indexUrl: `${registry}/registry.json`,
      itemUrl: (name) => `${registry}/${name}.json`,
      concurrency: 6,
    };
  }),
  {
    id: "cult-ui",
    name: "Cult UI",
    group: "motion",
    groupLabel: "高质感动效与微交互",
    homepage: "https://www.cult-ui.com/",
    license: "MIT",
    repository: "nolly-studio/cult-ui",
    revision: CULT_UI_REVISION,
    licenseUrl: `https://raw.githubusercontent.com/nolly-studio/cult-ui/${CULT_UI_REVISION}/LICENSE.md`,
    indexUrl: "https://www.cult-ui.com/r/registry.json",
    itemUrl: (name) => `https://www.cult-ui.com/r/${name}.json`,
    concurrency: 6,
  },
  {
    id: "kibo-ui",
    name: "Kibo UI",
    group: "base-ui",
    groupLabel: "基础原语与设计系统",
    homepage: "https://www.kibo-ui.com/",
    license: "MIT",
    repository: "shadcnblocks/kibo",
    revision: KIBO_UI_REVISION,
    licenseUrl: `https://raw.githubusercontent.com/shadcnblocks/kibo/${KIBO_UI_REVISION}/license.md`,
    indexUrl: "https://www.kibo-ui.com/r/registry.json",
    itemUrl: (name) => `https://www.kibo-ui.com/r/${name}.json`,
    concurrency: 6,
  },
  {
    id: "magicui",
    name: "Magic UI",
    group: "motion",
    groupLabel: "高质感动效与微交互",
    homepage: "https://magicui.design/docs/components",
    license: "MIT",
    licenseUrl: "https://raw.githubusercontent.com/magicuidesign/magicui/main/LICENSE.md",
    indexUrl: "https://magicui.design/r/registry.json",
    itemUrl: (name) => `https://magicui.design/r/${name}.json`,
    concurrency: 10,
  },
  {
    id: "reactbits",
    name: "React Bits",
    group: "motion",
    groupLabel: "高质感动效与微交互",
    homepage: "https://reactbits.dev/",
    license: "MIT + Commons Clause",
    licenseUrl: "https://raw.githubusercontent.com/DavidHDev/react-bits/main/LICENSE.md",
    indexUrl: "https://reactbits.dev/r/registry.json",
    itemUrl: (name) => `https://reactbits.dev/r/${name}.json`,
    // Prefer canonical TS-TW for the gallery, retaining Spotlight Card's plain CSS
    // variant for the Studio shell, which does not rely on Tailwind for the effect.
    filterItem: (item) =>
      /^spotlightcard-ts-css$/i.test(item.name) ||
      item.name.endsWith("-TS-TW") ||
      (!item.name.endsWith("-JS-CSS") &&
        !item.name.endsWith("-JS-TW") &&
        !item.name.endsWith("-TS-CSS")),
    concurrency: 10,
  },
  {
    id: "aceternity",
    name: "Aceternity UI",
    group: "motion",
    groupLabel: "高质感动效与微交互",
    homepage: "https://ui.aceternity.com/components",
    license: "MIT / Free Tier",
    indexUrl: "https://ui.aceternity.com/registry/registry.json",
    itemUrl: (name) => `https://ui.aceternity.com/registry/${name}.json`,
    concurrency: 8,
  },
  {
    id: "cossui",
    name: "coss UI",
    group: "base-ui",
    groupLabel: "基础原语与设计系统",
    homepage: "https://coss.com/ui",
    license: "MIT",
    licenseUrl: "https://raw.githubusercontent.com/cosscom/ui/main/LICENSE",
    indexUrl: "https://coss.com/ui/r/registry.json",
    itemUrl: (name) => `https://coss.com/ui/r/${name}.json`,
    concurrency: 10,
  },
  {
    id: "kokonutui",
    name: "KokonutUI",
    group: "base-ui",
    groupLabel: "基础原语与设计系统",
    homepage: "https://kokonutui.com/",
    license: "MIT",
    indexUrl: "https://kokonutui.com/r/registry.json",
    itemUrl: (name) => `https://kokonutui.com/r/${name}.json`,
    concurrency: 10,
  },
  {
    id: "arcui",
    name: "Arc UI",
    group: "motion",
    groupLabel: "高质感动效与微交互",
    homepage: "https://uiarc.dev/",
    license: "MIT",
    indexUrl: "https://uiarc.dev/r/registry.json",
    itemUrl: (name) => `https://uiarc.dev/r/${name}.json`,
    concurrency: 8,
  },
  {
    id: "affectui",
    name: "affectUI",
    group: "ai-agent",
    groupLabel: "AI 原生与 Agent 组件",
    homepage: "https://www.affectui.com/",
    license: "MIT",
    indexUrl: "https://www.affectui.com/r/registry.json",
    itemUrl: (name) => `https://www.affectui.com/r/${name}.json`,
    concurrency: 10,
  },
  {
    id: "tuffui",
    name: "TUFFUI",
    group: "ai-agent",
    groupLabel: "AI 原生与 Agent 组件",
    homepage: "https://tuffui.com/",
    license: "MIT",
    licenseUrl: "https://raw.githubusercontent.com/yurigok/tuffui/138b1a443b58068dc017bdc63cb9543330dea6cf/LICENSE",
    indexUrl: "https://tuffui.com/r/registry.json",
    itemUrl: (name) => `https://tuffui.com/r/${name}.json`,
    concurrency: 8,
  },
  {
    id: "promptkit",
    name: "prompt-kit",
    group: "ai-agent",
    groupLabel: "AI 原生与 Agent 组件",
    homepage: "https://www.prompt-kit.com/",
    license: "MIT",
    indexUrl: "https://www.prompt-kit.com/c/registry.json",
    itemUrl: (name) => `https://www.prompt-kit.com/c/${name}.json`,
    concurrency: 8,
  },
  {
    id: "assistant-ui",
    name: "assistant-ui",
    group: "ai-agent",
    groupLabel: "AI 原生与 Agent 组件",
    homepage: "https://www.assistant-ui.com/elements",
    license: "MIT",
    licenseUrl: "https://raw.githubusercontent.com/assistant-ui/assistant-ui/main/LICENSE",
    indexUrl: "https://r.assistant-ui.com/registry.json",
    itemUrl: (name) => `https://r.assistant-ui.com/${name}.json`,
    concurrency: 10,
  },
  {
    id: "blocks-so",
    name: "blocks.so",
    group: "ai-agent",
    groupLabel: "AI 原生与 Agent 组件",
    homepage: "https://blocks.so/ai",
    license: "MIT",
    indexUrl: "https://blocks.so/r/registry.json",
    itemUrl: (name) => `https://blocks.so/r/${name}.json`,
    concurrency: 8,
  },
  {
    id: "obsidianui",
    name: "ObsidianUI",
    group: "base-ui",
    groupLabel: "基础原语与设计系统",
    homepage: "https://www.obsidianui.dev/",
    license: "MIT",
    indexUrl: "https://www.obsidianui.dev/r/registry.json",
    itemUrl: (name) => `https://www.obsidianui.dev/r/${name}.json`,
    concurrency: 8,
  },
  {
    id: "beui",
    name: "beUI",
    group: "motion",
    groupLabel: "高质感动效与微交互",
    homepage: "https://beui.dev/",
    license: "Open Registry",
    indexUrl: "https://beui.dev/r/registry.json",
    itemUrl: (name) => `https://beui.dev/r/${name}.json`,
    concurrency: 8,
  },
  {
    id: "spectrumui",
    name: "Spectrum UI",
    group: "base-ui",
    groupLabel: "基础原语与设计系统",
    homepage: "https://ui.spectrumhq.in/docs",
    license: "Apache-2.0",
    repository: "arihantcodes/spectrum-ui",
    licenseUrl: "https://raw.githubusercontent.com/arihantcodes/spectrum-ui/acdc998c64829f8ae037be48e3c273ccc8d71f60/LICENSE",
    indexUrl: "https://ui.spectrumhq.in/r/registry.json",
    itemUrl: (name) => `https://ui.spectrumhq.in/r/${name}.json`,
    concurrency: 10,
  },
  {
    id: "crucibleui",
    name: "Crucible UI",
    group: "motion",
    groupLabel: "高质感动效与微交互",
    homepage: "https://crucibleui.com/",
    license: "Open Registry",
    indexUrl: "https://crucibleui.com/r/registry.json",
    itemUrl: (name) => `https://crucibleui.com/r/${name}.json`,
    concurrency: 8,
  },
  {
    id: "uselayouts",
    name: "useLayouts",
    group: "motion",
    groupLabel: "高质感动效与微交互",
    homepage: "https://uselayouts.com/browse",
    license: "MIT",
    repository: "iurvish/uselayouts",
    indexUrl: "https://uselayouts.com/r/registry.json",
    itemUrl: (name) => `https://uselayouts.com/r/${name}.json`,
    concurrency: 8,
  },
  {
    id: "great-ui",
    name: "Great UI",
    group: "base-ui",
    groupLabel: "基础原语与设计系统",
    homepage: "https://www.great-ui.com/",
    license: "MIT",
    indexUrl: "https://www.great-ui.com/r/registry.json",
    itemUrl: (name) => `https://www.great-ui.com/r/${name}.json`,
    concurrency: 8,
  },
  {
    id: "sona-ui",
    name: "Sona UI",
    group: "base-ui",
    groupLabel: "基础原语与设计系统",
    homepage: "https://www.sonaui.com/components",
    license: "MIT",
    licenseUrl: "https://raw.githubusercontent.com/Dinil-Thilakarathne/sona-ui/master/LICENSE",
    indexUrl: "https://www.sonaui.com/r/registry.json",
    itemUrl: (name) => `https://www.sonaui.com/r/${name}.json`,
    concurrency: 8,
  },
  {
    id: "bencho",
    name: "Bencho",
    group: "motion",
    groupLabel: "高质感动效与微交互",
    homepage: "https://bencho.dev/",
    license: "Open Registry",
    indexUrl: "https://bencho.dev/r/registry.json",
    itemUrl: (name) => `https://bencho.dev/r/${name}.json`,
    concurrency: 8,
  },
  {
    id: "beautifului",
    name: "Beautiful UI",
    group: "ai-agent",
    groupLabel: "AI 原生与 Agent 组件",
    homepage: "https://www.beautifului.dev/",
    license: "MIT",
    licenseUrl: "https://www.beautifului.dev/license",
    licenseFromHtml: true,
    indexUrl: "https://www.beautifului.dev/r/registry.json",
    itemUrl: (name) => `https://www.beautifului.dev/r/${name}.json`,
    concurrency: 6,
  },
  {
    id: "23rd",
    name: "23rd",
    group: "motion",
    groupLabel: "高质感动效与微交互",
    homepage: "https://23rd.dev/",
    license: "MIT",
    indexUrl: "https://23rd.dev/r/registry.json",
    itemUrl: (name) => `https://23rd.dev/r/${name}.json`,
    concurrency: 6,
  },
  {
    id: "devl",
    name: "devl",
    group: "blocks",
    groupLabel: "聚合组件与页面区块",
    homepage: "https://devl.dev/",
    license: "Open Registry",
    indexUrl: "https://devl.dev/r/registry.json",
    itemUrl: (name) => `https://devl.dev/r/${name}.json`,
    concurrency: 10,
  },
  {
    id: "hextaui",
    name: "HextaUI",
    group: "base-ui",
    groupLabel: "基础原语与设计系统",
    homepage: "https://hextaui.com/",
    license: "MIT",
    indexUrl: "https://hextaui.com/r/registry.json",
    itemUrl: (name) => `https://hextaui.com/r/${name}.json`,
    // Fetch all UI primitives, hooks, libs + primary demo per component
    filterItemsList: (items) => {
      const seenDemoPrefix = new Map();
      return items.filter((it) => {
        if (it.type !== "registry:example") return true;
        // Keep up to 2 examples per base prefix so every component has rich demos without 800 tiny variants
        const base = it.name.replace(/-(?:demo|\d+|standard|default|basic).*$/i, "");
        const count = seenDemoPrefix.get(base) || 0;
        if (count >= 2) return false;
        seenDemoPrefix.set(base, count + 1);
        return true;
      });
    },
    concurrency: 10,
  },
  {
    id: "intentui",
    name: "Intent UI",
    group: "base-ui",
    groupLabel: "基础原语与设计系统",
    homepage: "https://design.intentui.com/",
    license: "MIT",
    repository: "irsyadadl/intentui",
    indexUrl: "https://intentui.com/r/registry.json",
    itemUrl: (name) => `https://intentui.com/r/${name}.json`,
    filterItemsList: (items) => {
      const seenDemoPrefix = new Map();
      return items.filter((it) => {
        if (it.type !== "registry:page") return true;
        const base = it.name.split("-")[0];
        const count = seenDemoPrefix.get(base) || 0;
        if (count >= 2) return false;
        seenDemoPrefix.set(base, count + 1);
        return true;
      });
    },
    concurrency: 10,
  },
  {
    id: "watermelon",
    name: "Watermelon UI",
    group: "motion",
    groupLabel: "高质感动效与微交互",
    homepage: "https://ui.watermelon.sh/",
    license: "MIT",
    indexUrl: "https://ui.watermelon.sh/r/registry.json",
    itemUrl: (name) => `https://ui.watermelon.sh/r/${name}.json`,
    // Deduplicate `-base` variant mirrors to keep canonical version
    filterItem: (item) => !item.name.endsWith("-base"),
    concurrency: 12,
  },
  {
    id: "animate-ui",
    name: "Animate UI",
    group: "motion",
    groupLabel: "高质感动效与微交互",
    homepage: "https://animate-ui.com/",
    license: "MIT + Commons Clause",
    licenseUrl: "https://raw.githubusercontent.com/imskyleen/animate-ui/main/LICENSE.md",
    indexUrl: "https://animate-ui.com/r/registry.json",
    itemUrl: (name) => `https://animate-ui.com/r/${name}.json`,
    filterItemsList: (items) => {
      if (includeAllIcons) return items;
      let iconCount = 0;
      return items.filter((it) => {
        if (!it.name.startsWith("icons-")) return true;
        iconCount++;
        return iconCount <= 40;
      });
    },
    concurrency: 8,
  },
  {
    id: "amicro",
    name: "Amicro",
    group: "motion",
    groupLabel: "高质感动效与微交互",
    homepage: "https://amicro.vercel.app/",
    license: "MIT",
    repository: "Subhan-code/Amicro--Micro-transitions-",
    licenseUrl: "https://raw.githubusercontent.com/Subhan-code/Amicro--Micro-transitions-/fa5f8ffbe39537a8db191806066b8773c47c82e9/LICENSE",
    indexUrl: "https://raw.githubusercontent.com/Subhan-code/Amicro--Micro-transitions-/fa5f8ffbe39537a8db191806066b8773c47c82e9/public/r/registry.json",
    itemUrl: (name) => `https://raw.githubusercontent.com/Subhan-code/Amicro--Micro-transitions-/fa5f8ffbe39537a8db191806066b8773c47c82e9/public/r/${encodeURIComponent(name)}.json`,
    concurrency: 4,
  },
  {
    id: "panelui-web", name: "PanelUI Web", group: "base-ui", groupLabel: "基础原语与设计系统",
    homepage: "https://panelui.dev/docs/web/installation", license: "MIT",
    licenseUrl: "https://raw.githubusercontent.com/panel-ui/PanelUI/72d735114411b84fd18484311077aabe7cbc3521/LICENSE",
    indexUrl: "https://panelui.dev/r/web/registry.json",
    itemUrl: (name) => `https://panelui.dev/r/web/${encodeURIComponent(name)}.json`, concurrency: 4,
  },
  {
    id: "panelui-native", name: "PanelUI Expo", group: "mobile-rn", groupLabel: "原生移动端 · 仅源码",
    framework: "react-native", homepage: "https://panelui.dev/docs/cli", license: "MIT",
    licenseUrl: "https://raw.githubusercontent.com/panel-ui/PanelUI/72d735114411b84fd18484311077aabe7cbc3521/LICENSE",
    indexUrl: "https://panelui.dev/r/index.json",
    itemUrl: (name) => `https://panelui.dev/r/${encodeURIComponent(name)}.json`, concurrency: 4,
  },
  {
    id: "aicss", name: "AICSS", group: "ai-agent", groupLabel: "AI 原生与 Agent 组件",
    homepage: "https://www.aicss.dev/", license: "MIT",
    licenseUrl: "https://raw.githubusercontent.com/kvnkld/aicss/7f9dc408ec1137db52e0b1753e72b49b2363d947/LICENSE",
    indexUrl: "https://raw.githubusercontent.com/kvnkld/aicss/7f9dc408ec1137db52e0b1753e72b49b2363d947/packages/react/package.json",
    manifestItems: (manifest) => Object.keys(manifest.exports ?? {}).filter((name) => /^\.\/[\w-]+$/.test(name))
      .map((name) => ({ name: name.slice(2) })),
    itemUrl: (name) => `https://www.aicss.dev/r/${encodeURIComponent(name)}.json`, concurrency: 4,
  },
];

// Paywall / account-stub markers to filter out non-runnable placeholders
const STUB_PATTERNS = [
  /ACCOUNT_NOTICE/i,
  /AccountRequired/i,
  /sign-up.*then open the component page/i,
  /This component requires a Pro license/i,
  /Upgrade to Pro to access/i,
];

function isStubContent(content) {
  return typeof content === "string" && STUB_PATTERNS.some((re) => re.test(content));
}

function safeSlug(str) {
  const slug = String(str).toLowerCase().replace(/[^a-z0-9._-]+/g, "-")
    .slice(0, 110).replace(/^[.-]+|[.-]+$/g, "");
  if (!slug || /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(slug)) {
    throw new Error(`Invalid component name: ${str}`);
  }
  return slug;
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

async function fetchJsonWithRetry(url, retries = 2, timeoutMs = 12000) {
  let lastErr = null;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const res = await fetch(url, {
        signal: AbortSignal.timeout(timeoutMs),
        headers: {
          "User-Agent": "component-registry-sync/1.0",
          Accept: "application/json",
        },
      });
      if (res.status === 401 || res.status === 403 || res.status === 404) {
        return { ok: false, status: res.status };
      }
      if (res.status === 429) {
        if (attempt < retries) {
          await sleep(1200 * (attempt + 1));
          continue;
        }
        return { ok: false, status: 429 };
      }
      if (!res.ok) {
        return { ok: false, status: res.status };
      }
      const text = await res.text();
      if (!text.trim().startsWith("{") && !text.trim().startsWith("[")) {
        return { ok: false, status: 422 };
      }
      return { ok: true, status: 200, data: JSON.parse(text) };
    } catch (err) {
      lastErr = err;
      if (attempt < retries) await sleep(400 * (attempt + 1));
    }
  }
  return { ok: false, status: 0, error: lastErr?.message || "fetch_failed" };
}

/**
 * Bilingual semantic category & Chinese alias classifier
 * Makes every English component searchable in both Chinese & English.
 */
function classifyComponent(source, item, files) {
  const authoredTags = Array.isArray(item.meta?.tags) ? item.meta.tags.filter((tag) => typeof tag === "string") : [];
  const haystack = [
    item.name || "",
    item.title || "",
    item.description || "",
    ...(item.categories || []),
    ...authoredTags,
    files.map((f) => f.path || "").join(" "),
  ]
    .join(" ")
    .toLowerCase();

  const itemType = (item.type || "").replace("registry:", "");
  let kind = "component";
  if (item.name.startsWith("icons-")) kind = "icon";
  else if (
    itemType === "example" ||
    itemType === "page" ||
    ((source.id === "shadcn" || source.id.startsWith("shadcn-")) && itemType === "internal") ||
    (source.id === "originui" && /^comp-\d+$/.test(item.name)) ||
    /(?:^|[-_])(demo|example)(?:$|[-_\d])/i.test(item.name)
  ) {
    kind = "example";
  } else if (itemType === "block" || /^p-[a-z]/i.test(item.name)) {
    kind = "block";
  } else if (itemType === "lib" || itemType === "hook" || itemType === "style" || itemType === "theme" || itemType === "font") {
    kind = "lib";
  }

  let category = "ui-primitives";
  const zhTags = new Set(authoredTags);

  if (
    source.group === "ai-agent" ||
    /\b(ai|agent|chat|prompt|llm|composer|thread|assistant|tool-call|reasoning|thinking|citation|artifact|orb|token|mcp|approval|message-log|stream)\b/.test(
      haystack,
    )
  ) {
    category = "ai-agent";
    zhTags.add("AI 智能体");
    zhTags.add("对话交互");
  } else if (kind === "icon" || /\b(icon|logo|brand|favicon|ascii)\b/.test(haystack)) {
    category = "icons-graphics";
    zhTags.add("图标");
    zhTags.add("图形");
  } else if (
    /\b(background|aurora|beams|particles|sparkles|stars|vortex|shader|orb|mesh|nebula|warp|retro-grid|dot-pattern|grid-pattern|ripple|meteor|galaxy|fog|silk|plasma|fluid|waves|liquid|spotlight|backlight)\b/.test(
      haystack,
    )
  ) {
    category = "backgrounds-fx";
    zhTags.add("背景特效");
    zhTags.add("光影粒子");
  } else if (
    /\b(text|typing|typewriter|marquee|flip-words|scramble|encrypted|shiny-text|blur-text|split-text|word-rotate|number-ticker|counter|hyper-text|morphing-text|gradient-text|kinetic|headline)\b/.test(
      haystack,
    )
  ) {
    category = "text-motion";
    zhTags.add("文字动效");
    zhTags.add("排版");
  } else if (
    /\b(chart|graph|sparkline|gauge|speedometer|analytics|metric|stats|kpi|heatmap|streamgraph|histogram|radar|pie-chart|bar-chart|area-chart|line-chart)\b/.test(
      haystack,
    )
  ) {
    category = "data-charts";
    zhTags.add("图表数据");
    zhTags.add("可视化");
  } else if (
    /\b(hero|pricing|bento|landing|footer|navbar|testimonial|faq|feature|cta|login|signup|auth|dashboard|sidebar|app-shell|kanban|billing|settings|checkout|onboarding|timeline|changelog|waitlist)\b/.test(
      haystack,
    )
  ) {
    category = "blocks-layouts";
    zhTags.add("页面区块");
    zhTags.add("布局模板");
  } else if (
    /\b(button|switch|toggle|checkbox|magnetic|shimmer-button|rainbow-button|shiny-button|copy-button|hold-button|action-button|pill|badge)\b/.test(
      haystack,
    )
  ) {
    category = "buttons-controls";
    zhTags.add("按钮");
    zhTags.add("开关控制");
  } else if (
    /\b(card|3d-card|wobble|tilt|glare|magic-card|neon|book|pass|wallet|folder|stack|carousel|deck|swap-card|bento|lens|compare|slider|before-after)\b/.test(
      haystack,
    )
  ) {
    category = "cards-showcase";
    zhTags.add("卡片展示");
    zhTags.add("3D悬浮");
  } else if (
    /\b(dock|nav|menu|tabs|command|palette|breadcrumb|pagination|dropdown|menubar|stepper|toolbar|floating-nav|island|dynamic-island)\b/.test(
      haystack,
    )
  ) {
    category = "navigation-dock";
    zhTags.add("导航栏");
    zhTags.add("命令面板");
  } else if (
    /\b(input|form|select|combobox|autocomplete|textarea|otp|pin-input|date|calendar|picker|upload|dropzone|file|search|slider|rating|tag-input|field)\b/.test(
      haystack,
    )
  ) {
    category = "forms-inputs";
    zhTags.add("表单输入");
    zhTags.add("选择器");
  } else if (
    /\b(dialog|modal|drawer|sheet|popover|tooltip|toast|sonner|notification|alert|banner|spinner|loader|skeleton|progress|cursor|confetti|trail)\b/.test(
      haystack,
    )
  ) {
    category = "overlays-feedback";
    zhTags.add("弹窗反馈");
    zhTags.add("加载动效");
  } else if (source.group === "motion") {
    category = "motion-micro";
    zhTags.add("微交互");
    zhTags.add("动效组件");
  } else {
    zhTags.add("基础组件");
  }

  // Extra fine-grained Chinese search tags
  if (/button/.test(haystack)) zhTags.add("按钮");
  if (/card/.test(haystack)) zhTags.add("卡片");
  if (/bento/.test(haystack)) zhTags.add("便当网格");
  if (/pricing/.test(haystack)) zhTags.add("定价矩阵");
  if (/spotlight|glow|beam/.test(haystack)) zhTags.add("聚光灯");
  if (/dock/.test(haystack)) zhTags.add("程序坞");
  if (/chat|prompt|composer/.test(haystack)) zhTags.add("聊天框");
  if (/modal|dialog|drawer/.test(haystack)) zhTags.add("模态弹窗");
  if (/table|grid|kanban/.test(haystack)) zhTags.add("表格看板");
  if (/tabs/.test(haystack)) zhTags.add("标签页");
  if (/accordion|collapsible/.test(haystack)) zhTags.add("手风琴折叠");
  if (/carousel|marquee|slider/.test(haystack)) zhTags.add("轮播滚动");
  if (/3d|globe|orb|three|webgl|shader/.test(haystack)) zhTags.add("3D着色器");
  if (/css/.test(source.id) || files.every((f) => /\.(html|css)$/i.test(f.path || ""))) {
    zhTags.add("纯CSS");
  }

  // Detect framework
  const framework = source.framework ?? (
    files.some((f) => /\.vue$/i.test(f.path || "")) ? "vue"
      : files.length && files.every((f) => /\.(html|css|svg)$/i.test(f.path || "")) ? "html-css"
      : "react"
  );

  return {
    kind,
    category,
    framework,
    tags: Array.from(zhTags),
  };
}

function buildSearchText(entry) {
  const raw = [
    entry.id,
    entry.name,
    entry.title,
    entry.sourceName,
    entry.sourceId,
    entry.category,
    entry.kind,
    entry.framework,
    entry.description,
    ...(entry.tags || []),
    ...(entry.dependencies || []),
  ]
    .filter(Boolean)
    .join(" ");

  // Add CJK bigrams so SQLite FTS5 unicode61 matches Chinese substrings cleanly
  const cjkRuns = raw.match(/[\p{Script=Han}]+/gu) || [];
  const bigrams = [];
  for (const run of cjkRuns) {
    for (let i = 0; i < run.length; i++) {
      bigrams.push(run[i]);
      if (i + 1 < run.length) bigrams.push(run.slice(i, i + 2));
    }
  }
  return `${raw} ${bigrams.join(" ")}`.toLowerCase();
}

function sanitizeFilename(relPath, idx, fallbackExt = ".tsx") {
  const normalized = String(relPath || `index${idx || ""}${fallbackExt}`)
    .replace(/\\/g, "/")
    .replace(/^\/+/, "")
    .replace(/\.\.\//g, "");
  return normalized || `file-${idx}${fallbackExt}`;
}

function writeComponentToDisk(sourceId, itemName, meta) {
  const dir = path.join(SOURCES_OUT_DIR, sourceId, safeSlug(itemName));
  mkdirSync(dir, { recursive: true });

  const savedFiles = [];
  const usedNames = new Set(["meta.json"]);
  for (let i = 0; i < meta.files.length; i++) {
    const f = meta.files[i];
    const origPath = sanitizeFilename(f.target || f.path, i);
    let preferred = path.posix.basename(origPath).replace(/[<>:"|?*\x00-\x1f]/g, "_").replace(/[. ]+$/, "");
    if (!preferred || /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(preferred)) preferred = `file-${i}-${preferred}`;
    const ext = path.posix.extname(preferred);
    const stem = path.posix.basename(preferred, ext);
    let baseName = preferred;
    for (let suffix = i; usedNames.has(baseName.toLowerCase()); suffix++) baseName = `${stem}-${suffix}${ext}`;
    usedNames.add(baseName.toLowerCase());
    writeFileSync(path.join(dir, baseName), f.content, "utf8");
    savedFiles.push({
      fileName: baseName,
      originalPath: origPath,
      sourcePath: typeof f.path === "string" ? f.path : origPath,
      type: f.type || "registry:component",
      bytes: Buffer.byteLength(f.content, "utf8"),
      sha256: createHash("sha256").update(f.content).digest("hex"),
    });
  }

  const diskMeta = {
    ...meta,
    files: savedFiles,
  };
  writeFileSync(
    path.join(dir, "meta.json"),
    JSON.stringify(diskMeta, null, 2),
    "utf8",
  );
  return { dir, savedFiles };
}

function readCachedComponent(sourceId, itemName) {
  const dir = path.join(SOURCES_OUT_DIR, sourceId, safeSlug(itemName));
  const metaPath = path.join(dir, "meta.json");
  if (!existsSync(metaPath)) return null;
  try {
    const meta = JSON.parse(readFileSync(metaPath, "utf8"));
    const filesWithContent = [];
    for (const f of meta.files || []) {
      if (typeof f.fileName !== "string" || !f.fileName || f.fileName === ".." || /[\\/:]/.test(f.fileName)) return null;
      const content = readFileSync(path.join(dir, f.fileName), "utf8");
      if (Buffer.byteLength(content) !== f.bytes || (f.sha256 && createHash("sha256").update(content).digest("hex") !== f.sha256)) return null;
      filesWithContent.push({ ...f, path: f.originalPath || f.fileName, content });
    }
    return filesWithContent.length ? { meta, files: filesWithContent } : null;
  } catch {
    return null;
  }
}

async function runPool(items, concurrency, worker) {
  let cursor = 0;
  const results = [];
  async function next() {
    while (cursor < items.length) {
      const idx = cursor++;
      results[idx] = await worker(items[idx], idx);
    }
  }
  const workers = Array.from(
    { length: Math.min(concurrency, items.length) },
    () => next(),
  );
  await Promise.all(workers);
  return results;
}

function readSnapshots() {
  const snapshots = new Map();
  for (const filename of args.snapshot ?? []) {
    const snapshot = JSON.parse(readFileSync(filename, "utf8"));
    const source = [...ARCHIVE_SOURCES, ...REGISTRY_SOURCES].find((entry) => entry.id === snapshot.sourceId);
    if (snapshot.schemaVersion !== 1 || !source?.repository || snapshot.repository !== source.repository ||
        (source.revision && snapshot.revision !== source.revision) ||
        (snapshot.scope === "support" && !source.indexUrl) ||
        !/^[a-f0-9]{40}$/.test(snapshot.revision) || !Array.isArray(snapshot.items) || !snapshot.items.length ||
        typeof snapshot.licenseText !== "string" || !snapshot.licenseText.trim() || snapshots.has(source.id)) {
      throw new Error(`Invalid or duplicate snapshot: ${filename}`);
    }
    snapshots.set(source.id, snapshot);
  }
  return snapshots;
}

async function syncRegistrySource(source, snapshot) {
  const stats = {
    id: source.id,
    name: source.name,
    group: source.group,
    groupLabel: source.groupLabel,
    homepage: source.homepage,
    license: source.license,
    indexCount: 0,
    synced: 0,
    cached: 0,
    skippedAuth: 0,
    skippedStub: 0,
    skippedEmpty: 0,
    errors: 0,
    bytes: 0,
  };

  stats.itemIssues = [];
  stats.manifestUrl = snapshot
    ? `https://github.com/${source.repository}/tree/${snapshot.revision}` : source.indexUrl;
  if (snapshot) stats.revision = snapshot.revision;
  if (snapshot?.scope === "support") stats.supplement = true;
  const issue = (name, reason) => stats.itemIssues.push({ name, reason });
  const idxRes = snapshot ? { ok: true, data: snapshot.items } : await fetchJsonWithRetry(source.indexUrl, 2, 15000);
  if (!idxRes.ok) {
    stats.error = idxRes.status ? `index HTTP ${idxRes.status}` : "index network error";
    console.log(`  [SKIP] ${source.id.padEnd(14)} -> ${stats.error}`);
    return { stats, entries: [] };
  }

  let items = !snapshot && source.manifestItems ? source.manifestItems(idxRes.data)
    : Array.isArray(idxRes.data) ? idxRes.data : idxRes.data?.items;
  if (!Array.isArray(items) || !items.length) {
    stats.error = "missing or empty manifest";
    return { stats, entries: [] };
  }
  stats.indexCount = items.length;
  const bypassCuratedFilters = includeAllVariants && ["reactbits", "hextaui", "intentui", "watermelon"].includes(source.id);
  if (source.filterItem && !bypassCuratedFilters) items = items.filter(source.filterItem);
  if (source.filterItemsList && !bypassCuratedFilters) items = source.filterItemsList(items);
  if (maxPerSource > 0) items = items.slice(0, maxPerSource);
  stats.selected = items.length;
  stats.selectedItems = items.map((item) => ({
    name: item?.name,
    files: Array.isArray(item?.files) ? item.files.map((file) => ({
      path: typeof file === "string" ? file : file?.path,
      target: typeof file === "object" ? file?.target : undefined,
    })) : [],
  }));
  const selectionByName = new Map(stats.selectedItems.map((item) => [item.name, item]));
  const names = new Set();
  items = items.filter((item) => {
    try {
      const slug = safeSlug(item?.name || "");
      if (names.has(slug)) throw new Error("duplicate slug");
      names.add(slug);
      return true;
    } catch (error) {
      stats.errors++;
      issue(item?.name ?? null, error.message);
      return false;
    }
  });

  let licenseText = snapshot?.licenseText;
  if (source.licenseUrl && !licenseText) {
    try {
      const license = await fetch(source.licenseUrl, { signal: AbortSignal.timeout(12000), headers: { "User-Agent": "component-registry-sync/1.0" } });
      if (!license.ok) throw new Error(`HTTP ${license.status}`);
      licenseText = await license.text();
      if (source.licenseFromHtml) {
        licenseText = /<pre\b[^>]*>\s*(MIT License[\s\S]*?)<\/pre>/i.exec(licenseText)?.[1]
          ?.trim().replaceAll("&quot;", '"').replaceAll("&#39;", "'").replaceAll("&amp;", "&") ?? "";
      }
      if (!/permission is hereby granted|apache license/i.test(licenseText)) throw new Error("license text not verified");
    } catch (error) {
      stats.error = `license unavailable: ${error.message}`;
      return { stats, entries: [] };
    }
  }

  const entries = [];

  await runPool(items, source.concurrency || 8, async (item) => {
    const rawName = item.name;
    if (!rawName) return;

    const sourceUrl = snapshot ? item.sourceUrl ?? stats.manifestUrl : source.itemUrl(rawName);
    const advertised = Array.isArray(item.files) ? item.files : [];
    const filePath = (file) => typeof file === "string" ? file : file?.path;
    const hasBody = (file) => typeof file?.content === "string" && typeof file.path === "string" && file.path.length > 0;
    if (!forceRefresh) {
      const cached = readCachedComponent(source.id, rawName);
      const cachedPaths = new Set(cached?.files.flatMap((file) => [file.sourcePath, file.originalPath]) ?? []);
      const legacyMatches = advertised.length === 0 || advertised.every((file) => cachedPaths.has(filePath(file)) || (file?.target && cachedPaths.has(file.target)));
      const cachedContents = snapshot ? new Map(cached?.files.map((file) => [file.sourcePath, file.content])) : null;
      const snapshotMatches = !snapshot || (cached?.meta.upstreamRevision === snapshot.revision &&
        cached.files.length === advertised.length && advertised.every((file) => cachedContents.get(file.path) === file.content) &&
        Boolean(cached.meta.sourceOnly) === (item.sourceOnly === true || !WEB_FRAMEWORKS.has(cached.meta.framework)));
      if (cached && cached.meta.license === source.license && legacyMatches && snapshotMatches) {
        stats.cached++;
        stats.synced++;
        stats.bytes += cached.meta.totalBytes;
        entries.push(cached.meta);
        return;
      }
    }

    let detail = item;
    if (!snapshot && (!advertised.length || !advertised.every(hasBody))) {
      const result = await fetchJsonWithRetry(sourceUrl, 1, 11000);
      if (!result.ok) {
        if (result.status === 401 || result.status === 403) stats.skippedAuth++;
        else if (result.status === 404) stats.skippedEmpty++;
        else stats.errors++;
        issue(rawName, result.status ? `HTTP ${result.status}` : "item network error");
        return;
      }
      detail = result.data;
    }

    let validFiles = Array.isArray(detail.files) ? detail.files : [];
    if (source.legacyPathPrefix) {
      const declaredPaths = new Set(advertised.map(filePath));
      validFiles = validFiles.map((file) => {
        const fullPath = `${source.legacyPathPrefix}${file.path}`;
        return declaredPaths.has(fullPath) ? { ...file, path: fullPath } : file;
      });
    }
    const installationType = detail.type ?? item.type ?? "";
    const metadataOnly = !validFiles.length && !advertised.length && (
      (/^registry:(?:theme|style|font)$/.test(installationType) &&
        (detail.css || detail.cssVars || detail.tailwind || detail.registryDependencies?.length || detail.font)) ||
      (/^registry:(?:item|ui|component)$/.test(installationType) && detail.registryDependencies?.length > 0)
    );
    if (metadataOnly) {
      validFiles = [{ path: "registry-item.json", type: "registry:lib", content: JSON.stringify(detail, null, 2) }];
    }
    if (!validFiles.some((file) => hasBody(file) && file.content.trim())) {
      stats.skippedEmpty++;
      issue(rawName, "no published source files");
      return;
    }
    const detailPaths = new Set(validFiles.flatMap((file) => [filePath(file), file?.target].filter(Boolean)));
    if (!validFiles.every(hasBody) || advertised.some((file) => !detailPaths.has(filePath(file)) && !detailPaths.has(file?.target))) {
      stats.errors++;
      issue(rawName, "missing advertised file body or path");
      return;
    }
    if (validFiles.some((file) => isStubContent(file.content))) {
      stats.skippedStub++;
      issue(rawName, "account or subscription stub");
      return;
    }
    detail = { ...item, ...detail, name: rawName };

    const cls = classifyComponent(source, detail, validFiles);
    const title =
      detail.title ||
      rawName
        .replace(/-TS-TW$/i, "")
        .replace(/[-_]+/g, " ")
        .replace(/\b\w/g, (c) => c.toUpperCase());

    const totalBytes = validFiles.reduce(
      (s, f) => s + Buffer.byteLength(f.content, "utf8"),
      0,
    );
    const contentHash = createHash("sha256")
      .update(validFiles.map((f) => `${f.path}:${f.content}`).join("\0"))
      .digest("hex")
      .slice(0, 16);

    const slug = safeSlug(rawName);
    const meta = {
      id: `${source.id}/${slug}`,
      sourceId: source.id,
      sourceName: source.name,
      sourceGroup: source.group,
      sourceGroupLabel: source.groupLabel,
      name: rawName,
      slug,
      title,
      description: detail.description || `${source.name} ${title} component`,
      registryType: detail.type || item.type || "registry:component",
      kind: metadataOnly ? "lib" : cls.kind,
      category: snapshot && detail.category ? detail.category : cls.category,
      framework: cls.framework,
      sourceOnly: metadataOnly || detail.sourceOnly === true || !WEB_FRAMEWORKS.has(cls.framework),
      tags: cls.tags,
      dependencies: Array.isArray(detail.dependencies) ? detail.dependencies : [],
      devDependencies: Array.isArray(detail.devDependencies)
        ? detail.devDependencies
        : [],
      registryDependencies: Array.isArray(detail.registryDependencies)
        ? detail.registryDependencies
        : [],
      ...(snapshot && detail.author ? { author: detail.author } : {}),
      ...(snapshot && detail.css ? { css: detail.css } : {}),
      ...(snapshot && detail.sourceOnlyReason ? { sourceOnlyReason: detail.sourceOnlyReason } : {}),
      cssVars: detail.cssVars || null,
      tailwind: detail.tailwind || null,
      homepage: source.homepage,
      license: source.license,
      sourceUrl,
      upstreamRevision: snapshot?.revision,
      contentHash,
      totalBytes,
      pulledAt: new Date().toISOString(),
      files: validFiles,
    };

    const { savedFiles } = writeComponentToDisk(source.id, rawName, meta);
    if (!snapshot) {
      const selection = selectionByName.get(rawName);
      selection.metadataOnly = metadataOnly;
      selection.publishedFiles = validFiles.map((file) => ({
        path: file.path,
        target: file.target,
        sha256: createHash("sha256").update(file.content).digest("hex"),
      }));
    }
    stats.synced++;
    stats.bytes += totalBytes;
    entries.push({ ...meta, files: savedFiles });
  });
  if (licenseText && entries.length) {
    writeFileSync(path.join(SOURCES_OUT_DIR, source.id, "LICENSE.upstream.txt"), licenseText, "utf8");
  }
  stats.itemIssues.sort((a, b) => String(a.name).localeCompare(String(b.name)));
  console.log(
    `  [OK]   ${source.id.padEnd(14)} synced=${String(stats.synced).padStart(4)} (cached=${String(stats.cached).padStart(4)}, auth=${String(stats.skippedAuth).padStart(3)}, empty=${String(stats.skippedEmpty).padStart(2)}, err=${stats.errors})`,
  );
  return { stats, entries };
}

/**
 * Sync local UIUX-Agent native showcase components from fixtures/components
 */
function syncLocalNativeFixtures() {
  const fixturesRoot = path.join(ROOT_DIR, "fixtures", "components");
  const stats = {
    id: "uiux-native",
    name: "UIUX-Agent 原生精选",
    group: "native",
    groupLabel: "项目原生精选组件",
    homepage: "https://github.com/uiux-agent",
    license: "Internal",
    indexCount: 0,
    synced: 0,
    cached: 0,
    skippedAuth: 0,
    skippedStub: 0,
    skippedEmpty: 0,
    errors: 0,
    bytes: 0,
  };
  const entries = [];
  if (!existsSync(fixturesRoot)) return { stats, entries };

  const dirs = readdirSync(fixturesRoot).filter((d) => {
    const full = path.join(fixturesRoot, d);
    return statSync(full).isDirectory() && d !== "lib";
  });
  stats.indexCount = dirs.length;

  const cnPath = path.join(fixturesRoot, "lib", "cn.ts");
  const cnContent = existsSync(cnPath) ? readFileSync(cnPath, "utf8") : null;

  for (const dirName of dirs) {
    const fullDir = path.join(fixturesRoot, dirName);
    const fileNames = readdirSync(fullDir).filter((f) => !f.endsWith(".uiux.json"));
    const sidecarName = readdirSync(fullDir).find((f) => f.endsWith(".uiux.json"));
    const sidecar = sidecarName
      ? JSON.parse(readFileSync(path.join(fullDir, sidecarName), "utf8"))
      : {};

    const validFiles = fileNames.map((fn) => ({
      path: `${dirName}/${fn}`,
      content: readFileSync(path.join(fullDir, fn), "utf8"),
      type: fn.endsWith(".css") ? "registry:style" : "registry:component",
    }));

    if (
      cnContent &&
      validFiles.some((f) => f.content.includes("../lib/cn"))
    ) {
      validFiles.push({
        path: "lib/cn.ts",
        content: cnContent,
        type: "registry:lib",
      });
    }

    const cls = classifyComponent(
      { id: "uiux-native", group: "native" },
      {
        name: dirName,
        title: sidecar.displayName || dirName,
        description: sidecar.summary || "",
      },
      validFiles,
    );

    const totalBytes = validFiles.reduce(
      (s, f) => s + Buffer.byteLength(f.content, "utf8"),
      0,
    );
    const meta = {
      id: `uiux-native/${dirName}`,
      sourceId: "uiux-native",
      sourceName: "UIUX-Agent 原生精选",
      sourceGroup: "native",
      sourceGroupLabel: "项目原生精选组件",
      name: dirName,
      slug: dirName,
      title: sidecar.displayName || dirName,
      description: sidecar.summary || `UIUX-Agent native component ${dirName}`,
      registryType: "registry:component",
      kind: "component",
      category: sidecar.category || cls.category,
      framework: sidecar.framework || cls.framework,
      tags: Array.from(
        new Set([...(sidecar.visualTags || []), ...(cls.tags || []), "原生精选"]),
      ),
      dependencies: ["lucide-react", "clsx", "tailwind-merge"],
      devDependencies: [],
      registryDependencies: [],
      cssVars: null,
      tailwind: null,
      homepage: "local://fixtures/components",
      license: "Internal",
      contentHash: createHash("sha256")
        .update(validFiles.map((f) => f.content).join("\0"))
        .digest("hex")
        .slice(0, 16),
      totalBytes,
      pulledAt: new Date().toISOString(),
      files: validFiles,
    };

    const { savedFiles } = writeComponentToDisk("uiux-native", dirName, meta);
    stats.synced++;
    stats.bytes += totalBytes;
    entries.push({
      ...meta,
      files: savedFiles,
      filesWithContent: validFiles.map((f, idx) => ({
        ...savedFiles[idx],
        path: savedFiles[idx].originalPath,
        content: f.content,
      })),
    });
  }
  console.log(`  [OK]   ${"uiux-native".padEnd(14)} synced=${String(stats.synced).padStart(4)} (local fixtures)`);
  return { stats, entries };
}

/**
 * Pair official demos (`foo-demo`, `p-foo-1`, `foo-01`) with their base components
 * inside each registry so the Studio preview engine renders official demos automatically.
 */
function linkOfficialDemos(allEntries) {
  const bySource = new Map();
  for (const e of allEntries) {
    if (!bySource.has(e.sourceId)) bySource.set(e.sourceId, []);
    bySource.get(e.sourceId).push(e);
  }

  let pairedCount = 0;
  for (const [sourceId, list] of bySource.entries()) {
    const bySlug = new Map(list.map((e) => [e.slug, e]));
    const examples = list.filter(
      (e) => !e.sourceOnly && (e.kind === "example" || (sourceId === "cossui" && e.slug.startsWith("p-"))),
    );

    for (const comp of list) {
      if (comp.kind === "example" || comp.kind === "lib") continue;
      const base = comp.slug.replace(/-ts-tw$/i, "");

      // Direct naming matches first
      const directCandidates = [
        `${base}-demo`,
        `${base}-example`,
        `demo-${base}`,
        `p-${base}-1`,
        `${base}-01`,
        `${base}-default`,
        `${base}-demo-1`,
      ];

      let matched = null;
      for (const c of directCandidates) {
        const demo = bySlug.get(c);
        if (demo && !demo.sourceOnly && c !== comp.slug) {
          matched = demo;
          break;
        }
      }

      if (!matched) {
        matched = examples.find(
          (ex) =>
            ex.slug !== comp.slug &&
            (ex.slug.startsWith(`${base}-demo`) ||
              ex.slug.startsWith(`${base}-example`) ||
              ex.slug.startsWith(`p-${base}-`)),
        );
      }

      if (!matched && sourceId === "motion-primitives") {
        const examplesForComponent = examples.filter((example) => example.registryDependencies?.includes(comp.name));
        matched = examplesForComponent.find((example) => example.slug === `${base}-basic`) ?? examplesForComponent[0];
      }
      if (!matched && sourceId === "originui") {
        const dependencyUrl = `https://coss.com/origin/r/${comp.name}.json`;
        matched = examples.find((example) => example.tags?.[0] === comp.name && example.registryDependencies?.includes(dependencyUrl));
      }

      if (matched) {
        comp.demoId = matched.id;
        pairedCount++;
      }
    }
  }
  return pairedCount;
}

/**
 * Build SQLite FTS5 catalog database (`style-library/catalog.sqlite`)
 * for instant bilingual filtering, facet counting, and Studio live rendering.
 */
function readIndexedEntries(db) {
  if (!db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'components'").get()) return [];
  return db.prepare("SELECT * FROM components").all().map((row) => {
    let sourceUrl = row.source_url;
    if (sourceUrl === undefined) {
      try {
        const metadata = path.join(SOURCES_OUT_DIR, row.source_id, row.slug, "meta.json");
        sourceUrl = JSON.parse(readFileSync(metadata, "utf8")).sourceUrl;
      } catch {
        // Some old entries only recorded the source's homepage.
      }
    }
    return {
      id: row.id, sourceId: row.source_id, sourceName: row.source_name, sourceGroup: row.source_group,
      name: row.name, slug: row.slug, title: row.title, description: row.description,
      registryType: row.registry_type, kind: row.kind, category: row.category, framework: row.framework,
      tags: JSON.parse(row.tags_json), dependencies: JSON.parse(row.dependencies_json),
      registryDependencies: JSON.parse(row.registry_deps_json), files: JSON.parse(row.files_json),
      demoId: row.demo_id, homepage: row.homepage, license: row.license, sourceUrl,
      sourceOnly: Boolean(row.source_only) || !WEB_FRAMEWORKS.has(row.framework),
      contentHash: row.content_hash, totalBytes: row.total_bytes, pulledAt: row.pulled_at,
    };
  });
}

function buildCatalogSqlite(newEntries, syncReports) {
  mkdirSync(STYLE_LIB_DIR, { recursive: true });
  const db = new DatabaseSync(CATALOG_DB_PATH);
  let transaction = false;
  try {
    db.exec("PRAGMA busy_timeout = 10000; PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL");
    db.exec("BEGIN IMMEDIATE");
    transaction = true;
    const previous = readIndexedEntries(db);
    const entriesById = new Map(previous.map((entry) => [entry.id, entry]));
    for (const entry of newEntries) entriesById.set(entry.id, { ...entriesById.get(entry.id), ...entry });
    const allEntries = [...entriesById.values()].sort((a, b) => a.id.localeCompare(b.id));
    if (!allEntries.length) throw new Error("No usable entries; leaving catalog unchanged");
    for (const entry of allEntries) {
      if (entry.demoId && !entriesById.has(entry.demoId)) delete entry.demoId;
    }
    linkOfficialDemos(allEntries);

    let priorReports = [];
    try { priorReports = JSON.parse(readFileSync(REPORT_PATH, "utf8")).sources ?? []; } catch {}
    const reports = new Map(priorReports.map((source) => [source.id, source]));
    if (previous.length) for (const row of db.prepare("SELECT * FROM sources").iterate()) {
      if (!reports.has(row.id)) reports.set(row.id, {
        id: row.id, name: row.name, group: row.source_group, groupLabel: row.group_label,
        homepage: row.homepage, license: row.license,
      });
    }
    for (const report of syncReports) {
      const prior = reports.get(report.id);
      if (report.supplement) {
        const { indexCount, selected, selectedItems, itemIssues, manifestUrl, revision, synced } = report;
        reports.set(report.id, {
          ...(prior ?? report), license: report.license, syncedThisRun: synced,
          supportSnapshot: { indexCount, selected, selectedItems, itemIssues, manifestUrl, revision, synced },
        });
      } else {
        reports.set(report.id, { ...report, supportSnapshot: prior?.supportSnapshot, syncedThisRun: report.synced });
      }
    }
    const totals = new Map();
    for (const entry of allEntries) {
      if (!totals.has(entry.sourceId)) totals.set(entry.sourceId, { synced: 0, bytes: 0 });
      const total = totals.get(entry.sourceId);
      total.synced++;
      total.bytes += entry.totalBytes;
    }
    const sourceReports = [...reports.values()].map((report) => ({
      ...report, ...(totals.get(report.id) ?? { synced: 0, bytes: 0 }),
    }));

    db.exec(`
    DROP TABLE IF EXISTS components_fts;
    DROP TABLE IF EXISTS components;
    DROP TABLE IF EXISTS sources;

    CREATE TABLE sources (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      source_group TEXT NOT NULL,
      group_label TEXT NOT NULL,
      homepage TEXT NOT NULL,
      license TEXT NOT NULL,
      synced_count INTEGER NOT NULL,
      total_bytes INTEGER NOT NULL
    );

    CREATE TABLE components (
      id TEXT PRIMARY KEY,
      source_id TEXT NOT NULL,
      source_name TEXT NOT NULL,
      source_group TEXT NOT NULL,
      name TEXT NOT NULL,
      slug TEXT NOT NULL,
      title TEXT NOT NULL,
      description TEXT NOT NULL,
      registry_type TEXT NOT NULL,
      kind TEXT NOT NULL,
      category TEXT NOT NULL,
      framework TEXT NOT NULL,
      source_only INTEGER NOT NULL DEFAULT 0,
      source_url TEXT NOT NULL DEFAULT '',
      tags_json TEXT NOT NULL,
      dependencies_json TEXT NOT NULL,
      registry_deps_json TEXT NOT NULL,
      files_json TEXT NOT NULL,
      demo_id TEXT,
      homepage TEXT NOT NULL,
      license TEXT NOT NULL,
      file_count INTEGER NOT NULL,
      total_bytes INTEGER NOT NULL,
      content_hash TEXT NOT NULL,
      pulled_at TEXT NOT NULL
    );

    CREATE INDEX idx_components_source ON components(source_id);
    CREATE INDEX idx_components_category ON components(category);
    CREATE INDEX idx_components_kind ON components(kind);
    CREATE INDEX idx_components_framework ON components(framework);

    CREATE VIRTUAL TABLE components_fts USING fts5(
      id UNINDEXED,
      search_text,
      tokenize = 'unicode61 remove_diacritics 2'
    );
  `);

  const insertSource = db.prepare(`
    INSERT INTO sources (id, name, source_group, group_label, homepage, license, synced_count, total_bytes)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const insertComp = db.prepare(`
    INSERT OR REPLACE INTO components (
      id, source_id, source_name, source_group, name, slug, title, description,
      registry_type, kind, category, framework, source_only, source_url,
      tags_json, dependencies_json, registry_deps_json, files_json, demo_id,
      homepage, license, file_count, total_bytes, content_hash, pulled_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const insertFts = db.prepare(`
    INSERT INTO components_fts (id, search_text) VALUES (?, ?)
  `);

    for (const s of sourceReports) {
      if (s.synced > 0) {
        insertSource.run(
          s.id,
          s.name,
          s.group,
          s.groupLabel,
          s.homepage,
          s.license,
          s.synced,
          s.bytes,
        );
      }
    }

    for (const e of allEntries) {
      insertComp.run(
        e.id,
        e.sourceId,
        e.sourceName,
        e.sourceGroup,
        e.name,
        e.slug,
        e.title,
        e.description,
        e.registryType,
        e.kind,
        e.category,
        e.framework,
        Number(e.sourceOnly === true),
        e.sourceUrl || "",
        JSON.stringify(e.tags || []),
        JSON.stringify(e.dependencies || []),
        JSON.stringify(e.registryDependencies || []),
        JSON.stringify(e.files || []),
        e.demoId || null,
        e.homepage || "",
        e.license || "",
        (e.files || []).length,
        e.totalBytes || 0,
        e.contentHash || "",
        e.pulledAt || new Date().toISOString(),
      );
      insertFts.run(e.id, buildSearchText(e));
    }
    db.exec("COMMIT");
    transaction = false;
    return { allEntries, sourceReports, pairedDemos: allEntries.filter((entry) => entry.demoId).length };
  } catch (err) {
    if (transaction) db.exec("ROLLBACK");
    throw err;
  } finally {
    db.close();
  }
}

async function main() {
  const startedAt = Date.now();
  mkdirSync(SOURCES_OUT_DIR, { recursive: true });

  console.log("=== UIUX-Agent Style Library Sync ===");
  console.log(`Target Vault: ${STYLE_LIB_DIR}`);

  const newEntries = [];
  const syncReports = [];
  const snapshots = readSnapshots();
  const allSources = [...REGISTRY_SOURCES, ...ARCHIVE_SOURCES];
  const known = new Set(["uiux-native", ...allSources.map(({ id }) => id)]);
  for (const id of filterSources ?? []) if (!known.has(id)) throw new Error(`Unknown source: ${id}`);
  for (const id of snapshots.keys()) if (filterSources && !filterSources.has(id)) throw new Error(`Snapshot source not selected: ${id}`);

  if (!filterSources || filterSources.has("uiux-native")) {
    const local = syncLocalNativeFixtures();
    syncReports.push(local.stats);
    newEntries.push(...local.entries);
  }
  const targets = allSources.filter((source) => (!filterSources || filterSources.has(source.id)) &&
    (source.indexUrl || snapshots.has(source.id)));
  for (const id of filterSources ?? []) {
    if (id !== "uiux-native" && !targets.some((source) => source.id === id)) {
      console.log(`  [KEEP] ${id} -> no --snapshot supplied; existing entries are untouched`);
    }
  }
  const results = await runPool(targets, 3, (source) => syncRegistrySource(source, snapshots.get(source.id)));
  for (const { stats, entries } of results) {
    syncReports.push(stats);
    newEntries.push(...entries);
  }

  // A filtered or failed refresh must never evict previously indexed components.
  const { allEntries, sourceReports, pairedDemos } = buildCatalogSqlite(newEntries, syncReports);

  const elapsedSec = ((Date.now() - startedAt) / 1000).toFixed(1);
  const totalBytes = allEntries.reduce((s, e) => s + (e.totalBytes || 0), 0);
  const activeSources = sourceReports.filter((s) => s.synced > 0);

  const report = {
    generatedAt: new Date().toISOString(),
    elapsedSeconds: Number(elapsedSec),
    activeSourceCount: activeSources.length,
    totalComponents: allEntries.length,
    pairedDemoCount: pairedDemos,
    totalBytes,
    totalMB: Number((totalBytes / (1024 * 1024)).toFixed(2)),
    byCategory: allEntries.reduce((acc, e) => {
      acc[e.category] = (acc[e.category] || 0) + 1;
      return acc;
    }, {}),
    byKind: allEntries.reduce((acc, e) => {
      acc[e.kind] = (acc[e.kind] || 0) + 1;
      return acc;
    }, {}),
    sources: sourceReports,
  };

  writeFileSync(REPORT_PATH, JSON.stringify(report, null, 2), "utf8");

  console.log("\n=== Sync Complete ===");
  console.log(
    `Sources: ${activeSources.length} active | Components: ${allEntries.length} | Paired demos: ${pairedDemos} | Size: ${report.totalMB} MB | Time: ${elapsedSec}s`,
  );
  console.log(`Catalog DB: ${CATALOG_DB_PATH}`);
  console.log(`Sync Report: ${REPORT_PATH}`);
}

main().catch((err) => {
  console.error("Sync failed:", err);
  process.exit(1);
});
