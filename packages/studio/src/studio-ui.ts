import { indexStyles } from "./studio-index-styles.js";
import { openingHeroStyles, renderOpeningHeroHtml, type HeroTopSource } from "./studio-opening-hero.js";
import { VENDOR_CACHE_TAG } from "./vendor-bundler.js";

/** Renders the OCULI Style Library shell and its component preview inspector. */
export function renderStudioHtml(options: {
  useLocalTailwind: boolean;
  indexTotals?: { totalComponents: number; activeSources: number; topSources?: HeroTopSource[] };
}): string {
  const tailwindTag = options.useLocalTailwind
    ? `<script src="/vendor/tailwindcss-browser.js?v=${VENDOR_CACHE_TAG}"></script>`
    : `<script src="https://cdn.jsdelivr.net/npm/@tailwindcss/browser@4"></script>`;


  const libraryShortcut = ([id, name]: string[]) => `<button type="button" data-source="${id}" onclick="setSourceFilter(this.dataset.source); if (matchMedia('(max-width:760px)').matches) this.closest('details')?.removeAttribute('open')" aria-pressed="false">${name}</button>`;
  const extraLibraries = [["aceternity", "Aceternity"], ["kokonutui", "Kokonut UI"], ["cossui", "Coss UI"], ["promptkit", "Prompt Kit"]];

  return `<!doctype html>
<html lang="zh-CN" data-studio-appearance="porcelain">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>OCULI · 样式库</title>
  <link rel="icon" type="image/png" href="/favicon.png" />
  <script>
    const studioAppearanceKey = "uiux.studio.appearance";
    const studioSkipHeroKey = "oculi.studio.skipHero";
    try {
      const savedAppearance = localStorage.getItem(studioAppearanceKey);
      if (savedAppearance === "dark" || savedAppearance === "porcelain") {
        document.documentElement.dataset.studioAppearance = savedAppearance;
      }
      if (localStorage.getItem(studioSkipHeroKey) === "1") {
        document.documentElement.dataset.heroSkipped = "1";
      }
      if (localStorage.getItem("oculi.studio.hideOssBanner") === "1") {
        document.documentElement.dataset.ossBannerHidden = "1";
      }
    } catch {}
  </script>
  ${tailwindTag}
  <style>
    :root {
      color-scheme: dark;
      --studio-bg: #191a1c;
      --studio-surface: #222325;
      --studio-raised: #292a2d;
      --studio-inset: #1c1d1f;
      --studio-hover: #323437;
      --studio-border: #393b3f;
      --studio-border-strong: #53565c;
      --studio-text: #f3f3f2;
      --studio-secondary: #d1d3d7;
      --studio-muted: #b0b4bb;
      --studio-accent: #a2beff;
      --studio-focus: #8bb1ff;
      --studio-primary: #efefed;
      --studio-primary-hover: #d4d6d9;
      --studio-on-primary: #191b1f;
      --studio-selected: #3a3d41;
      --studio-selected-edge: #858991;
      --studio-positive: #9be0b9;
      --studio-positive-bg: #23352e;
      --studio-negative: #ffabab;
      --studio-negative-bg: #3d2a2c;
      --studio-warning: #f2cb8b;
      --studio-warning-bg: #382e21;
      --studio-scroll: #55585e;
      --studio-scrim: rgb(0 0 0 / 66%);
      --studio-shadow: 0 10px 32px rgb(0 0 0 / 25%);
      --studio-overlay-shadow: 0 24px 72px rgb(0 0 0 / 38%);
      --studio-header-height: 60px;
      --ease-spring: cubic-bezier(0.22, 1, 0.36, 1);
    }
    :root[data-studio-appearance="porcelain"] {
      color-scheme: light;
      --studio-bg: #f0f1f3;
      --studio-surface: #fff;
      --studio-raised: #fafbfc;
      --studio-inset: #f5f6f8;
      --studio-hover: #eceef1;
      --studio-border: #d9dde3;
      --studio-border-strong: #aeb5c0;
      --studio-text: #191c22;
      --studio-secondary: #404752;
      --studio-muted: #58616e;
      --studio-accent: #234db5;
      --studio-focus: #2455cf;
      --studio-primary: #1e2127;
      --studio-primary-hover: #363c46;
      --studio-on-primary: #fff;
      --studio-selected: #e5e8ed;
      --studio-selected-edge: #838d9b;
      --studio-positive: #1d6447;
      --studio-positive-bg: #e8f3ed;
      --studio-negative: #a52838;
      --studio-negative-bg: #f9ebed;
      --studio-warning: #78511a;
      --studio-warning-bg: #fbf0de;
      --studio-scroll: #aeb5c0;
      --studio-scrim: rgb(28 34 44 / 47%);
      --studio-shadow: 0 10px 32px rgb(31 44 65 / 9%);
      --studio-overlay-shadow: 0 24px 72px rgb(31 44 65 / 19%);
    }
    *, *::before, *::after { box-sizing: border-box; }
    html, body {
      margin: 0;
      background: var(--studio-bg);
      color: var(--studio-text);
      font-family: Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif;
      -webkit-font-smoothing: antialiased;
      text-rendering: optimizeLegibility;
      accent-color: var(--studio-accent);
    }
    html { scrollbar-width: thin; scrollbar-color: var(--studio-scroll) transparent; }
    :where(.gallery-sidebar, .insp-settings, .insp-stage, .code-pre, #cmd-results) {
      scrollbar-width: thin;
      scrollbar-color: var(--studio-scroll) transparent;
    }
    iframe { color-scheme: light dark; }
    ::placeholder { color: var(--studio-muted); opacity: 1; }
    :is(button, a, input, select, textarea, summary, pre[tabindex], #gallery-heading):focus-visible,
    input:focus-visible + .arc-switch {
      outline: 2px solid var(--studio-focus);
      outline-offset: 2px;
    }
    .studio-text { color: var(--studio-text); }
    .studio-secondary { color: var(--studio-secondary); }
    .studio-muted { color: var(--studio-muted); }
    .studio-accent { color: var(--studio-accent); }
    .studio-positive { color: var(--studio-positive); }
    .studio-warning { color: var(--studio-warning); }
    .studio-panel { background: var(--studio-surface); border-color: var(--studio-border); }
    .studio-raised { background: var(--studio-raised); border-color: var(--studio-border); }
    .studio-inset { background: var(--studio-inset); border-color: var(--studio-border); }
    .studio-line { border-color: var(--studio-border); }
    .studio-toolbar { background: var(--studio-raised); border-bottom: 1px solid var(--studio-border); }
    .studio-scrim { background: var(--studio-scrim); }
    .studio-popup { border: 1px solid var(--studio-border-strong); background: var(--studio-surface); box-shadow: var(--studio-overlay-shadow); }
    .studio-badge {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      border: 1px solid var(--studio-border);
      border-radius: 5px;
      padding: 2px 6px;
      background: var(--studio-inset);
      color: var(--studio-secondary);
      font-size: 10px;
      line-height: 1.25;
    }
    .studio-badge[data-tone="success"] { color: var(--studio-positive); background: var(--studio-positive-bg); }
    .studio-badge[data-tone="warn"] { color: var(--studio-warning); background: var(--studio-warning-bg); }
    .studio-notice { color: var(--studio-warning); background: var(--studio-warning-bg); border-bottom: 1px solid var(--studio-border); }
    .studio-muted-hover:hover { color: var(--studio-text); }

    .studio-btn, .insp-action {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 6px;
      min-height: var(--button-height, 34px);
      padding: var(--button-padding, 5px 10px);
      border: 1px solid var(--studio-border-strong);
      border-radius: 8px;
      background: var(--studio-surface);
      color: var(--studio-text);
      font-size: var(--button-size, 12px);
      font-weight: 600;
      line-height: 1.25;
      cursor: pointer;
      transition: background-color 150ms ease, border-color 150ms ease, transform 150ms var(--ease-spring);
    }
    .studio-btn:hover:not(:disabled), .insp-action:hover:not(:disabled) { background: var(--studio-hover); }
    .studio-btn:active:not(:disabled), .insp-action:active:not(:disabled) { transform: scale(0.98); }
    .studio-btn:disabled, .insp-action:disabled { opacity: 0.48; cursor: not-allowed; }
    :is(.studio-btn, .insp-action).is-primary:not([aria-pressed="true"]) {
      color: var(--studio-on-primary);
      background: var(--studio-primary);
      border-color: var(--studio-primary);
    }
    :is(.studio-btn, .insp-action).is-primary:not([aria-pressed="true"]):hover:not(:disabled) {
      background: var(--studio-primary-hover);
      border-color: var(--studio-primary-hover);
    }
    .studio-btn.is-quiet { border-color: transparent; background: transparent; color: var(--studio-secondary); }
    .studio-btn.is-compact { --button-height: 28px; --button-padding: 3px 8px; --button-size: 11px; }
    .studio-btn.is-icon, .insp-icon-action { width: var(--button-height, 34px); padding-inline: 0; }
    .studio-btn.studio-delete:hover:not(:disabled) { background: var(--studio-negative-bg); color: var(--studio-negative); }
    .studio-btn.is-emphasis { --button-height: 40px; --button-padding: 8px 14px; }
    :is(.studio-btn, .insp-action, .studio-option)[aria-pressed="true"] {
      color: var(--studio-text);
      background: var(--studio-selected);
      border-color: var(--studio-selected-edge);
    }
    :is(.studio-btn, .insp-action, .studio-option)[aria-pressed="true"]:hover:not(:disabled) { background: var(--studio-selected); }
    .studio-btn svg, .insp-action svg { flex: none; }
    .studio-field, .insp-input {
      min-width: 0;
      border: 1px solid var(--studio-border-strong);
      background: var(--studio-inset);
      color: var(--studio-text);
      transition: border-color 150ms ease;
    }
    :is(.studio-field, .insp-input):focus { border-color: var(--studio-focus); }
    .studio-option {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 6px;
      width: 100%;
      min-height: 30px;
      padding: 4px 8px;
      border: 1px solid transparent;
      border-radius: 7px;
      color: var(--studio-secondary);
      font-size: 12px;
      text-align: left;
      cursor: pointer;
    }
    .studio-option:hover { background: var(--studio-hover); color: var(--studio-text); }
    .studio-select-card {
      min-width: 0;
      display: block;
      padding: 8px;
      border-radius: 7px;
      text-align: left;
    }
    .studio-swatches { display: inline-flex; align-items: center; gap: 2px; flex: none; }
    .studio-swatches i { width: 7px; height: 10px; border-radius: 2px; box-shadow: inset 0 0 0 1px rgb(125 125 125 / 45%); }

    /* Arc sliding controls retain their motion without restyling the preview. */
    .arc-segmented {
      position: relative;
      display: inline-flex;
      align-items: center;
      gap: 2px;
      padding: 3px;
      border-radius: 9px;
      border: 1px solid var(--studio-border);
      background: var(--studio-inset);
      isolation: isolate;
    }
    .arc-segmented-glider {
      position: absolute;
      inset: 3px auto 3px 3px;
      z-index: 0;
      border: 1px solid var(--studio-selected-edge);
      border-radius: 6px;
      background: var(--studio-selected);
      transition: transform 240ms var(--ease-spring), width 240ms var(--ease-spring);
      pointer-events: none;
    }
    .arc-segmented:not([data-positioned]) .arc-segmented-glider { visibility: hidden; }
    .arc-segmented-btn {
      position: relative;
      z-index: 1;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 6px;
      min-height: 29px;
      padding: 4px 9px;
      border: 1px solid transparent;
      border-radius: 6px;
      background: transparent;
      font-size: 12px;
      font-weight: 600;
      color: var(--studio-muted);
      cursor: pointer;
      white-space: nowrap;
    }
    .arc-segmented-btn[data-active="true"], .arc-segmented-btn:hover { color: var(--studio-text); }
    .arc-segmented:not([data-positioned]) .arc-segmented-btn[data-active="true"] {
      background: var(--studio-selected);
      border-color: var(--studio-selected-edge);
    }
    .arc-switch {
      position: relative;
      display: inline-flex;
      align-items: center;
      flex: none;
      width: 32px;
      height: 18px;
      border-radius: 999px;
      background: var(--studio-inset);
      border: 1px solid var(--studio-selected-edge);
      transition: background-color 150ms ease;
    }
    .arc-switch::after {
      content: "";
      width: 12px;
      height: 12px;
      border-radius: 100%;
      background: var(--studio-muted);
      transform: translateX(2px);
      transition: transform 200ms var(--ease-spring);
    }
    input:checked + .arc-switch { background: var(--studio-primary); border-color: var(--studio-primary); }
    input:checked + .arc-switch::after { transform: translateX(16px); background: var(--studio-on-primary); }

    #studio-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      min-height: var(--studio-header-height);
      padding: 8px clamp(12px, 2vw, 28px);
      gap: 8px 16px;
      border-bottom: 1px solid var(--studio-border);
      background: var(--studio-surface);
    }
    .studio-header-left, .studio-header-tools, .studio-header-actions { display: flex; align-items: center; }
    .studio-header-left { gap: clamp(10px, 2.2vw, 32px); min-width: 0; }
    .studio-header-tools { gap: 12px; flex: none; }
    .studio-header-actions { gap: 6px; }
    .studio-brand { display: flex; align-items: center; gap: 8px; text-align: left; cursor: pointer; flex: none; }
    .studio-mark {
      display: grid;
      place-items: center;
      width: auto;
      height: 32px;
      background: transparent;
      color: inherit;
    }
    .studio-logo-img {
      display: block;
      height: 30px;
      width: auto;
      object-fit: contain;
      filter: invert(0.95) sepia(0.06) saturate(0.45);
    }
    :root[data-studio-appearance="porcelain"] .studio-logo-img {
      filter: none;
      opacity: 0.92;
    }
    .studio-brand-label { color: var(--studio-text); font-size: 14px; font-weight: 730; letter-spacing: -0.035em; white-space: nowrap; }
    .studio-appearance-label { color: var(--studio-muted); font-size: 11px; }
    .studio-kbd {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      min-width: 20px;
      height: 19px;
      padding: 0 5px;
      border-radius: 4px;
      border: 1px solid var(--studio-border);
      background: var(--studio-inset);
      color: var(--studio-muted);
      font: 10px/1 ui-monospace, SFMono-Regular, monospace;
    }
    .command-option { border: 1px solid transparent; }
    .command-option[aria-selected="true"] {
      background: var(--studio-selected);
      color: var(--studio-text);
      border-color: var(--studio-selected-edge);
    }
    .gallery-sidebar {
      top: var(--studio-header-height);
      max-height: calc(100dvh - var(--studio-header-height));
      scrollbar-gutter: stable;
    }
    .gallery-sidebar .gallery-filter-toggle, .gallery-filter-actions { display: none; }
    .gallery-filters, .gallery-filter-options { display: grid; gap: 16px; }
    #search-input::-webkit-search-cancel-button { display: none; }
    .gallery-overview {
      display: grid;
      grid-template-columns: minmax(0, 1fr) auto;
      align-items: end;
      gap: 16px 24px;
      padding: clamp(16px, 2.2vw, 26px);
      border: 1px solid var(--studio-border);
      border-radius: 12px;
      background: var(--studio-surface);
    }
    .studio-eyebrow { font-size: 10px; font-weight: 650; letter-spacing: 0.12em; color: var(--studio-muted); }
    .gallery-metrics { display: flex; gap: 16px; margin: 0; }
    .gallery-metrics > div { min-width: 74px; border-inline-start: 1px solid var(--studio-border); padding-inline-start: 12px; }
    .gallery-metrics dt { color: var(--studio-muted); font-size: 11px; white-space: nowrap; }
    .gallery-metrics dd { margin: 0; font-weight: 690; font-size: 18px; font-variant-numeric: tabular-nums; letter-spacing: -0.04em; }
    .card-preview-stage { overflow: hidden; background: var(--studio-inset); }
    .card-preview-stage iframe { display: block; width: 100%; height: 100%; border: 0; }
    .gallery-card {
      min-width: 0;
      border: 1px solid var(--studio-border);
      border-radius: 12px;
      background: var(--studio-surface);
      transition: border-color 150ms ease;
    }
    .gallery-card:hover, .gallery-card:focus-within { border-color: var(--studio-border-strong); }
    #gallery-heading { scroll-margin-top: calc(var(--studio-header-height) + 12px); }
    #gallery-heading, #active-filter-chips { overflow-wrap: anywhere; }
    .studio-title-link:hover { color: var(--studio-accent); }
    .studio-skeleton { background: var(--studio-hover); }

    .toast-viewport { position: fixed; right: 16px; bottom: 20px; z-index: 70; width: min(352px, calc(100vw - 32px)); pointer-events: none; }
    .toast-stack { display: flex; flex-direction: column; gap: 8px; }
    .toast-card {
      pointer-events: auto;
      display: flex;
      align-items: center;
      gap: 10px;
      padding: 11px 14px;
      border-radius: 10px;
      border: 1px solid var(--studio-border-strong);
      background: var(--studio-surface);
      box-shadow: var(--studio-shadow);
      font-size: 12px;
      line-height: 1.45;
      animation: toast-in 240ms var(--ease-spring);
      transition: transform 200ms var(--ease-spring), opacity 180ms ease;
    }
    .toast-card.leaving { opacity: 0; transform: translateY(8px) scale(0.98); }
    @keyframes toast-in { from { opacity: 0; transform: translateY(12px) scale(0.97); } }
    .modal-shell-animate { animation: modal-pop 220ms var(--ease-spring); }
    @keyframes modal-pop { from { opacity: 0; transform: scale(0.985) translateY(6px); } }
    .code-pre { font-family: ui-monospace, "Cascadia Code", Menlo, Consolas, monospace; tab-size: 2; }
    .insp-stage.is-framed iframe { border-radius: 8px; }

    /* Component inspector */
    .insp-shell {
      width: min(100%, 1560px);
      height: 100%;
      display: flex;
      flex-direction: column;
      overflow: hidden;
      border: 1px solid var(--studio-border-strong);
      border-radius: 14px;
      background: var(--studio-bg);
      box-shadow: var(--studio-overlay-shadow);
    }
    .insp-header {
      display: grid;
      grid-template-columns: minmax(0, 1fr) auto auto;
      grid-template-areas: "title actions close";
      align-items: center;
      gap: 12px;
      padding: 14px 16px;
      border-bottom: 1px solid var(--studio-border);
      background: var(--studio-surface);
    }
    .insp-heading { grid-area: title; min-width: 0; }
    .insp-actions { grid-area: actions; display: flex; align-items: center; flex-wrap: wrap; gap: 6px; }
    #insp-close-btn { grid-area: close; justify-self: end; }
    .insp-action { --button-height: 32px; --button-padding: 4px 8px; white-space: nowrap; }
    .insp-icon-action { padding-inline: 0; }
    .insp-body { flex: 1; min-height: 0; overflow: hidden; }
    .insp-layout {
      display: grid;
      grid-template-columns: minmax(0, 1fr) clamp(272px, 23vw, 328px);
      grid-template-rows: minmax(0, 1fr);
      height: 100%;
      min-height: 0;
      padding: 10px;
      gap: 10px;
    }
    .insp-stage {
      position: relative;
      display: flex;
      min-width: 0;
      overflow: auto;
      border: 1px solid var(--studio-border);
      border-radius: 10px;
      background: var(--studio-inset);
    }
    .insp-frame-fit { display: flex; min-width: 0; width: 100%; overflow: clip; }
    .insp-stage iframe {
      flex: none;
      display: block;
      width: 100%;
      height: calc(100% / var(--insp-frame-scale, 1));
      margin-inline: auto;
      border: 0;
      transform-origin: top left;
      transform: scale(var(--insp-frame-scale, 1));
    }
    .insp-stage.is-framed { padding: 10px; }
    .insp-stage-loading {
      position: absolute;
      inset: 0;
      display: grid;
      place-items: center;
      color: var(--studio-secondary);
      background: var(--studio-inset);
      font-size: 12px;
      pointer-events: none;
    }
    .insp-settings {
      min-width: 0;
      min-height: 0;
      overflow: auto;
      overscroll-behavior: contain;
      border: 1px solid var(--studio-border);
      border-radius: 10px;
      background: var(--studio-surface);
    }
    .insp-section { padding: 14px; }
    .insp-section + .insp-section { border-top: 1px solid var(--studio-border); }
    .insp-section-title { color: var(--studio-text); font-size: 13px; font-weight: 670; margin: 0; }
    .insp-section-top, .insp-field-row { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 6px; }
    .insp-section-top { margin-bottom: 12px; }
    .insp-field { min-width: 0; padding-block: 10px; border-bottom: 1px solid var(--studio-border); color: var(--studio-secondary); font-size: 12px; }
    .insp-field:first-child { padding-top: 0; }
    .insp-field:last-child { border-bottom: 0; padding-bottom: 0; }
    .insp-field-description { margin-top: 3px; color: var(--studio-muted); font-size: 11px; line-height: 1.45; }
    .insp-value { color: var(--studio-text); font-family: ui-monospace, monospace; font-variant-numeric: tabular-nums; }
    .insp-input { width: 100%; min-height: 34px; margin-top: 6px; padding: 6px 8px; border-radius: 7px; }
    .insp-range { width: 100%; margin-top: 5px; cursor: pointer; }
    .insp-palettes { display: flex; flex-wrap: wrap; gap: 5px; margin-top: 8px; }
    .insp-palette { --button-size: 11px; --button-height: 30px; --button-padding: 4px 6px; }
    .insp-swatch { display: inline-flex; overflow: hidden; border-radius: 3px; }
    .insp-swatch i { width: 7px; height: 11px; }
    .insp-custom-colors { margin-top: 8px; color: var(--studio-secondary); }
    .insp-custom-colors summary { width: fit-content; cursor: pointer; }
    .insp-custom-colors input { width: 42px; height: 30px; margin-top: 5px; cursor: pointer; }
    .insp-device-tabs { display: flex; }
    .insp-device-tabs .arc-segmented-btn { flex: 1; padding-inline: 4px; }
    :is(.arc-segmented, .arc-segmented-btn, .studio-btn, .studio-badge, .gallery-overview, .insp-action, .insp-layout, .insp-stage-loading).hidden { display: none; }

    @media (max-width: 980px) {
      #view-gallery { flex-direction: column; }
    }
    @media (max-width: 820px) {
      .insp-layout { display: block; overflow-y: auto; overscroll-behavior: contain; }
      .insp-stage { height: clamp(235px, 42dvh, 440px); }
      .insp-settings { margin-top: 10px; overflow: visible; }
      .insp-header { grid-template-columns: minmax(0, 1fr) auto; grid-template-areas: "title close" "actions actions"; gap: 8px; padding: 10px 12px; }
      #cmd-shortcut { display: none; }
    }
    @media (max-width: 760px) {
      :root { --studio-header-height: 96px; }
      #studio-header { flex-wrap: wrap; }
      .studio-header-left, .studio-header-tools { width: 100%; justify-content: space-between; gap: 8px; }
    }
    @media (max-width: 640px) {
      .studio-replay-btn { display: none; }
      .studio-header-actions .studio-btn { min-width: 36px; }
      #insp-fw-badge { display: none; }
      .gallery-overview { grid-template-columns: minmax(0, 1fr); gap: 13px; }
      .gallery-metrics { gap: 14px; }
      .gallery-metrics > div { display: flex; flex-direction: row-reverse; align-items: baseline; gap: 5px; border-inline-start: 0; padding-inline-start: 0; }
      .gallery-metrics dd { font-size: 15px; }
      .insp-action { --button-height: 34px; }
    }
    @media (prefers-reduced-motion: reduce) {
      .toast-card, .modal-shell-animate { animation: none; }
      .arc-segmented-glider, .arc-switch, .arc-switch::after, .toast-card, .studio-btn, .insp-action { transition: none; }
      .studio-btn:active:not(:disabled), .insp-action:active:not(:disabled) { transform: none; }
    }
    @media (forced-colors: active) {
      html, :where(.gallery-sidebar, .insp-settings, .insp-stage, .code-pre, #cmd-results) { scrollbar-color: auto; }
      :is(.studio-btn, .studio-option, .insp-action)[aria-pressed="true"], .arc-segmented-glider, .command-option[aria-selected="true"] { border-color: Highlight; }
      .arc-switch::after { background: ButtonText; forced-color-adjust: none; }
    }
    ${indexStyles}
    ${openingHeroStyles}
  </style>
  <script type="module">
    const compactIndex = matchMedia('(max-width:760px)');
    function sizeLibraryMenu() { document.querySelector('.source-more').open = !compactIndex.matches; }
    compactIndex.addEventListener('change', sizeLibraryMenu);
    sizeLibraryMenu();
    const finePointer = matchMedia("(pointer:fine) and (hover:hover) and (prefers-reduced-motion:no-preference)");
    function enhanceIndex() { if (finePointer.matches) import("/studio-assets/index-feature.mjs").catch(() => {}); }
    finePointer.addEventListener("change", enhanceIndex);
    enhanceIndex();
  </script>
  <script type="module" src="/studio-assets/opening-hero.mjs?v=11"></script>
</head>
<body class="min-h-screen flex flex-col relative">
  ${renderOpeningHeroHtml(options.indexTotals ?? {})}
  <header id="studio-header" class="sticky top-0 z-40">
    <div class="studio-header-left">
      <button id="studio-brand-btn" type="button" onclick="scrollToWorkbenchTop(true)" aria-label="OCULI 样式库" class="studio-brand">
        <span class="studio-mark" aria-hidden="true">
          <img src="/studio-assets/oculi-logo.png" alt="" class="studio-logo-img" decoding="async" />
        </span>
        <span class="studio-brand-label">OCULI</span>
        <span id="hdr-stats" class="sr-only"></span>
      </button>
      <span class="studio-badge">样式库</span>
    </div>
    <div class="studio-header-tools">
      <div class="flex items-center gap-2">
        <span class="studio-appearance-label" aria-hidden="true">外观</span>
        <div id="studio-appearance" class="arc-segmented" role="group" aria-label="工作台外观">
          <div class="arc-segmented-glider" aria-hidden="true"></div>
          <button type="button" data-appearance="porcelain" data-active="true" aria-pressed="true" onclick="setStudioAppearance('porcelain')" class="arc-segmented-btn">瑞士瓷白</button>
          <button type="button" data-appearance="dark" aria-pressed="false" onclick="setStudioAppearance('dark')" class="arc-segmented-btn">深色</button>
        </div>
      </div>
      <div class="studio-header-actions">
        <a id="hdr-github-link" href="https://github.com/lozehq/uiux-agent" target="_blank" rel="noopener noreferrer" aria-label="GitHub 开源仓库" title="已正式开源 · github.com/lozehq/uiux-agent" class="studio-btn is-quiet is-compact studio-gh-btn">
          <svg aria-hidden="true" class="w-3.5 h-3.5" viewBox="0 0 16 16" fill="currentColor"><path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27s1.36.09 2 .27c1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.01 8.01 0 0 0 16 8c0-4.42-3.58-8-8-8Z"/></svg>
          <span class="hidden sm:inline">GitHub</span>
        </a>
        <button id="btn-replay-hero" type="button" onclick="replayOpeningHero()" aria-label="重播开屏穹顶" title="重播开屏穹顶" class="studio-btn is-quiet is-compact studio-replay-btn">重播开屏</button>
        <button type="button" onclick="openCommandPalette()" aria-label="打开命令面板" aria-keyshortcuts="Control+K Meta+K" title="打开命令面板" class="studio-btn" id="btn-open-command">
          <svg aria-hidden="true" class="w-3.5 h-3.5" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><circle cx="11" cy="11" r="7.5"/><path d="M21 21l-4.8-4.8"/></svg>
          <span class="hidden lg:inline">快速检索</span>
          <kbd id="cmd-shortcut" class="studio-kbd">Ctrl K</kbd>
        </button>
      </div>
    </div>
  </header>

  <!-- VIEW 1: GALLERY WORKSPACE -->
  <div id="view-gallery" class="relative z-10 flex-1 flex flex-col min-h-0">
    <div id="gallery-drawer-backdrop" class="gallery-drawer-backdrop" onclick="toggleGalleryFilters(document.getElementById('btn-filter-toggle'), false)" aria-hidden="true"></div>
    <aside id="gallery-sidebar" data-expanded="false" aria-label="检索与筛选" class="gallery-sidebar flex flex-col overflow-y-auto">
      <div class="side-caption">
        <span>高级筛选 <small>FILTERS</small></span>
        <button type="button" onclick="toggleGalleryFilters(document.getElementById('btn-filter-toggle'), false)" aria-label="关闭筛选抽屉" class="studio-btn is-quiet is-compact is-icon">
          <svg aria-hidden="true" class="w-3.5 h-3.5" fill="none" stroke="currentColor" stroke-width="2.2" viewBox="0 0 24 24"><path stroke-linecap="round" d="M18 6L6 18M6 6l12 12"/></svg>
        </button>
      </div>

      <div id="gallery-filter-panel" class="gallery-filters flex-1">
        <div class="gallery-filter-options">
          <div class="space-y-2.5">
            <div class="studio-eyebrow px-1">组件类型</div>
            <div class="flex flex-wrap gap-1.5" id="kind-pills" role="group" aria-label="组件类型">
              <button type="button" data-kind="all" onclick="setKindFilter('all')" class="studio-btn is-compact" aria-pressed="true">全部</button>
              <button type="button" data-kind="component" onclick="setKindFilter('component')" class="studio-btn is-compact" aria-pressed="false">组件</button>
              <button type="button" data-kind="block" onclick="setKindFilter('block')" class="studio-btn is-compact" aria-pressed="false">区块</button>
              <button type="button" data-kind="icon" onclick="setKindFilter('icon')" class="studio-btn is-compact" aria-pressed="false">动效图标</button>
            </div>
            <div class="grid gap-2 px-1">
              <label class="flex items-center justify-between gap-2 text-xs studio-secondary cursor-pointer select-none">
                <span>仅看纯 HTML/CSS</span>
                <span class="relative inline-flex">
                  <input id="chk-html-only" type="checkbox" onchange="toggleHtmlOnly()" class="sr-only" />
                  <span class="arc-switch" aria-hidden="true"></span>
                </span>
              </label>
            </div>
          </div>
          <div class="space-y-1 border-t studio-line pt-2.5">
            <div class="studio-eyebrow px-1 flex items-center justify-between gap-2">
              <span>语义分类</span>
              <button type="button" onclick="resetAllFilters()" class="studio-btn is-quiet is-compact">重置</button>
            </div>
            <div id="category-list" role="group" aria-label="语义分类" class="space-y-0.5"></div>
          </div>
          <div class="space-y-1.5 border-t studio-line pt-3">
            <div class="studio-eyebrow px-1">来源组件库 <span id="source-count-num" class="tabular-nums">0</span></div>
            <input id="source-filter-input" type="text" oninput="renderSourceSidebar()" aria-label="筛选组件库" placeholder="搜索库名 / Library" class="studio-field w-full px-2.5 py-1.5 rounded-lg text-xs" />
            <div id="source-list" role="group" aria-label="来源组件库" class="space-y-0.5"></div>
          </div>
        </div>
        <div class="gallery-filter-actions border-t studio-line pt-3">
          <button type="button" onclick="resetAllFilters()" class="studio-btn is-quiet">重置全部</button>
          <button type="button" onclick="showGalleryResults()" class="studio-btn is-primary">查看结果</button>
        </div>
      </div>
    </aside>

    <!-- Full-Width Gallery Stage -->
    <main class="index-workspace flex-1 min-w-0 space-y-5">
      <div id="oculi-oss-banner" class="oss-notice" role="region" aria-label="开源公告">
        <div class="oss-notice-copy">
          <span class="oss-notice-badge">
            <span class="oss-notice-dot" aria-hidden="true"></span>
            MIT 开源
          </span>
          <span class="oss-notice-text">
            <strong>OCULI / UIUX-Agent 已正式开源</strong><span class="oss-notice-detail"> — 完整源码、MCP 服务与 77 库宽松许可离线包现已公开</span>
          </span>
        </div>
        <div class="oss-notice-actions">
          <a href="https://github.com/lozehq/uiux-agent" target="_blank" rel="noopener noreferrer" class="oss-notice-link">
            前往 GitHub <span aria-hidden="true">→</span>
          </a>
          <button type="button" onclick="dismissOssBanner()" aria-label="关闭开源提醒" title="不再提醒" class="oss-notice-close">
            <svg aria-hidden="true" class="w-3.5 h-3.5" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path stroke-linecap="round" d="M18 6L6 18M6 6l12 12"/></svg>
          </button>
        </div>
      </div>

      <section id="studio-hero-banner" class="gallery-overview" aria-labelledby="studio-gallery-overview-title">
        <div class="index-intro">
          <div class="index-kicker"><i aria-hidden="true"></i> OCULI ARCHIVE <span>/ CURATED INDEX</span></div>
          <h1 id="studio-gallery-overview-title">组件索引</h1>
          <p>查找原版组件，实时编译预览并 3D 交互检视完整源码与依赖。</p>
          <nav class="source-rail" aria-label="常用组件库">
            ${[["magicui", "Magic UI"], ["arcui", "Arc UI"], ["shadcn", "shadcn/ui"]].map(libraryShortcut).join("")}
            <details class="source-more"><summary>更多组件库</summary><div>${extraLibraries.map(libraryShortcut).join("")}</div></details>
          </nav>
        </div>
        <aside class="index-feature" aria-label="索引统计与本期组件库">
          <div id="index-spotlight" aria-hidden="true"></div>
          <svg class="index-drawing" aria-hidden="true" viewBox="0 0 144 124" fill="none" stroke="currentColor" stroke-width="1.2">
            <path stroke-dasharray="2 4" d="M73 4v116M5 65h133M28 38v53m90-53v53" opacity=".55"/>
            <g stroke-linejoin="round"><path d="m22 78 50-26 50 26-50 27z"/><path d="m22 62 50-26 50 26-50 27z"/><path class="diagram-face" d="m22 46 50-26 50 26-50 27z"/><path d="m39 46 33-17 33 17-33 18zM54 38l33 17m-15-25v16l-17 9"/></g>
            <path d="M5 9h8M9 5v8m119 101h8m-4-4v8"/>
          </svg>
          <div class="feature-caption">INDEX DATA <span>/</span> 馆藏</div>
          <dl class="gallery-metrics">
            <div><dt>组件资产</dt><dd id="metric-components">${options.indexTotals?.totalComponents.toLocaleString('zh-CN') ?? '–'}</dd></div>
            <div><dt>组件库</dt><dd id="metric-sources">${options.indexTotals?.activeSources.toLocaleString('zh-CN') ?? '–'}</dd></div>
          </dl>
          <button type="button" data-source="reactbits" onclick="setSourceFilter(this.dataset.source)" aria-pressed="false" class="index-feature-link">浏览 React Bits <span aria-hidden="true">→</span></button>
        </aside>
      </section>

      <!-- Minimal Horizontal Command Rail (Full-width Search + Category Pills + Filter Drawer + View Switcher) -->
      <div class="gallery-command-rail" role="region" aria-label="展厅检索与视角切换">
        <div class="gallery-search-pill">
          <input id="search-input" type="search" aria-label="搜索组件" placeholder="搜索组件、编号 (如 UI-SHADCN-0001) 或标签…" />
          <svg aria-hidden="true" class="w-3.5 h-3.5 studio-muted absolute left-3 top-2.5 pointer-events-none" fill="none" stroke="currentColor" stroke-width="1.8" viewBox="0 0 24 24"><circle cx="11" cy="11" r="7.5"/><path d="M21 21l-4.8-4.8"/></svg>
          <button id="search-clear" type="button" onclick="clearSearch()" aria-label="清除搜索" class="hidden absolute right-2.5 top-2.5 studio-muted studio-muted-hover cursor-pointer p-0.5">
            <svg aria-hidden="true" class="w-3 h-3" fill="none" stroke="currentColor" stroke-width="2.2" viewBox="0 0 24 24"><path stroke-linecap="round" d="M18 6L6 18M6 6l12 12"/></svg>
          </button>
        </div>

        <nav id="top-category-rail" class="gallery-category-scroll" aria-label="快捷语义分类"></nav>

        <div class="gallery-rail-actions">
          <button id="btn-all-categories" type="button" class="gallery-filter-trigger" aria-controls="category-atlas" aria-expanded="false" onclick="toggleCategoryAtlas()">
            <span>全部分类</span>
            <span id="atlas-cat-total" class="atlas-count-pill tabular-nums">18</span>
            <svg aria-hidden="true" class="atlas-chevron w-3 h-3" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="m6 9 6 6 6-6"/></svg>
          </button>
          <button id="btn-filter-toggle" type="button" class="gallery-filter-toggle gallery-filter-trigger" aria-controls="gallery-sidebar" aria-expanded="false" onclick="toggleGalleryFilters(this)">
            <svg aria-hidden="true" class="w-3.5 h-3.5" fill="none" stroke="currentColor" stroke-width="1.8" viewBox="0 0 24 24"><path stroke-linecap="round" d="M4 6h16M7 12h10m-7 6h4"/></svg>
            <span>高级筛选</span>
            <span id="filter-active-count" class="filter-count-dot" hidden>0</span>
          </button>
          <div id="gallery-view-mode" class="arc-segmented" role="group" aria-label="展示视角">
            <div class="arc-segmented-glider" aria-hidden="true"></div>
            <button type="button" data-gmode="masonry" data-active="true" aria-pressed="true" onclick="setGalleryDisplayMode('masonry')" class="arc-segmented-btn">瀑布流</button>
            <button type="button" data-gmode="split" aria-pressed="false" onclick="setGalleryDisplayMode('split')" class="arc-segmented-btn">双栏速览</button>
            <button type="button" data-gmode="arc3d" aria-pressed="false" onclick="setGalleryDisplayMode('arc3d')" class="arc-segmented-btn">3D 画廊</button>
          </div>
        </div>
      </div>

      <section id="category-atlas" class="category-atlas" aria-label="全部分类与开源组件库总览" hidden>
        <div class="atlas-header">
          <div class="atlas-tabs" role="tablist" aria-label="总览维度">
            <button id="atlas-tab-cats" type="button" role="tab" aria-selected="true" onclick="setAtlasTab('categories')" class="atlas-tab-btn">全部语义分类 (18)</button>
            <button id="atlas-tab-libs" type="button" role="tab" aria-selected="false" onclick="setAtlasTab('sources')" class="atlas-tab-btn">全部开源组件库 (85)</button>
          </div>
          <div class="atlas-controls">
            <input id="atlas-filter-input" type="search" aria-label="检索全部分类或组件库" oninput="renderCategoryAtlas()" placeholder="搜索分类、代表组件、来源库…" class="atlas-search" />
            <button type="button" onclick="toggleCategoryAtlas(false)" aria-label="收起分类总览" class="studio-btn is-quiet is-compact">收起 ×</button>
          </div>
        </div>
        <div id="category-atlas-body"></div>
      </section>

      <div class="gallery-tools flex flex-wrap items-center justify-between gap-3">
        <div class="flex min-w-0 items-center gap-2.5 flex-wrap">
          <h2 id="gallery-heading" tabindex="-1" class="text-base font-bold tracking-tight">全部组件</h2>
          <span id="result-badge" class="studio-badge tabular-nums" role="status">0 项</span>
          <div id="active-filter-chips" class="flex min-w-0 items-center gap-1.5 flex-wrap"></div>
        </div>
        <div class="flex items-center gap-2 flex-wrap">
          <button id="btn-expand-hero" type="button" aria-controls="studio-hero-banner" aria-expanded="true" onclick="toggleHeroBanner()" class="studio-btn is-quiet is-compact">收起概览</button>
          <label class="flex items-center gap-2 px-2.5 py-1.5 text-xs studio-secondary cursor-pointer select-none">
            <span>自动渲染预览</span>
            <span class="relative inline-flex">
              <input id="chk-auto-preview" type="checkbox" checked onchange="toggleAutoPreview()" class="sr-only" />
              <span class="arc-switch" aria-hidden="true"></span>
            </span>
          </label>
        </div>
      </div>

      <div id="gallery-grid" class="gallery-masonry"></div>
      <div id="infinite-sentinel" aria-hidden="true" class="h-6"></div>
      <div id="pagination-bar" class="infinite-footer"></div>
    </main>
  </div>

  <div id="command-palette-modal" onclick="if (event.target === this) closeCommandPalette()" class="studio-scrim hidden fixed inset-0 z-[60] flex items-start justify-center pt-[8dvh] sm:pt-[12dvh] px-3 sm:px-4">
    <div role="dialog" aria-modal="true" aria-label="命令面板" class="studio-popup modal-shell-animate w-full max-w-xl rounded-xl overflow-hidden">
      <div class="studio-toolbar flex items-center gap-2.5 px-3 py-3">
        <svg aria-hidden="true" class="w-4 h-4 studio-muted shrink-0" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><circle cx="11" cy="11" r="8"/><path d="M21 21l-4.35-4.35"/></svg>
        <input
          id="cmd-input"
          type="text"
          role="combobox"
          aria-label="搜索组件、外观或指令"
          aria-autocomplete="list"
          aria-controls="cmd-results"
          aria-expanded="false"
          autocomplete="off"
          placeholder="搜索组件、编号、外观或指令"
          oninput="onCommandInput()"
          class="studio-field flex-1 min-w-0 px-2.5 py-1.5 rounded-md text-sm"
        />
        <button type="button" onclick="closeCommandPalette()" aria-label="关闭命令面板" class="studio-btn is-compact">Esc</button>
      </div>
      <div id="cmd-results" role="listbox" aria-label="命令搜索结果" class="max-h-[min(57dvh,400px)] overflow-y-auto overscroll-contain p-2 space-y-1"></div>
      <div class="px-3 py-2 border-t studio-line flex items-center gap-3 text-[11px] studio-muted">
        <span class="flex items-center gap-1"><kbd class="studio-kbd">↑</kbd><kbd class="studio-kbd">↓</kbd> 移动</span>
        <span class="flex items-center gap-1"><kbd class="studio-kbd">↵</kbd> 执行</span>
      </div>
    </div>
  </div>

  <div id="inspector-modal" onclick="if (event.target === this) closeInspector()" class="studio-scrim hidden fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4 lg:p-6">
    <div role="dialog" aria-modal="true" aria-labelledby="insp-title" class="insp-shell modal-shell-animate">
      <span class="sr-only" tabindex="0" data-insp-boundary="start"></span>
      <header class="insp-header">
        <div class="insp-heading">
          <div class="flex items-center gap-2 flex-wrap">
            <h2 id="insp-title" class="text-base sm:text-lg font-bold tracking-tight truncate">组件检视</h2>
            <button id="insp-code-badge" type="button" onclick="copyInspectorCode()" title="点击复制组件编号" class="specimen-code shrink-0"></button>
            <span id="insp-source-badge" class="studio-badge shrink-0 max-w-[38%] overflow-hidden whitespace-nowrap"></span>
            <span id="insp-fw-badge" class="studio-badge shrink-0 font-mono"></span>
          </div>
          <p id="insp-meta-line" class="text-xs studio-muted truncate mt-0.5"></p>
          <div id="insp-tags-row" class="specimen-tags"></div>
        </div>
        <div class="insp-actions">
          <div id="insp-nav-group" class="insp-nav-group" hidden>
            <button id="insp-prev-btn" type="button" onclick="stepInspector(-1)" title="上一个组件 (←)" aria-label="上一个组件" class="insp-action">‹ 上一个</button>
            <span id="insp-nav-pos" class="insp-nav-pos tabular-nums"></span>
            <button id="insp-next-btn" type="button" onclick="stepInspector(1)" title="下一个组件 (→)" aria-label="下一个组件" class="insp-action">下一个 ›</button>
          </div>
          <button id="insp-api-btn" type="button" onclick="copyInspectorApiUrl()" title="复制完整组件源码 API 地址" class="insp-action">复制取码 API</button>
          <a id="insp-newtab-link" href="#" target="_blank" rel="noopener" class="insp-action is-primary">
            <span>新窗预览</span>
            <svg aria-hidden="true" class="w-3.5 h-3.5" fill="none" stroke="currentColor" stroke-width="1.8" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M18 13v6a2 2 0 01-2 2H5a2 2 0 01-2-2V8a2 2 0 012-2h6M15 3h6v6M10 14L21 3"/></svg>
          </a>
          <a id="insp-home-link" href="#" target="_blank" rel="noopener" class="insp-action">来源官网</a>
        </div>
        <button id="insp-close-btn" type="button" onclick="closeInspector()" aria-label="关闭检视器" aria-keyshortcuts="Escape" class="insp-action insp-icon-action">
          <svg aria-hidden="true" class="w-4 h-4" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path stroke-linecap="round" d="M18 6L6 18M6 6l12 12"/></svg>
        </button>
      </header>

      <div class="studio-toolbar px-3 sm:px-4 py-2 flex flex-wrap items-center justify-between gap-2">
        <div id="insp-tabs" role="tablist" aria-label="检视器视图" class="arc-segmented">
          <div class="arc-segmented-glider" aria-hidden="true"></div>
          <button id="insp-tab-preview" type="button" role="tab" aria-selected="true" aria-controls="insp-pane-preview" data-active="true" onclick="setInspectorTab('preview')" class="arc-segmented-btn">实时预览</button>
          <button id="insp-tab-code" type="button" role="tab" aria-selected="false" aria-controls="insp-pane-code" tabindex="-1" onclick="setInspectorTab('code')" class="arc-segmented-btn">完整源码 <span id="insp-file-count" class="tabular-nums studio-muted">0</span></button>
          <button id="insp-tab-sandbox" type="button" role="tab" aria-selected="false" aria-controls="insp-pane-sandbox" tabindex="-1" onclick="setInspectorTab('sandbox')" class="arc-segmented-btn">改码沙盒</button>
        </div>
        <label id="insp-version-wrap" class="version-picker" hidden for="insp-version">发布版本
          <select id="insp-version" class="studio-field" onchange="openInspector(this.value, true)"></select>
        </label>
      </div>

      <div class="insp-body">
        <div id="insp-pane-preview" role="tabpanel" aria-labelledby="insp-tab-preview" class="insp-layout">
          <div id="insp-preview-stage" class="insp-stage">
            <div id="insp-frame-fit" class="insp-frame-fit">
              <iframe id="insp-iframe" sandbox="allow-scripts" title="实时组件预览"></iframe>
            </div>
            <div id="insp-preview-loading" role="status" class="insp-stage-loading hidden">正在加载组件预览…</div>
          </div>
          <aside id="insp-preview-controls" aria-label="参数与预览设置" class="insp-settings">
            <section class="insp-section" aria-labelledby="insp-props-title">
              <div class="insp-section-top">
                <h3 id="insp-props-title" class="insp-section-title">组件参数</h3>
                <div id="insp-props-actions" class="flex gap-1.5">
                  <button id="insp-props-reset" type="button" onclick="resetInspectorProps()" class="insp-action">恢复默认</button>
                  <button type="button" onclick="copyInspectorJsx()" class="insp-action is-primary">复制 JSX</button>
                </div>
              </div>
              <div id="insp-props-fields"></div>
            </section>
            <section class="insp-section space-y-3" aria-labelledby="insp-settings-title">
              <div class="flex items-center justify-between gap-2 flex-wrap">
                <h3 id="insp-settings-title" class="insp-section-title">预览设置</h3>
                <button id="insp-retry-preview" type="button" onclick="reloadInspectorIframe()" class="insp-action">重试预览</button>
              </div>
              <div id="insp-viewport-group" class="arc-segmented insp-device-tabs" role="group" aria-label="预览视口宽度">
                <div class="arc-segmented-glider" aria-hidden="true"></div>
                <button type="button" data-vp="100%" data-active="true" aria-pressed="true" onclick="setInspViewport('100%')" class="insp-vp-btn arc-segmented-btn">填满</button>
                <button type="button" data-vp="768px" aria-pressed="false" onclick="setInspViewport('768px')" class="insp-vp-btn arc-segmented-btn" title="768 px">平板</button>
                <button type="button" data-vp="390px" aria-pressed="false" onclick="setInspViewport('390px')" class="insp-vp-btn arc-segmented-btn" title="390 px">手机</button>
              </div>
              <div class="space-y-1.5">
                <p class="text-xs font-medium studio-secondary">组件主题</p>
                <div id="insp-theme-dots" class="arc-segmented" role="group" aria-label="组件主题"></div>
                <p id="insp-theme-help" class="text-xs studio-muted"></p>
              </div>
            </section>
          </aside>
        </div>

        <div id="insp-pane-code" role="tabpanel" aria-labelledby="insp-tab-code" class="hidden w-full h-full flex flex-col studio-panel">
          <div class="studio-toolbar px-3 sm:px-4 py-2 flex flex-wrap items-center justify-between gap-2 max-h-[42%] overflow-auto">
            <div id="insp-file-tabs" class="flex min-w-0 items-center gap-1.5 flex-wrap" role="group" aria-label="组件源文件"></div>
            <div class="flex flex-wrap items-center gap-2">
              <button type="button" onclick="copyActiveInspFile()" class="studio-btn is-compact">复制当前文件</button>
              <button type="button" onclick="copyAllInspFiles()" class="studio-btn is-compact">复制全部源码</button>
              <button id="insp-send-sandbox" type="button" onclick="loadActiveFileIntoSandbox()" class="studio-btn is-primary is-compact">送入沙盒</button>
            </div>
          </div>
          <div id="insp-source-deps" class="studio-toolbar hidden px-3 sm:px-4 py-1.5 flex flex-wrap items-center gap-2"></div>
          <div id="insp-deps-bar" class="studio-toolbar hidden px-3 sm:px-4 py-1.5 text-[11px] studio-secondary flex items-center justify-between gap-2">
            <span id="insp-deps-cmd" class="font-mono truncate"></span>
            <button type="button" onclick="copyDepsCmd()" class="studio-btn is-quiet is-compact shrink-0">复制安装命令</button>
          </div>
          <pre id="insp-code-pre" class="flex-1 m-0 p-4 overflow-auto text-xs leading-relaxed code-pre" tabindex="0"></pre>
        </div>

        <div id="insp-pane-sandbox" role="tabpanel" aria-labelledby="insp-tab-sandbox" class="hidden w-full h-full overflow-auto grid grid-cols-1 grid-rows-[minmax(220px,1fr)_minmax(240px,1fr)] lg:grid-cols-2 lg:grid-rows-1">
          <div class="flex flex-col min-h-0 min-w-0 studio-panel">
            <div class="studio-toolbar px-3 sm:px-4 py-2 flex flex-wrap items-center justify-between gap-2 text-xs">
              <span class="font-semibold">源码编辑器 <span class="hidden sm:inline studio-muted font-normal">(Ctrl+Enter 运行)</span></span>
              <button type="button" onclick="runSandboxPreview()" class="studio-btn is-primary is-compact" aria-keyshortcuts="Control+Enter Meta+Enter">
                <svg aria-hidden="true" class="w-3 h-3" fill="currentColor" viewBox="0 0 24 24"><path d="M8 5v14l11-7z"/></svg>
                运行预览
              </button>
            </div>
            <textarea id="sandbox-editor" aria-label="组件源码" spellcheck="false" class="flex-1 min-h-0 w-full p-4 bg-transparent text-xs code-pre resize-none leading-relaxed"></textarea>
          </div>
          <div class="flex flex-col min-h-0 min-w-0 border-t lg:border-t-0 lg:border-l studio-inset">
            <div class="studio-toolbar px-3 sm:px-4 py-2 flex items-center justify-between text-xs">
              <span class="font-semibold">沙盒预览</span>
              <span id="sandbox-status" role="status" class="studio-badge">就绪</span>
            </div>
            <iframe id="sandbox-iframe" sandbox="allow-scripts" title="实时源码沙盒预览" class="flex-1 min-h-0 w-full border-0"></iframe>
          </div>
        </div>
      </div>
      <span class="sr-only" tabindex="0" data-insp-boundary="end"></span>
    </div>
  </div>

  <!-- Toast notifications -->
  <div class="toast-viewport" aria-live="polite" aria-atomic="false">
    <div id="toast-stack" class="toast-stack"></div>
  </div>

  <script>
    const studioDisplayModeKey = "uiux-studio-display-mode";
    const initialDisplayMode = (() => {
      try {
        const saved = localStorage.getItem(studioDisplayModeKey);
        if (saved === "masonry" || saved === "split" || saved === "arc3d") return saved;
      } catch {}
      return "masonry";
    })();

    const state = {
      overview: null,
      heroCollapsed: false,
      // Gallery filters
      q: "",
      tag: "",
      source: "all",
      category: "all",
      kind: "all",
      framework: "all",
      autoPreview: true,
      displayMode: initialDisplayMode,
      arcPaused: false,
      atlasOpen: false,
      atlasTab: "categories",
      page: 1,
      pageSize: 18,
      total: 0,
      items: [],
      loadingMore: false,
      hasMore: false,
      // Split-view continuous browser
      splitActiveId: "",
      splitTab: "preview",
      splitViewport: "100%",
      splitFiles: [],
      splitActiveFileIdx: 0,
      // Inspector
      inspDetail: null,
      inspTab: "preview",
      inspTheme: "original",
      inspFiles: [],
      inspActiveFileIdx: 0,
      sandboxFile: null,
      inspPropValues: Object.create(null),
      // Command Palette
      cmdOpen: false,
      cmdItems: [],
      cmdActiveIdx: 0,
    };

    const MAX_CONCURRENT_PREVIEW_LOADS = 3;
    const PREVIEW_TAILWIND_URL = "/vendor/tailwindcss-browser.js?v=v5";
    const previewHtmlCache = new Map();
    const splitDetailCache = new Map();
    const slotAbortMap = new WeakMap();
    const previewLoadQueue = [];
    let activePreviewLoads = 0;
    let parentTailwindCode = null;
    let parentTailwindPromise = null;
    let previewObserver = null;
    let evictObserver = null;
    let infiniteObserver = null;
    let galleryRequest = null;
    let galleryMoreRequest = null;
    let splitDetailRequest = null;
    let splitFrameRequest = null;
    let masonryColHeights = [];
    let masonryColRestRy = [];
    let searchTimer = null;
    let cmdTimer = null;
    let cmdSearchVersion = 0;
    let cmdReturnFocus = null;
    let inspectorRequest = null;
    let inspectorReturnFocus = null;
    let arc3dRaf = 0;
    let arc3dCleanup = null;
    let lastMasonryCols = 0;
    let galleryResizeTimer = null;
    let sandboxRequest = null;
    let toastSeq = 0;

    function esc(str) {
      return String(str ?? "")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#39;");
    }

    // =========================================================================
    // ARC UI STACKED SPRING TOAST MANAGER
    // =========================================================================
    function showToast(msg, type = "success") {
      const stack = document.getElementById("toast-stack");
      if (!stack) return;
      const id = "toast-" + (++toastSeq);
      const iconSvg =
        type === "warn"
          ? '<svg aria-hidden="true" class="w-4 h-4 studio-warning shrink-0" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M12 9v4m0 4h.01M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0z"/></svg>'
          : type === "info"
            ? '<svg aria-hidden="true" class="w-4 h-4 studio-accent shrink-0" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><circle cx="12" cy="12" r="10"/><path stroke-linecap="round" d="M12 16v-4m0-4h.01"/></svg>'
            : '<svg aria-hidden="true" class="w-4 h-4 studio-positive shrink-0" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><circle cx="12" cy="12" r="10"/><path stroke-linecap="round" stroke-linejoin="round" d="M9 12l2 2 4-4"/></svg>';

      const card = document.createElement("div");
      card.id = id;
      card.className = "toast-card";
      card.innerHTML =
        iconSvg +
        '<span class="flex-1 min-w-0 break-words">' + esc(msg) + '</span>' +
        '<button type="button" aria-label="关闭通知" class="studio-btn is-quiet is-compact is-icon shrink-0">' +
          '<svg aria-hidden="true" class="w-3.5 h-3.5" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path stroke-linecap="round" d="M18 6L6 18M6 6l12 12"/></svg>' +
        '</button>';
      card.querySelector("button").addEventListener("click", () => dismissToast(id));

      stack.appendChild(card);
      // Cap visible stack to 3 crisp toasts
      while (stack.children.length > 3) {
        stack.firstElementChild.remove();
      }
      setTimeout(() => dismissToast(id), 3000);
    }

    function dismissToast(id) {
      const el = document.getElementById(id);
      if (!el || el.dataset.leaving === "1") return;
      el.dataset.leaving = "1";
      el.classList.add("leaving");
      setTimeout(() => el.remove(), 220);
    }

    // =========================================================================
    // Index and appearance controls
    function toggleHeroBanner() {
      state.heroCollapsed = !state.heroCollapsed;
      document.getElementById("studio-hero-banner").classList.toggle("hidden", state.heroCollapsed);
      const toggle = document.getElementById("btn-expand-hero");
      toggle.setAttribute("aria-expanded", String(!state.heroCollapsed));
      toggle.textContent = state.heroCollapsed ? "展开概览" : "收起概览";
    }

    function positionSegmentGlider(group) {
      const active = group.querySelector('[data-active="true"]');
      if (!active?.offsetWidth) return;
      const glider = group.querySelector(".arc-segmented-glider");
      glider.style.width = active.offsetWidth + "px";
      glider.style.transform = "translateX(" + (active.offsetLeft - glider.offsetLeft) + "px)";
      group.setAttribute("data-positioned", "");
    }

    function setSegmentedActive(groupId, isActive) {
      const group = document.getElementById(groupId);
      for (const button of group.querySelectorAll(".arc-segmented-btn")) {
        const active = isActive(button);
        button.dataset.active = String(active);
        if (button.getAttribute("role") === "tab") {
          button.setAttribute("aria-selected", String(active));
          button.tabIndex = active ? 0 : -1;
        } else {
          button.setAttribute("aria-pressed", String(active));
        }
      }
      positionSegmentGlider(group);
    }

    const segmentObserver = new ResizeObserver((entries) => {
      for (const { target } of entries) positionSegmentGlider(target);
    });
    for (const group of document.querySelectorAll(".arc-segmented")) segmentObserver.observe(group);

    const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
    const STUDIO_APPEARANCES = [
      { id: "porcelain", label: "瑞士瓷白", keywords: "浅色 light porcelain" },
      { id: "dark", label: "深色", keywords: "暗色 dark" },
    ];

    function setStudioAppearance(appearance) {
      if (!STUDIO_APPEARANCES.some((item) => item.id === appearance)) return;
      document.documentElement.dataset.studioAppearance = appearance;
      setSegmentedActive("studio-appearance", (button) => button.dataset.appearance === appearance);
      try { localStorage.setItem(studioAppearanceKey, appearance); } catch {}
    }

    function scrollToWorkbenchTop(smooth) {
      const hdr = document.getElementById("studio-header");
      const top = hdr ? hdr.offsetTop : 0;
      window.scrollTo({ top, behavior: smooth ? "smooth" : "auto" });
    }

    function enterStudioWorkbench() {
      scrollToWorkbenchTop(true);
    }

    function openWorkbenchCategory(categoryId) {
      toggleCategoryAtlas(false);
      state.tag = "";
      state.source = "all";
      updateSourceSelection();
      setCategoryFilter(categoryId || "all");
      scrollToWorkbenchTop(true);
    }

    function openWorkbenchSource(sourceId) {
      toggleCategoryAtlas(false);
      state.tag = "";
      state.category = "all";
      for (const button of document.querySelectorAll("[data-category]")) {
        button.setAttribute("aria-pressed", String(button.dataset.category === "all"));
      }
      setSourceFilter(sourceId || "all");
      scrollToWorkbenchTop(true);
    }

    function openWorkbenchAtlas() {
      toggleCategoryAtlas(true);
      const rail = document.querySelector(".gallery-command-rail");
      if (rail) {
        window.scrollTo({ top: Math.max(0, rail.getBoundingClientRect().top + window.scrollY - 76), behavior: reducedMotion.matches ? "auto" : "smooth" });
      } else {
        scrollToWorkbenchTop(true);
      }
    }

    function setOpeningHeroSkipped(skip) {
      const on = Boolean(skip);
      document.documentElement.dataset.heroSkipped = on ? "1" : "0";
      try { localStorage.setItem(studioSkipHeroKey, on ? "1" : "0"); } catch {}
      window.dispatchEvent(new CustomEvent("oculi-hero-visibility-changed"));
      if (on) window.scrollTo(0, 0);
    }

    function dismissOssBanner() {
      document.documentElement.dataset.ossBannerHidden = "1";
      try { localStorage.setItem("oculi.studio.hideOssBanner", "1"); } catch {}
    }

    function replayOpeningHero() {
      document.documentElement.dataset.heroSkipped = "0";
      try { localStorage.removeItem(studioSkipHeroKey); } catch {}
      window.dispatchEvent(new CustomEvent("oculi-hero-replay"));
      window.dispatchEvent(new CustomEvent("oculi-hero-visibility-changed"));
      window.scrollTo({ top: 0, behavior: "smooth" });
    }

    // =========================================================================
    // INITIALIZATION & OVERVIEW
    // =========================================================================
    async function init() {
      const appearance = document.documentElement.dataset.studioAppearance;
      setSegmentedActive("studio-appearance", (button) => button.dataset.appearance === appearance);
      setSegmentedActive("gallery-view-mode", (button) => button.dataset.gmode === state.displayMode);
      ensureParentTailwindRuntime();
      const platform = navigator.userAgentData?.platform || navigator.platform;
      if (/mac/i.test(platform)) document.getElementById("cmd-shortcut").textContent = "⌘ K";
      try {
        const ovRes = await fetch("/api/overview?view=gallery");
        const ov = await ovRes.json();
        state.overview = ov.catalog;
        state.galleryFacets = ov.galleryFacets;

        document.getElementById("hdr-stats").textContent =
          ov.catalog.totalComponents.toLocaleString() + " 组件 · " +
          ov.catalog.activeSources + " 库";

        document.getElementById("metric-components").textContent = ov.catalog.totalComponents.toLocaleString();
        document.getElementById("metric-sources").textContent = ov.catalog.activeSources.toLocaleString();

        renderCategorySidebar();
        renderSourceSidebar();
        await fetchGallery();
      } catch (err) {
        showToast("加载目录失败：" + err.message, "warn");
      }
    }

    function renderCategorySidebar() {
      const categories = (state.overview?.categories || []).map(c => ({...c, count:state.galleryFacets?.categories[c.id] ?? 0})).filter(c => c.count);
      const all = { id: "all", label: "全部领域分类", count: state.galleryFacets?.total || 0 };
      const list = [all, ...categories];
      document.getElementById("category-list").innerHTML = list.map((category) => (
        '<button type="button" class="studio-option" data-category="' + esc(category.id) + '" ' +
        'onclick="setCategoryFilter(this.dataset.category)" aria-pressed="' + (state.category === category.id) + '">' +
          '<span class="truncate">' + esc(category.label) + '</span>' +
          '<span class="text-[10px] tabular-nums studio-muted">' + category.count + '</span>' +
        '</button>'
      )).join("");
      const rail = document.getElementById("top-category-rail");
      if (rail) {
        rail.innerHTML = list.map((category) => (
          '<button type="button" class="cat-pill" data-category="' + esc(category.id) + '" ' +
          'onclick="setCategoryFilter(this.dataset.category)" aria-pressed="' + (state.category === category.id) + '">' +
            esc(category.id === "all" ? "全部" : category.label) +
            '<span class="ml-1 opacity-60 tabular-nums text-[10px]">' + category.count + '</span>' +
          '</button>'
        )).join("");
        if (!rail.dataset.wheelBound) {
          rail.dataset.wheelBound = "1";
          rail.addEventListener("wheel", (e) => {
            if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
              rail.scrollLeft += e.deltaY;
              e.preventDefault();
            }
          }, { passive: false });
        }
      }
      const catTotalBadge = document.getElementById("atlas-cat-total");
      if (catTotalBadge) catTotalBadge.textContent = String(categories.length);
      const tabCats = document.getElementById("atlas-tab-cats");
      if (tabCats) tabCats.textContent = "全部语义分类 (" + categories.length + ")";
      const activeSourceCount = (state.overview?.sources || []).filter(s => (state.galleryFacets?.sources[s.id] ?? 0) > 0).length;
      const tabLibs = document.getElementById("atlas-tab-libs");
      if (tabLibs) tabLibs.textContent = "全部开源组件库 (" + activeSourceCount + ")";
      if (state.atlasOpen) renderCategoryAtlas();
      updateFilterActiveCount();
    }

    function toggleCategoryAtlas(expanded = !state.atlasOpen) {
      state.atlasOpen = Boolean(expanded);
      const panel = document.getElementById("category-atlas");
      const btn = document.getElementById("btn-all-categories");
      if (panel) panel.hidden = !state.atlasOpen;
      if (btn) btn.setAttribute("aria-expanded", String(state.atlasOpen));
      if (state.atlasOpen) {
        renderCategoryAtlas();
        const input = document.getElementById("atlas-filter-input");
        if (input) setTimeout(() => input.focus({ preventScroll: true }), 40);
      }
    }

    function setAtlasTab(tab) {
      state.atlasTab = tab === "sources" ? "sources" : "categories";
      document.getElementById("atlas-tab-cats")?.setAttribute("aria-selected", String(state.atlasTab === "categories"));
      document.getElementById("atlas-tab-libs")?.setAttribute("aria-selected", String(state.atlasTab === "sources"));
      renderCategoryAtlas();
    }

    function selectCategoryFromAtlas(categoryId) {
      setCategoryFilter(categoryId);
      toggleCategoryAtlas(false);
    }

    function selectSourceFromAtlas(sourceId) {
      setSourceFilter(sourceId);
      toggleCategoryAtlas(false);
    }

    function applyCategoryAndSource(categoryId, sourceId) {
      state.category = categoryId;
      state.source = sourceId;
      state.page = 1;
      for (const button of document.querySelectorAll("[data-category]")) {
        button.setAttribute("aria-pressed", String(button.dataset.category === categoryId));
      }
      updateSourceSelection();
      toggleCategoryAtlas(false);
      fetchGallery();
    }

    function renderCategoryAtlas() {
      const body = document.getElementById("category-atlas-body");
      if (!body) return;
      const q = (document.getElementById("atlas-filter-input")?.value || "").trim().toLowerCase();
      const totalVisible = Math.max(1, state.galleryFacets?.total || 1);

      if (state.atlasTab === "sources") {
        const sources = (state.overview?.sources || [])
          .map((s) => ({ ...s, syncedCount: state.galleryFacets?.sources[s.id] ?? 0 }))
          .filter((s) => s.syncedCount > 0)
          .filter((s) => !q || [s.name, s.id, s.groupLabel, s.license].some((v) => String(v || "").toLowerCase().includes(q)));

        if (!sources.length) {
          body.innerHTML = '<div class="text-xs studio-muted py-6 text-center">未找到匹配的开源组件库</div>';
          return;
        }
        body.innerHTML =
          '<div class="atlas-lib-grid">' +
          sources.map((src) => (
            '<button type="button" class="atlas-lib-card" onclick="selectSourceFromAtlas(' + esc(JSON.stringify(src.id)) + ')" aria-pressed="' + (state.source === src.id) + '">' +
              '<div class="atlas-cat-top">' +
                '<span class="atlas-cat-name">' + esc(src.name) + '</span>' +
                '<span class="atlas-cat-num tabular-nums">' + src.syncedCount + '</span>' +
              '</div>' +
              '<div class="flex items-center justify-between gap-2 text-[11px] studio-muted">' +
                '<span>' + esc(src.groupLabel || src.group || "组件库") + '</span>' +
                '<span class="font-mono text-[10px]">' + esc(src.license || "MIT") + '</span>' +
              '</div>' +
            '</button>'
          )).join("") +
          '</div>';
        return;
      }

      const detailsMap = state.galleryFacets?.categoryDetails || {};
      const categories = (state.overview?.categories || [])
        .map((c) => {
          const count = state.galleryFacets?.categories[c.id] ?? 0;
          const detail = detailsMap[c.id] || {};
          return {
            id: c.id,
            label: c.label,
            count,
            group: detail.group || "core",
            groupLabel: detail.groupLabel || "组件分类",
            description: detail.description || "涵盖该语义领域下经过清洗验证的可复用开源 UI 组件。",
            topSources: Array.isArray(detail.topSources) ? detail.topSources : [],
            sampleTitles: Array.isArray(detail.sampleTitles) ? detail.sampleTitles : [],
          };
        })
        .filter((c) => c.count > 0)
        .filter((c) => {
          if (!q) return true;
          const haystack = [
            c.label,
            c.id,
            c.groupLabel,
            c.description,
            ...c.sampleTitles,
            ...c.topSources.map((s) => s.name),
          ].join(" ").toLowerCase();
          return haystack.includes(q);
        });

      if (!categories.length) {
        body.innerHTML = '<div class="text-xs studio-muted py-6 text-center">未找到匹配的组件分类</div>';
        return;
      }

      const groupOrder = [
        { key: "core", title: "核心交互与原语" },
        { key: "showcase", title: "视觉动效与 3D 展示" },
        { key: "modules", title: "页面区块与业务模块" },
        { key: "curated", title: "OCULI 原生精选" },
      ];
      const renderedGroups = [];
      for (const grp of groupOrder) {
        const items = categories.filter((c) => c.group === grp.key);
        if (!items.length) continue;
        const groupSum = items.reduce((sum, item) => sum + item.count, 0);
        renderedGroups.push(
          '<div>' +
            '<div class="atlas-group-head">' +
              '<span class="atlas-group-title">' + esc(grp.title) + '</span>' +
              '<span class="atlas-group-count">' + items.length + ' 个分类 · ' + groupSum.toLocaleString("zh-CN") + ' 项组件</span>' +
            '</div>' +
            '<div class="atlas-grid">' +
              items.map((cat) => {
                const pct = Math.max(3, Math.round((cat.count / totalVisible) * 100));
                const idLit = esc(JSON.stringify(cat.id));
                const sourcesHtml = cat.topSources.map((src) => (
                  '<button type="button" class="atlas-source-chip" onclick="event.stopPropagation(); applyCategoryAndSource(' + idLit + ', ' + esc(JSON.stringify(src.id)) + ')" title="仅看 ' + esc(src.name) + ' · ' + esc(cat.label) + '">' +
                    esc(src.name) + ' <span class="opacity-65">' + src.count + '</span>' +
                  '</button>'
                )).join("");
                const samplesHtml = cat.sampleTitles.length
                  ? '<div class="atlas-samples" title="' + esc(cat.sampleTitles.join(" · ")) + '">示例: ' + esc(cat.sampleTitles.join(" · ")) + '</div>'
                  : '';
                return (
                  '<article class="atlas-cat-card" data-active="' + (state.category === cat.id) + '">' +
                    '<button type="button" class="atlas-cat-main" onclick="selectCategoryFromAtlas(' + idLit + ')">' +
                      '<div class="atlas-cat-top">' +
                        '<div>' +
                          '<div class="atlas-cat-name">' + esc(cat.label) + '</div>' +
                          '<div class="atlas-cat-slug">' + esc(cat.id) + '</div>' +
                        '</div>' +
                        '<span class="atlas-cat-num tabular-nums">' + cat.count.toLocaleString("zh-CN") + '</span>' +
                      '</div>' +
                      '<div class="atlas-share-track" aria-hidden="true"><div class="atlas-share-fill" style="width:' + pct + '%"></div></div>' +
                      '<p class="atlas-cat-desc">' + esc(cat.description) + '</p>' +
                    '</button>' +
                    (sourcesHtml ? '<div class="atlas-source-row">' + sourcesHtml + '</div>' : '') +
                    samplesHtml +
                  '</article>'
                );
              }).join("") +
            '</div>' +
          '</div>'
        );
      }
      body.innerHTML = '<div class="atlas-groups">' + renderedGroups.join("") + '</div>';
    }

    function updateFilterActiveCount() {
      let count = 0;
      if (state.source !== "all") count++;
      if (state.category !== "all") count++;
      if (state.kind !== "all") count++;
      if (state.framework !== "all") count++;
      if (state.tag) count++;
      if (state.q) count++;
      const badge = document.getElementById("filter-active-count");
      if (badge) {
        badge.textContent = String(count);
        badge.hidden = count === 0;
      }
    }

    function renderSourceSidebar() {
      const sources = (state.overview?.sources || []).map(s => ({...s, syncedCount:state.galleryFacets?.sources[s.id] ?? 0})).filter(s => s.syncedCount);
      document.getElementById("source-count-num").textContent = String(sources.length);
      const q = document.getElementById("source-filter-input").value.trim().toLowerCase();
      const all = { id: "all", name: "全部来源库", syncedCount: state.galleryFacets?.total || 0 };
      const filtered = q
        ? sources.filter((source) => [source.name, source.id, source.groupLabel].some((value) => value.toLowerCase().includes(q)))
        : [all, ...sources];

      document.getElementById("source-list").innerHTML = filtered.map((source) => (
        '<button type="button" class="studio-option" data-source="' + esc(source.id) + '" ' +
        'onclick="setSourceFilter(this.dataset.source)" aria-pressed="' + (state.source === source.id) + '"' +
        (source.groupLabel ? ' title="' + esc(source.groupLabel + " · " + source.license) + '"' : '') + '>' +
          '<span class="truncate">' + esc(source.name) + '</span>' +
          '<span class="text-[10px] tabular-nums studio-muted">' + source.syncedCount + '</span>' +
        '</button>'
      )).join("");
    }

    function renderActiveFilterChips() {
      const wrap = document.getElementById("active-filter-chips");
      if (!wrap) return;
      const chips = [];
      if (state.q) {
        chips.push({ label: "检索: " + state.q, action: "clearSearch()" });
      }
      if (state.tag) {
        chips.push({ label: "标签: #" + state.tag, action: "setTagFilter('')" });
      }
      if (state.source !== "all") {
        const s = state.overview?.sources?.find((x) => x.id === state.source);
        chips.push({ label: "来源: " + (s ? s.name : state.source), action: "setSourceFilter('all')" });
      }
      if (state.category !== "all") {
        const c = state.overview?.categories?.find((x) => x.id === state.category);
        chips.push({ label: "分类: " + (c ? c.label : state.category), action: "setCategoryFilter('all')" });
      }
      if (state.kind !== "all") {
        chips.push({ label: "类型: " + state.kind, action: "setKindFilter('all')" });
      }
      if (state.framework === "html-css") {
        chips.push({ label: "纯 HTML/CSS", action: "document.getElementById('chk-html-only').checked=false;toggleHtmlOnly()" });
      }
      wrap.innerHTML = chips.map((ch) => (
        '<button type="button" onclick="' + ch.action + '" class="studio-btn is-compact pill-cta min-w-0" aria-label="移除筛选 ' + esc(ch.label) + '">' +
          '<span>' + esc(ch.label) + '</span>' +
          '<svg class="w-3 h-3 opacity-75" fill="none" stroke="currentColor" stroke-width="2.2" viewBox="0 0 24 24"><path stroke-linecap="round" d="M18 6L6 18M6 6l12 12"/></svg>' +
        '</button>'
      )).join("");
      updateFilterActiveCount();
    }

    // =========================================================================
    // FAST SANDBOXED PREVIEW ENGINE (PARENT TAILWIND CACHE + QUEUE + EVICTION)
    // =========================================================================
    function ensureParentTailwindRuntime() {
      if (parentTailwindCode) return Promise.resolve(parentTailwindCode);
      if (parentTailwindPromise) return parentTailwindPromise;
      parentTailwindPromise = fetch(PREVIEW_TAILWIND_URL)
        .then((res) => (res.ok ? res.text() : null))
        .then((text) => {
          if (text && text.length > 1000) parentTailwindCode = text;
          return parentTailwindCode;
        })
        .catch(() => null);
      return parentTailwindPromise;
    }

    function cachePutBounded(map, key, value, maxSize) {
      if (map.has(key)) map.delete(key);
      else if (map.size >= maxSize) {
        const oldest = map.keys().next().value;
        if (oldest !== undefined) map.delete(oldest);
      }
      map.set(key, value);
    }

    function buildFastSrcdocHtml(rawHtml, tailwindCode) {
      if (!tailwindCode || typeof rawHtml !== "string") return null;
      const closeScript = "</" + "script>";
      const markerV = '<script src="' + PREVIEW_TAILWIND_URL + '">' + closeScript;
      const markerBare = '<script src="/vendor/tailwindcss-browser.js">' + closeScript;
      const marker = rawHtml.includes(markerV) ? markerV : rawHtml.includes(markerBare) ? markerBare : null;
      if (!marker) return null;
      const safeTw = tailwindCode.replace(new RegExp("</" + "script", "gi"), "<\\\\/" + "script");
      const markerIdx = rawHtml.indexOf(marker);
      let html = rawHtml.slice(0, markerIdx) + "<script>" + safeTw + closeScript + rawHtml.slice(markerIdx + marker.length);
      const origin = window.location.origin;
      if (origin && origin !== "null" && !/http-equiv=["']Content-Security-Policy["']/i.test(html)) {
        const cspMeta =
          '<meta http-equiv="Content-Security-Policy" content="' +
          "default-src " + origin + " https:; " +
          "script-src " + origin + " 'unsafe-inline' https:; " +
          "style-src " + origin + " 'unsafe-inline' https:; " +
          "img-src " + origin + " data: blob: https:; " +
          "font-src " + origin + " data: https:; " +
          "connect-src " + origin + "; " +
          "object-src 'none'; base-uri 'none'; form-action 'none';" +
          '" />';
        const headIdx = html.toLowerCase().indexOf("<head>");
        if (headIdx >= 0) {
          html = html.slice(0, headIdx + 6) + cspMeta + html.slice(headIdx + 6);
        }
      }
      return html;
    }

    async function fetchPreviewHtmlCached(url, signal) {
      if (previewHtmlCache.has(url)) return previewHtmlCache.get(url);
      const res = await fetch(url, { signal });
      if (!res.ok) throw new Error("HTTP " + res.status);
      const html = await res.text();
      cachePutBounded(previewHtmlCache, url, html, 96);
      return html;
    }

    async function loadPreviewIntoIframe(iframe, url, signal) {
      try {
        const [rawHtml, twCode] = await Promise.all([
          fetchPreviewHtmlCached(url, signal),
          parentTailwindCode
            ? Promise.resolve(parentTailwindCode)
            : Promise.race([
                ensureParentTailwindRuntime(),
                new Promise((resolve) => setTimeout(() => resolve(parentTailwindCode), 1800)),
              ]),
        ]);
        if (signal?.aborted) return false;
        const fastDoc = buildFastSrcdocHtml(rawHtml, twCode);
        if (fastDoc) {
          iframe.removeAttribute("src");
          iframe.srcdoc = fastDoc;
          return true;
        }
      } catch {
        if (signal?.aborted) return false;
      }
      if (signal?.aborted) return false;
      iframe.removeAttribute("srcdoc");
      iframe.src = url;
      return true;
    }

    function clearPreviewQueue() {
      previewLoadQueue.length = 0;
      activePreviewLoads = 0;
    }

    // =========================================================================
    // GALLERY FETCH, INFINITE SCROLL & MULTI-MODE RENDERING
    // =========================================================================
    function buildGalleryQueryParams(offset) {
      const params = new URLSearchParams({ view: "gallery" });
      if (state.q) params.set("q", state.q);
      if (state.tag) params.set("tag", state.tag);
      if (state.source !== "all") params.set("source", state.source);
      if (state.category !== "all") params.set("category", state.category);
      if (state.kind !== "all") params.set("kind", state.kind);
      if (state.framework !== "all") params.set("framework", state.framework);
      params.set("limit", String(state.pageSize));
      params.set("offset", String(offset));
      return params;
    }

    async function fetchGallery() {
      galleryRequest?.abort();
      galleryMoreRequest?.abort();
      galleryMoreRequest = null;
      state.loadingMore = false;
      const request = new AbortController();
      galleryRequest = request;
      previewObserver?.disconnect();
      evictObserver?.disconnect();
      infiniteObserver?.disconnect();
      clearPreviewQueue();
      state.page = 1;

      const grid = document.getElementById("gallery-grid");
      grid.setAttribute("aria-busy", "true");
      if (state.displayMode !== "split") {
        grid.className = "gallery-masonry";
        grid.innerHTML = Array.from({ length: 8 }).map(() => (
          '<div aria-hidden="true" class="gallery-card overflow-hidden">' +
            '<div class="h-[214px] studio-skeleton"></div>' +
            '<div class="p-3.5 space-y-2.5">' +
              '<div class="h-3.5 w-2/3 rounded studio-skeleton"></div>' +
              '<div class="h-2.5 w-full rounded studio-skeleton"></div>' +
              '<div class="h-7 w-full rounded-md studio-skeleton mt-2"></div>' +
            '</div>' +
          '</div>'
        )).join("");
      }

      try {
        const res = await fetch("/api/components?" + buildGalleryQueryParams(0), { signal: request.signal });
        if (!res.ok) throw new Error("加载样式库失败");
        const data = await res.json();
        if (request.signal.aborted) return;
        state.total = data.total || 0;
        state.items = data.items || [];
        state.hasMore = state.items.length < state.total;
        if (state.splitActiveId && !state.items.some((x) => x.id === state.splitActiveId)) {
          state.splitActiveId = state.items[0]?.id || "";
        }
        renderGallery(true);
      } catch {
        if (request.signal.aborted) return;
        grid.innerHTML = '<div class="studio-panel col-span-full py-12 rounded-xl border text-center"><p class="mb-3 text-sm studio-secondary">无法加载组件列表</p><button type="button" onclick="fetchGallery()" class="studio-btn">重试</button></div>';
      } finally {
        if (galleryRequest === request) {
          galleryRequest = null;
          grid.removeAttribute("aria-busy");
        }
      }
    }

    async function fetchMoreGallery() {
      if (state.loadingMore || !state.hasMore || galleryRequest) return false;
      state.loadingMore = true;
      renderPagination();
      const nextOffset = state.items.length;
      const request = new AbortController();
      galleryMoreRequest = request;
      try {
        const res = await fetch("/api/components?" + buildGalleryQueryParams(nextOffset), { signal: request.signal });
        if (!res.ok) throw new Error("加载更多失败");
        const data = await res.json();
        if (request.signal.aborted) return false;
        const incoming = Array.isArray(data.items) ? data.items : [];
        const existingIds = new Set(state.items.map((x) => x.id));
        const fresh = incoming.filter((item) => !existingIds.has(item.id));
        state.total = data.total ?? state.total;
        const startIndex = state.items.length;
        state.items.push(...fresh);
        state.page = Math.max(1, Math.ceil(state.items.length / state.pageSize));
        state.hasMore = incoming.length > 0 && state.items.length < state.total;

        if (fresh.length > 0) {
          if (state.displayMode === "masonry") {
            appendMasonryItems(fresh, startIndex);
          } else if (state.displayMode === "split") {
            appendSplitRows(fresh);
          } else if (state.displayMode === "arc3d") {
            renderArc3dGallery(document.getElementById("gallery-grid"), state.items);
          }
        }
        updateInspectorNav();
        return fresh.length > 0;
      } catch {
        if (!request.signal.aborted) showToast("加载更多组件失败，请稍后重试", "warn");
        return false;
      } finally {
        if (galleryMoreRequest === request) galleryMoreRequest = null;
        state.loadingMore = false;
        renderPagination();
      }
    }

    function previewUrlFor(item, embed = true) {
      return "/preview/" + encodeURIComponent(item.sourceId) + "/" + encodeURIComponent(item.slug) + (embed ? "?embed=1" : "");
    }

    function stopArc3d() {
      if (arc3dRaf) { cancelAnimationFrame(arc3dRaf); arc3dRaf = 0; }
      if (arc3dCleanup) { arc3dCleanup(); arc3dCleanup = null; }
    }

    function setGalleryDisplayMode(mode) {
      if (mode !== "masonry" && mode !== "split" && mode !== "arc3d") return;
      state.displayMode = mode;
      try { localStorage.setItem(studioDisplayModeKey, mode); } catch {}
      setSegmentedActive("gallery-view-mode", (button) => button.dataset.gmode === mode);
      stopArc3d();
      previewObserver?.disconnect();
      evictObserver?.disconnect();
      infiniteObserver?.disconnect();
      clearPreviewQueue();
      if (state.items.length > 0) renderGallery(true);
    }

    function masonryColumnCount() {
      const w = window.innerWidth || 1280;
      if (w >= 1280) return 4;
      if (w >= 900) return 3;
      if (w >= 580) return 2;
      return 1;
    }

    function galleryStageHeight(item, index) {
      const heights = [208, 254, 296, 228, 274];
      let h = 0;
      const key = String(item.id || index);
      for (let i = 0; i < key.length; i++) h = (h * 31 + key.charCodeAt(i)) | 0;
      let base = heights[Math.abs(h) % heights.length];
      if (item.kind === "block" || item.kind === "example") base += 26;
      return base;
    }

    function buildShowcaseCardHtml(item, index, stageHeight, restRyDeg, animateIn) {
      const kindLabels = { component: "组件", example: "官方示例", block: "区块" };
      const id = esc(JSON.stringify(item.id));
      const title = esc(item.title);
      const stacked = item.variantCount > 1;
      const kindLabel = stacked ? kindLabels[item.kind] : "";
      const kindSuffix = kindLabel ? " · " + esc(kindLabel) : "";
      const versionLabel = stacked ? "查看 " + item.variantCount + " 个版本" : "";
      const delayMs = Math.min(index * 24, 340);
      const styleAttr =
        "--rest-ry:" + restRyDeg.toFixed(2) + "deg;" +
        (animateIn ? "--enter-delay:" + delayMs + "ms;" : "");

      return (
        '<article class="gallery-card' + (animateIn ? ' is-entering' : '') + ' flex flex-col" style="' + styleAttr + '">' +
          '<div class="card-preview-wrap">' +
            '<div class="card-floating-meta">' +
              '<span class="card-chip-badge">' + esc(item.framework) + '</span>' +
              (stacked
                ? '<button type="button" class="specimen-versions studio-btn is-compact" aria-haspopup="dialog" ' +
                  'aria-label="' + esc(versionLabel) + ' · ' + title + kindSuffix + '" onclick="openInspector(' + id + ', false, this)">' + esc(versionLabel) + '</button>'
                : '') +
            '</div>' +
            '<div class="card-preview-stage" style="height:' + stageHeight + 'px">' +
              (item.sourceOnly
                ? '<div class="w-full h-full grid place-items-center text-xs studio-secondary">仅源码 · ' + esc(item.framework) + '</div>'
                : '<div class="preview-slot w-full h-full" data-src="' + esc(previewUrlFor(item)) + '" data-title="' + title + '" data-mounted="0">' +
                    buildPreviewPlaceholderHtml() +
                  '</div>') +
            '</div>' +
          '</div>' +
          '<div class="gallery-card-details flex-1 justify-between">' +
            '<div class="specimen-text">' +
              '<div class="specimen-source">' +
                '<span>' + esc(item.sourceName) + '</span>' +
                (item.code ? '<button type="button" class="specimen-code" data-code="' + esc(item.code) + '" onclick="copyComponentCode(this.dataset.code)" title="点击复制组件编号">' + esc(item.code) + '</button>' : '') +
              '</div>' +
              '<h3><button type="button" onclick="openInspector(' + id + ')" class="studio-title-link" title="' + title + kindSuffix + '">' +
                title + (kindSuffix ? '<span class="specimen-kind">' + kindSuffix + '</span>' : '') + '</button></h3>' +
              '<p class="line-clamp-2">' + esc(item.description) + '</p>' +
              (Array.isArray(item.tags) && item.tags.length
                ? '<div class="specimen-tags">' + item.tags.slice(0, 3).map((tag) => (
                    '<button type="button" class="specimen-tag-chip" data-tag="' + esc(tag) + '" aria-pressed="' + (state.tag === tag) + '" onclick="setTagFilter(this.dataset.tag)">#' + esc(tag) + '</button>'
                  )).join("") + '</div>'
                : '') +
            '</div>' +
            '<div class="specimen-actions">' +
              '<button type="button" onclick="openInspector(' + id + ')" aria-label="检视与源码：' + title + '" class="specimen-open studio-btn is-compact">' + (item.sourceOnly ? '检视源码' : '检视与源码') + ' <span aria-hidden="true">→</span></button>' +
              (item.sourceOnly ? '' : '<a href="' + esc(previewUrlFor(item, false)) + '" target="_blank" rel="noopener" aria-label="新窗预览 ' + title + '" title="新窗预览" class="gallery-full-preview studio-btn is-compact is-icon">' +
                '<svg aria-hidden="true" class="w-3.5 h-3.5" fill="none" stroke="currentColor" stroke-width="1.8" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M18 13v6a2 2 0 01-2 2H5a2 2 0 01-2-2V8a2 2 0 012-2h6M15 3h6v6M10 14L21 3"/></svg>' +
              '</a>') +
              '<button type="button" onclick="quickCopyComponent(' + id + ')" aria-label="复制 ' + title + ' 的源码" title="复制源码" class="studio-btn is-compact is-icon">' +
                '<svg aria-hidden="true" class="w-3.5 h-3.5" fill="none" stroke="currentColor" stroke-width="1.8" viewBox="0 0 24 24"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 01-2-2V4a2 2 0 012-2h9a2 2 0 012 2v1"/></svg>' +
              '</button>' +
            '</div>' +
          '</div>' +
        '</article>'
      );
    }

    function renderArc3dGallery(grid, items) {
      stopArc3d();
      grid.className = "arc3d-stage";
      grid.innerHTML =
        '<div id="arc3d-world" class="arc3d-world" aria-label="3D 弧形组件画廊（左右拖拽、点击切换、滚轮或按键浏览）"></div>' +
        '<div class="arc3d-hud">' +
          '<div class="arc3d-focus-meta">' +
            '<button type="button" id="arc3d-prev" class="studio-btn is-compact pill-cta" aria-label="上一个组件">◀</button>' +
            '<div class="min-w-0">' +
              '<div id="arc3d-title" class="arc3d-focus-title">—</div>' +
              '<div id="arc3d-source" class="arc3d-focus-source">—</div>' +
            '</div>' +
            '<button type="button" id="arc3d-next" class="studio-btn is-compact pill-cta" aria-label="下一个组件">▶</button>' +
          '</div>' +
          '<div class="arc3d-hud-actions">' +
            '<button type="button" id="arc3d-pause" class="studio-btn is-compact pill-cta">' + (state.arcPaused ? '继续旋转' : '暂停旋转') + '</button>' +
            '<button type="button" id="arc3d-inspect" class="studio-btn is-primary is-compact pill-cta">检视与源码 →</button>' +
          '</div>' +
        '</div>';

      const world = document.getElementById("arc3d-world");
      const titleEl = document.getElementById("arc3d-title");
      const sourceEl = document.getElementById("arc3d-source");
      const pauseEl = document.getElementById("arc3d-pause");
      const inspectEl = document.getElementById("arc3d-inspect");
      const prevEl = document.getElementById("arc3d-prev");
      const nextEl = document.getElementById("arc3d-next");

      const N = items.length;
      const stepDeg = N <= 8 ? 22 : 17.5;
      const stepRad = (stepDeg * Math.PI) / 180;
      const R = 960;
      const Zc = 820;
      const cardNodes = [];
      let focusIdx = 0;
      let targetYaw = 0;
      let curYaw = 0;
      let ambientYaw = 0;
      let targetNx = 0;
      let targetNy = 0;
      let curNx = 0;
      let curNy = 0;
      let dragActive = false;
      let dragStartX = 0;
      let dragStartYaw = 0;
      let moved = false;

      for (let i = 0; i < N; i++) {
        const item = items[i];
        const cardH = Math.min(340, galleryStageHeight(item, i) + 46);
        const card = document.createElement("div");
        card.className = "arc3d-card flex flex-col";
        card.style.height = cardH + "px";
        const previewH = cardH - 86;
        card.innerHTML =
          '<div class="p-2 pb-0"><div class="card-preview-stage" style="height:' + previewH + 'px">' +
            (item.sourceOnly
              ? '<div class="w-full h-full grid place-items-center text-xs studio-secondary">仅源码</div>'
              : '<div class="preview-slot w-full h-full" data-src="' + esc(previewUrlFor(item)) + '" data-title="' + esc(item.title) + '" data-mounted="0">' +
                  '<div class="w-full h-full grid place-items-center text-[11px] studio-muted">点击聚焦预览</div>' +
                '</div>') +
          '</div></div>' +
          '<div class="px-3 py-2 flex-1 flex flex-col justify-center">' +
            '<div class="text-[10px] studio-muted truncate">' + esc(item.sourceName) + ' · ' + esc(item.framework) + '</div>' +
            '<div class="text-sm font-semibold truncate studio-text">' + esc(item.title) + '</div>' +
          '</div>';

        card.addEventListener("click", () => {
          if (moved) return;
          if (focusIdx === i) {
            openInspector(item.id);
          } else {
            focusIdx = i;
            targetYaw = -i * stepRad - ambientYaw;
          }
        });
        world.appendChild(card);
        cardNodes.push({ el: card, slot: card.querySelector(".preview-slot"), h: cardH, item });
      }

      function syncHud(idx) {
        const it = items[((idx % N) + N) % N];
        if (!it) return;
        titleEl.textContent = it.title;
        sourceEl.textContent = (it.code ? it.code + " · " : "") + it.sourceName + " · " + it.framework;
        inspectEl.onclick = () => openInspector(it.id);
      }
      syncHud(0);

      function stepFocus(delta) {
        focusIdx = (focusIdx + delta + N) % N;
        targetYaw -= delta * stepRad;
        syncHud(focusIdx);
      }
      prevEl.onclick = () => stepFocus(-1);
      nextEl.onclick = () => stepFocus(1);
      pauseEl.onclick = () => {
        state.arcPaused = !state.arcPaused;
        pauseEl.textContent = state.arcPaused ? "继续旋转" : "暂停旋转";
      };

      const onPointerDown = (e) => {
        if (e.button !== 0) return;
        dragActive = true;
        moved = false;
        dragStartX = e.clientX;
        dragStartYaw = targetYaw;
      };
      const onPointerMove = (e) => {
        const rect = world.getBoundingClientRect();
        targetNx = Math.max(-1, Math.min(1, ((e.clientX - rect.left) / Math.max(1, rect.width) - 0.5) * 2));
        targetNy = Math.max(-1, Math.min(1, ((e.clientY - rect.top) / Math.max(1, rect.height) - 0.5) * 2));
        if (!dragActive) return;
        const dx = e.clientX - dragStartX;
        if (Math.abs(dx) > 5) moved = true;
        targetYaw = dragStartYaw + (dx / Math.max(240, rect.width)) * (Math.PI * 0.9);
      };
      const onPointerUp = () => { dragActive = false; setTimeout(() => { moved = false; }, 30); };

      world.addEventListener("pointerdown", onPointerDown);
      window.addEventListener("pointermove", onPointerMove, { passive: true });
      window.addEventListener("pointerup", onPointerUp, { passive: true });

      arc3dCleanup = () => {
        world.removeEventListener("pointerdown", onPointerDown);
        window.removeEventListener("pointermove", onPointerMove);
        window.removeEventListener("pointerup", onPointerUp);
      };

      let lastTs = performance.now();
      let lastHudIdx = 0;
      const span = N * stepRad;

      function tickArc(now) {
        arc3dRaf = 0;
        if (state.displayMode !== "arc3d") return;
        const dt = Math.min(0.05, Math.max(0.001, (now - lastTs) / 1000));
        lastTs = now;

        const rect = grid.getBoundingClientRect();
        const inView = !document.hidden && rect.bottom > 0 && rect.top < window.innerHeight + 120;
        if (inView) {
          if (!state.arcPaused && !dragActive && !reducedMotion.matches) {
            ambientYaw -= (2.2 * Math.PI / 180) * dt;
          }
          const alpha = reducedMotion.matches ? 1 : 1 - Math.exp(-dt / 0.14);
          curYaw += (targetYaw + ambientYaw - curYaw) * alpha;
          curNx += (targetNx - curNx) * alpha;
          curNy += (targetNy - curNy) * alpha;

          world.style.perspectiveOrigin = "50% " + (50 + curNy * 7).toFixed(2) + "%";
          const lookYaw = -curNx * (6 * Math.PI / 180);

          let bestDist = Infinity;
          let bestIdx = focusIdx;
          for (let i = 0; i < N; i++) {
            const node = cardNodes[i];
            let a = (((i * stepRad + curYaw + lookYaw) % span) + span) % span;
            if (a > span * 0.5) a -= span;
            const deg = (a * 180) / Math.PI;
            const dist = Math.abs(deg);
            if (dist < bestDist) { bestDist = dist; bestIdx = i; }

            if (dist > 68) {
              node.el.style.visibility = "hidden";
              continue;
            }
            node.el.style.visibility = "visible";
            const x = R * Math.sin(a) - 150;
            const z = Zc - R * Math.cos(a);
            const y = -node.h * 0.5 + (i % 2 === 0 ? -10 : 10) - curNy * 18;
            const fade = Math.max(0, Math.min(1, 1 - Math.max(0, dist - 42) / 26));
            node.el.style.opacity = fade.toFixed(3);
            node.el.style.zIndex = String(Math.round(500 - dist * 5));
            node.el.classList.toggle("is-center", dist < stepDeg * 0.52);
            node.el.style.transform =
              "translate3d(" + x.toFixed(1) + "px," + y.toFixed(1) + "px," + z.toFixed(1) + "px) rotateY(" + (-deg).toFixed(2) + "deg)";
            if (state.autoPreview && dist <= 38 && node.slot && node.slot.dataset.mounted === "0") {
              mountSinglePreview(node.slot);
            }
          }
          if (bestIdx !== lastHudIdx) {
            lastHudIdx = bestIdx;
            focusIdx = bestIdx;
            syncHud(bestIdx);
          }
        }
        arc3dRaf = requestAnimationFrame(tickArc);
      }
      arc3dRaf = requestAnimationFrame(tickArc);
    }

    function renderGallery(animateIn = true) {
      document.getElementById("result-badge").textContent = state.total.toLocaleString() + " 项匹配";
      renderActiveFilterChips();
      const headingParts = [];
      if (state.source !== "all") {
        const s = state.overview?.sources?.find((x) => x.id === state.source);
        headingParts.push(s ? s.name : state.source);
      }
      if (state.category !== "all") {
        const c = state.overview?.categories?.find((x) => x.id === state.category);
        headingParts.push(c ? c.label : state.category);
      }
      if (state.q) headingParts.push("「" + state.q + "」");
      document.getElementById("gallery-heading").textContent =
        headingParts.length > 0 ? headingParts.join(" · ") : "全部组件";

      const grid = document.getElementById("gallery-grid");
      if (state.items.length === 0) {
        stopArc3d();
        grid.className = "block";
        grid.innerHTML = '<div class="index-empty studio-panel py-12 px-4 rounded-2xl border text-center space-y-3"><span class="index-kicker">INDEX / 00</span>' +
          '<p class="text-base font-semibold">未找到匹配的组件</p><p class="text-sm studio-muted">试试更短的关键词，或移除一个筛选条件。</p>' +
          '<button type="button" onclick="resetAllFilters()" class="studio-btn pill-cta">重置筛选</button></div>';
        document.getElementById("pagination-bar").innerHTML = "";
        return;
      }

      if (state.displayMode === "arc3d") {
        renderArc3dGallery(grid, state.items);
        renderPagination();
        return;
      }

      if (state.displayMode === "split") {
        stopArc3d();
        renderSplitGallery(grid, state.items);
        renderPagination();
        return;
      }

      stopArc3d();
      grid.className = "gallery-masonry";
      const cols = masonryColumnCount();
      lastMasonryCols = cols;
      const colBuckets = Array.from({ length: cols }, () => []);
      masonryColHeights = new Array(cols).fill(0);
      masonryColRestRy =
        cols === 4 ? [2.8, 1.0, -1.0, -2.8]
          : cols === 3 ? [2.4, 0, -2.4]
            : cols === 2 ? [1.6, -1.6]
              : [0];

      for (let index = 0; index < state.items.length; index++) {
        const item = state.items[index];
        let minCol = 0;
        for (let c = 1; c < cols; c++) {
          if (masonryColHeights[c] < masonryColHeights[minCol]) minCol = c;
        }
        const h = galleryStageHeight(item, index);
        colBuckets[minCol].push(buildShowcaseCardHtml(item, index, h, masonryColRestRy[minCol], animateIn));
        masonryColHeights[minCol] += h + 148;
      }

      grid.innerHTML = colBuckets
        .map((cardsHtml) => '<div class="masonry-col">' + cardsHtml.join("") + "</div>")
        .join("");

      setupPreviewObserver();
      setupInfiniteObserver();
      renderPagination();
    }

    function buildPreviewPlaceholderHtml(statusText = "") {
      if (!state.autoPreview) {
        return (
          '<div class="preview-slot-placeholder is-idle">' +
            '<button type="button" onclick="mountSinglePreview(this.closest(&quot;.preview-slot&quot;), true)" class="studio-btn is-compact pill-cta">加载预览</button>' +
          '</div>'
        );
      }
      return (
        '<div class="preview-slot-placeholder">' +
          '<span class="preview-slot-status">' + esc(statusText || "准备渲染…") + '</span>' +
          '<button type="button" onclick="mountSinglePreview(this.closest(&quot;.preview-slot&quot;), true)" class="studio-btn is-quiet is-compact">立即加载</button>' +
        '</div>'
      );
    }

    function appendMasonryItems(freshItems, startIndex) {
      const grid = document.getElementById("gallery-grid");
      const colEls = Array.from(grid.querySelectorAll(":scope > .masonry-col"));
      if (!colEls.length || colEls.length !== masonryColHeights.length) {
        renderGallery(false);
        return;
      }
      const newSlots = [];
      for (let i = 0; i < freshItems.length; i++) {
        const item = freshItems[i];
        const globalIndex = startIndex + i;
        let minCol = 0;
        for (let c = 1; c < masonryColHeights.length; c++) {
          if (masonryColHeights[c] < masonryColHeights[minCol]) minCol = c;
        }
        const h = galleryStageHeight(item, globalIndex);
        const tpl = document.createElement("template");
        tpl.innerHTML = buildShowcaseCardHtml(item, i, h, masonryColRestRy[minCol] || 0, true);
        const cardEl = tpl.content.firstElementChild;
        if (cardEl) {
          colEls[minCol].appendChild(cardEl);
          const slot = cardEl.querySelector(".preview-slot");
          if (slot) newSlots.push(slot);
        }
        masonryColHeights[minCol] += h + 148;
      }
      if (state.autoPreview && previewObserver && evictObserver) {
        for (const s of newSlots) {
          previewObserver.observe(s);
          evictObserver.observe(s);
        }
      }
    }

    function buildSplitRowHtml(item) {
      const active = state.splitActiveId === item.id;
      return (
        '<button type="button" class="split-row" data-split-id="' + esc(item.id) + '" aria-current="' + (active ? "true" : "false") + '" onclick="selectSplitItem(this.dataset.splitId)">' +
          '<div class="split-row-top">' +
            '<span class="split-row-title">' + esc(item.title) + '</span>' +
            '<span class="split-row-fw">' + esc(item.framework) + '</span>' +
          '</div>' +
          '<div class="split-row-meta">' +
            '<span class="truncate">' + esc(item.sourceName) + '</span>' +
            (item.code ? '<span class="split-row-code">' + esc(item.code) + '</span>' : '') +
          '</div>' +
        '</button>'
      );
    }

    function renderSplitGallery(grid, items) {
      if (!items.length) return;
      if (!state.splitActiveId || !items.some((x) => x.id === state.splitActiveId)) {
        state.splitActiveId = items[0].id;
      }
      grid.className = "split-browser";
      grid.innerHTML =
        '<div class="split-list-pane">' +
          '<div class="split-list-head">' +
            '<span class="tabular-nums">共 <strong class="studio-text">' + state.total.toLocaleString() + '</strong> 项</span>' +
            '<span class="split-kbd-hint"><kbd class="studio-kbd">↑</kbd><kbd class="studio-kbd">↓</kbd> 连续切换 · <kbd class="studio-kbd">↵</kbd> 检视</span>' +
          '</div>' +
          '<div id="split-list-scroll" class="split-list-scroll">' +
            '<div id="split-list-items">' + items.map(buildSplitRowHtml).join("") + '</div>' +
            '<div id="split-list-more" class="split-list-more">' +
              (state.hasMore ? '<button type="button" onclick="fetchMoreGallery()" class="studio-btn is-quiet is-compact">加载更多组件…</button>' : '已全部加载') +
            '</div>' +
          '</div>' +
        '</div>' +
        '<section class="split-stage-pane" aria-label="组件实时交互舞台">' +
          '<div class="split-stage-bar">' +
            '<div class="split-stage-heading">' +
              '<h3 id="split-stage-title" class="split-stage-title">—</h3>' +
              '<button id="split-stage-code" type="button" onclick="copySplitActiveCode()" title="点击复制组件编号" class="specimen-code" hidden></button>' +
              '<span id="split-stage-source" class="studio-badge"></span>' +
            '</div>' +
            '<div class="split-stage-controls">' +
              '<div class="insp-nav-group">' +
                '<button id="split-prev-btn" type="button" onclick="stepSplitItem(-1)" title="上一个 (↑)" aria-label="上一个组件" class="insp-action">‹</button>' +
                '<span id="split-nav-pos" class="insp-nav-pos tabular-nums">1 / ' + items.length + '</span>' +
                '<button id="split-next-btn" type="button" onclick="stepSplitItem(1)" title="下一个 (↓)" aria-label="下一个组件" class="insp-action">›</button>' +
              '</div>' +
              '<div id="split-tab-group" class="arc-segmented" role="group" aria-label="右栏视图">' +
                '<div class="arc-segmented-glider" aria-hidden="true"></div>' +
                '<button type="button" data-stab="preview" data-active="true" aria-pressed="true" onclick="setSplitTab(&quot;preview&quot;)" class="arc-segmented-btn">实时舞台</button>' +
                '<button type="button" data-stab="code" aria-pressed="false" onclick="setSplitTab(&quot;code&quot;)" class="arc-segmented-btn">快速看码</button>' +
              '</div>' +
              '<div id="split-vp-group" class="arc-segmented hidden xl:inline-flex" role="group" aria-label="视口宽度">' +
                '<div class="arc-segmented-glider" aria-hidden="true"></div>' +
                '<button type="button" data-svp="100%" data-active="true" aria-pressed="true" onclick="setSplitViewport(&quot;100%&quot;)" class="arc-segmented-btn">填满</button>' +
                '<button type="button" data-svp="768px" aria-pressed="false" onclick="setSplitViewport(&quot;768px&quot;)" class="arc-segmented-btn">平板</button>' +
                '<button type="button" data-svp="390px" aria-pressed="false" onclick="setSplitViewport(&quot;390px&quot;)" class="arc-segmented-btn">手机</button>' +
              '</div>' +
              '<button type="button" onclick="quickCopyComponent(state.splitActiveId)" class="studio-btn is-compact">复制源码</button>' +
              '<a id="split-newtab-link" href="#" target="_blank" rel="noopener" class="studio-btn is-compact is-icon" title="新窗预览" aria-label="新窗预览">' +
                '<svg aria-hidden="true" class="w-3.5 h-3.5" fill="none" stroke="currentColor" stroke-width="1.8" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M18 13v6a2 2 0 01-2 2H5a2 2 0 01-2-2V8a2 2 0 012-2h6M15 3h6v6M10 14L21 3"/></svg>' +
              '</a>' +
              '<button type="button" onclick="openInspector(state.splitActiveId)" class="studio-btn is-primary is-compact">完整检视 →</button>' +
            '</div>' +
          '</div>' +
          '<div class="split-stage-body">' +
            '<div id="split-frame-wrap" class="split-frame-wrap">' +
              '<iframe id="split-iframe" sandbox="allow-scripts" title="双栏速览实时组件舞台"></iframe>' +
              '<div id="split-stage-loading" class="split-stage-loading hidden">正在渲染组件舞台…</div>' +
            '</div>' +
            '<div id="split-code-pane" class="split-code-pane hidden">' +
              '<div class="split-code-toolbar">' +
                '<div id="split-file-tabs" class="flex min-w-0 items-center gap-1.5 flex-wrap"></div>' +
                '<button type="button" onclick="copySplitActiveFile()" class="studio-btn is-compact">复制当前文件</button>' +
              '</div>' +
              '<pre id="split-code-pre" class="split-code-pre code-pre" tabindex="0"></pre>' +
            '</div>' +
          '</div>' +
        '</section>';

      const listScroll = document.getElementById("split-list-scroll");
      if (listScroll) {
        listScroll.addEventListener("scroll", () => {
          if (state.hasMore && !state.loadingMore && listScroll.scrollTop + listScroll.clientHeight >= listScroll.scrollHeight - 200) {
            fetchMoreGallery();
          }
        }, { passive: true });
      }
      for (const id of ["split-tab-group", "split-vp-group"]) {
        const grp = document.getElementById(id);
        if (grp) segmentObserver.observe(grp);
      }
      setSplitTab(state.splitTab, true);
      setSplitViewport(state.splitViewport);
      selectSplitItem(state.splitActiveId, false);
    }

    function appendSplitRows(freshItems) {
      const container = document.getElementById("split-list-items");
      if (!container) return;
      container.insertAdjacentHTML("beforeend", freshItems.map(buildSplitRowHtml).join(""));
      const more = document.getElementById("split-list-more");
      if (more) {
        more.innerHTML = state.hasMore
          ? '<button type="button" onclick="fetchMoreGallery()" class="studio-btn is-quiet is-compact">加载更多组件…</button>'
          : "已全部加载 (" + state.items.length + ")";
      }
      updateSplitNavCounter();
    }

    function updateSplitNavCounter() {
      const idx = state.items.findIndex((x) => x.id === state.splitActiveId);
      const posEl = document.getElementById("split-nav-pos");
      const prevBtn = document.getElementById("split-prev-btn");
      const nextBtn = document.getElementById("split-next-btn");
      if (posEl) posEl.textContent = (idx >= 0 ? idx + 1 : 0) + " / " + state.total.toLocaleString();
      if (prevBtn) prevBtn.disabled = idx <= 0;
      if (nextBtn) nextBtn.disabled = idx < 0 || (idx >= state.items.length - 1 && !state.hasMore);
    }

    async function selectSplitItem(id, scrollIntoView = true) {
      const item = state.items.find((x) => x.id === id) || state.items[0];
      if (!item) return;
      state.splitActiveId = item.id;
      for (const row of document.querySelectorAll("#split-list-items .split-row")) {
        const active = row.dataset.splitId === item.id;
        row.setAttribute("aria-current", active ? "true" : "false");
        if (active && scrollIntoView) row.scrollIntoView({ block: "nearest" });
      }
      updateSplitNavCounter();

      const titleEl = document.getElementById("split-stage-title");
      const codeEl = document.getElementById("split-stage-code");
      const srcEl = document.getElementById("split-stage-source");
      const newtabEl = document.getElementById("split-newtab-link");
      if (titleEl) titleEl.textContent = item.title;
      if (codeEl) {
        codeEl.textContent = item.code || "";
        codeEl.hidden = !item.code;
      }
      if (srcEl) srcEl.textContent = item.sourceName + " · " + item.framework;
      if (newtabEl) {
        newtabEl.href = previewUrlFor(item, false);
        newtabEl.classList.toggle("hidden", Boolean(item.sourceOnly));
      }

      if (item.sourceOnly) {
        setSplitTab("code");
        loadSplitCodeDetail(item);
        return;
      }

      if (state.splitTab === "code") {
        loadSplitCodeDetail(item);
      }

      const iframe = document.getElementById("split-iframe");
      const loading = document.getElementById("split-stage-loading");
      if (!iframe) return;
      splitFrameRequest?.abort();
      const req = new AbortController();
      splitFrameRequest = req;
      loading?.classList.remove("hidden");
      iframe.classList.add("opacity-0");
      const onLoaded = () => {
        if (splitFrameRequest === req) {
          iframe.classList.remove("opacity-0");
          loading?.classList.add("hidden");
        }
      };
      iframe.addEventListener("load", onLoaded, { once: true });
      await loadPreviewIntoIframe(iframe, previewUrlFor(item, false), req.signal);
    }

    async function stepSplitItem(delta) {
      if (!state.items.length) return;
      const curIdx = Math.max(0, state.items.findIndex((x) => x.id === state.splitActiveId));
      const targetIdx = curIdx + delta;
      if (targetIdx < 0) return;
      if (targetIdx >= state.items.length - 4 && state.hasMore && !state.loadingMore) {
        fetchMoreGallery();
      }
      if (targetIdx >= state.items.length) {
        if (state.hasMore) {
          await fetchMoreGallery();
          if (targetIdx < state.items.length) selectSplitItem(state.items[targetIdx].id, true);
        }
        return;
      }
      selectSplitItem(state.items[targetIdx].id, true);
    }

    function setSplitTab(tab, skipFetch = false) {
      state.splitTab = tab === "code" ? "code" : "preview";
      setSegmentedActive("split-tab-group", (b) => b.dataset.stab === state.splitTab);
      document.getElementById("split-frame-wrap")?.classList.toggle("hidden", state.splitTab !== "preview");
      document.getElementById("split-code-pane")?.classList.toggle("hidden", state.splitTab !== "code");
      if (state.splitTab === "code" && !skipFetch) {
        const item = state.items.find((x) => x.id === state.splitActiveId);
        if (item) loadSplitCodeDetail(item);
      }
    }

    function setSplitViewport(width) {
      state.splitViewport = width;
      setSegmentedActive("split-vp-group", (b) => b.dataset.svp === width);
      const wrap = document.getElementById("split-frame-wrap");
      const iframe = document.getElementById("split-iframe");
      if (iframe) iframe.style.width = width;
      if (wrap) wrap.classList.toggle("is-framed", width !== "100%");
    }

    function copySplitActiveCode() {
      const item = state.items.find((x) => x.id === state.splitActiveId);
      if (item?.code) copyComponentCode(item.code);
    }

    async function loadSplitCodeDetail(item) {
      const pre = document.getElementById("split-code-pre");
      const tabs = document.getElementById("split-file-tabs");
      if (!pre || !tabs) return;
      if (splitDetailCache.has(item.id)) {
        const cached = splitDetailCache.get(item.id);
        state.splitFiles = cached.sourceFiles || [];
        state.splitActiveFileIdx = 0;
        renderSplitCodeFiles();
        return;
      }
      splitDetailRequest?.abort();
      const req = new AbortController();
      splitDetailRequest = req;
      pre.textContent = "正在加载源码…";
      tabs.innerHTML = "";
      try {
        const [src, slug] = item.id.split("/");
        const res = await fetch("/api/components/" + encodeURIComponent(src) + "/" + encodeURIComponent(slug), { signal: req.signal });
        if (!res.ok) throw new Error("HTTP " + res.status);
        const detail = await res.json();
        if (req.signal.aborted) return;
        cachePutBounded(splitDetailCache, item.id, detail, 48);
        if (state.splitActiveId !== item.id) return;
        state.splitFiles = detail.sourceFiles || [];
        state.splitActiveFileIdx = 0;
        renderSplitCodeFiles();
      } catch {
        if (!req.signal.aborted) pre.textContent = "加载源码失败，可点击右上角「完整检视」查看。";
      }
    }

    function renderSplitCodeFiles() {
      const tabs = document.getElementById("split-file-tabs");
      const pre = document.getElementById("split-code-pre");
      if (!tabs || !pre) return;
      if (!state.splitFiles.length) {
        tabs.innerHTML = "";
        pre.textContent = "该组件暂无源码文件。";
        return;
      }
      tabs.innerHTML = state.splitFiles.map((f, idx) => (
        '<button type="button" data-sfile="' + idx + '" onclick="selectSplitFile(Number(this.dataset.sfile))" class="studio-btn is-compact font-mono" aria-pressed="' + (idx === state.splitActiveFileIdx) + '">' +
          esc(f.fileName) + '</button>'
      )).join("");
      pre.textContent = state.splitFiles[state.splitActiveFileIdx]?.content || "";
    }

    function selectSplitFile(idx) {
      state.splitActiveFileIdx = idx;
      renderSplitCodeFiles();
    }

    async function copySplitActiveFile() {
      const f = state.splitFiles[state.splitActiveFileIdx];
      if (!f) return;
      const item = state.items.find((x) => x.id === state.splitActiveId);
      if (item) sendStudioPulse("code_copy", { targetCode: item.code || item.id });
      await navigator.clipboard.writeText(f.content);
      showToast("已复制文件：" + f.fileName);
    }

    function enqueuePreviewSlot(slot) {
      if (!slot || slot.dataset.mounted === "1" || slot.dataset.queued === "1") return;
      slot.dataset.queued = "1";
      const status = slot.querySelector(".preview-slot-status");
      if (status) status.textContent = "排队渲染…";
      previewLoadQueue.push(slot);
      drainPreviewQueue();
    }

    function drainPreviewQueue() {
      while (activePreviewLoads < MAX_CONCURRENT_PREVIEW_LOADS && previewLoadQueue.length > 0) {
        // Pick the queued slot closest to the viewport center so visible cards pop in first.
        const viewMid = (window.innerHeight || 900) * 0.5;
        let bestIdx = -1;
        let bestDist = Infinity;
        for (let i = previewLoadQueue.length - 1; i >= 0; i--) {
          const candidate = previewLoadQueue[i];
          if (!candidate || !candidate.isConnected || candidate.dataset.mounted === "1") {
            previewLoadQueue.splice(i, 1);
            continue;
          }
          const rect = candidate.getBoundingClientRect();
          const dist = Math.abs(rect.top + rect.height * 0.5 - viewMid);
          if (dist < bestDist) {
            bestDist = dist;
            bestIdx = i;
          }
        }
        if (bestIdx < 0) break;
        const [slot] = previewLoadQueue.splice(bestIdx, 1);
        slot.dataset.queued = "0";
        startSlotPreviewMount(slot, true);
      }
    }

    function startSlotPreviewMount(slot, trackedInQueue) {
      if (!slot || !slot.isConnected || slot.dataset.mounted === "1") {
        if (trackedInQueue) drainPreviewQueue();
        return;
      }
      slot.dataset.mounted = "1";
      slot.dataset.queued = "0";

      const prevController = slotAbortMap.get(slot);
      if (prevController) prevController.abort();
      const controller = new AbortController();
      slotAbortMap.set(slot, controller);

      const iframe = document.createElement("iframe");
      iframe.title = (slot.dataset.title || "组件") + " 预览";
      iframe.loading = "lazy";
      iframe.className = "opacity-0 transition-opacity motion-reduce:transition-none duration-300";
      iframe.setAttribute("sandbox", "allow-scripts");

      let released = false;
      const releaseSlot = () => {
        if (released) return;
        released = true;
        if (trackedInQueue) {
          activePreviewLoads = Math.max(0, activePreviewLoads - 1);
          drainPreviewQueue();
        }
      };

      if (trackedInQueue) activePreviewLoads++;
      const safetyTimer = setTimeout(releaseSlot, 4500);
      iframe.addEventListener("load", () => {
        clearTimeout(safetyTimer);
        iframe.classList.remove("opacity-0");
        releaseSlot();
      }, { once: true });

      slot.innerHTML = "";
      slot.appendChild(iframe);
      loadPreviewIntoIframe(iframe, slot.dataset.src, controller.signal).then((ok) => {
        if (!ok) {
          clearTimeout(safetyTimer);
          releaseSlot();
        }
      });
    }

    function mountSinglePreview(slot, immediate = false) {
      if (!slot || slot.dataset.mounted === "1") return;
      if (immediate) {
        const idx = previewLoadQueue.indexOf(slot);
        if (idx >= 0) previewLoadQueue.splice(idx, 1);
        startSlotPreviewMount(slot, false);
        return;
      }
      enqueuePreviewSlot(slot);
    }

    function evictOffscreenPreview(slot) {
      if (!slot) return;
      const qIdx = previewLoadQueue.indexOf(slot);
      if (qIdx >= 0) {
        previewLoadQueue.splice(qIdx, 1);
        slot.dataset.queued = "0";
      }
      if (slot.dataset.mounted !== "1") return;
      const controller = slotAbortMap.get(slot);
      if (controller) {
        controller.abort();
        slotAbortMap.delete(slot);
      }
      const iframe = slot.querySelector("iframe");
      if (iframe) {
        iframe.removeAttribute("srcdoc");
        iframe.src = "about:blank";
      }
      slot.dataset.mounted = "0";
      slot.innerHTML = buildPreviewPlaceholderHtml("滑回即可秒开");
    }

    function setupPreviewObserver() {
      previewObserver?.disconnect();
      evictObserver?.disconnect();
      clearPreviewQueue();
      if (!state.autoPreview) return;

      const slots = Array.from(document.querySelectorAll(".preview-slot"));
      previewObserver = new IntersectionObserver(
        (entries) => {
          for (const entry of entries) {
            if (entry.isIntersecting) {
              enqueuePreviewSlot(entry.target);
            } else if (entry.target.dataset.queued === "1") {
              const idx = previewLoadQueue.indexOf(entry.target);
              if (idx >= 0) previewLoadQueue.splice(idx, 1);
              entry.target.dataset.queued = "0";
            }
          }
        },
        { rootMargin: "180px 0px" }
      );
      evictObserver = new IntersectionObserver(
        (entries) => {
          for (const entry of entries) {
            if (!entry.isIntersecting && entry.target.dataset.mounted === "1") {
              evictOffscreenPreview(entry.target);
            }
          }
        },
        { rootMargin: "1100px 0px" }
      );
      for (const s of slots) {
        previewObserver.observe(s);
        evictObserver.observe(s);
      }
    }

    function setupInfiniteObserver() {
      infiniteObserver?.disconnect();
      if (state.displayMode !== "masonry") return;
      const sentinel = document.getElementById("infinite-sentinel");
      if (!sentinel) return;
      infiniteObserver = new IntersectionObserver(
        (entries) => {
          if (entries.some((e) => e.isIntersecting) && state.hasMore && !state.loadingMore) {
            fetchMoreGallery();
          }
        },
        { rootMargin: "520px 0px" }
      );
      infiniteObserver.observe(sentinel);
    }

    function renderPagination() {
      const bar = document.getElementById("pagination-bar");
      if (!bar) return;
      if (!state.items.length) {
        bar.innerHTML = "";
        return;
      }
      const loaded = state.items.length;
      const total = Math.max(loaded, state.total);
      const pct = Math.max(3, Math.min(100, Math.round((loaded / Math.max(1, total)) * 100)));
      const loadBtn = state.hasMore
        ? '<button type="button" ' + (state.loadingMore ? 'disabled ' : '') + 'onclick="fetchMoreGallery()" class="studio-btn is-compact pill-cta">' +
            (state.loadingMore ? '正在加载下一批…' : '加载更多组件 (' + Math.min(state.pageSize, total - loaded) + ')') +
          '</button>'
        : '<span class="text-xs studio-muted">已展示全部匹配组件</span>';
      const topBtn = loaded > state.pageSize
        ? '<button type="button" onclick="scrollToWorkbenchTop(true)" class="studio-btn is-quiet is-compact">回到顶部 ↑</button>'
        : '';
      bar.innerHTML =
        '<div class="infinite-status tabular-nums">' +
          '<span>已加载 <strong class="studio-text">' + loaded.toLocaleString() + '</strong> / ' + total.toLocaleString() + ' 项组件</span>' +
          '<span class="infinite-progress-track" aria-hidden="true"><span class="infinite-progress-fill" style="width:' + pct + '%"></span></span>' +
        '</div>' +
        '<div class="flex items-center gap-2">' + loadBtn + topBtn + '</div>';
    }

    function setCategoryFilter(category) {
      state.category = category;
      state.page = 1;
      for (const button of document.querySelectorAll("[data-category]")) {
        button.setAttribute("aria-pressed", String(button.dataset.category === category));
      }
      if (state.atlasOpen) renderCategoryAtlas();
      fetchGallery();
    }

    function setSourceFilter(source) {
      state.source = source;
      state.page = 1;
      updateSourceSelection();
      if (state.atlasOpen) renderCategoryAtlas();
      fetchGallery();
    }

    function updateSourceSelection() {
      for (const button of document.querySelectorAll("#view-gallery button[data-source]")) {
        button.setAttribute("aria-pressed", String(button.dataset.source === state.source));
      }
    }

    function setTagFilter(tag) {
      state.tag = state.tag === tag ? "" : (tag || "");
      state.page = 1;
      fetchGallery();
    }

    function setKindFilter(kind) {
      state.kind = kind;
      state.page = 1;
      for (const button of document.querySelectorAll("#kind-pills [data-kind]")) {
        button.setAttribute("aria-pressed", String(button.dataset.kind === kind));
      }
      fetchGallery();
    }

    function toggleHtmlOnly() {
      state.framework = document.getElementById("chk-html-only").checked ? "html-css" : "all";
      state.page = 1;
      fetchGallery();
    }

    function toggleAutoPreview() {
      state.autoPreview = document.getElementById("chk-auto-preview").checked;
      for (const slot of document.querySelectorAll('.preview-slot[data-mounted="0"]')) {
        slot.dataset.queued = "0";
        slot.innerHTML = buildPreviewPlaceholderHtml();
      }
      setupPreviewObserver();
    }

    function toggleGalleryFilters(button, expanded = button?.getAttribute("aria-expanded") !== "true") {
      if (button) button.setAttribute("aria-expanded", String(expanded));
      document.getElementById("gallery-sidebar").dataset.expanded = String(expanded);
      document.getElementById("gallery-drawer-backdrop")?.classList.toggle("open", Boolean(expanded));
    }

    function showGalleryResults() {
      toggleGalleryFilters(document.getElementById("btn-filter-toggle"), false);
      const heading = document.getElementById("gallery-heading");
      heading.focus({ preventScroll: true });
      heading.scrollIntoView({ block: "start", behavior: reducedMotion.matches ? "auto" : "smooth" });
    }

    function clearSearch() {
      clearTimeout(searchTimer);
      state.q = "";
      document.getElementById("search-input").value = "";
      document.getElementById("search-clear").classList.add("hidden");
      state.page = 1;
      fetchGallery();
    }

    function resetAllFilters() {
      clearTimeout(searchTimer);
      state.q = "";
      state.tag = "";
      state.source = "all";
      state.category = "all";
      state.kind = "all";
      state.framework = "all";
      state.page = 1;
      document.getElementById("search-input").value = "";
      document.getElementById("search-clear").classList.add("hidden");
      document.getElementById("chk-html-only").checked = false;
      renderCategorySidebar();
      renderSourceSidebar();
      updateSourceSelection();
      setKindFilter("all");
    }

    // =========================================================================
    // QUICK COPY
    // =========================================================================
    function joinSourceFiles(files) {
      if (files.length === 1) return files[0].content;
      return files.map((file) => "// ===== " +
        (file.sourcePath || file.originalPath || file.fileName) + " =====\\n" + file.content)
        .join("\\n\\n");
    }

    async function copyComponentCode(code) {
      if (!code) return;
      sendStudioPulse("code_copy", { targetCode: code });
      try {
        await navigator.clipboard.writeText(code);
        showToast("已复制组件编号：" + code);
      } catch {
        showToast("组件编号：" + code, "info");
      }
    }

    async function copyInspectorCode() {
      if (state.inspDetail?.code) await copyComponentCode(state.inspDetail.code);
    }

    async function copyInspectorApiUrl() {
      const code = state.inspDetail?.code || state.inspDetail?.id;
      if (!code) return;
      sendStudioPulse("code_copy", { targetCode: code });
      const url = window.location.origin + "/api/v1/components/" + encodeURIComponent(code) + "/code";
      try {
        await navigator.clipboard.writeText(url);
        showToast("已复制完整取码 API：" + code);
      } catch {
        showToast("取码 API：" + url, "info");
      }
    }

    async function quickCopyComponent(id) {
      const [src, slug] = id.split("/");
      const res = await fetch("/api/components/" + encodeURIComponent(src) + "/" + encodeURIComponent(slug));
      const detail = await res.json();
      const files = detail.sourceFiles || [];
      if (!files.length) {
        showToast("未找到源码文件", "warn");
        return;
      }
      sendStudioPulse("code_copy", { targetCode: detail.code || detail.id });
      await navigator.clipboard.writeText(joinSourceFiles(files));
      showToast("已复制 " + detail.title + " · " + files.length + " 个文件");
    }

    // =========================================================================
    // ARC UI / CMDK COMMAND PALETTE (⌘K / Ctrl+K)
    // =========================================================================
    const commandInput = document.getElementById("cmd-input");
    const commandResults = document.getElementById("cmd-results");

    function openCommandPalette() {
      if (state.cmdOpen) return;
      cmdReturnFocus = document.activeElement;
      state.cmdOpen = true;
      document.getElementById("command-palette-modal").classList.remove("hidden");
      refreshOverlayState();
      commandInput.value = "";
      commandInput.setAttribute("aria-expanded", "true");
      renderDefaultCommandItems();
      commandInput.focus({ preventScroll: true });
    }

    function closeCommandPalette() {
      if (!state.cmdOpen) return;
      state.cmdOpen = false;
      clearTimeout(cmdTimer);
      cmdSearchVersion++;
      commandInput.setAttribute("aria-expanded", "false");
      document.getElementById("command-palette-modal").classList.add("hidden");
      refreshOverlayState();
      if (cmdReturnFocus?.isConnected) cmdReturnFocus.focus({ preventScroll: true });
      cmdReturnFocus = null;
    }

    function appearanceCommands(query = "") {
      return STUDIO_APPEARANCES.filter((item) => ("工作台外观 " + item.label + " " + item.keywords).includes(query)).map((item) => ({
        group: "工作台外观",
        label: "切换为「" + item.label + "」",
        meta: item.id === document.documentElement.dataset.studioAppearance ? "当前" : "仅工作台",
        run: () => { closeCommandPalette(); setStudioAppearance(item.id); },
      }));
    }

    function renderDefaultCommandItems() {
      const items = [
        {
          group: "快捷导航",
          label: state.displayMode === "split" ? "切换回「瀑布流无限滚动」" : "切换为「双栏速览模式（↑ ↓ 连续刷组件）」",
          meta: state.displayMode === "split" ? "Masonry" : "Split View",
          run: () => { closeCommandPalette(); setGalleryDisplayMode(state.displayMode === "split" ? "masonry" : "split"); },
        },
        {
          group: "快捷导航",
          label: "展开全部 18 个语义分类与 85 个组件库",
          meta: "Atlas",
          run: () => { closeCommandPalette(); openWorkbenchAtlas(); },
        },
        {
          group: "快捷导航",
          label: "重置全部画廊筛选条件",
          meta: "Reset",
          run: () => { closeCommandPalette(); resetAllFilters(); },
        },
        ...appearanceCommands(),
      ];
      state.cmdItems = items;
      state.cmdActiveIdx = 0;
      renderCommandResults();
    }

    function onCommandInput() {
      clearTimeout(cmdTimer);
      const searchVersion = ++cmdSearchVersion;
      const q = commandInput.value.trim();
      if (!q) {
        renderDefaultCommandItems();
        return;
      }
      const matchedAppearances = appearanceCommands(q.toLowerCase());

      state.cmdItems = [];
      renderCommandResults("正在搜索…");
      cmdTimer = setTimeout(async () => {
        let components = [];
        try {
          const res = await fetch("/api/components?q=" + encodeURIComponent(q) + "&limit=10");
          if (res.ok) components = (await res.json()).items || [];
        } catch {
          // Theme and gallery commands remain available if the catalog request fails.
        }
        if (searchVersion !== cmdSearchVersion || !state.cmdOpen) return;
        const compItems = components.map((it) => ({
          group: "组件",
          label: it.title,
          meta: (it.code ? it.code + " · " : "") + it.sourceName + " · " + it.framework,
          run: () => { closeCommandPalette(); openInspector(it.id); },
        }));
        state.cmdItems = [
          ...compItems,
          ...matchedAppearances,
          {
            group: "样式库",
            label: "搜索「" + q + "」",
            run: () => {
              closeCommandPalette();
              clearTimeout(searchTimer);
              state.q = q;
              state.page = 1;
              document.getElementById("search-input").value = q;
              document.getElementById("search-clear").classList.remove("hidden");
              fetchGallery();
            },
          },
        ];
        state.cmdActiveIdx = 0;
        renderCommandResults();
      }, 150);
    }

    function renderCommandResults(status = "未找到匹配项") {
      if (!state.cmdItems.length) {
        commandInput.removeAttribute("aria-activedescendant");
        commandResults.innerHTML = '<div role="status" class="py-10 text-center text-xs studio-muted">' + esc(status) + '</div>';
        return;
      }
      let lastGroup = "";
      commandResults.innerHTML = state.cmdItems.map((item, index) => {
        const header = item.group !== lastGroup
          ? '<div aria-hidden="true" class="px-2.5 pt-2 pb-1 studio-eyebrow">' + esc(item.group) + '</div>'
          : "";
        lastGroup = item.group;
        return (
          header + '<button type="button" id="cmd-option-' + index + '" role="option" tabindex="-1" aria-selected="false" data-cmd-index="' + index + '" ' +
          'class="command-option w-full px-3 py-2 rounded-lg text-left flex items-center justify-between gap-2.5 cursor-pointer studio-secondary">' +
            '<span class="text-xs font-medium truncate">' + esc(item.label) + '</span>' +
            (item.meta ? '<span class="text-[11px] max-w-[45%] truncate studio-muted shrink-0">' + esc(item.meta) + '</span>' : '') +
          '</button>'
        );
      }).join("");
      commandResults.scrollTop = 0;
      setCommandActive(state.cmdActiveIdx);
    }

    function setCommandActive(index, scroll = false) {
      const option = document.getElementById("cmd-option-" + index);
      if (!option) return;
      commandResults.querySelector('[aria-selected="true"]')?.setAttribute("aria-selected", "false");
      state.cmdActiveIdx = index;
      option.setAttribute("aria-selected", "true");
      commandInput.setAttribute("aria-activedescendant", option.id);
      if (scroll) option.scrollIntoView({ block: "nearest" });
    }

    commandResults.addEventListener("pointerover", (event) => {
      const option = event.target.closest("[data-cmd-index]");
      if (option) setCommandActive(Number(option.dataset.cmdIndex));
    });
    commandResults.addEventListener("click", (event) => {
      const option = event.target.closest("[data-cmd-index]");
      if (option) runCommandIdx(Number(option.dataset.cmdIndex));
    });

    function runCommandIdx(idx) {
      const item = state.cmdItems[idx];
      if (item && typeof item.run === "function") item.run();
    }

    // =========================================================================
    // COMPONENT INSPECTOR & SANDBOX
    // =========================================================================
    function renderInspectorVersions(picker, versions, selectedId) {
      const groups = new Map();
      picker.replaceChildren();
      for (const version of versions) {
        const option = new Option(version.label, version.id);
        if (!version.group) {
          picker.appendChild(option);
          continue;
        }
        let group = groups.get(version.group);
        if (!group) {
          group = document.createElement('optgroup');
          group.label = version.group;
          groups.set(version.group, group);
          picker.appendChild(group);
        }
        group.appendChild(option);
      }
      picker.value = selectedId;
    }

    async function openInspector(id, switchingVersion = false, versionTrigger = null) {
      const picker = document.getElementById('insp-version');
      const versionWrap = document.getElementById('insp-version-wrap');
      if (switchingVersion && !state.inspDetail?.versions?.some(version => version.id === id)) return;
      versionWrap.setAttribute('aria-busy', String(switchingVersion));
      inspectorRequest?.abort();
      const request = new AbortController();
      inspectorRequest = request;
      const trigger = versionTrigger ?? document.activeElement;
      const [src, slug] = id.split("/");
      let detail;
      try {
        const url = "/api/components/" + encodeURIComponent(src) + "/" + encodeURIComponent(slug) + "?variants=1";
        const res = await fetch(url, { signal: request.signal });
        if (!res.ok) throw new Error(res.status === 404 ? "未找到该组件" : "请求失败");
        detail = await res.json();
      } catch (error) {
        if (!request.signal.aborted) {
          inspectorRequest = null;
          if (state.inspDetail) picker.value = state.inspDetail.id;
          versionWrap.removeAttribute('aria-busy');
          showToast("读取组件失败：" + error.message, "warn");
        }
        return;
      }
      if (request.signal.aborted) return;
      inspectorRequest = null;
      sandboxRequest?.abort();
      if (!state.inspDetail) inspectorReturnFocus = trigger;
      const previousTab = state.inspTab;
      const viewport = switchingVersion ? inspectorFrame.style.width || "100%" : "100%";
      state.inspDetail = detail;
      if (!switchingVersion) {
        sendStudioPulse("component_inspect", { targetCode: detail.code || detail.id });
      }
      const versions = detail.versions || [];
      renderInspectorVersions(picker, versions, detail.id);
      versionWrap.hidden = versions.length < 2;
      versionWrap.removeAttribute('aria-busy');
      if (!switchingVersion) state.inspTheme = "original";
      state.inspPropValues = Object.create(null);

      const allFiles = (detail.sourceFiles || []).map((file) => ({
        ...file,
        label: file.fileName,
        framework: detail.framework,
      }));
      state.inspFiles = allFiles;
      state.inspActiveFileIdx = 0;
      state.sandboxFile = allFiles[0] ?? null;

      document.getElementById("insp-title").textContent = detail.title;
      const codeBtn = document.getElementById("insp-code-badge");
      if (codeBtn) {
        codeBtn.textContent = detail.code || "";
        codeBtn.hidden = !detail.code;
      }
      document.getElementById("insp-source-badge").textContent = detail.sourceName;
      document.getElementById("insp-fw-badge").textContent = detail.framework;
      document.getElementById("insp-meta-line").textContent =
        detail.id + " · " + detail.description + " · " + detail.license;
      const inspTags = document.getElementById("insp-tags-row");
      if (inspTags) {
        const tagList = Array.isArray(detail.tags) ? detail.tags : [];
        inspTags.hidden = tagList.length === 0;
        inspTags.innerHTML = tagList.map((tag) => (
          '<button type="button" class="specimen-tag-chip" data-tag="' + esc(tag) + '" aria-pressed="' + (state.tag === tag) + '" onclick="closeInspector(); setTagFilter(this.dataset.tag)">#' + esc(tag) + '</button>'
        )).join("");
      }
      document.getElementById("insp-file-count").textContent = String(allFiles.length);
      const upstream = document.getElementById("insp-home-link");
      upstream.href = detail.sourceUrl || detail.homepage || "#";
      upstream.textContent = detail.sourceUrl ? "上游源码" : "来源官网";
      for (const id of ["insp-newtab-link", "insp-tab-preview", "insp-tab-sandbox", "insp-send-sandbox"]) {
        document.getElementById(id).classList.toggle("hidden", detail.sourceOnly);
      }
      document.getElementById("insp-iframe").title = detail.title + " 预览";

      const links = detail.relatedSources || [];
      const sourceDeps = document.getElementById("insp-source-deps");
      sourceDeps.classList.toggle("hidden", !links.length);
      sourceDeps.replaceChildren();
      if (links.length) {
        const label = document.createElement("span");
        label.className = "text-xs studio-secondary";
        label.textContent = "关联源码";
        sourceDeps.append(label);
        for (const link of links) {
          const button = document.createElement("button");
          button.type = "button";
          button.className = "studio-btn is-compact";
          button.textContent = link.title;
          button.addEventListener("click", () => openInspector(link.id));
          sourceDeps.append(button);
        }
      }

      const deps = Array.from(new Set(detail.dependencies || []))
        .filter((d) => d && d !== "cn");
      const depsBar = document.getElementById("insp-deps-bar");
      depsBar.classList.toggle("hidden", detail.framework === "go" || !deps.length);
      document.getElementById("insp-deps-cmd").textContent = deps.length ? "pnpm add " + deps.join(" ") : "";

      renderInspectorFiles();
      document.getElementById("sandbox-editor").value = state.sandboxFile?.content ?? "";
      document.getElementById("sandbox-iframe").removeAttribute("srcdoc");
      setSandboxStatus("就绪");
      const modal = document.getElementById("inspector-modal");
      modal.classList.remove("hidden");
      refreshOverlayState();
      updateInspectorNav();
      setInspectorTab(detail.sourceOnly ? "code" : switchingVersion ? previousTab : "preview");
      if (detail.sourceOnly) {
        inspectorFrame.src = "about:blank";
      } else {
        setInspViewport(viewport);
        renderInspectorThemeOptions();
        renderInspectorProps();
        reloadInspectorIframe();
      }
      if (!state.cmdOpen && !switchingVersion) {
        const target = versionTrigger && !versionWrap.hidden ? picker : document.getElementById("insp-close-btn");
        target.focus({ preventScroll: true });
      }
    }

    function updateInspectorNav() {
      const group = document.getElementById("insp-nav-group");
      const posEl = document.getElementById("insp-nav-pos");
      const prevBtn = document.getElementById("insp-prev-btn");
      const nextBtn = document.getElementById("insp-next-btn");
      if (!group) return;
      if (!state.inspDetail || !state.items.length) {
        group.hidden = true;
        return;
      }
      const idx = state.items.findIndex((item) => item.id === state.inspDetail.id);
      if (idx < 0) {
        group.hidden = true;
        return;
      }
      group.hidden = false;
      if (posEl) posEl.textContent = (idx + 1) + " / " + Math.max(state.items.length, state.total).toLocaleString();
      if (prevBtn) prevBtn.disabled = idx <= 0;
      if (nextBtn) nextBtn.disabled = idx >= state.items.length - 1 && !state.hasMore;
    }

    async function stepInspector(delta) {
      if (!state.inspDetail || !state.items.length) return;
      const curIdx = state.items.findIndex((item) => item.id === state.inspDetail.id);
      if (curIdx < 0) return;
      const targetIdx = curIdx + delta;
      if (targetIdx < 0) return;
      if (targetIdx >= state.items.length) {
        if (!state.hasMore) return;
        await fetchMoreGallery();
      }
      const target = state.items[targetIdx];
      if (!target) return;
      const keepTab = state.inspTab === "code" ? "code" : "preview";
      await openInspector(target.id);
      if (keepTab === "code" && state.inspDetail && !state.inspDetail.sourceOnly) {
        setInspectorTab("code");
      }
      if (state.displayMode === "split" && state.inspDetail?.id === target.id) {
        selectSplitItem(target.id, true);
      }
    }

    function refreshOverlayState() {
      const hasOverlay = Boolean(state.inspDetail) || state.cmdOpen;
      for (const id of ["oculi-opening-hero", "studio-header", "view-gallery"]) {
        const node = document.getElementById(id);
        if (node) node.inert = hasOverlay;
      }
      document.getElementById("inspector-modal").inert = state.cmdOpen;
      document.body.style.overflow = hasOverlay ? "hidden" : "";
    }

    function closeInspector() {
      inspectorRequest?.abort();
      inspectorRequest = null;
      if (!state.inspDetail) return;
      sandboxRequest?.abort();
      sandboxRequest = null;
      state.inspDetail = null;
      document.getElementById("inspector-modal").classList.add("hidden");
      document.getElementById("insp-iframe").src = "about:blank";
      document.getElementById("sandbox-iframe").removeAttribute("srcdoc");
      refreshOverlayState();
      const fallbackEl = document.getElementById("studio-brand-btn") || document.getElementById("search-input");
      (inspectorReturnFocus?.isConnected ? inspectorReturnFocus : fallbackEl)?.focus({ preventScroll: true });
      inspectorReturnFocus = null;
    }

    const originalPreviewTheme = { id: "original", label: "原始主题" };

    function inspectorThemeChoices() {
      return state.inspDetail?.previewThemes?.raw ?? [originalPreviewTheme];
    }

    function renderInspectorThemeOptions() {
      const options = inspectorThemeChoices();
      if (!options.some((option) => option.id === state.inspTheme)) state.inspTheme = "original";
      const group = document.getElementById("insp-theme-dots");
      const canSwitch = options.length > 1;
      group.classList.toggle("hidden", !canSwitch);
      group.removeAttribute("data-positioned");
      const help = document.getElementById("insp-theme-help");
      help.classList.toggle("hidden", canSwitch);
      help.textContent = canSwitch ? "" : "保留组件原始样式";
      if (!canSwitch) {
        group.innerHTML = "";
        return;
      }
      group.innerHTML = '<div class="arc-segmented-glider" aria-hidden="true"></div>' + options.map((option) =>
        '<button type="button" class="arc-segmented-btn" data-theme-choice="' + esc(option.id) + '" ' +
        'onclick="setInspectorTheme(this.dataset.themeChoice)">' + esc(option.label) + '</button>'
      ).join("");
      setSegmentedActive("insp-theme-dots", (button) => button.dataset.themeChoice === state.inspTheme);
    }

    function setInspectorTheme(themeId) {
      if (themeId === state.inspTheme || !inspectorThemeChoices().some((option) => option.id === themeId)) return;
      state.inspTheme = themeId;
      setSegmentedActive("insp-theme-dots", (button) => button.dataset.themeChoice === themeId);
      reloadInspectorIframe();
    }

    function inspectorPreviewUrl(includeProps = false) {
      const { sourceId, slug } = state.inspDetail;
      const params = new URLSearchParams({ mode: "raw" });
      if (state.inspTheme !== "original") params.set("theme", state.inspTheme);
      if (includeProps && Object.keys(state.inspPropValues).length) {
        params.set("props", JSON.stringify(state.inspPropValues));
      }
      return "/preview/" + encodeURIComponent(sourceId) + "/" + encodeURIComponent(slug) + "?" + params;
    }

    function updateInspectorNewTabLink() {
      document.getElementById("insp-newtab-link").href = inspectorPreviewUrl(true);
    }

    const inspectorFrame = document.getElementById("insp-iframe");
    const inspectorLoading = document.getElementById("insp-preview-loading");

    function reloadInspectorIframe() {
      updateInspectorNewTabLink();
      inspectorLoading.classList.remove("hidden");
      inspectorFrame.src = inspectorPreviewUrl();
    }

    function sendInspectorProps() {
      if (!state.inspDetail?.previewControls?.fields.length) return;
      inspectorFrame.contentWindow?.postMessage({ type: "uiux-set-preview-props", values: state.inspPropValues }, "*");
    }

    window.addEventListener("message", (event) => {
      if (event.origin !== "null" || event.source !== inspectorFrame.contentWindow || !state.inspDetail) return;
      if (event.data?.type === "uiux-preview-props-ready") sendInspectorProps();
      if (event.data?.type === "uiux-preview-shortcut") {
        if (event.data.key === "Escape") {
          if (state.cmdOpen) closeCommandPalette();
          else closeInspector();
        } else if (event.data.key === "search") {
          if (state.cmdOpen) closeCommandPalette();
          else openCommandPalette();
        }
      }
    });

    inspectorFrame.addEventListener("load", () => {
      inspectorLoading.classList.add("hidden");
      if (state.inspDetail) sendInspectorProps();
    });

    const inspectorFrameFit = document.getElementById("insp-frame-fit");

    function fitInspectorViewport() {
      const width = inspectorFrame.style.width;
      const available = inspectorFrameFit.clientWidth;
      // Keep the iframe viewport used by media queries; scale only its presentation.
      const scale = width.endsWith("px") && available > 0 ? Math.min(1, available / parseFloat(width)) : 1;
      inspectorFrame.style.setProperty("--insp-frame-scale", String(scale));
    }
    new ResizeObserver(fitInspectorViewport).observe(inspectorFrameFit);

    function setInspViewport(width) {
      setSegmentedActive("insp-viewport-group", (button) => button.dataset.vp === width);
      inspectorFrame.style.width = width;
      document.getElementById("insp-preview-stage").classList.toggle("is-framed", width !== "100%");
      fitInspectorViewport();
    }

    function setInspectorTab(tab) {
      if (state.inspDetail?.sourceOnly) tab = "code";
      state.inspTab = tab;
      document.getElementById("insp-pane-preview").classList.toggle("hidden", tab !== "preview");
      document.getElementById("insp-pane-code").classList.toggle("hidden", tab !== "code");
      document.getElementById("insp-pane-sandbox").classList.toggle("hidden", tab !== "sandbox");
      setSegmentedActive("insp-tabs", (button) => button.id === "insp-tab-" + tab);
      if (tab === "sandbox") runSandboxPreview();
    }

    const inspectorPropsFields = document.getElementById("insp-props-fields");
    const inspectorPropsReset = document.getElementById("insp-props-reset");

    function inspectorPropValue(field) {
      return state.inspPropValues[field.name] ?? field.defaultValue;
    }

    function paletteSelection(field) {
      const value = state.inspPropValues[field.name];
      if (!Array.isArray(value)) return -1;
      return (field.palettes || []).findIndex(({ colors }) =>
        colors.length === value.length && colors.every((color, i) => color.toLowerCase() === value[i].toLowerCase())
      ) + 1;
    }

    function renderInspectorPalette(field, description) {
      const palettes = field.palettes || [];
      const selected = paletteSelection(field);
      const value = inspectorPropValue(field) || palettes[0]?.colors || [];
      const chips = palettes.map(({ label, colors }, i) => {
        const swatch = colors.filter((color) => /^#[0-9a-f]{6}$/i.test(color)).map((color) => '<i style="background:' + color + '"></i>').join("");
        return '<button type="button" class="insp-action insp-palette" data-palette="' + (i + 1) + '" aria-pressed="' + (selected === i + 1) + '"><span class="insp-swatch" aria-hidden="true">' + swatch + '</span>' + esc(label) + '</button>';
      }).join("");
      const colorInputs = Array.from({ length: 3 }, (_, i) =>
        '<input type="color" data-color-index="' + i + '" aria-label="' + esc(field.label) + ' · 颜色 ' + (i + 1) + '" value="' + esc(value[i] || "#9ba3ff") + '" />'
      ).join("");
      return '<legend>' + esc(field.label) + '</legend>' + description + '<div class="insp-palettes">' +
        '<button type="button" class="insp-action insp-palette" data-palette="-1" aria-pressed="' + (selected === -1) + '">' + (field.defaultValue ? '默认' : '跟随主题') + '</button>' +
        chips + '</div><details class="insp-custom-colors"' + (selected === 0 ? ' open' : '') + '><summary>自定义颜色</summary><div class="flex gap-2">' + colorInputs + '</div></details>';
    }

    function renderInspectorProp(field, index) {
      const value = inspectorPropValue(field);
      const fieldId = "insp-prop-" + esc(field.name);
      const descriptionId = fieldId + "-description";
      const description = field.description ? '<p id="' + descriptionId + '" class="insp-field-description">' + esc(field.description) + '</p>' : '';
      const input = ' id="' + fieldId + '"' + (field.description ? ' aria-describedby="' + descriptionId + '"' : '');
      const container = ' class="insp-field" data-prop-index="' + index + '">';
      const label = '<label for="' + fieldId + '">' + esc(field.label) + '</label>';

      if (field.type === "colors") {
        return '<fieldset' + container + renderInspectorPalette(field, description) + '</fieldset>';
      }
      if (field.type === "boolean" && typeof field.defaultValue === "boolean") {
        return '<div' + container + '<label for="' + fieldId + '" class="insp-field-row cursor-pointer"><span>' + esc(field.label) + '</span><span class="relative inline-flex">' +
          '<input type="checkbox" role="switch" class="sr-only"' + input + (value ? ' checked' : '') + ' />' +
          '<span class="arc-switch" aria-hidden="true"></span></span></label>' + description + '</div>';
      }
      if (field.type === "boolean" || field.type === "select") {
        const choices = field.type === "boolean" ? [["true", "开"], ["false", "关"]] : (field.options || []).map((option) => [option, option]);
        if (field.defaultValue === undefined) choices.unshift(["", "默认"]);
        const options = choices.map(([key, text]) => '<option value="' + esc(key) + '"' + (String(value ?? "") === key ? ' selected' : '') + '>' + esc(text) + '</option>').join("");
        return '<div' + container + label + '<select class="insp-input"' + input + '>' + options + '</select>' + description + '</div>';
      }
      if (field.type === "number") {
        const bounded = Number.isFinite(field.min) && Number.isFinite(field.max) && Number.isFinite(value);
        const bounds = (Number.isFinite(field.min) ? ' min="' + field.min + '"' : '') + (Number.isFinite(field.max) ? ' max="' + field.max + '"' : '');
        const step = Number.isFinite(field.step) ? field.step : "any";
        const valueAttr = ' value="' + esc(value ?? "") + '"';
        if (bounded) {
          return '<div' + container + '<div class="insp-field-row">' + label + '<output for="' + fieldId + '" class="insp-value">' + esc(value) + '</output></div>' +
            '<input type="range" class="insp-range"' + input + bounds + ' step="' + step + '"' + valueAttr + ' />' + description + '</div>';
        }
        return '<div' + container + label + '<input type="number" class="insp-input" placeholder="默认"' + input + bounds + ' step="' + step + '"' + valueAttr + ' />' + description + '</div>';
      }
      return '<div' + container + label + '<input type="text" class="insp-input" placeholder="默认"' + input + ' value="' + esc(value ?? "") + '" />' + description + '</div>';
    }

    function renderInspectorProps() {
      const fields = state.inspDetail?.previewControls?.fields || [];
      const canEdit = fields.length > 0;
      document.getElementById("insp-props-actions").classList.toggle("hidden", !canEdit);
      inspectorPropsReset.disabled = !Object.keys(state.inspPropValues).length;
      if (canEdit) {
        inspectorPropsFields.innerHTML = fields.map(renderInspectorProp).join("");
      } else {
        inspectorPropsFields.innerHTML = '<p class="insp-field-description">此组件暂无可调参数。可以在改码沙盒中编辑。</p>';
      }
    }

    function applyInspectorProp(field, value) {
      if (value === undefined) delete state.inspPropValues[field.name];
      else state.inspPropValues[field.name] = value;
      inspectorPropsReset.disabled = !Object.keys(state.inspPropValues).length;
      sendInspectorProps();
      updateInspectorNewTabLink();
    }

    function updatePaletteSelection(container, field) {
      const selected = paletteSelection(field);
      for (const button of container.querySelectorAll("[data-palette]")) {
        button.setAttribute("aria-pressed", String(Number(button.dataset.palette) === selected));
      }
    }

    inspectorPropsFields.addEventListener("input", (event) => {
      const input = event.target;
      const container = input.closest("[data-prop-index]");
      const field = state.inspDetail?.previewControls?.fields[Number(container?.dataset.propIndex)];
      if (!field) return;
      if (field.type === "colors") {
        applyInspectorProp(field, Array.from(container.querySelectorAll('input[type="color"]'), (color) => color.value));
        updatePaletteSelection(container, field);
      } else if (field.type === "number") {
        if (input.value === "" && !input.validity.badInput) applyInspectorProp(field, undefined);
        else if (input.validity.valid && Number.isFinite(input.valueAsNumber)) {
          const output = container.querySelector("output");
          if (output) output.textContent = input.value;
          applyInspectorProp(field, input.valueAsNumber);
        }
      } else if (field.type === "boolean") {
        applyInspectorProp(field, input.type === "checkbox" ? input.checked : input.value ? input.value === "true" : undefined);
      } else {
        applyInspectorProp(field, field.type === "select" && input.value === "" ? undefined : input.value);
      }
    });

    inspectorPropsFields.addEventListener("click", (event) => {
      const button = event.target.closest("[data-palette]");
      if (!button) return;
      const container = button.closest("[data-prop-index]");
      const field = state.inspDetail?.previewControls?.fields[Number(container.dataset.propIndex)];
      if (!field) return;
      const selection = Number(button.dataset.palette);
      applyInspectorProp(field, selection < 0 ? undefined : field.palettes[selection - 1]?.colors);
      updatePaletteSelection(container, field);
      const colors = inspectorPropValue(field) || field.palettes?.[0]?.colors || [];
      for (const input of container.querySelectorAll('input[type="color"]')) input.value = colors[Number(input.dataset.colorIndex)] || "#9ba3ff";
    });

    function resetInspectorProps() {
      state.inspPropValues = Object.create(null);
      renderInspectorProps();
      sendInspectorProps();
      updateInspectorNewTabLink();
      inspectorPropsFields.querySelector("button, input, select")?.focus({ preventScroll: true });
      showToast("已恢复默认参数", "info");
    }

    async function copyInspectorJsx() {
      const name = state.inspDetail?.previewControls?.componentName;
      if (!name) return;
      const props = Object.entries(state.inspPropValues).map(([key, value]) => key + "={" + JSON.stringify(value) + "}");
      try {
        const jsx = "<" + name + (props.length ? "\\n  " + props.join("\\n  ") + "\\n" : " ") + "/>";
        await navigator.clipboard.writeText(jsx);
        showToast("已复制当前参数的 JSX");
      } catch {
        showToast("无法访问剪贴板", "warn");
      }
    }

    function renderInspectorFiles() {
      const tabs = document.getElementById("insp-file-tabs");
      tabs.innerHTML = state.inspFiles.map((file, index) => (
        '<button type="button" data-file-index="' + index + '" onclick="selectInspFile(Number(this.dataset.fileIndex))" class="studio-btn is-compact min-w-0 max-w-full font-mono" title="' + esc(file.sourcePath || file.originalPath || file.label) + '">' +
          '<span class="truncate">' + esc(file.label) + '</span></button>'
      )).join("");
      selectInspFile(state.inspActiveFileIdx);
    }

    function selectInspFile(index) {
      state.inspActiveFileIdx = index;
      for (const button of document.querySelectorAll("#insp-file-tabs [data-file-index]")) {
        button.setAttribute("aria-pressed", String(Number(button.dataset.fileIndex) === index));
      }
      document.getElementById("insp-code-pre").textContent = state.inspFiles[index]?.content ?? "";
    }

    async function copyActiveInspFile() {
      const f = state.inspFiles[state.inspActiveFileIdx];
      if (!f) return;
      const code = state.inspDetail?.code || state.inspDetail?.id;
      if (code) sendStudioPulse("code_copy", { targetCode: code });
      await navigator.clipboard.writeText(f.content);
      showToast("已复制文件：" + f.fileName);
    }

    async function copyAllInspFiles() {
      const code = state.inspDetail?.code || state.inspDetail?.id;
      if (code) sendStudioPulse("code_copy", { targetCode: code });
      await navigator.clipboard.writeText(joinSourceFiles(state.inspFiles));
      showToast("已复制全部 " + state.inspFiles.length + " 个文件源码");
    }

    async function copyDepsCmd() {
      const txt = document.getElementById("insp-deps-cmd").textContent;
      await navigator.clipboard.writeText(txt);
      showToast("已复制依赖安装命令");
    }

    function loadActiveFileIntoSandbox() {
      const file = state.inspFiles[state.inspActiveFileIdx];
      if (file) {
        state.sandboxFile = file;
        document.getElementById("sandbox-editor").value = file.content;
      }
      setInspectorTab("sandbox");
    }

    function setSandboxStatus(text, tone = "") {
      const status = document.getElementById("sandbox-status");
      status.textContent = text;
      status.dataset.tone = tone;
    }

    async function runSandboxPreview() {
      if (!state.inspDetail) return;
      sandboxRequest?.abort();
      const request = new AbortController();
      sandboxRequest = request;
      const file = state.sandboxFile;
      const { id, title } = state.inspDetail;
      const framework = file?.framework ?? state.inspDetail.framework;
      const themeId = inspectorThemeChoices().some((option) => option.id === state.inspTheme)
        ? state.inspTheme : "original";
      const code = document.getElementById("sandbox-editor").value;
      setSandboxStatus("编译中…");
      try {
        const res = await fetch("/api/preview/custom", {
          method: "POST",
          signal: request.signal,
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            code,
            componentId: id,
            fileName: file?.fileName,
            mode: "raw",
            framework: framework === "html-css" || framework === "vue" ? framework : "react",
            title,
            themeId,
          }),
        });
        if (!res.ok) throw new Error("编译请求失败");
        const data = await res.json();
        if (request.signal.aborted) return;
        document.getElementById("sandbox-iframe").srcdoc = data.html;
        setSandboxStatus(data.compileError ? "编译错误" : "编译成功", data.compileError ? "warn" : "success");
      } catch {
        if (request.signal.aborted) return;
        setSandboxStatus("请求失败", "warn");
      } finally {
        if (sandboxRequest === request) sandboxRequest = null;
      }
    }

    // =========================================================================
    // KEYBOARD SHORTCUTS & INPUT LISTENERS
    // =========================================================================
    document.getElementById("search-input").addEventListener("input", (e) => {
      const val = e.target.value;
      document.getElementById("search-clear").classList.toggle("hidden", !val);
      clearTimeout(searchTimer);
      searchTimer = setTimeout(() => {
        state.q = val.trim();
        state.page = 1;
        fetchGallery();
      }, 220);
    });

    function onStudioKeyDown(event) {
      if (event.isComposing || event.defaultPrevented) return;
      const { key, ctrlKey, metaKey } = event;
      const shortcut = ctrlKey || metaKey;
      if (shortcut && key.toLowerCase() === "k") {
        event.preventDefault();
        if (state.cmdOpen) closeCommandPalette();
        else openCommandPalette();
        return;
      }
      if (state.cmdOpen) {
        if (key === "Escape") {
          event.preventDefault();
          closeCommandPalette();
        } else if (event.target === commandInput && state.cmdItems.length) {
          if (key === "ArrowUp" || key === "ArrowDown") {
            event.preventDefault();
            const offset = key === "ArrowDown" ? 1 : -1;
            const last = state.cmdItems.length - 1;
            setCommandActive(Math.max(0, Math.min(last, state.cmdActiveIdx + offset)), true);
          } else if (key === "Enter") {
            event.preventDefault();
            runCommandIdx(state.cmdActiveIdx);
          }
        }
        return;
      }
      if (key === "Escape") {
        if (state.atlasOpen && !state.inspDetail) {
          toggleCategoryAtlas(false);
          return;
        }
        const sidebar = document.getElementById("gallery-sidebar");
        if (sidebar?.dataset.expanded === "true" && !state.inspDetail) {
          toggleGalleryFilters(document.getElementById("btn-filter-toggle"), false);
          return;
        }
        closeInspector();
      }
      if (shortcut && key === "Enter" && state.inspDetail && state.inspTab === "sandbox") {
        event.preventDefault();
        runSandboxPreview();
        return;
      }
      const tag = event.target?.tagName;
      const isEditable = tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || event.target?.isContentEditable;
      if (state.inspDetail && !isEditable && !event.target?.closest?.("#insp-tabs")) {
        if (key === "ArrowLeft") {
          event.preventDefault();
          stepInspector(-1);
          return;
        }
        if (key === "ArrowRight") {
          event.preventDefault();
          stepInspector(1);
          return;
        }
      }
      if (!state.inspDetail && state.displayMode === "split" && !isEditable && !shortcut && !event.altKey) {
        if (key === "ArrowDown" || key === "j") {
          event.preventDefault();
          stepSplitItem(1);
          return;
        }
        if (key === "ArrowUp" || key === "k") {
          event.preventDefault();
          stepSplitItem(-1);
          return;
        }
        if (key === "Enter" && state.splitActiveId && !event.target?.closest?.("button, a")) {
          event.preventDefault();
          openInspector(state.splitActiveId);
          return;
        }
      }
    }
    document.addEventListener("keydown", onStudioKeyDown);

    // 3D Masonry Pointer Tilt & Specular Sheen + Responsive Column Rebalance
    (function setupGalleryShowcaseMotion() {
      const grid = document.getElementById("gallery-grid");
      if (!grid) return;
      grid.addEventListener("pointermove", (e) => {
        if (reducedMotion.matches || state.displayMode !== "masonry") return;
        const card = e.target.closest(".gallery-card");
        if (!card) return;
        const rect = card.getBoundingClientRect();
        const nx = ((e.clientX - rect.left) / Math.max(1, rect.width) - 0.5) * 2;
        const ny = ((e.clientY - rect.top) / Math.max(1, rect.height) - 0.5) * 2;
        card.style.setProperty("--tilt-ry", (nx * 5.2).toFixed(2) + "deg");
        card.style.setProperty("--tilt-rx", (-ny * 4.2).toFixed(2) + "deg");
        card.style.setProperty("--mx", (e.clientX - rect.left).toFixed(0) + "px");
        card.style.setProperty("--my", (e.clientY - rect.top).toFixed(0) + "px");
      });
      grid.addEventListener("pointerout", (e) => {
        const card = e.target.closest(".gallery-card");
        if (!card || (e.relatedTarget && card.contains(e.relatedTarget))) return;
        card.style.setProperty("--tilt-ry", "0deg");
        card.style.setProperty("--tilt-rx", "0deg");
      });
      window.addEventListener("resize", () => {
        clearTimeout(galleryResizeTimer);
        galleryResizeTimer = setTimeout(() => {
          if (state.displayMode === "masonry" && state.items.length > 0) {
            if (masonryColumnCount() !== lastMasonryCols) renderGallery(false);
          }
        }, 160);
      });
    })();

    // The boundary stops also catch Tab after focus leaves an isolated preview frame.
    document.querySelector("#inspector-modal .insp-shell").addEventListener("focusin", (event) => {
      const boundary = event.target.dataset.inspBoundary;
      if (!boundary) return;
      const controls = Array.from(event.currentTarget.querySelectorAll(
        "a[href], button, input, select, textarea, summary, iframe, [tabindex]:not([data-insp-boundary])",
      )).filter(control => control.tabIndex >= 0 && !control.matches(":disabled") &&
        control.getClientRects().length && getComputedStyle(control).visibility === "visible");
      (boundary === "start" ? controls.at(-1) : controls[0])?.focus();
    });

    document.getElementById("insp-tabs").addEventListener("keydown", (event) => {
      if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
      const tabs = Array.from(event.currentTarget.querySelectorAll('[role="tab"]:not(.hidden)'));
      const index = tabs.indexOf(event.target);
      if (index < 0) return;
      event.preventDefault();
      const next = event.key === "Home" ? 0 : event.key === "End" ? tabs.length - 1
        : (index + (event.key === "ArrowRight" ? 1 : -1) + tabs.length) % tabs.length;
      tabs[next].click();
      tabs[next].focus({ preventScroll: true });
    });

    // =========================================================================
    // FIRST-PARTY PRIVACY-SAFE TELEMETRY PULSE (/api/pulse, zero cookies)
    // =========================================================================
    const studioUtmSource = (() => {
      try {
        return new URLSearchParams(window.location.search).get("utm_source") || undefined;
      } catch {
        return undefined;
      }
    })();

    function sendStudioPulse(event, extra = {}) {
      try {
        const body = JSON.stringify({
          event,
          path: window.location.pathname || "/",
          ...(document.referrer ? { referrer: document.referrer.slice(0, 280) } : {}),
          ...(studioUtmSource ? { utmSource: studioUtmSource.slice(0, 64) } : {}),
          ...extra,
        });
        if (typeof navigator.sendBeacon === "function" && navigator.sendBeacon("/api/pulse", body)) {
          return;
        }
        fetch("/api/pulse", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body,
          keepalive: true,
        }).catch(() => {});
      } catch {
        // Telemetry never interferes with UI interactions.
      }
    }

    (function setupEngagementPulse() {
      let visibleSince = document.visibilityState === "hidden" ? 0 : Date.now();
      let accumulatedMs = 0;

      const flushEngagement = () => {
        if (visibleSince > 0) {
          accumulatedMs += Math.max(0, Date.now() - visibleSince);
          visibleSince = 0;
        }
        if (accumulatedMs >= 1000) {
          const durationMs = Math.min(3_600_000, Math.round(accumulatedMs));
          accumulatedMs = 0;
          sendStudioPulse("engagement", { durationMs });
        }
      };

      document.addEventListener("visibilitychange", () => {
        if (document.visibilityState === "hidden") {
          flushEngagement();
        } else {
          visibleSince = Date.now();
        }
      });
      window.addEventListener("pagehide", flushEngagement);
    })();

    init();
  </script>
</body>
</html>`;
}
