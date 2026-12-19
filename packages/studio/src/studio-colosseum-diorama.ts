/**
 * Interactive 14-Portal Roman Colosseum Architectural Diorama.
 * Combines a carved real-stone foreground facade mask (`colosseum-facade-mask.png`)
 * with 14 recessed exhibition chambers containing miniature sculpted Roman pedestals
 * (`pedestal-column.png`) and live animated UI/brand/category specimens behind the arches.
 */

export interface ColosseumPortalSpec {
  id: string;
  tier: 1 | 2 | 3;
  code: string;
  title: string;
  subtitle: string;
  badge: string;
  accent: string;
  specimen:
    | "orb"
    | "slash"
    | "spark"
    | "stack"
    | "card3d"
    | "aurora"
    | "pulse"
    | "glyph"
    | "geo"
    | "toggle"
    | "input"
    | "ai"
    | "bento"
    | "atlas";
  actionType: "source" | "category" | "atlas";
  actionValue: string;
  leftPct: number;
  topPct: number;
  widthPct: number;
  heightPct: number;
  centerXPct: number;
  centerYPct: number;
}

export const COLOSSEUM_PORTALS: readonly ColosseumPortalSpec[] = [
  // Tier 3 — Corinthian Gallery (4 Flagship Open-Source Brands)
  {
    id: "t3-a",
    tier: 3,
    code: "III · A",
    title: "React Bits",
    subtitle: "物理微交互、3D 穹顶与创意着色器组件库",
    badge: "420+ 组件",
    accent: "#e8c074",
    specimen: "orb",
    actionType: "source",
    actionValue: "reactbits",
    leftPct: 31.439,
    topPct: 35.513,
    widthPct: 3.864,
    heightPct: 10.128,
    centerXPct: 33.371,
    centerYPct: 40.577,
  },
  {
    id: "t3-b",
    tier: 3,
    code: "III · B",
    title: "shadcn/ui",
    subtitle: "现代无障碍原语与多主题设计系统基座",
    badge: "410+ 组件",
    accent: "#e5e1d8",
    specimen: "slash",
    actionType: "source",
    actionValue: "shadcn",
    leftPct: 38.864,
    topPct: 34.615,
    widthPct: 4.773,
    heightPct: 11.026,
    centerXPct: 41.25,
    centerYPct: 40.128,
  },
  {
    id: "t3-c",
    tier: 3,
    code: "III · C",
    title: "Magic UI",
    subtitle: "流光边框、动态光束与高转化落地页动效",
    badge: "258 组件",
    accent: "#c8b6ff",
    specimen: "spark",
    actionType: "source",
    actionValue: "magicui",
    leftPct: 46.894,
    topPct: 34.103,
    widthPct: 5.379,
    heightPct: 11.538,
    centerXPct: 49.583,
    centerYPct: 39.872,
  },
  {
    id: "t3-d",
    tier: 3,
    code: "III · D",
    title: "Aceternity UI",
    subtitle: "3D 透视卡片、聚光灯与沉浸式交互舞台",
    badge: "精选品牌",
    accent: "#8ec5ff",
    specimen: "stack",
    actionType: "source",
    actionValue: "aceternity",
    leftPct: 55.227,
    topPct: 34.103,
    widthPct: 5.227,
    heightPct: 12.051,
    centerXPct: 57.841,
    centerYPct: 40.128,
  },

  // Tier 2 — Ionic Gallery (5 High-Craft Visual & Motion Styles)
  {
    id: "t2-a",
    tier: 2,
    code: "II · A",
    title: "卡片与 3D 展示",
    subtitle: "3D 视差倾斜卡片、聚光灯边框与 Bento 展台",
    badge: "1,269 项",
    accent: "#f0c47a",
    specimen: "card3d",
    actionType: "category",
    actionValue: "cards-showcase",
    leftPct: 30.682,
    topPct: 56.538,
    widthPct: 4.47,
    heightPct: 13.974,
    centerXPct: 32.917,
    centerYPct: 63.526,
  },
  {
    id: "t2-b",
    tier: 2,
    code: "II · B",
    title: "背景与光影特效",
    subtitle: "极光网格、WebGL 粒子着色器与空间光影画布",
    badge: "927 项",
    accent: "#82d4c8",
    specimen: "aurora",
    actionType: "category",
    actionValue: "backgrounds-fx",
    leftPct: 38.106,
    topPct: 56.667,
    widthPct: 5.379,
    heightPct: 13.59,
    centerXPct: 40.795,
    centerYPct: 63.462,
  },
  {
    id: "t2-c",
    tier: 2,
    code: "II · C",
    title: "微交互与动效",
    subtitle: "物理弹簧过渡、指针跟随与状态形变微动效",
    badge: "941 项",
    accent: "#ebb97e",
    specimen: "pulse",
    actionType: "category",
    actionValue: "motion-micro",
    leftPct: 46.288,
    topPct: 56.282,
    widthPct: 5.985,
    heightPct: 13.333,
    centerXPct: 49.28,
    centerYPct: 62.949,
  },
  {
    id: "t2-d",
    tier: 2,
    code: "II · D",
    title: "文字动效与排版",
    subtitle: "逐字解码动画、流体渐变标题与弹性数字翻牌",
    badge: "426 项",
    accent: "#f5e3be",
    specimen: "glyph",
    actionType: "category",
    actionValue: "text-motion",
    leftPct: 55.227,
    topPct: 55.641,
    widthPct: 5.53,
    heightPct: 13.974,
    centerXPct: 57.992,
    centerYPct: 62.628,
  },
  {
    id: "t2-e",
    tier: 2,
    code: "II · E",
    title: "图标与创意图形",
    subtitle: "路径描边动效图标、几何图章与矢量装饰件",
    badge: "1,042 项",
    accent: "#b7ccf8",
    specimen: "geo",
    actionType: "category",
    actionValue: "icons-graphics",
    leftPct: 64.015,
    topPct: 55.897,
    widthPct: 5.227,
    heightPct: 13.718,
    centerXPct: 66.629,
    centerYPct: 62.756,
  },

  // Tier 1 — Doric Grand Portals (5 Core Component Categories & Full Atlas)
  {
    id: "t1-a",
    tier: 1,
    code: "I · A",
    title: "按钮与开关控制",
    subtitle: "悬停流光按钮、磁吸控件、切换开关与触发器",
    badge: "2,535 项",
    accent: "#e8be72",
    specimen: "toggle",
    actionType: "category",
    actionValue: "buttons-controls",
    leftPct: 30.53,
    topPct: 80.256,
    widthPct: 4.621,
    heightPct: 15.128,
    centerXPct: 32.841,
    centerYPct: 87.821,
  },
  {
    id: "t1-b",
    tier: 1,
    code: "I · B",
    title: "表单与输入选择",
    subtitle: "智能补全、日历选择器、OTP 与光束输入框",
    badge: "1,549 项",
    accent: "#a6d4ff",
    specimen: "input",
    actionType: "category",
    actionValue: "forms-inputs",
    leftPct: 37.955,
    topPct: 80.128,
    widthPct: 5.53,
    heightPct: 15.513,
    centerXPct: 40.72,
    centerYPct: 87.885,
  },
  {
    id: "t1-c",
    tier: 1,
    code: "I · C",
    title: "AI 原生与 Agent",
    subtitle: "流式对话线程、推理轨迹、Prompt 输入与工作台",
    badge: "924 项",
    accent: "#f4c977",
    specimen: "ai",
    actionType: "category",
    actionValue: "ai-agent",
    leftPct: 46.288,
    topPct: 79.872,
    widthPct: 5.985,
    heightPct: 15.769,
    centerXPct: 49.28,
    centerYPct: 87.756,
  },
  {
    id: "t1-d",
    tier: 1,
    code: "I · D",
    title: "页面区块与布局",
    subtitle: "整段 Hero 首屏、特性 Bento 与商业定价区块",
    badge: "551 项",
    accent: "#c7d6e8",
    specimen: "bento",
    actionType: "category",
    actionValue: "blocks-layouts",
    leftPct: 55.455,
    topPct: 79.872,
    widthPct: 5.379,
    heightPct: 15.769,
    centerXPct: 58.144,
    centerYPct: 87.756,
  },
  {
    id: "t1-e",
    tier: 1,
    code: "I · E",
    title: "全部分类图谱",
    subtitle: "展开全部 18 个语义分类与 85 个开源组件库",
    badge: "18 类 · 85 库",
    accent: "#f2e2b6",
    specimen: "atlas",
    actionType: "atlas",
    actionValue: "all",
    leftPct: 64.167,
    topPct: 79.872,
    widthPct: 5.227,
    heightPct: 15.769,
    centerXPct: 66.78,
    centerYPct: 87.756,
  },
];

