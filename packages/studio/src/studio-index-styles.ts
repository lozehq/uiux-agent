/**
 * Unified OCULI Porcelain & Obsidian gallery system + 3D Masonry & 3D Arc Gallery styles.
 * Never injected into preview documents.
 */
export const indexStyles = `
:root, :root[data-studio-appearance="dark"] {
  --studio-bg: #151618;
  --studio-surface: #1b1d21;
  --studio-raised: #22242a;
  --studio-inset: #111215;
  --studio-hover: #292c33;
  --studio-border: rgb(255 255 255 / 9%);
  --studio-border-strong: rgb(255 255 255 / 16%);
  --studio-text: #f2f1ec;
  --studio-secondary: #c9cad0;
  --studio-muted: #8f95a0;
  --studio-accent: #d4a656;
  --studio-focus: #e8e6e0;
  --studio-primary: #f2f1ec;
  --studio-primary-hover: #dcdad3;
  --studio-on-primary: #151618;
  --studio-selected: #2a2d34;
  --studio-selected-edge: rgb(255 255 255 / 22%);
  --studio-on-selected: #f2f1ec;
  --studio-card-shadow: 0 14px 34px rgb(0 0 0 / 34%), 0 2px 8px rgb(0 0 0 / 22%);
  --studio-card-shadow-hover: 0 24px 48px rgb(0 0 0 / 48%), 0 6px 16px rgb(0 0 0 / 30%);
  --feature-paper: #1b1d22;
  --feature-ink: #f2f1ec;
  --feature-line: rgb(255 255 255 / 10%);
  --index-selected: rgb(255 255 255 / 11%);
  --index-hair: rgb(255 255 255 / 22%);
  --index-sheen: rgb(255 255 255 / 12%);
  --index-mono: 'Cascadia Mono', Consolas, 'SFMono-Regular', monospace;
}

:root[data-studio-appearance="porcelain"] {
  --studio-bg: #ffffff;
  --studio-surface: #ffffff;
  --studio-raised: #faf9f6;
  --studio-inset: #f6f5f1;
  --studio-hover: #f1f0ec;
  --studio-border: rgb(0 0 0 / 7%);
  --studio-border-strong: rgb(0 0 0 / 13%);
  --studio-text: #141517;
  --studio-secondary: #4a4e56;
  --studio-muted: #6c717a;
  --studio-accent: #7a5c2b;
  --studio-focus: #141517;
  --studio-primary: #141517;
  --studio-primary-hover: #2b2e33;
  --studio-on-primary: #ffffff;
  --studio-selected: #eceae4;
  --studio-selected-edge: rgb(0 0 0 / 20%);
  --studio-on-selected: #141517;
  --studio-card-shadow: 0 12px 32px rgb(0 0 0 / 6%), 0 2px 8px rgb(0 0 0 / 4%);
  --studio-card-shadow-hover: 0 22px 44px rgb(0 0 0 / 11%), 0 6px 16px rgb(0 0 0 / 6%);
  --feature-paper: #faf9f6;
  --feature-ink: #141517;
  --feature-line: rgb(0 0 0 / 8%);
  --index-selected: #141517;
  --index-hair: rgb(0 0 0 / 18%);
  --index-sheen: rgb(255 255 255 / 55%);
}

::selection {
  background: color-mix(in srgb, var(--studio-accent) 22%, transparent);
  color: var(--studio-text);
}

body {
  font-family: 'Segoe UI Variable Text', 'Segoe UI', 'Microsoft YaHei UI', 'PingFang SC', sans-serif;
  caret-color: var(--studio-primary);
  overflow-x: clip;
}

/* Shared pill & button harmony matching OCULI opening gallery */
.studio-btn, .insp-action {
  border-radius: 9px;
  border-color: var(--studio-border-strong);
  font-weight: 560;
}
:is(.studio-btn, .insp-action).is-primary,
.pill-cta {
  border-radius: 999px;
  padding-inline: 14px;
}
:is(.studio-btn, .insp-action, .studio-option)[aria-pressed="true"] {
  background: var(--studio-primary);
  color: var(--studio-on-primary);
  border-color: transparent;
}
:is(.studio-btn, .insp-action, .studio-option)[aria-pressed="true"]:hover:not(:disabled) {
  background: var(--studio-primary-hover);
  color: var(--studio-on-primary);
}
.studio-btn.is-quiet[aria-pressed="true"] {
  background: var(--index-selected);
  color: var(--studio-text);
}
:root[data-studio-appearance="porcelain"] .studio-btn.is-quiet[aria-pressed="true"] {
  background: #f1f0ec;
  color: #141517;
}
.studio-field, .insp-input {
  border-radius: 10px;
  border-color: var(--studio-border-strong);
}
:is(.studio-field, .insp-input, .atlas-search, #search-input):focus,
:is(.studio-field, .insp-input, .atlas-search, #search-input):focus-visible {
  outline: none;
  border-color: var(--studio-focus);
  box-shadow: 0 0 0 2px color-mix(in srgb, var(--studio-focus) 14%, transparent);
}
.command-option {
  color: var(--studio-secondary);
  transition: background 140ms ease, color 140ms ease, border-color 140ms ease;
}
.command-option[aria-selected="true"] {
  background: var(--studio-selected);
  color: var(--studio-text);
  border-color: var(--studio-selected-edge);
}
.command-option[aria-selected="true"] .studio-muted {
  color: var(--studio-secondary);
}

/* Header continuity matching floating hero topbar */
#studio-header {
  padding-inline: clamp(16px, 2.2vw, 32px);
  background: color-mix(in srgb, var(--studio-bg) 88%, transparent);
  backdrop-filter: blur(14px);
  -webkit-backdrop-filter: blur(14px);
  border-bottom: 1px solid var(--studio-border);
}
.studio-mark { width: auto; height: 36px; border-radius: 0; background: transparent; }
.studio-logo-img { display: block; height: 34px; width: auto; object-fit: contain; transition: opacity 160ms ease; }
.studio-brand { gap: 10px; }
.studio-brand:hover .studio-logo-img { opacity: .82; }
.studio-brand-label { font-family: Georgia, "Times New Roman", "Songti SC", serif; font-size: 19px; letter-spacing: .18em; font-weight: 600; line-height: 1; padding-top: 1px; }

#studio-appearance {
  border-radius: 999px;
  border-color: var(--studio-border);
  background: var(--studio-inset);
}
#studio-appearance .arc-segmented-glider {
  border-radius: 999px;
  background: var(--studio-primary);
  border-color: transparent;
}
#studio-appearance .arc-segmented-btn {
  border-radius: 999px;
  padding-inline: 11px;
  transition: color 180ms ease;
}
#studio-appearance [data-active="true"] {
  color: var(--studio-on-primary);
}

/* Collapsible slide-over Advanced Filter Drawer (default collapsed for 100% full-width gallery) */
.gallery-drawer-backdrop {
  position: fixed;
  inset: var(--studio-header-height) 0 0 0;
  z-index: 41;
  background: var(--studio-scrim);
  opacity: 0;
  visibility: hidden;
  pointer-events: none;
  transition: opacity 220ms ease, visibility 220ms ease;
}
.gallery-drawer-backdrop.open {
  opacity: 1;
  visibility: visible;
  pointer-events: auto;
}

.gallery-sidebar {
  position: fixed;
  left: 0;
  top: var(--studio-header-height);
  bottom: 0;
  z-index: 42;
  width: min(320px, 90vw);
  max-height: none;
  padding: 18px 16px;
  gap: 14px;
  border-right: 1px solid var(--studio-border);
  background: var(--studio-surface);
  box-shadow: var(--studio-overlay-shadow);
  transform: translateX(-104%);
  opacity: 0;
  visibility: hidden;
  transition: transform 280ms cubic-bezier(0.16, 1, 0.3, 1), opacity 200ms ease, visibility 280ms ease;
}
.gallery-sidebar[data-expanded="true"] {
  transform: translateX(0);
  opacity: 1;
  visibility: visible;
}
.gallery-sidebar .gallery-filter-toggle { display: none; }
.gallery-filter-actions {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.gallery-filters, .gallery-filter-options { display: grid; gap: 16px; }
.side-caption { display: flex; justify-content: space-between; align-items: center; gap: 8px; font-size: 14px; font-weight: 640; }
.side-caption small { font: 600 9px/1 var(--index-mono); letter-spacing: .1em; color: var(--studio-muted); }
.gallery-filter-options .studio-eyebrow { font-size: 11px; letter-spacing: .04em; color: var(--studio-text); }
.gallery-filter-options label, .studio-option { font-size: 12.5px; }
.studio-option { min-height: 30px; border-radius: 9px; padding-inline: 10px; }
.studio-option span:last-child { font-family: var(--index-mono); font-size: 11px; opacity: .75; }
.studio-option[aria-pressed="true"] span:last-child { color: inherit; opacity: .82; }

/* Full-width exhibition workspace */
.index-workspace {
  width: 100%;
  max-width: 1680px;
  margin-inline: auto;
  padding: 22px clamp(16px, 2.8vw, 44px) 110px;
}
#search-input::-webkit-search-cancel-button { display: none; }

/* Subtle dismissible Open-Source announcement strip */
html[data-oss-banner-hidden="1"] #oculi-oss-banner { display: none; }
.oss-notice {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 8px 12px 8px 14px;
  border-radius: 12px;
  border: 1px solid var(--studio-border-strong);
  background: var(--studio-raised);
  color: var(--studio-secondary);
  font-size: 12.5px;
  line-height: 1.4;
}
.oss-notice-copy {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
  min-width: 0;
}
.oss-notice-badge {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 2px 8px;
  border-radius: 999px;
  border: 1px solid color-mix(in srgb, #22c55e 32%, var(--studio-border));
  background: color-mix(in srgb, #22c55e 12%, transparent);
  color: #15803d;
  font: 600 10.5px/1.3 var(--index-mono);
  white-space: nowrap;
}
:root[data-studio-appearance="dark"] .oss-notice-badge {
  color: #4ade80;
}
.oss-notice-dot {
  width: 6px;
  height: 6px;
  border-radius: 999px;
  background: #22c55e;
  flex: none;
}
.oss-notice-text {
  min-width: 0;
  color: var(--studio-secondary);
}
.oss-notice-text strong {
  color: var(--studio-text);
  font-weight: 640;
}
.oss-notice-actions {
  display: flex;
  align-items: center;
  gap: 6px;
  flex: none;
}
.oss-notice-link {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  height: 28px;
  padding: 0 11px;
  border-radius: 999px;
  background: var(--studio-primary);
  color: var(--studio-on-primary);
  font-size: 12px;
  font-weight: 600;
  text-decoration: none;
  white-space: nowrap;
  transition: background 150ms ease, transform 140ms ease;
}
.oss-notice-link:hover {
  background: var(--studio-primary-hover);
  transform: translateY(-1px);
}
.oss-notice-close {
  display: inline-grid;
  place-items: center;
  width: 26px;
  height: 26px;
  border-radius: 999px;
  border: 0;
  background: transparent;
  color: var(--studio-muted);
  cursor: pointer;
  transition: background 140ms ease, color 140ms ease;
}
.oss-notice-close:hover {
  background: var(--studio-hover);
  color: var(--studio-text);
}
.studio-gh-btn {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  text-decoration: none;
}
@media (max-width: 760px) {
  .oss-notice { padding: 8px 10px; gap: 8px; flex-wrap: wrap; }
  .oss-notice-detail { display: none; }
  .oss-notice-actions { margin-left: auto; }
}

/* OCULI Exhibition Overview Banner (harmonized porcelain/obsidian plinth) */
.gallery-overview {
  grid-template-columns: minmax(0, 1fr) clamp(280px, 30%, 380px);
  align-items: stretch;
  gap: 20px;
  padding: 0 0 22px;
  border: 0;
  border-bottom: 1px solid var(--studio-border);
  border-radius: 0;
  background: transparent;
}
.index-intro { min-width: 0; align-self: center; }
.index-kicker {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  color: var(--studio-muted);
  font: 600 10px/1.2 var(--index-mono);
  letter-spacing: .12em;
}
.index-kicker i { width: 14px; height: 2px; background: var(--studio-primary); }
.index-intro h1 {
  margin: 8px 0 6px;
  font-size: clamp(28px, 2.7vw, 38px);
  line-height: 1.18;
  font-weight: 700;
  letter-spacing: -.035em;
  color: var(--studio-text);
}
.index-intro p { font-size: 14px; line-height: 1.6; color: var(--studio-secondary); }
.source-rail { display: flex; align-items: center; flex-wrap: wrap; gap: 6px; margin-top: 14px; }
.source-rail button {
  color: var(--studio-secondary);
  background: var(--studio-inset);
  border: 1px solid var(--studio-border);
  font-size: 12px;
  font-weight: 550;
  padding: 5px 12px;
  line-height: 1.25;
  white-space: nowrap;
  cursor: pointer;
  border-radius: 999px;
  transition: background 150ms ease, color 150ms ease, border-color 150ms ease;
}
.source-rail button:hover {
  background: var(--studio-hover);
  color: var(--studio-text);
}
.source-rail button[aria-pressed="true"] {
  background: var(--studio-primary);
  color: var(--studio-on-primary);
  border-color: var(--studio-primary);
}
.source-more { position: relative; }
.source-more summary {
  color: var(--studio-secondary);
  cursor: pointer;
  list-style: none;
  font-weight: 550;
  font-size: 12px;
  padding: 5px 10px;
  border-radius: 999px;
}
.source-more summary::after { content: ' ⌄'; }
.source-more summary::-webkit-details-marker { display: none; }
@media (min-width: 761px) {
  .source-more summary { display: none; }
  .source-more[open] > div { display: flex; gap: 6px; flex-wrap: wrap; }
}
@media (max-width: 760px) {
  .source-rail { overflow: visible; }
  .source-more[open] > div {
    position: absolute;
    top: calc(100% + 6px);
    left: 0;
    z-index: 15;
    display: grid;
    min-width: 140px;
    padding: 8px;
    gap: 4px;
    background: var(--studio-surface);
    border: 1px solid var(--studio-border-strong);
    border-radius: 14px;
    box-shadow: var(--studio-overlay-shadow);
  }
  .source-more[open] button { text-align: left; }
}

.index-feature {
  position: relative;
  isolation: isolate;
  overflow: hidden;
  display: grid;
  align-content: center;
  justify-items: start;
  gap: 10px;
  min-height: 140px;
  padding: 16px 20px;
  border: 1px solid var(--feature-line);
  border-radius: 14px;
  background: var(--feature-paper);
  box-shadow: var(--studio-card-shadow);
}
#index-spotlight { position: absolute; inset: 0; border-radius: inherit; pointer-events: none; z-index: -1; }
.index-drawing { position: absolute; right: 10px; bottom: 8%; width: 32%; height: 84%; z-index: -1; color: var(--index-hair); pointer-events: none; }
.diagram-face { fill: var(--feature-paper); }
.feature-caption { font: 600 9px/1.2 var(--index-mono); letter-spacing: .1em; color: var(--studio-muted); }
.feature-caption span { margin-inline: 4px; }
.gallery-metrics { position: relative; gap: 26px; display: flex; margin: 0; }
.gallery-metrics > div { display: flex; flex-direction: column-reverse; gap: 3px; align-items: start; border: 0; padding: 0; min-width: 0; }
.gallery-metrics dd { margin: 0; font: 600 clamp(22px, 1.9vw, 28px)/1 var(--index-mono); letter-spacing: -.04em; color: var(--studio-text); }
.gallery-metrics dt { color: var(--studio-muted); font-size: 11px; }
.index-feature-link {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  font-weight: 600;
  color: var(--feature-ink);
  font-size: 12px;
  padding: 5px 12px;
  border-radius: 999px;
  border: 1px solid var(--feature-line);
  background: var(--studio-surface);
  cursor: pointer;
  transition: transform 150ms ease, border-color 150ms ease;
}
.index-feature-link:hover, .index-feature-link[aria-pressed="true"] {
  border-color: var(--studio-text);
  transform: translateY(-1px);
}

/* Horizontal Sticky Minimal Control Rail */
.gallery-command-rail {
  position: sticky;
  top: calc(var(--studio-header-height) + 8px);
  z-index: 25;
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
  padding: 10px 14px;
  border-radius: 16px;
  border: 1px solid var(--studio-border-strong);
  background: color-mix(in srgb, var(--studio-inset) 92%, transparent);
  backdrop-filter: blur(14px);
  -webkit-backdrop-filter: blur(14px);
  box-shadow: 0 8px 24px rgb(0 0 0 / 6%);
}
.gallery-search-pill {
  position: relative;
  flex: 0 1 250px;
  min-width: 190px;
}
.gallery-search-pill input {
  width: 100%;
  height: 36px;
  padding: 0 32px 0 34px;
  border-radius: 999px;
  border: 1px solid var(--studio-border-strong);
  background: var(--studio-surface);
  color: var(--studio-text);
  font-size: 13px;
}
.gallery-category-scroll {
  flex: 1 1 320px;
  min-width: 0;
  display: flex;
  align-items: center;
  gap: 6px;
  overflow-x: auto;
  scrollbar-width: none;
  padding-block: 2px;
  padding-inline-end: 20px;
  -webkit-mask-image: linear-gradient(to right, #000 0, #000 calc(100% - 22px), transparent 100%);
  mask-image: linear-gradient(to right, #000 0, #000 calc(100% - 22px), transparent 100%);
}
.gallery-category-scroll::-webkit-scrollbar { display: none; }
.cat-pill {
  flex: none;
  height: 32px;
  padding: 0 13px;
  border-radius: 999px;
  border: 1px solid transparent;
  background: var(--studio-surface);
  color: var(--studio-secondary);
  font-size: 12px;
  font-weight: 560;
  cursor: pointer;
  white-space: nowrap;
  transition: background 150ms ease, color 150ms ease, transform 140ms ease;
}
.cat-pill:hover {
  background: var(--studio-hover);
  color: var(--studio-text);
}
.cat-pill[aria-pressed="true"] {
  background: var(--studio-primary);
  color: var(--studio-on-primary);
}
.gallery-rail-actions {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
  flex: none;
  max-width: 100%;
}
.gallery-filter-trigger {
  height: 34px;
  padding: 0 13px;
  border-radius: 999px;
  background: var(--studio-surface);
  border: 1px solid var(--studio-border-strong);
  color: var(--studio-text);
  font-size: 12px;
  font-weight: 600;
  display: inline-flex;
  align-items: center;
  gap: 7px;
  cursor: pointer;
  transition: background 150ms ease, border-color 150ms ease;
}
.gallery-filter-trigger:hover { background: var(--studio-hover); }
.gallery-filter-trigger[aria-expanded="true"] {
  background: var(--studio-primary);
  color: var(--studio-on-primary);
  border-color: var(--studio-primary);
}
.filter-count-dot {
  min-width: 18px;
  height: 18px;
  padding: 0 5px;
  border-radius: 999px;
  background: var(--studio-accent);
  color: var(--studio-on-primary);
  font: 600 10px/18px var(--index-mono);
  text-align: center;
}
.atlas-count-pill {
  padding: 1px 6px;
  border-radius: 999px;
  background: var(--studio-inset);
  border: 1px solid var(--studio-border);
  font: 600 10px/1.4 var(--index-mono);
  color: var(--studio-secondary);
}
.gallery-filter-trigger[aria-expanded="true"] .atlas-count-pill {
  background: rgb(255 255 255 / 16%);
  border-color: transparent;
  color: inherit;
}
.atlas-chevron {
  transition: transform 180ms ease;
}
.gallery-filter-trigger[aria-expanded="true"] .atlas-chevron {
  transform: rotate(180deg);
}

/* Expandable All-Categories & All-Libraries Detail Atlas */
.category-atlas {
  border: 1px solid var(--studio-border-strong);
  border-radius: 18px;
  background: var(--studio-surface);
  box-shadow: var(--studio-overlay-shadow);
  padding: 18px;
  display: grid;
  gap: 16px;
  animation: atlasSlideIn 220ms cubic-bezier(0.16, 1, 0.3, 1);
}
.category-atlas[hidden] { display: none; }
@keyframes atlasSlideIn {
  from { opacity: 0; translate: 0 -8px 0; }
  to { opacity: 1; translate: 0 0 0; }
}
.atlas-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
  padding-bottom: 12px;
  border-bottom: 1px solid var(--studio-border);
}
.atlas-tabs {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 3px;
  border-radius: 999px;
  background: var(--studio-inset);
  border: 1px solid var(--studio-border);
}
.atlas-tab-btn {
  height: 30px;
  padding: 0 13px;
  border-radius: 999px;
  font-size: 12px;
  font-weight: 600;
  color: var(--studio-secondary);
  cursor: pointer;
  transition: background 150ms ease, color 150ms ease;
}
.atlas-tab-btn[aria-selected="true"] {
  background: var(--studio-primary);
  color: var(--studio-on-primary);
}
.atlas-controls {
  display: flex;
  align-items: center;
  gap: 8px;
  flex: 1 1 240px;
  justify-content: flex-end;
}
.atlas-search {
  width: min(320px, 100%);
  height: 34px;
  padding: 0 12px;
  border-radius: 999px;
  border: 1px solid var(--studio-border-strong);
  background: var(--studio-inset);
  color: var(--studio-text);
  font-size: 12px;
}
.atlas-groups {
  display: grid;
  gap: 18px;
}
.atlas-group-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 8px;
  margin-bottom: 10px;
}
.atlas-group-title {
  font-size: 12px;
  font-weight: 700;
  letter-spacing: 0.04em;
  color: var(--studio-text);
}
.atlas-group-count {
  font: 500 11px/1.2 var(--index-mono);
  color: var(--studio-muted);
}
.atlas-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(268px, 1fr));
  gap: 12px;
}
.atlas-cat-card {
  display: flex;
  flex-direction: column;
  gap: 9px;
  padding: 14px;
  border-radius: 14px;
  border: 1px solid var(--studio-border);
  background: var(--studio-inset);
  transition: border-color 160ms ease, background 160ms ease, transform 160ms ease;
}
.atlas-cat-card:hover {
  border-color: var(--studio-border-strong);
  background: var(--studio-hover);
  transform: translateY(-2px);
}
.atlas-cat-card[data-active="true"] {
  border-color: var(--studio-text);
  background: var(--studio-surface);
  box-shadow: var(--studio-card-shadow);
}
.atlas-cat-main {
  text-align: left;
  display: grid;
  gap: 6px;
  cursor: pointer;
}
.atlas-cat-top {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 8px;
}
.atlas-cat-name {
  font-size: 14px;
  font-weight: 650;
  letter-spacing: -0.02em;
  color: var(--studio-text);
}
.atlas-cat-slug {
  font: 500 10px/1.2 var(--index-mono);
  color: var(--studio-muted);
}
.atlas-cat-num {
  flex: none;
  padding: 2px 8px;
  border-radius: 999px;
  background: var(--studio-surface);
  border: 1px solid var(--studio-border);
  font: 600 11px/1.3 var(--index-mono);
  color: var(--studio-text);
}
.atlas-cat-card[data-active="true"] .atlas-cat-num {
  background: var(--studio-primary);
  color: var(--studio-on-primary);
  border-color: transparent;
}
.atlas-share-track {
  height: 3px;
  width: 100%;
  border-radius: 999px;
  background: color-mix(in srgb, var(--studio-border-strong) 45%, transparent);
  overflow: hidden;
}
.atlas-share-fill {
  height: 100%;
  border-radius: inherit;
  background: var(--studio-text);
  opacity: 0.72;
}
.atlas-cat-desc {
  margin: 0;
  font-size: 12px;
  line-height: 1.5;
  color: var(--studio-secondary);
}
.atlas-source-row {
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
}
.atlas-source-chip {
  font-size: 11px;
  font-weight: 500;
  padding: 2px 8px;
  border-radius: 999px;
  background: var(--studio-surface);
  border: 1px solid var(--studio-border);
  color: var(--studio-secondary);
  cursor: pointer;
  transition: border-color 140ms ease, color 140ms ease, background 140ms ease;
}
.atlas-source-chip:hover {
  border-color: var(--studio-text);
  color: var(--studio-text);
  background: var(--studio-surface);
}
.atlas-samples {
  font: 500 11px/1.4 var(--index-mono);
  color: var(--studio-muted);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.atlas-lib-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(216px, 1fr));
  gap: 10px;
}
.atlas-lib-card {
  display: grid;
  gap: 5px;
  text-align: left;
  padding: 11px 13px;
  border-radius: 12px;
  border: 1px solid var(--studio-border);
  background: var(--studio-inset);
  cursor: pointer;
  transition: border-color 150ms ease, background 150ms ease;
}
.atlas-lib-card:hover,
.atlas-lib-card[aria-pressed="true"] {
  border-color: var(--studio-text);
  background: var(--studio-surface);
}
#gallery-view-mode {
  border-radius: 999px;
  border-color: var(--studio-border);
  background: var(--studio-surface);
}
#gallery-view-mode .arc-segmented-glider {
  border-radius: 999px;
  background: var(--studio-primary);
  border-color: transparent;
}
#gallery-view-mode .arc-segmented-btn {
  border-radius: 999px;
  padding-inline: 12px;
  transition: color 180ms ease;
}
#gallery-view-mode [data-active="true"] {
  color: var(--studio-on-primary);
}

.gallery-tools { border: 0; padding: 4px 2px 0; min-height: 32px; }
#gallery-heading { font-size: 19px; letter-spacing: -.03em; color: var(--studio-text); }
#result-badge {
  background: var(--studio-inset);
  border: 1px solid var(--studio-border);
  padding: 3px 9px;
  border-radius: 999px;
  font: 500 11px/1.2 var(--index-mono);
  color: var(--studio-muted);
}

/* Staggered Masonry 3D Cards matching Opening Hero aura */
.gallery-masonry {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 18px;
  align-items: start;
}
@media (max-width: 1279px) { .gallery-masonry { grid-template-columns: repeat(3, minmax(0, 1fr)); } }
@media (max-width: 899px)  { .gallery-masonry { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 14px; } }
@media (max-width: 579px)  { .gallery-masonry { grid-template-columns: minmax(0, 1fr); } }

.masonry-col {
  display: flex;
  flex-direction: column;
  gap: 18px;
  min-width: 0;
}

@keyframes galleryCardIn {
  from {
    opacity: 0;
    translate: 0 20px 0;
    scale: 0.985;
  }
  to {
    opacity: 1;
    translate: 0 0 0;
    scale: 1;
  }
}

.gallery-card {
  position: relative;
  min-width: 0;
  border: 1px solid var(--studio-border);
  border-radius: 14px;
  background: var(--studio-surface);
  box-shadow: var(--studio-card-shadow);
  overflow: hidden;
  transform-style: preserve-3d;
  --rest-ry: 0deg;
  --tilt-rx: 0deg;
  --tilt-ry: 0deg;
  --lift-z: 0px;
  --lift-y: 0px;
  --mx: 50%;
  --my: 30%;
  transform: perspective(1000px) translate3d(0, var(--lift-y), var(--lift-z)) rotateX(var(--tilt-rx)) rotateY(calc(var(--rest-ry) + var(--tilt-ry)));
  transition: transform 260ms cubic-bezier(0.16, 1, 0.3, 1), box-shadow 260ms ease, border-color 180ms ease;
  will-change: transform;
}
.gallery-card.is-entering {
  animation: galleryCardIn 480ms cubic-bezier(0.16, 1, 0.3, 1) var(--enter-delay, 0ms) both;
}
.gallery-card::after {
  content: "";
  position: absolute;
  inset: 0;
  border-radius: inherit;
  pointer-events: none;
  opacity: 0;
  background: radial-gradient(280px circle at var(--mx) var(--my), var(--index-sheen), transparent 72%);
  transition: opacity 220ms ease;
  z-index: 4;
}
.gallery-card:hover,
.gallery-card:focus-within {
  --lift-z: 14px;
  --lift-y: -4px;
  box-shadow: var(--studio-card-shadow-hover);
  border-color: var(--studio-border-strong);
}
.gallery-card:hover::after { opacity: 1; }

.card-preview-wrap {
  position: relative;
  padding: 8px 8px 0;
}
.card-preview-stage {
  position: relative;
  width: 100%;
  border-radius: 10px;
  overflow: hidden;
  background: var(--studio-inset);
}
.card-preview-stage iframe { display: block; width: 100%; height: 100%; border: 0; }
.card-floating-meta {
  position: absolute;
  top: 16px;
  left: 16px;
  right: 16px;
  z-index: 3;
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 6px;
  pointer-events: none;
}
.card-chip-badge {
  pointer-events: auto;
  padding: 3px 8px;
  border-radius: 999px;
  background: color-mix(in srgb, var(--studio-surface) 88%, transparent);
  border: 1px solid var(--studio-border);
  backdrop-filter: blur(8px);
  color: var(--studio-secondary);
  font: 600 10px/1.2 var(--index-mono);
  text-transform: uppercase;
}
.specimen-versions.studio-btn {
  pointer-events: auto;
  min-height: 24px;
  padding: 2px 9px;
  border-radius: 999px;
  background: var(--studio-primary);
  color: var(--studio-on-primary);
  border-color: transparent;
  font-size: 10px;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
}

.gallery-card-details {
  padding: 13px 14px 13px;
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.specimen-text { min-width: 0; }
.specimen-source {
  margin: 0 0 4px;
  color: var(--studio-muted);
  font-size: 11px;
  font-weight: 560;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.specimen-source > span { font: 500 10px var(--index-mono); opacity: .82; }
.specimen-code {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 2px 7px;
  border-radius: 5px;
  border: 1px solid var(--studio-border);
  background: var(--studio-inset);
  color: var(--studio-secondary);
  font: 600 10px/1.2 var(--index-mono);
  letter-spacing: 0.03em;
  white-space: nowrap;
  cursor: pointer;
  transition: border-color 140ms ease, color 140ms ease, background 140ms ease;
}
.specimen-code:hover,
.specimen-code:focus-visible {
  border-color: var(--studio-border-strong);
  background: var(--studio-hover);
  color: var(--studio-text);
}
.specimen-tags {
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
  margin-top: 7px;
}
.specimen-tag-chip {
  display: inline-flex;
  align-items: center;
  padding: 2px 7px;
  border-radius: 999px;
  border: 1px solid var(--studio-border);
  background: transparent;
  color: var(--studio-muted);
  font-size: 10.5px;
  line-height: 1.3;
  cursor: pointer;
  transition: border-color 140ms ease, color 140ms ease, background 140ms ease;
}
.specimen-tag-chip:hover,
.specimen-tag-chip:focus-visible {
  border-color: var(--studio-border-strong);
  color: var(--studio-text);
  background: var(--studio-inset);
}
.specimen-tag-chip[aria-pressed="true"] {
  border-color: transparent;
  background: var(--studio-primary);
  color: var(--studio-on-primary);
}
.studio-title-link {
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
  overflow: hidden;
  text-align: left;
  font-size: 16px;
  line-height: 1.32;
  font-weight: 640;
  letter-spacing: -.02em;
  color: var(--studio-text);
  cursor: pointer;
}
.studio-title-link:hover { color: var(--studio-accent); }
.specimen-kind { color: var(--studio-muted); font-size: 12px; font-weight: 500; white-space: nowrap; }
.specimen-text p { margin-top: 5px; font-size: 12.5px; line-height: 1.5; color: var(--studio-secondary); }

.specimen-actions {
  display: flex;
  align-items: center;
  gap: 6px;
  padding-top: 10px;
  border-top: 1px solid var(--studio-border);
}
.specimen-actions .specimen-open {
  margin-right: auto;
  gap: 6px;
  padding: 4px 11px;
  border-radius: 999px;
  background: var(--studio-inset);
  border-color: transparent;
  color: var(--studio-text);
  font-size: 11.5px;
  font-weight: 600;
}
.specimen-actions .specimen-open:hover {
  background: var(--studio-primary);
  color: var(--studio-on-primary);
}
.specimen-actions .gallery-tray-btn {
  border-radius: 999px;
  padding-inline: 11px;
}
.specimen-actions .is-icon {
  border-radius: 999px;
  border-color: transparent;
  color: var(--studio-muted);
}

/* Display Mode 2: Interactive 3D Concave Arc Gallery Stage */
.arc3d-stage {
  position: relative;
  height: clamp(500px, 68dvh, 660px);
  border-radius: 18px;
  border: 1px solid var(--studio-border);
  background: var(--studio-inset);
  overflow: hidden;
  box-shadow: var(--studio-card-shadow);
  user-select: none;
}
.arc3d-world {
  position: absolute;
  inset: 0 0 74px 0;
  perspective: 1100px;
  perspective-origin: 50% 50%;
  overflow: hidden;
  cursor: grab;
}
.arc3d-world:active { cursor: grabbing; }
.arc3d-card {
  position: absolute;
  left: 50%;
  top: 50%;
  width: 300px;
  border-radius: 14px;
  background: var(--studio-surface);
  border: 1px solid var(--studio-border);
  box-shadow: var(--studio-card-shadow);
  overflow: hidden;
  backface-visibility: hidden;
  will-change: transform, opacity;
  transition: border-color 180ms ease;
}
.arc3d-card.is-center {
  border-color: var(--studio-border-strong);
  box-shadow: var(--studio-card-shadow-hover);
}
.arc3d-hud {
  position: absolute;
  left: 16px;
  right: 16px;
  bottom: 14px;
  z-index: 10;
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 10px;
  padding: 10px 14px;
  border-radius: 999px;
  background: color-mix(in srgb, var(--studio-surface) 90%, transparent);
  border: 1px solid var(--studio-border-strong);
  backdrop-filter: blur(14px);
  -webkit-backdrop-filter: blur(14px);
  box-shadow: var(--studio-card-shadow);
}
.arc3d-focus-meta {
  display: flex;
  align-items: center;
  gap: 10px;
  min-width: 0;
}
.arc3d-focus-title {
  font-size: 13px;
  font-weight: 650;
  color: var(--studio-text);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  max-width: min(320px, 40vw);
}
.arc3d-focus-source {
  font-size: 11px;
  color: var(--studio-muted);
  white-space: nowrap;
}
.arc3d-hud-actions {
  display: flex;
  align-items: center;
  gap: 6px;
  flex: none;
}

.version-picker:not([hidden]) { display: inline-flex; align-items: center; gap: 7px; max-width: 100%; font-size: 12px; color: var(--studio-secondary); }
.version-picker select { padding: 4px 8px; min-height: 31px; min-width: 0; font: 600 12px var(--index-mono); color: var(--studio-text); border-radius: 8px; }
.insp-shell, .insp-stage, .insp-settings { border-radius: 14px; }
.insp-section-title { font-size: 15px; font-weight: 650; letter-spacing: -.025em; }

/* Inspector Prev / Next continuous stepper */
.insp-nav-group {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 2px;
  border-radius: 999px;
  border: 1px solid var(--studio-border);
  background: var(--studio-inset);
}
.insp-nav-group[hidden] { display: none; }
.insp-nav-group .insp-action {
  --button-height: 28px;
  --button-padding: 0 10px;
  border-radius: 999px;
  border-color: transparent;
  background: transparent;
  font-size: 12px;
}
.insp-nav-group .insp-action:hover:not(:disabled) {
  background: var(--studio-surface);
  border-color: var(--studio-border);
}
.insp-nav-pos {
  font: 600 11px/1 var(--index-mono);
  color: var(--studio-muted);
  padding-inline: 4px;
  white-space: nowrap;
}

/* Preview slot fast-mount shimmer placeholder */
.preview-slot-placeholder {
  width: 100%;
  height: 100%;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 10px;
  padding: 18px;
  background: linear-gradient(110deg, var(--studio-inset) 25%, var(--studio-hover) 45%, var(--studio-inset) 65%);
  background-size: 240% 100%;
  animation: previewShimmer 1.8s ease-in-out infinite;
}
.preview-slot-placeholder.is-idle {
  animation: none;
  background: var(--studio-inset);
}
@keyframes previewShimmer {
  0% { background-position: 100% 0; }
  100% { background-position: -100% 0; }
}
.preview-slot-status {
  font: 500 11px/1.2 var(--index-mono);
  color: var(--studio-muted);
  letter-spacing: 0.02em;
}

/* Infinite scroll footer bar */
.infinite-footer {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding-top: 16px;
  border-top: 1px solid var(--studio-border);
}
.infinite-status {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  font-size: 12px;
  color: var(--studio-muted);
}
.infinite-progress-track {
  width: 92px;
  height: 4px;
  border-radius: 999px;
  background: var(--studio-border);
  overflow: hidden;
}
.infinite-progress-fill {
  height: 100%;
  border-radius: inherit;
  background: var(--studio-primary);
  transition: width 260ms ease;
}

/* Display Mode 3: Split-View Continuous Browser (0-iframe list + single live stage) */
.split-browser {
  display: grid;
  grid-template-columns: minmax(290px, 360px) minmax(0, 1fr);
  height: clamp(540px, calc(100dvh - var(--studio-header-height) - 118px), 860px);
  border-radius: 16px;
  border: 1px solid var(--studio-border-strong);
  background: var(--studio-surface);
  box-shadow: var(--studio-card-shadow);
  overflow: hidden;
}
.split-list-pane {
  display: flex;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
  border-right: 1px solid var(--studio-border);
  background: var(--studio-inset);
}
.split-list-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 10px 12px;
  border-bottom: 1px solid var(--studio-border);
  background: var(--studio-surface);
  font-size: 11.5px;
  color: var(--studio-muted);
}
.split-kbd-hint {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: 11px;
  color: var(--studio-muted);
}
.split-list-scroll {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  overscroll-behavior: contain;
  padding: 8px;
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.split-row {
  position: relative;
  width: 100%;
  text-align: left;
  padding: 10px 11px 10px 13px;
  border-radius: 11px;
  border: 1px solid transparent;
  background: transparent;
  color: var(--studio-secondary);
  cursor: pointer;
  display: flex;
  flex-direction: column;
  gap: 4px;
  transition: background 130ms ease, border-color 130ms ease, color 130ms ease;
}
.split-row::before {
  content: "";
  position: absolute;
  left: 4px;
  top: 10px;
  bottom: 10px;
  width: 3px;
  border-radius: 999px;
  background: transparent;
  transition: background 130ms ease;
}
.split-row:hover {
  background: var(--studio-hover);
  color: var(--studio-text);
}
.split-row[aria-current="true"] {
  background: var(--studio-surface);
  border-color: var(--studio-border-strong);
  color: var(--studio-text);
  box-shadow: 0 3px 12px rgb(0 0 0 / 7%);
}
.split-row[aria-current="true"]::before {
  background: var(--studio-accent);
}
.split-row-top {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 8px;
}
.split-row-title {
  font-size: 13px;
  font-weight: 620;
  line-height: 1.3;
  color: inherit;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.split-row-fw {
  flex: none;
  font: 600 9.5px/1 var(--index-mono);
  text-transform: uppercase;
  padding: 2px 5px;
  border-radius: 4px;
  background: var(--studio-inset);
  border: 1px solid var(--studio-border);
  color: var(--studio-muted);
}
.split-row-meta {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  font-size: 11px;
  color: var(--studio-muted);
}
.split-row-code {
  font: 500 10px/1.2 var(--index-mono);
  opacity: 0.82;
}
.split-list-more {
  padding: 10px 8px;
  text-align: center;
  font-size: 11.5px;
  color: var(--studio-muted);
}

.split-stage-pane {
  display: flex;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
  background: var(--studio-surface);
}
.split-stage-bar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 11px 14px;
  border-bottom: 1px solid var(--studio-border);
  background: var(--studio-surface);
}
.split-stage-heading {
  min-width: 0;
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}
.split-stage-title {
  font-size: 15px;
  font-weight: 670;
  letter-spacing: -0.02em;
  color: var(--studio-text);
  margin: 0;
  max-width: 320px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.split-stage-controls {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
}
.split-stage-body {
  position: relative;
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
  background: var(--studio-inset);
  overflow: hidden;
}
.split-frame-wrap {
  position: relative;
  flex: 1;
  min-height: 0;
  width: 100%;
  display: flex;
  justify-content: center;
  overflow: auto;
}
.split-frame-wrap.is-framed {
  padding: 14px;
}
.split-frame-wrap iframe {
  display: block;
  width: 100%;
  height: 100%;
  border: 0;
  background: transparent;
  transition: width 180ms ease, opacity 200ms ease;
}
.split-frame-wrap.is-framed iframe {
  border-radius: 12px;
  border: 1px solid var(--studio-border-strong);
  box-shadow: var(--studio-card-shadow);
}
.split-code-pane {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
  background: var(--studio-surface);
}
.split-code-pane.hidden,
.split-frame-wrap.hidden {
  display: none;
}
.split-code-toolbar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 8px 12px;
  border-bottom: 1px solid var(--studio-border);
  background: var(--studio-inset);
}
.split-code-pre {
  flex: 1;
  min-height: 0;
  margin: 0;
  padding: 14px 16px;
  overflow: auto;
  font-size: 12px;
  line-height: 1.6;
}
.split-stage-loading {
  position: absolute;
  inset: 0;
  display: grid;
  place-items: center;
  background: color-mix(in srgb, var(--studio-inset) 82%, transparent);
  backdrop-filter: blur(4px);
  font-size: 12px;
  color: var(--studio-secondary);
  pointer-events: none;
  z-index: 4;
}
.split-stage-loading.hidden { display: none; }

@media (max-width: 900px) {
  .split-browser {
    grid-template-columns: minmax(0, 1fr);
    grid-template-rows: 240px minmax(420px, 1fr);
    height: auto;
  }
  .split-list-pane {
    border-right: 0;
    border-bottom: 1px solid var(--studio-border);
  }
  .split-kbd-hint { display: none; }
}

@media (prefers-reduced-motion: reduce) {
  .gallery-card {
    --rest-ry: 0deg !important;
    --tilt-rx: 0deg !important;
    --tilt-ry: 0deg !important;
    animation: none !important;
    transition: border-color 150ms ease, box-shadow 150ms ease !important;
  }
  .gallery-card::after { display: none; }
}

@media (max-width: 760px) {
  .index-workspace { padding: 14px 12px 96px; }
  .gallery-overview { grid-template-columns: minmax(0, 1fr); gap: 12px; padding-bottom: 14px; }
  .gallery-command-rail { position: static; padding: 10px; gap: 8px; }
  .gallery-search-pill { flex: 1 1 100%; }
  .gallery-rail-actions { width: 100%; flex: 1 1 100%; gap: 6px; }
  .gallery-filter-trigger { height: 32px; padding: 0 10px; font-size: 12px; }
  #gallery-view-mode .arc-segmented-btn { padding-inline: 10px; font-size: 12px; }
  .arc3d-hud { border-radius: 14px; justify-content: center; }
  .studio-brand-label { font-size: 16px; }
  .studio-mark { width: auto; height: 28px; }
  .studio-logo-img { height: 26px; }
}
`;
