import {
  colosseumDioramaStyles,
  renderColosseumDioramaHtml,
} from "./studio-colosseum-diorama.js";

export const HERO_ASSET_FILES = [
  "poster-roman-monolith.png",
  "poster-reaction-blue.png",
  "poster-mobile-glass.png",
  "poster-prism-beam.png",
  "poster-halftone-wave.png",
  "poster-gold-medallion.png",
  "poster-tactile-monoliths.png",
  "poster-arch-blueprint.png",
  "cut-roman-column.png",
  "colosseum-facade-mask.png",
  "pedestal-column.png",
] as const;

export interface HeroTopSource {
  id: string;
  name: string;
  count: number;
}

export interface OpeningHeroOptions {
  totalComponents?: number;
  activeSources?: number;
  topSources?: HeroTopSource[];
}

function escapeHtml(value: unknown): string {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

const DEFAULT_TOP_SOURCES: HeroTopSource[] = [
  { id: "reactbits", name: "React Bits", count: 162 },
  { id: "shadcn", name: "shadcn/ui", count: 440 },
  { id: "magicui", name: "Magic UI", count: 165 },
  { id: "aceternity", name: "Aceternity UI", count: 190 },
  { id: "arcui", name: "Arc UI", count: 48 },
  { id: "beui", name: "beUI", count: 64 },
  { id: "cult-ui", name: "Cult UI", count: 72 },
  { id: "kokonutui", name: "KokonutUI", count: 96 },
  { id: "motion-primitives", name: "Motion Primitives", count: 42 },
  { id: "uiux-native", name: "OCULI 原生精选", count: 24 },
];

/** Styles for the baked.design-inspired OCULI 3D opening gallery and scroll-to-open reveal. */
export const openingHeroStyles = `
:root, :root[data-studio-appearance="porcelain"] {
  --hero-bg: #ffffff;
  --hero-pill-bg: rgb(241 241 239 / 88%);
  --hero-pill-hover: rgb(230 230 226 / 96%);
  --hero-pill-text: #18191b;
  --hero-pill-border: rgb(0 0 0 / 7%);
  --hero-cta-bg: #141517;
  --hero-cta-text: #ffffff;
  --hero-cta-shadow: 0 18px 42px rgb(0 0 0 / 24%), 0 4px 12px rgb(0 0 0 / 12%);
  --hero-card-bg: #f6f5f1;
  --hero-card-shadow: 0 12px 32px rgb(0 0 0 / 9%), 0 2px 8px rgb(0 0 0 / 5%);
  --hero-case-bg: #f6f6f4;
  --hero-case-border: rgb(0 0 0 / 7%);
  --hero-muted: #686d76;
}
:root[data-studio-appearance="dark"] {
  --hero-bg: #151618;
  --hero-pill-bg: rgb(35 37 41 / 86%);
  --hero-pill-hover: rgb(48 51 57 / 94%);
  --hero-pill-text: #f2f1ec;
  --hero-pill-border: rgb(255 255 255 / 10%);
  --hero-cta-bg: #f2f1ec;
  --hero-cta-text: #151618;
  --hero-cta-shadow: 0 18px 42px rgb(0 0 0 / 55%), 0 4px 14px rgb(0 0 0 / 35%);
  --hero-card-bg: #202226;
  --hero-card-shadow: 0 14px 34px rgb(0 0 0 / 42%), 0 2px 10px rgb(0 0 0 / 25%);
  --hero-case-bg: #1e2024;
  --hero-case-border: rgb(255 255 255 / 9%);
  --hero-muted: #a4a8b0;
}

html[data-hero-skipped="1"] #oculi-opening-hero {
  display: none !important;
}

#oculi-opening-hero.wh-hero {
  position: relative;
  height: 240svh;
  background: var(--hero-bg);
  z-index: 45;
  transition: background 180ms ease;
}
.wh-stage {
  position: sticky;
  top: 0;
  height: 100svh;
  overflow: hidden;
  background: var(--hero-bg);
  transition: background 180ms ease;
}

.wh-topnav {
  position: absolute;
  top: 18px;
  left: 20px;
  right: 20px;
  z-index: 20;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  pointer-events: none;
  transition: opacity 220ms ease;
}
.wh-topnav.fading { opacity: 0; }
.wh-nav-pills {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
  justify-content: flex-end;
  pointer-events: none;
}
.wh-pill {
  pointer-events: auto;
  display: inline-flex;
  align-items: center;
  gap: 7px;
  height: 33px;
  padding: 0 13px;
  border-radius: 9px;
  border: 1px solid var(--hero-pill-border);
  background: var(--hero-pill-bg);
  color: var(--hero-pill-text);
  font-size: 13px;
  font-weight: 500;
  line-height: 1;
  white-space: nowrap;
  cursor: pointer;
  backdrop-filter: blur(12px);
  -webkit-backdrop-filter: blur(12px);
  transition: background 150ms ease, transform 140ms ease, border-color 150ms ease;
}
.wh-pill:hover { background: var(--hero-pill-hover); }
.wh-pill:active { transform: scale(0.97); }
.wh-pill.is-brand { font-weight: 600; letter-spacing: 0.02em; }
.wh-pill.is-cta {
  background: var(--hero-cta-bg);
  color: var(--hero-cta-text);
  border-color: transparent;
  font-weight: 600;
}
.wh-pill.is-cta:hover { opacity: 0.9; background: var(--hero-cta-bg); }
.wh-logo-img {
  display: block;
  height: 18px;
  width: auto;
  object-fit: contain;
  filter: none;
  opacity: 0.92;
}
:root[data-studio-appearance="dark"] .wh-logo-img,
:root[data-studio-appearance="dark"] .wc.cut img.cut-ink {
  filter: invert(0.95) sepia(0.06) saturate(0.45);
}

.wh-world {
  position: absolute;
  inset: 0;
  z-index: 8;
  perspective: 1100px;
  perspective-origin: 50% 50%;
  overflow: hidden;
  contain: layout style;
}
${colosseumDioramaStyles}
.wh-world.is-culled * ,
.wh-stage.is-paused .wc * {
  animation-play-state: paused !important;
}

.wc {
  position: absolute;
  left: 50%;
  top: 50%;
  width: 250px;
  border-radius: 14px;
  overflow: hidden;
  background: var(--hero-card-bg);
  box-shadow: var(--hero-card-shadow);
  visibility: hidden;
  opacity: 0;
  will-change: transform, opacity;
  backface-visibility: hidden;
  transform-style: preserve-3d;
  cursor: pointer;
  text-decoration: none;
  color: inherit;
  border: 1px solid rgb(127 127 127 / 9%);
  user-select: none;
}
.wc:focus-visible { outline: 2px solid var(--studio-focus); outline-offset: 3px; }
.wc img.wc-photo {
  display: block;
  width: 100%;
  height: 100%;
  object-fit: cover;
  pointer-events: none;
}
.wc.cut {
  background: transparent !important;
  box-shadow: none !important;
  border-color: transparent !important;
  overflow: visible !important;
  border-radius: 0;
  display: grid;
  place-items: center;
}
.wc.cut img {
  display: block;
  max-width: 88%;
  max-height: 92%;
  width: auto;
  height: auto;
  object-fit: contain;
  pointer-events: none;
  filter: drop-shadow(0 16px 24px rgb(0 0 0 / 16%));
}
.wc.cut img.cut-ink {
  filter: none;
  max-width: 72%;
  max-height: 78%;
}

.wh-book {
  position: absolute;
  left: 50%;
  top: 0;
  z-index: 16;
  transform: translate(-50%, 372px);
  opacity: 0;
  display: inline-flex;
  align-items: center;
  gap: 10px;
  padding: 11px 22px 11px 18px;
  border-radius: 999px;
  background: var(--hero-cta-bg);
  color: var(--hero-cta-text);
  font-size: 14px;
  font-weight: 600;
  letter-spacing: -0.01em;
  box-shadow: var(--hero-cta-shadow);
  cursor: pointer;
  border: 0;
  white-space: nowrap;
  will-change: transform, opacity;
  transition: background 160ms ease, color 160ms ease;
}
.wh-book:hover { opacity: 0.94 !important; }
.wh-book[data-phase="colosseum"] { padding: 12px 28px; font-size: 15px; }
.wh-book[data-phase="colosseum"] .wh-mouse-svg { display: none; }
.wh-mouse-svg {
  display: block;
  flex: none;
}
.wh-mouse-wheel {
  transform-origin: center;
  animation: whWheelScroll 1.65s cubic-bezier(0.45, 0, 0.55, 1) infinite;
}
@keyframes whWheelScroll {
  0%   { transform: translateY(0); opacity: 0.95; }
  55%  { transform: translateY(5px); opacity: 0.28; }
  56%  { transform: translateY(-1px); opacity: 0; }
  100% { transform: translateY(0); opacity: 0.95; }
}

.wh-hint {
  position: absolute;
  left: 50%;
  bottom: 24px;
  z-index: 15;
  transform: translateX(-50%);
  padding: 8px 18px;
  border-radius: 999px;
  background: var(--hero-pill-bg);
  border: 1px solid var(--hero-pill-border);
  color: var(--hero-muted);
  font-size: 13px;
  font-weight: 500;
  backdrop-filter: blur(12px);
  -webkit-backdrop-filter: blur(12px);
  pointer-events: none;
  opacity: 0;
  transition: opacity 0.3s ease-out;
  white-space: nowrap;
}

.wh-chip {
  position: fixed;
  left: 0;
  top: 0;
  z-index: 47;
  padding: 6px 12px;
  border-radius: 999px;
  background: var(--hero-cta-bg);
  color: var(--hero-cta-text);
  font-size: 12px;
  font-weight: 550;
  letter-spacing: 0.01em;
  pointer-events: none;
  opacity: 0;
  transition: opacity 0.16s ease;
  white-space: nowrap;
  box-shadow: 0 10px 26px rgb(0 0 0 / 24%);
}
.wh-chip.on { opacity: 1; }

.wh-cases {
  position: absolute;
  left: 0;
  right: 0;
  bottom: 10px;
  height: 92px;
  z-index: 15;
  perspective: 1100px;
  perspective-origin: 50% 50%;
  opacity: 0;
  pointer-events: none;
  overflow: hidden;
  border-top: 1px solid color-mix(in srgb, var(--hero-pill-text) 14%, transparent);
  border-bottom: 1px solid color-mix(in srgb, var(--hero-pill-text) 14%, transparent);
  -webkit-mask-image: linear-gradient(90deg, transparent 0%, #000 6%, #000 94%, transparent 100%);
  mask-image: linear-gradient(90deg, transparent 0%, #000 6%, #000 94%, transparent 100%);
  will-change: transform, opacity;
}
.wh-case {
  position: absolute;
  left: 50%;
  top: 5px;
  width: 222px;
  height: 80px;
  border-radius: 1px;
  background: linear-gradient(180deg, #faf7f0 0%, #f1ece0 62%, #e8e1d2 100%);
  border: 1px solid rgb(24 25 27 / 20%);
  box-shadow:
    inset 0 1px 0 rgb(255 255 255 / 88%),
    inset 0 -1px 0 rgb(24 25 27 / 10%),
    0 5px 14px rgb(24 22 18 / 8%);
  padding: 9px 14px 8px;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  text-align: left;
  cursor: pointer;
  color: var(--hero-pill-text);
  backface-visibility: hidden;
  will-change: transform;
  transition: border-color 180ms ease, background 180ms ease, box-shadow 180ms ease;
}
:root[data-studio-appearance="dark"] .wh-case {
  background: linear-gradient(180deg, #1b1d22 0%, #15171b 64%, #101216 100%);
  border-color: rgb(232 223 206 / 18%);
  box-shadow:
    inset 0 1px 0 rgb(255 246 230 / 8%),
    inset 0 -1px 0 rgb(0 0 0 / 60%),
    0 8px 18px rgb(0 0 0 / 42%);
}
/* Double-line classical Roman incised groove */
.wh-case::before {
  content: "";
  position: absolute;
  inset: 4px;
  border: 0.75px solid color-mix(in srgb, var(--hero-pill-text) 14%, transparent);
  border-radius: 0;
  pointer-events: none;
  transition: border-color 180ms ease;
}
/* Rubricated cinnabar-red top index line revealed on hover/focus */
.wh-case::after {
  content: "";
  position: absolute;
  left: 4px;
  right: 4px;
  top: 4px;
  height: 1.5px;
  background: #9e3a2b;
  opacity: 0;
  pointer-events: none;
  transition: opacity 180ms ease;
}
:root[data-studio-appearance="dark"] .wh-case::after {
  background: #df8b6b;
}
.wh-case:hover,
.wh-case:focus-visible {
  outline: none;
  border-color: color-mix(in srgb, var(--hero-pill-text) 48%, transparent);
  background: linear-gradient(180deg, #ffffff 0%, #f6f2e8 64%, #eee8da 100%);
  box-shadow:
    inset 0 1px 0 rgb(255 255 255 / 95%),
    inset 0 -1px 0 rgb(24 25 27 / 12%),
    0 10px 22px rgb(24 22 18 / 13%);
}
:root[data-studio-appearance="dark"] .wh-case:hover,
:root[data-studio-appearance="dark"] .wh-case:focus-visible {
  border-color: rgb(232 223 206 / 44%);
  background: linear-gradient(180deg, #23262d 0%, #1b1e24 64%, #15171c 100%);
  box-shadow:
    inset 0 1px 0 rgb(255 246 230 / 13%),
    inset 0 -1px 0 rgb(0 0 0 / 65%),
    0 12px 24px rgb(0 0 0 / 56%);
}
.wh-case:hover::before,
.wh-case:focus-visible::before {
  border-color: color-mix(in srgb, var(--hero-pill-text) 28%, transparent);
}
.wh-case:hover::after,
.wh-case:focus-visible::after {
  opacity: 0.92;
}
.wh-case-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  font: 600 9px/1 ui-monospace, SFMono-Regular, Consolas, monospace;
  letter-spacing: 0.14em;
  color: var(--hero-muted);
}
.wh-case-num {
  font-family: Georgia, "Times New Roman", serif;
  font-weight: 700;
  font-size: 10px;
  letter-spacing: 0.12em;
  color: #9e3a2b;
  margin-left: 3px;
}
:root[data-studio-appearance="dark"] .wh-case-num {
  color: #df8b6b;
}
.wh-case-mark {
  font-size: 7px;
  line-height: 1;
  opacity: 0.45;
  transition: opacity 180ms ease, color 180ms ease;
}
.wh-case:hover .wh-case-mark,
.wh-case:focus-visible .wh-case-mark {
  opacity: 0.95;
  color: #9e3a2b;
}
:root[data-studio-appearance="dark"] .wh-case:hover .wh-case-mark,
:root[data-studio-appearance="dark"] .wh-case:focus-visible .wh-case-mark {
  color: #df8b6b;
}
.wh-case-word {
  margin: auto 0;
  text-align: left;
  font-family: Georgia, "Times New Roman", "Noto Serif SC", "Songti SC", serif;
  font-size: 14.5px;
  font-weight: 700;
  letter-spacing: 0.015em;
  color: var(--hero-pill-text);
  text-shadow: 0 1px 0 rgb(255 255 255 / 72%);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
:root[data-studio-appearance="dark"] .wh-case-word {
  text-shadow: 0 1px 2px rgb(0 0 0 / 55%);
}
.wh-case-meta {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding-top: 5px;
  border-top: 0.75px solid color-mix(in srgb, var(--hero-pill-text) 10%, transparent);
  font: 500 10px/1.1 ui-monospace, SFMono-Regular, Consolas, monospace;
  letter-spacing: 0.04em;
  color: var(--hero-muted);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.wh-case-go {
  transition: transform 180ms ease, color 180ms ease;
}
.wh-case:hover .wh-case-go,
.wh-case:focus-visible .wh-case-go {
  transform: translateX(2px);
  color: var(--hero-pill-text);
}

/* Pure CSS/SVG 60fps kinetic UI & editorial specimen cards */
.wc-art {
  width: 100%;
  height: 100%;
  position: relative;
  overflow: hidden;
  padding: 16px;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  box-sizing: border-box;
}
.wc-kicker {
  font: 600 9px/1 ui-monospace, SFMono-Regular, Consolas, monospace;
  letter-spacing: 0.12em;
  text-transform: uppercase;
  opacity: 0.62;
}
.wc-art-scanlines {
  background: #f8f7f2;
  color: #1c3df0;
  padding: 0;
}
.wc-scan-cols {
  position: absolute;
  inset: 0;
  display: grid;
  grid-template-columns: repeat(16, 1fr);
  gap: 3px;
  padding: 12px 10px;
  align-items: center;
}
.wc-scan-bar {
  height: 74%;
  border-radius: 2px;
  background: linear-gradient(180deg, transparent 0%, #2447ee 22%, #1836c7 50%, #2447ee 78%, transparent 100%);
  animation: wcScanPulse 3.2s ease-in-out infinite alternate;
  will-change: transform, opacity;
}
@keyframes wcScanPulse {
  0% { transform: scaleY(0.45); opacity: 0.52; }
  100% { transform: scaleY(1); opacity: 0.96; }
}

.wc-art-stoa {
  background: #1b1d1b;
  color: #f3f1ea;
}
.wc-stoa-bars {
  display: grid;
  grid-template-columns: repeat(5, 1fr);
  gap: 6px;
  height: 76%;
  align-items: end;
}
.wc-stoa-col {
  border-radius: 4px;
  background: linear-gradient(180deg, #e9e6dd, #78766e);
  animation: wcStoaWave 3.8s ease-in-out infinite alternate;
}
@keyframes wcStoaWave {
  0% { transform: scaleY(0.55); transform-origin: bottom; }
  100% { transform: scaleY(1); transform-origin: bottom; }
}

.wc-art-matrix {
  background: #fdfae6;
  color: #1f4de8;
  justify-content: center;
  align-items: center;
}
.wc-matrix-grid {
  display: grid;
  grid-template-columns: repeat(7, 16px);
  gap: 4px;
}
.wc-matrix-cell {
  width: 16px;
  height: 16px;
  border-radius: 2px;
  background: #2457f5;
  animation: wcMatrixBlink 2.8s ease-in-out infinite alternate;
}
.wc-matrix-cell.is-gold { background: #e6a817; }
.wc-matrix-cell.is-off { opacity: 0.08; animation: none; }
@keyframes wcMatrixBlink {
  0% { opacity: 0.35; transform: scale(0.86); }
  100% { opacity: 1; transform: scale(1); }
}

.wc-art-callouts {
  background: linear-gradient(160deg, #dde7f0, #f4efe6);
  color: #161a20;
}
.wc-callout-pill {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 5px 10px;
  border-radius: 999px;
  background: rgb(255 255 255 / 92%);
  font-size: 10px;
  font-weight: 600;
  box-shadow: 0 4px 12px rgb(0 0 0 / 8%);
  width: fit-content;
  animation: wcFloatY 3.6s ease-in-out infinite alternate;
}
@keyframes wcFloatY {
  0% { transform: translateY(-2px); }
  100% { transform: translateY(3px); }
}

.wc-art-type {
  background: #fbf8e8;
  color: #141517;
  justify-content: center;
}
.wc-type-display {
  font-family: Georgia, "Times New Roman", "Songti SC", serif;
  font-size: 26px;
  line-height: 1.08;
  letter-spacing: -0.03em;
  font-weight: 600;
}
.wc-type-display span { color: #2455cf; font-style: italic; }

.wc-art-orbit {
  background: #141720;
  color: #dbe6ff;
  align-items: center;
  justify-content: center;
}
.wc-orbit-ring {
  position: relative;
  width: 112px;
  height: 112px;
  border-radius: 999px;
  border: 1px dashed rgb(162 190 255 / 35%);
  display: grid;
  place-items: center;
  animation: wcSpin 14s linear infinite;
}
.wc-orbit-dot {
  position: absolute;
  top: -5px;
  left: 50%;
  width: 10px;
  height: 10px;
  margin-left: -5px;
  border-radius: 999px;
  background: #8bb1ff;
  box-shadow: 0 0 14px #8bb1ff;
}
@keyframes wcSpin {
  to { transform: rotate(360deg); }
}

.wc-art-prompt {
  background: #17181c;
  color: #f3f3f2;
}
.wc-prompt-bar {
  padding: 10px 12px;
  border-radius: 10px;
  background: #22242a;
  border: 1px solid rgb(255 255 255 / 11%);
  font-size: 11px;
  display: flex;
  align-items: center;
  justify-content: space-between;
}
.wc-prompt-cursor {
  display: inline-block;
  width: 6px;
  height: 13px;
  background: #8bb1ff;
  vertical-align: middle;
  animation: wcBlink 1.1s steps(2, end) infinite;
}
@keyframes wcBlink { 50% { opacity: 0; } }

.wc-art-ticker {
  background: #eff3fa;
  color: #191c22;
}
.wc-ticker-track {
  display: flex;
  gap: 8px;
  width: max-content;
  animation: wcMarquee 10s linear infinite;
}
.wc-ticker-tag {
  padding: 5px 10px;
  border-radius: 6px;
  background: #ffffff;
  border: 1px solid rgb(0 0 0 / 8%);
  font-size: 10px;
  font-weight: 600;
}
@keyframes wcMarquee {
  from { transform: translateX(0); }
  to { transform: translateX(-50%); }
}

.wc-art-pricing {
  background: #ffffff;
  color: #15171c;
}
.wc-art-bento {
  background: linear-gradient(145deg, #212530, #16181f);
  color: #f3f3f2;
}
.wc-art-switch {
  background: #f4f1ea;
  color: #191a1d;
}
.wc-art-sheet {
  background: #f5f2e9;
  color: #201f1b;
  border-color: rgb(0 0 0 / 10%);
}

@media (prefers-reduced-motion: reduce) {
  .wc *, .wh-mouse-wheel { animation: none !important; }
}
@media (max-width: 760px) {
  .wh-topnav { top: 12px; left: 12px; right: 12px; gap: 8px; }
  .wh-pill { height: 30px; padding: 0 10px; font-size: 12px; }
  .wh-hint { bottom: 16px; font-size: 12px; padding: 7px 14px; }
  .wh-book { padding: 12px 24px; font-size: 14px; }
}
.wh-pill-oss {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  text-decoration: none;
}
.wh-pill-oss-dot {
  width: 6px;
  height: 6px;
  border-radius: 999px;
  background: #22c55e;
  box-shadow: 0 0 0 3px rgb(34 197 94 / 20%);
  flex: none;
}
@media (max-width: 640px) {
  .wh-nav-pills { flex-wrap: nowrap; gap: 5px; }
  .wh-pill { height: 28px; padding: 0 9px; font-size: 11.5px; }
  .wh-pill-skip, .wh-topnav .wh-pill.is-cta, .wh-pill-oss .wh-pill-oss-label { display: none; }
}
`;

/** Renders the OCULI Studio opening 3D cylindrical dome hero section above the workstation header. */
export function renderOpeningHeroHtml(options: OpeningHeroOptions): string {
  const totalComponents = options.totalComponents ?? 20749;
  const activeSources = options.activeSources ?? 85;
  const topSources =
    options.topSources && options.topSources.length >= 6
      ? options.topSources.slice(0, 10)
      : DEFAULT_TOP_SOURCES;

  const payloadJson = JSON.stringify({
    totalComponents,
    activeSources,
    topSources,
  }).replace(/</g, "\\u003c");

  return `
  <section id="oculi-opening-hero" class="wh-hero" aria-label="OCULI 组件穹顶开屏展厅">
    <div id="wh-stage" class="wh-stage">
      <nav id="wh-topnav" class="wh-topnav" aria-label="开屏快捷导航">
        <button type="button" onclick="replayOpeningHero()" class="wh-pill is-brand" aria-label="OCULI 品牌首页">
          <img src="/studio-assets/oculi-logo.png" alt="" class="wh-logo-img" decoding="async" />
          <span>oculi.studio</span>
        </button>
        <div class="wh-nav-pills">
          <a href="https://github.com/lozehq/uiux-agent" target="_blank" rel="noopener noreferrer" class="wh-pill wh-pill-oss" aria-label="已正式开源 · 访问 GitHub 仓库" title="已正式开源 · github.com/lozehq/uiux-agent">
            <span class="wh-pill-oss-dot" aria-hidden="true"></span>
            <svg width="13" height="13" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27s1.36.09 2 .27c1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.01 8.01 0 0 0 16 8c0-4.42-3.58-8-8-8Z"/></svg>
            <span class="wh-pill-oss-label">已开源</span>
          </a>
          <button type="button" onclick="openWorkbenchAtlas()" class="wh-pill">全部分类</button>
          <button id="wh-hero-appearance" type="button" onclick="setStudioAppearance(document.documentElement.dataset.studioAppearance === 'dark' ? 'porcelain' : 'dark')" class="wh-pill">深色展厅</button>
          <button type="button" onclick="setOpeningHeroSkipped(true)" class="wh-pill wh-pill-skip">跳过开屏</button>
          <button type="button" onclick="enterStudioWorkbench()" class="wh-pill is-cta">进入样式库</button>
        </div>
      </nav>

      <div id="wh-world" class="wh-world" aria-hidden="true"></div>

      ${renderColosseumDioramaHtml()}

      <div id="wh-cases" class="wh-cases" aria-label="精选组件库入口"></div>

      <button id="wh-book" type="button" data-phase="dome" class="wh-book" aria-label="向下滚动探索">
        <svg class="wh-mouse-svg" width="16" height="24" viewBox="0 0 16 24" fill="none" aria-hidden="true">
          <rect x="1.25" y="1.25" width="13.5" height="21.5" rx="6.75" stroke="currentColor" stroke-width="1.6"/>
          <rect class="wh-mouse-wheel" x="7" y="5.5" width="2" height="5" rx="1" fill="currentColor"/>
        </svg>
        <span id="wh-book-label">向下滚动探索</span>
      </button>

      <div id="wh-hint" class="wh-hint" aria-hidden="true">移动视角以环顾四周</div>

      <div id="wh-chip" class="wh-chip" role="status" aria-live="off"></div>
    </div>
    <script id="oculi-hero-data" type="application/json">${payloadJson}</script>
  </section>`;
}