function escapeAttr(v: string): string {
  return v
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function renderSpecimenGlyph(kind: ColosseumPortalSpec["specimen"]): string {
  switch (kind) {
    case "orb":
      return `<svg viewBox="0 0 40 40" class="cs-svg cs-spin" fill="none"><circle cx="20" cy="20" r="13" stroke="currentColor" stroke-width="1.3" stroke-dasharray="3 3"/><circle cx="20" cy="7" r="3" fill="currentColor"/><circle cx="20" cy="20" r="4.5" fill="currentColor" opacity="0.85"/></svg>`;
    case "slash":
      return `<svg viewBox="0 0 40 40" class="cs-svg" fill="none"><rect x="6" y="7" width="28" height="26" rx="6" stroke="currentColor" stroke-width="1.4" opacity="0.65"/><path d="M23 13L15 27M27 17L21 27" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/></svg>`;
    case "spark":
      return `<svg viewBox="0 0 40 40" class="cs-svg cs-pulse" fill="none"><path d="M20 5L23.5 16.5L35 20L23.5 23.5L20 35L16.5 23.5L5 20L16.5 16.5Z" fill="currentColor" opacity="0.92"/></svg>`;
    case "stack":
      return `<svg viewBox="0 0 40 40" class="cs-svg cs-tilt" fill="none"><rect x="9" y="9" width="22" height="14" rx="3" stroke="currentColor" stroke-width="1.4" opacity="0.45"/><rect x="7" y="14" width="26" height="15" rx="3.5" fill="currentColor" fill-opacity="0.22" stroke="currentColor" stroke-width="1.5"/></svg>`;
    case "card3d":
      return `<svg viewBox="0 0 40 40" class="cs-svg cs-tilt" fill="none"><path d="M8 13L20 7L32 13L20 19Z" fill="currentColor" opacity="0.85"/><path d="M8 20L20 26L32 20" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/><path d="M8 26L20 32L32 26" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" opacity="0.65"/></svg>`;
    case "aurora":
      return `<svg viewBox="0 0 40 40" class="cs-svg cs-pulse" fill="none"><circle cx="20" cy="20" r="12" fill="currentColor" opacity="0.25"/><path d="M7 23C12 13 18 28 24 16C28 10 31 19 34 15" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/><path d="M8 28C15 21 21 31 32 22" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" opacity="0.7"/></svg>`;
    case "pulse":
      return `<svg viewBox="0 0 40 40" class="cs-svg cs-pulse" fill="none"><circle cx="20" cy="20" r="14" stroke="currentColor" stroke-width="1.2" opacity="0.35"/><circle cx="20" cy="20" r="9" stroke="currentColor" stroke-width="1.5" opacity="0.68"/><circle cx="20" cy="20" r="4" fill="currentColor"/></svg>`;
    case "glyph":
      return `<span class="cs-glyph">Aa</span>`;
    case "geo":
      return `<svg viewBox="0 0 40 40" class="cs-svg cs-spin" fill="none"><polygon points="20,6 34,20 20,34 6,20" stroke="currentColor" stroke-width="1.5" fill="currentColor" fill-opacity="0.16"/><polygon points="20,12 28,20 20,28 12,20" stroke="currentColor" stroke-width="1.2"/></svg>`;
    case "toggle":
      return `<svg viewBox="0 0 40 40" class="cs-svg" fill="none"><rect x="6" y="13" width="28" height="14" rx="7" fill="currentColor" fill-opacity="0.2" stroke="currentColor" stroke-width="1.6"/><circle class="cs-knob" cx="27" cy="20" r="4.8" fill="currentColor"/></svg>`;
    case "input":
      return `<svg viewBox="0 0 40 40" class="cs-svg" fill="none"><rect x="5" y="14" width="30" height="12" rx="6" stroke="currentColor" stroke-width="1.5" fill="currentColor" fill-opacity="0.14"/><path d="M11 20h10" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/><line class="cs-blink" x1="24" y1="17" x2="24" y2="23" stroke="currentColor" stroke-width="1.6"/></svg>`;
    case "ai":
      return `<svg viewBox="0 0 40 40" class="cs-svg cs-pulse" fill="none"><path d="M5 20C9 12 14.5 9 20 9C25.5 9 31 12 35 20C31 28 25.5 31 20 31C14.5 31 9 28 5 20Z" stroke="currentColor" stroke-width="1.6" fill="currentColor" fill-opacity="0.14"/><circle cx="20" cy="20" r="5" fill="currentColor"/></svg>`;
    case "bento":
      return `<svg viewBox="0 0 40 40" class="cs-svg" fill="none"><rect x="7" y="8" width="14" height="11" rx="2.5" fill="currentColor" opacity="0.85"/><rect x="23" y="8" width="10" height="11" rx="2.5" stroke="currentColor" stroke-width="1.4"/><rect x="7" y="21" width="10" height="11" rx="2.5" stroke="currentColor" stroke-width="1.4"/><rect x="19" y="21" width="14" height="11" rx="2.5" fill="currentColor" opacity="0.45"/></svg>`;
    case "atlas":
      return `<svg viewBox="0 0 40 40" class="cs-svg cs-spin" fill="none"><circle cx="20" cy="20" r="13" stroke="currentColor" stroke-width="1.4" stroke-dasharray="2.5 2.5"/><path d="M20 8V32M8 20H32" stroke="currentColor" stroke-width="1.2" opacity="0.65"/><circle cx="20" cy="20" r="3.5" fill="currentColor"/></svg>`;
  }
}

export const colosseumDioramaStyles = `
.wh-colosseum {
  position: absolute;
  inset: 0;
  z-index: 10;
  perspective: 1300px;
  perspective-origin: 50% 45%;
  overflow: hidden;
  pointer-events: none;
  opacity: 0;
  will-change: opacity, transform;
}
.wh-colo-aura {
  position: absolute;
  inset: 0;
  background: radial-gradient(76% 70% at 50% 44%, #f8f4ea 0%, rgb(248 244 234 / 38%) 58%, transparent 86%);
  pointer-events: none;
}
:root[data-studio-appearance="dark"] .wh-colo-aura {
  background: radial-gradient(74% 68% at 50% 44%, #1d1f23 0%, rgb(29 31 35 / 42%) 58%, transparent 86%);
}
.wh-draft-frame {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  pointer-events: none;
  color: rgb(24 25 27 / 20%);
}
:root[data-studio-appearance="dark"] .wh-draft-frame {
  color: rgb(242 241 236 / 16%);
}
.wh-draft-compass {
  position: absolute;
  left: 50%;
  top: 43%;
  width: min(760px, 68vw);
  height: min(760px, 68vw);
  pointer-events: none;
  transform: translate(-50%, -50%);
  color: rgb(24 25 27 / 11%);
  will-change: transform;
}
:root[data-studio-appearance="dark"] .wh-draft-compass {
  color: rgb(242 241 236 / 10%);
}

/* Large Centered Interactive 14-Portal Colosseum Vessel (exact 1320:780 aspect) */
.wh-colo-diorama {
  position: absolute;
  left: 50%;
  top: 41.5%;
  width: min(980px, 84vw, calc((100svh - 235px) * 1.692));
  aspect-ratio: 1320 / 780;
  transform: translate(-50%, -50%);
  transform-style: preserve-3d;
  --colo-shx: 20px;
  --colo-shy: 24px;
  --px: 0px;
  --py: 0px;
  will-change: transform, opacity;
  transition: filter 240ms ease;
}
.wh-colo-diorama.is-diving {
  transition: transform 380ms cubic-bezier(0.22, 1, 0.36, 1), opacity 320ms ease;
}

/* Layer 0: 14 Recessed Arch Chambers BEHIND the carved travertine facade */
.colo-portals-back {
  position: absolute;
  inset: 0;
  z-index: 1;
  pointer-events: none;
}
.colo-chamber {
  position: absolute;
  overflow: hidden;
  border-radius: 50% 50% 2px 2px / 28% 28% 2px 2px;
  background: radial-gradient(88% 72% at 50% 18%, color-mix(in srgb, var(--p-accent) 24%, #211f1b) 0%, #141311 66%, #0b0b0a 100%);
  box-shadow: inset 0 6px 14px rgb(0 0 0 / 72%), inset 0 0 8px rgb(0 0 0 / 60%);
  transition: background 240ms ease, box-shadow 240ms ease;
}
.colo-beam {
  position: absolute;
  inset: -4% -12% 16%;
  background: radial-gradient(62% 70% at 50% 12%, color-mix(in srgb, var(--p-accent) 52%, #ffffff) 0%, color-mix(in srgb, var(--p-accent) 16%, transparent) 54%, transparent 82%);
  opacity: 0.32;
  transition: opacity 260ms ease, transform 260ms ease;
  pointer-events: none;
}
.colo-chamber[data-sweep="1"] .colo-beam {
  opacity: 0.72;
}
.colo-chamber[data-active="1"] {
  background: radial-gradient(92% 76% at 50% 18%, color-mix(in srgb, var(--p-accent) 46%, #2a251d) 0%, #1a1814 66%, #0d0d0c 100%);
  box-shadow: inset 0 3px 10px rgb(0 0 0 / 50%), inset 0 0 14px color-mix(in srgb, var(--p-accent) 45%, transparent);
}
.colo-chamber[data-active="1"] .colo-beam {
  opacity: 1;
  transform: scale(1.1);
}

/* Interior 2.5D parallax container: Roman Column Pedestal + Floating UI Specimen */
.colo-chamber-inner {
  position: absolute;
  inset: -6%;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: flex-end;
  transform: translate3d(var(--px, 0px), var(--py, 0px), 0);
  will-change: transform;
}
.colo-specimen {
  position: relative;
  z-index: 2;
  width: 62%;
  aspect-ratio: 1 / 1;
  margin-bottom: -6%;
  display: grid;
  place-items: center;
  color: color-mix(in srgb, var(--p-accent) 82%, #ffffff);
  filter: drop-shadow(0 0 8px color-mix(in srgb, var(--p-accent) 58%, transparent));
  transform: translateY(0) scale(0.88);
  opacity: 0.84;
  transition: transform 280ms cubic-bezier(0.16, 1, 0.3, 1), opacity 220ms ease, filter 220ms ease;
  animation: coloSpecimenFloat 3.6s ease-in-out infinite alternate;
}
.colo-chamber[data-sweep="1"] .colo-specimen {
  opacity: 1;
  transform: translateY(-2px) scale(0.96);
}
.colo-chamber[data-active="1"] .colo-specimen {
  opacity: 1;
  transform: translateY(-5px) scale(1.12);
  filter: drop-shadow(0 0 14px color-mix(in srgb, var(--p-accent) 95%, #ffffff));
}
.colo-pedestal {
  position: relative;
  z-index: 1;
  width: 66%;
  height: auto;
  display: block;
  margin-bottom: -2%;
  filter: brightness(0.86) contrast(1.06) drop-shadow(0 -2px 6px rgb(0 0 0 / 55%));
  transform: translateY(3px);
  transition: transform 280ms cubic-bezier(0.16, 1, 0.3, 1), filter 220ms ease;
}
.colo-chamber[data-sweep="1"] .colo-pedestal {
  filter: brightness(0.98) contrast(1.06) drop-shadow(0 -3px 8px color-mix(in srgb, var(--p-accent) 28%, rgb(0 0 0 / 55%)));
}
.colo-chamber[data-active="1"] .colo-pedestal {
  transform: translateY(-2px) scale(1.04);
  filter: brightness(1.12) contrast(1.08) drop-shadow(0 -4px 12px color-mix(in srgb, var(--p-accent) 55%, transparent));
}

.cs-svg { width: 100%; height: 100%; display: block; }
.cs-glyph {
  font-family: Georgia, "Times New Roman", serif;
  font-size: clamp(11px, 1.35vw, 17px);
  font-weight: 700;
  line-height: 1;
  letter-spacing: -0.04em;
}
.cs-spin { animation: coloSlowSpin 14s linear infinite; }
.cs-pulse { animation: coloSoftPulse 2.6s ease-in-out infinite alternate; }
.cs-tilt { animation: coloGentleTilt 3.4s ease-in-out infinite alternate; }
.cs-knob { animation: coloToggleSlide 2.8s ease-in-out infinite alternate; }
.cs-blink { animation: wcBlink 1.1s steps(2, end) infinite; }

@keyframes coloSpecimenFloat {
  from { translate: 0 1px; }
  to   { translate: 0 -2.5px; }
}
@keyframes coloSlowSpin { to { transform: rotate(360deg); } }
@keyframes coloSoftPulse {
  from { transform: scale(0.9); opacity: 0.78; }
  to   { transform: scale(1.08); opacity: 1; }
}
@keyframes coloGentleTilt {
  from { transform: rotate(-6deg) translateY(1px); }
  to   { transform: rotate(6deg) translateY(-2px); }
}
@keyframes coloToggleSlide {
  from { transform: translateX(-12px); }
  to   { transform: translateX(0); }
}

/* Layer 1: Foreground Real Stone Archway Mask (physically occludes edges of chambers) */
.colo-mask-img {
  position: relative;
  z-index: 2;
  display: block;
  width: 100%;
  height: 100%;
  object-fit: contain;
  pointer-events: none;
  user-select: none;
  filter: drop-shadow(var(--colo-shx) var(--colo-shy) 20px rgb(24 22 18 / 22%));
  transition: filter 240ms ease;
}
.wh-colo-diorama.has-focus .colo-mask-img {
  filter: brightness(0.90) contrast(1.04) drop-shadow(var(--colo-shx) var(--colo-shy) 20px rgb(24 22 18 / 28%));
}
:root[data-studio-appearance="dark"] .colo-mask-img {
  filter: brightness(0.88) contrast(1.08) drop-shadow(var(--colo-shx) var(--colo-shy) 26px rgb(0 0 0 / 72%));
}
:root[data-studio-appearance="dark"] .wh-colo-diorama.has-focus .colo-mask-img {
  filter: brightness(0.76) contrast(1.12) drop-shadow(var(--colo-shx) var(--colo-shy) 28px rgb(0 0 0 / 82%));
}

/* Layer 2: Interactive Archway Hit Targets */
.colo-hitboxes {
  position: absolute;
  inset: 0;
  z-index: 3;
  pointer-events: none;
}
.colo-hitbox {
  position: absolute;
  border-radius: 50% 50% 4px 4px / 30% 30% 4px 4px;
  border: 1px solid transparent;
  background: transparent;
  cursor: pointer;
  padding: 0;
  transition: border-color 180ms ease, box-shadow 220ms ease;
}
.colo-hitbox:hover,
.colo-hitbox:focus-visible {
  outline: none;
  border-color: color-mix(in srgb, var(--p-accent) 72%, #ffffff);
  box-shadow: 0 0 18px color-mix(in srgb, var(--p-accent) 36%, transparent);
}

/* Architectural Curatorial Hover Plaque (matching poster-roman-monolith drafting style) */
.wh-portal-card {
  position: fixed;
  left: 0;
  top: 0;
  z-index: 48;
  width: 248px;
  padding: 13px 14px 12px;
  border-radius: 10px;
  background: color-mix(in srgb, var(--hero-card-bg) 94%, transparent);
  border: 1px solid color-mix(in srgb, var(--hero-pill-text) 18%, transparent);
  backdrop-filter: blur(16px);
  -webkit-backdrop-filter: blur(16px);
  box-shadow: 0 20px 44px rgb(0 0 0 / 18%);
  color: var(--hero-pill-text);
  pointer-events: none;
  opacity: 0;
  visibility: hidden;
  will-change: transform, opacity;
  transition: opacity 170ms ease, visibility 170ms ease;
}
.wh-portal-card::before {
  content: "";
  position: absolute;
  inset: 4px;
  border: 0.75px solid color-mix(in srgb, var(--hero-pill-text) 11%, transparent);
  border-radius: 6px;
  pointer-events: none;
}
.wh-portal-card.on {
  opacity: 1;
  visibility: visible;
}
.wpc-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  font: 600 9.5px/1.2 ui-monospace, SFMono-Regular, Consolas, monospace;
  letter-spacing: 0.1em;
  color: var(--hero-muted);
}
.wpc-badge {
  padding: 2px 7px;
  border-radius: 999px;
  background: var(--hero-pill-bg);
  border: 1px solid var(--hero-pill-border);
  color: var(--hero-pill-text);
}
.wpc-body {
  display: flex;
  align-items: center;
  gap: 11px;
  margin-top: 9px;
}
.wpc-thumb {
  position: relative;
  flex: none;
  width: 48px;
  height: 58px;
  border-radius: 24px 24px 4px 4px;
  overflow: hidden;
  background: radial-gradient(88% 72% at 50% 20%, color-mix(in srgb, var(--wpc-accent, #e8c074) 40%, #24211c) 0%, #141311 72%);
  border: 1px solid color-mix(in srgb, var(--wpc-accent, #e8c074) 45%, transparent);
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: flex-end;
}
.wpc-thumb-spec {
  width: 24px;
  height: 24px;
  margin-bottom: -2px;
  color: color-mix(in srgb, var(--wpc-accent, #e8c074) 85%, #ffffff);
  display: grid;
  place-items: center;
}
.wpc-thumb-ped {
  width: 30px;
  height: auto;
  display: block;
}
.wpc-info {
  min-width: 0;
  display: grid;
  gap: 4px;
}
.wpc-title {
  font-size: 14px;
  font-weight: 700;
  letter-spacing: -0.02em;
  color: var(--hero-pill-text);
  line-height: 1.2;
}
.wpc-desc {
  font-size: 11.5px;
  line-height: 1.45;
  color: var(--hero-muted);
}
.wpc-foot {
  margin-top: 9px;
  padding-top: 7px;
  border-top: 1px dashed color-mix(in srgb, var(--hero-pill-text) 12%, transparent);
  display: flex;
  align-items: center;
  justify-content: space-between;
  font: 600 10.5px/1.2 ui-monospace, SFMono-Regular, Consolas, monospace;
  color: var(--hero-pill-text);
}

@media (prefers-reduced-motion: reduce) {
  .colo-specimen, .cs-spin, .cs-pulse, .cs-tilt, .cs-knob, .cs-blink { animation: none !important; }
}
@media (max-width: 760px) {
  .wh-colo-diorama { width: min(620px, 95vw); top: 44%; }
}
`;

export function renderColosseumDioramaHtml(): string {
  const chambersHtml = COLOSSEUM_PORTALS.map(
    (p) => `
          <div class="colo-chamber" data-portal-id="${p.id}" style="left:${p.leftPct}%;top:${p.topPct}%;width:${p.widthPct}%;height:${p.heightPct}%;--p-accent:${p.accent}">
            <div class="colo-beam" aria-hidden="true"></div>
            <div class="colo-chamber-inner">
              <div class="colo-specimen" aria-hidden="true">${renderSpecimenGlyph(p.specimen)}</div>
              <img class="colo-pedestal" src="/studio-assets/hero/pedestal-column.png" alt="" decoding="async" />
            </div>
          </div>`,
  ).join("");

  const hitboxesHtml = COLOSSEUM_PORTALS.map(
    (p) => `
          <button
            type="button"
            class="colo-hitbox"
            data-portal-id="${p.id}"
            data-portal-tier="${p.tier}"
            data-portal-code="${escapeAttr(p.code)}"
            data-portal-title="${escapeAttr(p.title)}"
            data-portal-sub="${escapeAttr(p.subtitle)}"
            data-portal-badge="${escapeAttr(p.badge)}"
            data-portal-accent="${p.accent}"
            data-portal-specimen="${p.specimen}"
            data-action-type="${p.actionType}"
            data-action-value="${escapeAttr(p.actionValue)}"
            data-cx="${p.centerXPct}"
            data-cy="${p.centerYPct}"
            style="left:${p.leftPct}%;top:${p.topPct}%;width:${p.widthPct}%;height:${p.heightPct}%;--p-accent:${p.accent}"
            aria-label="${escapeAttr(`拱门 ${p.code} · ${p.title}（${p.badge}）— ${p.subtitle}`)}"
          ></button>`,
  ).join("");

  return `
      <div id="wh-colosseum" class="wh-colosseum" aria-label="罗马斗兽场 14 扇交互式组件展窗">
        <div id="wh-colo-aura" class="wh-colo-aura" aria-hidden="true"></div>
        <svg class="wh-draft-frame" viewBox="0 0 1280 800" preserveAspectRatio="none" fill="none" stroke="currentColor" stroke-width="0.9" aria-hidden="true">
          <rect x="24" y="56" width="1232" height="718" rx="8" />
          <path d="M640 48v16M640 766v16M16 400h16M1248 400h16M336 56v9M944 56v9M336 765v9M944 765v9" />
          <g stroke-width="0.85">
            <path d="M42 74h16M50 66v16"/><circle cx="50" cy="74" r="5"/>
            <path d="M1222 74h16M1230 66v16"/><circle cx="1230" cy="74" r="5"/>
            <path d="M42 756h16M50 748v16"/><circle cx="50" cy="756" r="5"/>
            <path d="M1222 756h16M1230 748v16"/><circle cx="1230" cy="756" r="5"/>
          </g>
        </svg>
        <svg id="wh-draft-compass" class="wh-draft-compass" viewBox="0 0 400 400" fill="none" stroke="currentColor" stroke-width="0.8" aria-hidden="true">
          <circle cx="200" cy="200" r="184" stroke-dasharray="4 6" />
          <circle cx="200" cy="200" r="142" stroke-dasharray="2 8" />
          <circle cx="200" cy="200" r="96" />
          <path d="M200 8v384M8 200h384" stroke-dasharray="3 7" />
        </svg>

        <div id="wh-colo-diorama" class="wh-colo-diorama">
          <div class="colo-portals-back" aria-hidden="true">${chambersHtml}
          </div>
          <img class="colo-mask-img" src="/studio-assets/hero/colosseum-facade-mask.png" alt="OCULI 罗马斗兽场交互展台" decoding="async" />
          <div id="wh-colo-hitboxes" class="colo-hitboxes">${hitboxesHtml}
          </div>
        </div>
      </div>

      <div id="wh-portal-card" class="wh-portal-card" role="status" aria-live="polite">
        <div class="wpc-head">
          <span id="wpc-code">ARCH III · A</span>
          <span id="wpc-badge" class="wpc-badge">420+ 组件</span>
        </div>
        <div class="wpc-body">
          <div class="wpc-thumb" aria-hidden="true">
            <div id="wpc-thumb-spec" class="wpc-thumb-spec"></div>
            <img class="wpc-thumb-ped" src="/studio-assets/hero/pedestal-column.png" alt="" decoding="async" />
          </div>
          <div class="wpc-info">
            <div id="wpc-title" class="wpc-title">React Bits</div>
            <div id="wpc-desc" class="wpc-desc">物理微交互与创意动效</div>
          </div>
        </div>
        <div class="wpc-foot">
          <span id="wpc-tier-label">CORINTHIAN GALLERY</span>
          <span>点击穿门进入 →</span>
        </div>
      </div>`;
}
