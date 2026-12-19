/**
 * Client-side ES2022 module served at `/studio-assets/opening-hero.mjs`.
 * Implements the 1:1 baked.design 19x9 concave CSS 3D cylinder gallery,
 * radial entrance reveal, 2-axis damped mouse look-around, hover chip,
 * motion pause toggle, and scroll-to-open reveal with secondary 3D case ribbon.
 */
export const OPENING_HERO_CLIENT_MODULE = `
const COLS = 19;
const ROWS = 9;
const TOTAL_CARDS = COLS * ROWS;
const D_THETA = (Math.PI * 2) / COLS;
const BASE_R = 900;
const BASE_ZC = 540;
const BASE_CARD_W = 250;
const BASE_V_GAP = 34;
const AMBIENT_SPEED = (2.88 * Math.PI) / 180;
const TAU_MOUSE = 0.16;
const MAX_YAW = (19 * Math.PI) / 180;
const CASE_D_THETA = (8.13 * Math.PI) / 180;
const CASE_R = 1620;
const CASE_AMBIENT_SPEED = (1.8 * Math.PI) / 180;

const PRELOAD_URLS = [
  "/studio-assets/oculi-logo.png",
  "/studio-assets/hero/poster-roman-monolith.png",
  "/studio-assets/hero/poster-reaction-blue.png",
  "/studio-assets/hero/poster-mobile-glass.png",
  "/studio-assets/hero/poster-prism-beam.png",
  "/studio-assets/hero/poster-halftone-wave.png",
  "/studio-assets/hero/poster-gold-medallion.png",
  "/studio-assets/hero/poster-tactile-monoliths.png",
  "/studio-assets/hero/poster-arch-blueprint.png",
  "/studio-assets/hero/cut-roman-column.png",
  "/studio-assets/hero/colosseum-facade-mask.png",
  "/studio-assets/hero/pedestal-column.png",
];

function escHtml(v) {
  return String(v ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

function smoothstep(edge0, edge1, x) {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

function easeOutCubic(t) {
  const u = 1 - clamp(t, 0, 1);
  return 1 - u * u * u;
}

function wrapAngle(rad) {
  let a = (rad + Math.PI) % (Math.PI * 2);
  if (a < 0) a += Math.PI * 2;
  return a - Math.PI;
}

function artScanlines() {
  let bars = "";
  for (let i = 0; i < 16; i++) {
    const delay = ((i * 0.19) % 2.4).toFixed(2);
    bars += '<span class="wc-scan-bar" style="animation-delay:-' + delay + 's"></span>';
  }
  return '<div class="wc-art wc-art-scanlines"><div class="wc-scan-cols">' + bars + "</div></div>";
}

function artStoa() {
  const heights = [48, 72, 92, 66, 84];
  let cols = "";
  for (let i = 0; i < 5; i++) {
    cols +=
      '<div class="wc-stoa-col" style="height:' +
      heights[i] +
      '%;animation-delay:-' +
      (i * 0.35).toFixed(2) +
      's"></div>';
  }
  return (
    '<div class="wc-art wc-art-stoa">' +
    '<div class="wc-kicker">COLONNADE // ORDER</div>' +
    '<div class="wc-stoa-bars">' +
    cols +
    "</div>" +
    '<div style="font-size:11px;opacity:.75;display:flex;justify-content:space-between"><span>5 columns</span><span>60fps CSS</span></div>' +
    "</div>"
  );
}

function artMatrix() {
  const pattern = [
    0,0,1,1,1,0,0,
    0,1,1,2,1,1,0,
    1,1,0,1,0,1,1,
    1,1,1,1,1,1,1,
    0,1,0,1,0,1,0,
  ];
  let cells = "";
  for (let i = 0; i < pattern.length; i++) {
    const cls = pattern[i] === 0 ? "is-off" : pattern[i] === 2 ? "is-gold" : "";
    const delay = ((i % 7) * 0.22).toFixed(2);
    cells += '<span class="wc-matrix-cell ' + cls + '" style="animation-delay:-' + delay + 's"></span>';
  }
  return '<div class="wc-art wc-art-matrix"><div class="wc-matrix-grid">' + cells + "</div></div>";
}

function artCallouts() {
  return (
    '<div class="wc-art wc-art-callouts">' +
    '<div class="wc-callout-pill" style="margin-left:4px"><span style="width:7px;height:7px;border-radius:99px;background:#2455cf"></span>Semantic Roles · 85</div>' +
    '<div class="wc-callout-pill" style="margin-left:auto;animation-delay:-1.2s"><span style="width:7px;height:7px;border-radius:99px;background:#16a34a"></span>0 Source Leak</div>' +
    '<div class="wc-callout-pill" style="margin-left:14px;animation-delay:-2.1s"><span style="width:7px;height:7px;border-radius:99px;background:#d97706"></span>Live Sandbox</div>' +
    '<div style="font-size:11px;font-weight:600;opacity:.72">Interactive Pill Badges</div>' +
    "</div>"
  );
}

function artType() {
  return (
    '<div class="wc-art wc-art-type">' +
    '<div class="wc-kicker" style="margin-bottom:10px">MANIFESTO // 01</div>' +
    '<div class="wc-type-display">Stop<br/><span>rebuilding</span><br/>primitives.</div>' +
    '<div style="margin-top:14px;font-size:11px;opacity:.62">Compose real OSS craft directly.</div>' +
    "</div>"
  );
}

function artOrbit() {
  return (
    '<div class="wc-art wc-art-orbit">' +
    '<div class="wc-orbit-ring"><span class="wc-orbit-dot"></span>' +
    '<div style="width:46px;height:46px;border-radius:99px;background:rgb(139 177 255 / 16%);border:1px solid rgb(162 190 255 / 45%);display:grid;place-items:center;font-size:11px;font-weight:700">IR</div>' +
    "</div>" +
    '<div class="wc-kicker" style="margin-top:14px">ORBITING TOPOLOGY</div>' +
    "</div>"
  );
}

function artPrompt() {
  return (
    '<div class="wc-art wc-art-prompt">' +
    '<div class="wc-kicker">AGENT COMMAND</div>' +
    '<div class="wc-prompt-bar"><span>/inspect cards-showcase<span class="wc-prompt-cursor"></span></span><span style="opacity:.6">⌘K</span></div>' +
    '<div style="display:flex;gap:6px;font-size:10px;opacity:.75">' +
    '<span style="padding:3px 7px;border-radius:5px;background:#262930">React 19</span>' +
    '<span style="padding:3px 7px;border-radius:5px;background:#262930">Motion</span>' +
    '<span style="padding:3px 7px;border-radius:5px;background:#262930">Tailwind v4</span>' +
    "</div></div>"
  );
}

function artTicker() {
  const tags = ["shadcn/ui", "React Bits", "Magic UI", "Aceternity", "beUI", "Arc UI", "Cult UI"];
  const row = tags.map((t) => '<span class="wc-ticker-tag">' + escHtml(t) + "</span>").join("");
  return (
    '<div class="wc-art wc-art-ticker">' +
    '<div class="wc-kicker">85 VERIFIED REGISTRIES</div>' +
    '<div class="wc-ticker-track">' + row + row + "</div>" +
    '<div style="font-size:11px;opacity:.68">Click card to inspect live</div>' +
    "</div>"
  );
}

function artPricing() {
  return (
    '<div class="wc-art wc-art-pricing">' +
    '<div style="display:flex;justify-content:space-between;align-items:center">' +
    '<span class="wc-kicker">STUDIO TIER</span>' +
    '<span style="font-size:10px;padding:2px 8px;border-radius:99px;background:#141517;color:#fff;font-weight:600">PRO</span>' +
    "</div>" +
    '<div style="font-size:28px;font-weight:750;letter-spacing:-0.04em">$0 <span style="font-size:12px;font-weight:500;opacity:.55">/ local OSS</span></div>' +
    '<div style="height:6px;border-radius:99px;background:#e8eaef;overflow:hidden"><div style="width:74%;height:100%;background:#141517"></div></div>' +
    "</div>"
  );
}

function artBento() {
  return (
    '<div class="wc-art wc-art-bento">' +
    '<div class="wc-kicker">CATALOG INDEX</div>' +
    '<div style="font-size:32px;font-weight:700;letter-spacing:-0.04em;font-variant-numeric:tabular-nums">20,749</div>' +
    '<svg viewBox="0 0 180 42" style="width:100%;height:42px;overflow:visible" fill="none">' +
    '<path d="M2 34 C30 30, 44 14, 72 18 C98 22, 118 8, 146 11 C162 13, 170 6, 178 4" stroke="#8bb1ff" stroke-width="2.2" stroke-linecap="round"/>' +
    '<circle cx="178" cy="4" r="3.5" fill="#9be0b9"/>' +
    "</svg>" +
    '<div style="font-size:11px;opacity:.7">Compiled · Audited · Live</div>' +
    "</div>"
  );
}

function artSwitch() {
  return (
    '<div class="wc-art wc-art-switch">' +
    '<div class="wc-kicker">DUAL APPEARANCE</div>' +
    '<div style="display:flex;align-items:center;justify-content:space-between;padding:10px 12px;border-radius:10px;background:#ffffff;border:1px solid rgb(0 0 0 / 8%)">' +
    '<span style="font-size:12px;font-weight:600">Porcelain / Dark</span>' +
    '<span style="width:34px;height:19px;border-radius:99px;background:#141517;position:relative;display:inline-block">' +
    '<span style="position:absolute;top:2.5px;right:2.5px;width:14px;height:14px;border-radius:99px;background:#fff"></span>' +
    "</span></div>" +
    '<div style="font-size:11px;opacity:.62">Contrast-checked tokens</div>' +
    "</div>"
  );
}

function artSheet() {
  return (
    '<div class="wc-art wc-art-sheet">' +
    '<div style="display:flex;justify-content:space-between;font-size:9px;opacity:.55;font-family:monospace"><span>SPEC // OCULI-09</span><span>AST CLEAN</span></div>' +
    '<div style="border-top:1px solid rgb(0 0 0 / 12%);border-bottom:1px solid rgb(0 0 0 / 12%);padding:14px 0;margin:auto 0">' +
    '<div style="font-family:Georgia,serif;font-size:20px;line-height:1.15;font-weight:600">Archival UI<br/>Synthesizer</div>' +
    "</div>" +
    '<div style="display:flex;justify-content:space-between;font-size:10px;opacity:.7"><span>Plane A/B</span><span>v4 Strict</span></div>' +
    "</div>"
  );
}

const DECK = [
  { kind: "img", src: "/studio-assets/hero/poster-roman-monolith.png", h: 333, componentId: "reactbits/domegallery-js-tw", title: "DomeGallery", sourceName: "React Bits" },
  { kind: "img", src: "/studio-assets/hero/poster-reaction-blue.png", h: 188, componentId: "aceternity/dither-shader", title: "Dither Shader", sourceName: "Aceternity UI" },
  { kind: "html", render: artScanlines, h: 250, componentId: "originui/comp-530", title: "Timeline #530", sourceName: "Origin UI" },
  { kind: "img", src: "/studio-assets/hero/poster-mobile-glass.png", h: 313, componentId: "spectrumui/ai-chat-card", title: "AI Chat Card", sourceName: "Spectrum UI" },
  { kind: "cut", src: "/studio-assets/hero/cut-roman-column.png", cutInk: false, h: 313, componentId: "uiux-native/aurora-hero-stage", title: "Aurora Hero Stage", sourceName: "OCULI 原生精选" },
  { kind: "html", render: artStoa, h: 200, componentId: "spectrumui/tilt-card", title: "3D Tilt Card", sourceName: "Spectrum UI" },
  { kind: "img", src: "/studio-assets/hero/poster-prism-beam.png", h: 188, componentId: "aceternity/spotlight", title: "Spotlight", sourceName: "Aceternity UI" },
  { kind: "html", render: artMatrix, h: 188, componentId: "magicui/dock", title: "MacOS Dock", sourceName: "Magic UI" },
  { kind: "img", src: "/studio-assets/hero/poster-halftone-wave.png", h: 313, componentId: "aceternity/cloud-shader", title: "Cloud Shader", sourceName: "Aceternity UI" },
  { kind: "html", render: artCallouts, h: 250, componentId: "cult-ui/dock-demo", title: "Dock Demo", sourceName: "Cult UI" },
  { kind: "img", src: "/studio-assets/hero/poster-gold-medallion.png", h: 188, componentId: "aceternity/globe", title: "3D Globe", sourceName: "Aceternity UI" },
  { kind: "cut", src: "/studio-assets/oculi-logo.png", cutInk: true, h: 250, componentId: "magicui/confetti", title: "Confetti", sourceName: "Magic UI" },
  { kind: "html", render: artType, h: 250, componentId: "kokonutui/command-button", title: "Command Button", sourceName: "KokonutUI" },
  { kind: "img", src: "/studio-assets/hero/poster-tactile-monoliths.png", h: 188, componentId: "beui/cylinder-carousel", title: "Cylinder Carousel", sourceName: "beUI" },
  { kind: "html", render: artOrbit, h: 200, componentId: "amicro/orbiting-circles", title: "Orbiting Circles", sourceName: "Amicro" },
  { kind: "html", render: artPrompt, h: 200, componentId: "beautifului/chat-composer", title: "Chat Composer", sourceName: "Beautiful UI" },
  { kind: "img", src: "/studio-assets/hero/poster-arch-blueprint.png", h: 188, componentId: "aceternity/hero-parallax", title: "Hero Parallax", sourceName: "Aceternity UI" },
  { kind: "html", render: artTicker, h: 156, componentId: "watermelon/marquee", title: "Marquee", sourceName: "Watermelon UI" },
  { kind: "html", render: artPricing, h: 200, componentId: "watermelon/pricing-1", title: "Pricing Tier", sourceName: "Watermelon UI" },
  { kind: "html", render: artBento, h: 250, componentId: "watermelon/bento-01", title: "Bento 01", sourceName: "Watermelon UI" },
  { kind: "html", render: artSwitch, h: 188, componentId: "originui/command", title: "Command Menu", sourceName: "Origin UI" },
  { kind: "html", render: artSheet, h: 250, componentId: "ai-canvas/orbit", title: "Orbit Canvas", sourceName: "AI Canvas" },
];

function buildNonRepeatingGrid() {
  const grid = Array.from({ length: COLS }, () => new Array(ROWS).fill(0));
  for (let c = 0; c < COLS; c++) {
    for (let r = 0; r < ROWS; r++) {
      let idx = (c * 7 + r * 5) % DECK.length;
      const forbid = new Set();
      if (r > 0) forbid.add(grid[c][r - 1]);
      if (c > 0) {
        forbid.add(grid[c - 1][r]);
        if (r > 0) forbid.add(grid[c - 1][r - 1]);
        if (r + 1 < ROWS) forbid.add(grid[c - 1][r + 1]);
      }
      // Keep adjacent .cut cards separated cleanly
      const leftCut = c > 0 && DECK[grid[c - 1][r]].kind === "cut";
      const aboveCut = r > 0 && DECK[grid[c][r - 1]].kind === "cut";
      for (let step = 0; step < DECK.length; step++) {
        const cand = (idx + step) % DECK.length;
        if (forbid.has(cand)) continue;
        if ((leftCut || aboveCut) && DECK[cand].kind === "cut") continue;
        idx = cand;
        break;
      }
      grid[c][r] = idx;
    }
  }
  return grid;
}

function preloadAssets(timeoutMs) {
  const jobs = PRELOAD_URLS.map(
    (src) =>
      new Promise((resolve) => {
        const im = new Image();
        im.onload = resolve;
        im.onerror = resolve;
        im.src = src;
      }),
  );
  const gate = new Promise((resolve) => setTimeout(resolve, timeoutMs));
  return Promise.race([Promise.allSettled(jobs), gate]);
}

function initOpeningHero() {
  const hero = document.getElementById("oculi-opening-hero");
  const stage = document.getElementById("wh-stage");
  const world = document.getElementById("wh-world");
  const topnav = document.getElementById("wh-topnav");
  const colosseumEl = document.getElementById("wh-colosseum");
  const draftCompass = document.getElementById("wh-draft-compass");
  const dioramaEl = document.getElementById("wh-colo-diorama");
  const hitboxesEl = document.getElementById("wh-colo-hitboxes");
  const portalCardEl = document.getElementById("wh-portal-card");
  const wpcCode = document.getElementById("wpc-code");
  const wpcBadge = document.getElementById("wpc-badge");
  const wpcTitle = document.getElementById("wpc-title");
  const wpcDesc = document.getElementById("wpc-desc");
  const wpcTierLabel = document.getElementById("wpc-tier-label");
  const wpcThumbSpec = document.getElementById("wpc-thumb-spec");
  const casesEl = document.getElementById("wh-cases");
  const bookBtn = document.getElementById("wh-book");
  const bookLabel = document.getElementById("wh-book-label");
  const hintEl = document.getElementById("wh-hint");
  const pauseBtn = document.getElementById("wh-pause");
  const pauseIcon = document.getElementById("wh-pause-icon");
  const pauseLabel = document.getElementById("wh-pause-label");
  const chipEl = document.getElementById("wh-chip");
  const appToggleBtn = document.getElementById("wh-hero-appearance");
  const dataNode = document.getElementById("oculi-hero-data");

  if (!hero || !stage || !world || !bookBtn || !hintEl || !chipEl) return;

  let payload = { topSources: [] };
  try {
    if (dataNode && dataNode.textContent) payload = JSON.parse(dataNode.textContent);
  } catch {}

  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");

  // Build 19x9 DOM card pool
  const grid = buildNonRepeatingGrid();
  const cards = [];
  const colHeights = new Array(COLS).fill(0);

  for (let c = 0; c < COLS; c++) {
    let accH = 0;
    for (let r = 0; r < ROWS; r++) {
      const spec = DECK[grid[c][r]];
      const el = document.createElement("button");
      el.type = "button";
      el.tabIndex = -1;
      el.className = "wc" + (spec.kind === "cut" ? " cut" : "");
      el.dataset.componentId = spec.componentId;
      el.setAttribute("aria-label", spec.title + " · " + spec.sourceName);

      if (spec.kind === "img") {
        el.innerHTML = '<img class="wc-photo" src="' + spec.src + '" alt="" loading="eager" decoding="async" />';
      } else if (spec.kind === "cut") {
        el.innerHTML =
          '<img class="' + (spec.cutInk ? "cut-ink" : "") + '" src="' + spec.src + '" alt="" loading="eager" decoding="async" />';
      } else {
        el.innerHTML = spec.render();
      }

      el.addEventListener("click", () => {
        chipEl.classList.remove("on");
        if (typeof window.enterStudioWorkbench === "function") {
          window.enterStudioWorkbench("gallery");
        }
        if (typeof window.openInspector === "function") {
          window.openInspector(spec.componentId);
        }
      });

      el.addEventListener("pointerenter", () => {
        if ((window.scrollY || 0) > Math.max(520, (window.innerHeight || 800) * 0.88) * 0.14) return;
        chipEl.textContent = spec.title + " · " + spec.sourceName;
        chipEl.classList.add("on");
      });
      el.addEventListener("pointerleave", () => {
        chipEl.classList.remove("on");
      });

      world.appendChild(el);
      cards.push({
        el,
        col: c,
        row: r,
        baseH: spec.h,
        yOffsetRatio: accH,
        tieSign: r % 2 === 0 ? 1 : -1,
        visible: false,
      });
      accH += spec.h + BASE_V_GAP;
    }
    colHeights[c] = accH - BASE_V_GAP;
  }

  // Assign centered baseY per card with golden-ratio column stagger (capped +-130px so viewport always fills cleanly)
  for (const card of cards) {
    const colH = colHeights[card.col];
    const phase = (((card.col * 0.6180339887) % 1) - 0.5) * 260;
    card.baseY = card.yOffsetRatio - colH * 0.5 + card.baseH * 0.5 + phase;
  }

  // Build secondary 3D Titulus bas-relief stone frieze (.wh-cases)
  const topSources = Array.isArray(payload.topSources) ? payload.topSources.slice(0, 10) : [];
  const romanNumerals = ["I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X"];
  const caseCards = [];
  let casesHovered = false;
  let linkedFriezePortalId = "";
  const portalIdBySource = new Map();
  if (hitboxesEl) {
    for (const hb of hitboxesEl.querySelectorAll(".colo-hitbox[data-action-type='source']")) {
      if (hb.dataset.actionValue && hb.dataset.portalId) {
        portalIdBySource.set(hb.dataset.actionValue, hb.dataset.portalId);
      }
    }
  }
  function clearFriezePortalLink() {
    if (linkedFriezePortalId) {
      const ch = dioramaEl && dioramaEl.querySelector('.colo-chamber[data-portal-id="' + linkedFriezePortalId + '"]');
      if (ch && linkedFriezePortalId !== activePortalId) ch.removeAttribute("data-active");
      linkedFriezePortalId = "";
    }
  }
  if (casesEl) {
    casesEl.addEventListener("pointerenter", () => {
      casesHovered = true;
    });
    casesEl.addEventListener("pointerleave", () => {
      casesHovered = false;
      clearFriezePortalLink();
      wakeLoop();
    });
  }
  if (casesEl && topSources.length > 0) {
    for (let i = 0; i < topSources.length; i++) {
      const src = topSources[i];
      const roman = romanNumerals[i] || String(i + 1);
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "wh-case";
      btn.dataset.sourceId = src.id || "";
      btn.setAttribute("aria-label", "TITULUS " + roman + " · " + src.name + "（" + src.count + " 个组件）");
      btn.innerHTML =
        '<div class="wh-case-top"><span>TITULUS <strong class="wh-case-num">' + roman + '</strong></span><span class="wh-case-mark" aria-hidden="true">◆</span></div>' +
        '<span class="wh-case-word">' + escHtml(src.name) + "</span>" +
        '<span class="wh-case-meta"><span>' + escHtml(String(src.count)) + ' 组件</span><span class="wh-case-go">检索 →</span></span>';
      const highlightLinkedArch = () => {
        clearFriezePortalLink();
        const pid = portalIdBySource.get(src.id || "");
        if (pid && !activePortalId && !portalDiving) {
          clearSweep();
          const ch = dioramaEl && dioramaEl.querySelector('.colo-chamber[data-portal-id="' + pid + '"]');
          if (ch) {
            ch.setAttribute("data-active", "1");
            linkedFriezePortalId = pid;
          }
        }
      };
      btn.addEventListener("pointerenter", highlightLinkedArch);
      btn.addEventListener("focus", highlightLinkedArch);
      btn.addEventListener("pointerleave", clearFriezePortalLink);
      btn.addEventListener("blur", clearFriezePortalLink);
      btn.addEventListener("click", () => {
        clearFriezePortalLink();
        if (typeof window.openWorkbenchSource === "function") {
          window.openWorkbenchSource(src.id);
        } else {
          if (typeof window.setSourceFilter === "function") window.setSourceFilter(src.id);
          if (typeof window.enterStudioWorkbench === "function") window.enterStudioWorkbench("gallery");
        }
      });
      casesEl.appendChild(btn);
      caseCards.push({ el: btn, idx: i });
    }
  }

  // Interactive runtime state
  let vw = window.innerWidth || 1280;
  let vh = window.innerHeight || 800;
  let heroHeight = hero.offsetHeight || Math.round(vh * 2.4);
  let scale = clamp(vw / 1280, 0.62, 1.04);

  let paused = false;
  let ambientYaw = 0;
  let caseAmbientYaw = 0;
  let targetNx = 0;
  let targetNy = 0;
  let curNx = 0;
  let curNy = 0;
  let pointerX = -999;
  let pointerY = -999;

  let entranceReady = false;
  let entranceStart = performance.now();
  let rafId = 0;
  let lastTs = performance.now();
  let lastCulled = false;

  function syncAppearancePill() {
    if (!appToggleBtn) return;
    const isDark = document.documentElement.dataset.studioAppearance === "dark";
    appToggleBtn.textContent = isDark ? "瑞士瓷白" : "深色展厅";
  }
  syncAppearancePill();
  new MutationObserver(syncAppearancePill).observe(document.documentElement, {
    attributes: true,
    attributeFilter: ["data-studio-appearance"],
  });

  function applyCardDimensions() {
    vw = window.innerWidth || 1280;
    vh = window.innerHeight || 800;
    heroHeight = hero.offsetHeight || Math.round(vh * 2.4);
    scale = clamp(vw / 1280, 0.62, 1.04);
    const wPx = Math.round(BASE_CARD_W * scale) + "px";
    for (const card of cards) {
      card.el.style.width = wPx;
      card.el.style.height = Math.round(card.baseH * scale) + "px";
    }
  }
  applyCardDimensions();

  function setPaused(nextPaused) {
    paused = Boolean(nextPaused);
    if (pauseBtn) {
      pauseBtn.dataset.paused = paused ? "1" : "0";
      pauseBtn.setAttribute("aria-pressed", String(paused));
    }
    if (pauseIcon) pauseIcon.textContent = paused ? "▶" : "❚❚";
    if (pauseLabel) pauseLabel.textContent = paused ? "继续动态" : "暂停动态";
    stage.classList.toggle("is-paused", paused);
    wakeLoop();
  }

  if (pauseBtn) {
    pauseBtn.addEventListener("click", () => {
      setPaused(!paused);
    });
  }

  bookBtn.addEventListener("click", () => {
    const scrollRange = Math.max(520, vh * 0.88);
    const curP = clamp((window.scrollY || 0) / scrollRange, 0, 1);
    if (curP < 0.35) {
      window.scrollTo({
        top: Math.round(scrollRange * 0.68),
        behavior: reducedMotion.matches ? "auto" : "smooth",
      });
    } else if (typeof window.enterStudioWorkbench === "function") {
      window.enterStudioWorkbench("gallery");
    }
  });

  // 14-Portal Colosseum Diorama Interaction (hover spotlight, curatorial plaque & zoom-through)
  const chambersById = new Map();
  if (dioramaEl) {
    for (const ch of dioramaEl.querySelectorAll(".colo-chamber[data-portal-id]")) {
      chambersById.set(ch.dataset.portalId, ch);
    }
  }
  const hitboxes = hitboxesEl
    ? Array.from(hitboxesEl.querySelectorAll(".colo-hitbox[data-portal-id]"))
    : [];
  let activePortalId = "";
  let sweepPortalId = "";
  let portalDiving = false;

  const TIER_LABELS = {
    "3": "CORINTHIAN BRANDS",
    "2": "IONIC STYLES",
    "1": "DORIC CATEGORIES",
  };

  function clearSweep() {
    if (sweepPortalId) {
      const prev = chambersById.get(sweepPortalId);
      if (prev) prev.removeAttribute("data-sweep");
      sweepPortalId = "";
    }
  }

  function clearActivePortal() {
    if (activePortalId) {
      const prev = chambersById.get(activePortalId);
      if (prev) prev.removeAttribute("data-active");
      activePortalId = "";
    }
    if (dioramaEl) dioramaEl.classList.remove("has-focus");
    if (portalCardEl) portalCardEl.classList.remove("on");
    clearFriezePortalLink();
  }

  function positionPortalCard(btn) {
    if (!portalCardEl) return;
    const rect = btn.getBoundingClientRect();
    const cardW = 248;
    const cardH = portalCardEl.offsetHeight || 152;
    const gap = 16;
    const openRight = rect.left + rect.width * 0.5 >= vw * 0.48;
    let left = openRight ? rect.right + gap : rect.left - cardW - gap;
    if (left + cardW > vw - 16) left = rect.left - cardW - gap;
    if (left < 16) left = rect.right + gap;
    left = clamp(left, 16, Math.max(16, vw - cardW - 16));
    const top = clamp(
      rect.top + rect.height * 0.5 - cardH * 0.5,
      68,
      Math.max(68, vh - cardH - 18),
    );
    portalCardEl.style.transform =
      "translate3d(" + Math.round(left) + "px," + Math.round(top) + "px,0)";
  }

  function activatePortal(btn) {
    if (portalDiving || !btn) return;
    const id = btn.dataset.portalId || "";
    if (!id) return;
    clearSweep();
    clearFriezePortalLink();
    if (activePortalId && activePortalId !== id) {
      const prev = chambersById.get(activePortalId);
      if (prev) prev.removeAttribute("data-active");
    }
    activePortalId = id;
    const chamber = chambersById.get(id);
    if (chamber) chamber.setAttribute("data-active", "1");
    if (dioramaEl) dioramaEl.classList.add("has-focus");
    if (portalCardEl) {
      portalCardEl.style.setProperty("--wpc-accent", btn.dataset.portalAccent || "#e8c074");
      if (wpcCode) wpcCode.textContent = "ARCH " + (btn.dataset.portalCode || "");
      if (wpcBadge) wpcBadge.textContent = btn.dataset.portalBadge || "";
      if (wpcTitle) wpcTitle.textContent = btn.dataset.portalTitle || "";
      if (wpcDesc) wpcDesc.textContent = btn.dataset.portalSub || "";
      if (wpcTierLabel) {
        wpcTierLabel.textContent = TIER_LABELS[btn.dataset.portalTier || ""] || "OCULI ARCHIVE";
      }
      if (wpcThumbSpec && chamber) {
        const spec = chamber.querySelector(".colo-specimen");
        wpcThumbSpec.innerHTML = spec ? spec.innerHTML : "";
      }
      positionPortalCard(btn);
      portalCardEl.classList.add("on");
    }
  }

  function enterPortal(btn) {
    if (portalDiving || !btn) return;
    const actionType = btn.dataset.actionType || "category";
    const actionValue = btn.dataset.actionValue || "all";
    const cx = btn.dataset.cx || "50";
    const cy = btn.dataset.cy || "50";
    portalDiving = true;
    clearSweep();
    if (portalCardEl) portalCardEl.classList.remove("on");
    if (hitboxesEl) hitboxesEl.style.pointerEvents = "none";

    const chamber = chambersById.get(btn.dataset.portalId || "");
    if (chamber) chamber.setAttribute("data-active", "1");

    const triggerNav = () => {
      if (actionType === "source" && typeof window.openWorkbenchSource === "function") {
        window.openWorkbenchSource(actionValue);
      } else if (actionType === "atlas" && typeof window.openWorkbenchAtlas === "function") {
        window.openWorkbenchAtlas();
      } else if (typeof window.openWorkbenchCategory === "function") {
        window.openWorkbenchCategory(actionValue);
      } else if (typeof window.enterStudioWorkbench === "function") {
        window.enterStudioWorkbench("gallery");
      }
    };

    if (dioramaEl && !reducedMotion.matches) {
      dioramaEl.style.transformOrigin = cx + "% " + cy + "%";
      dioramaEl.classList.add("is-diving");
      dioramaEl.style.transform = "translate(-50%, -50%) scale(2.45)";
      dioramaEl.style.opacity = "0";
      setTimeout(() => {
        triggerNav();
        setTimeout(() => {
          portalDiving = false;
          clearActivePortal();
          dioramaEl.classList.remove("is-diving");
          dioramaEl.style.transformOrigin = "";
          dioramaEl.style.opacity = "";
          wakeLoop();
        }, 450);
      }, 320);
    } else {
      triggerNav();
      portalDiving = false;
      clearActivePortal();
    }
  }

  for (const btn of hitboxes) {
    btn.addEventListener("pointerenter", () => activatePortal(btn));
    btn.addEventListener("focus", () => activatePortal(btn));
    btn.addEventListener("pointerleave", () => {
      if (activePortalId === btn.dataset.portalId) clearActivePortal();
    });
    btn.addEventListener("blur", () => {
      if (activePortalId === btn.dataset.portalId) clearActivePortal();
    });
    btn.addEventListener("click", () => enterPortal(btn));
  }

  window.addEventListener(
    "pointermove",
    (e) => {
      pointerX = e.clientX;
      pointerY = e.clientY;
      targetNx = clamp((e.clientX / Math.max(1, vw) - 0.5) * 2, -1, 1);
      targetNy = clamp((e.clientY / Math.max(1, vh) - 0.5) * 2, -1, 1);
      if (chipEl.classList.contains("on")) {
        chipEl.style.transform =
          "translate3d(" + Math.round(pointerX + 14) + "px," + Math.round(pointerY - 18) + "px,0)";
      }
      wakeLoop();
    },
    { passive: true },
  );

  function shouldRun() {
    if (document.hidden) return false;
    if (document.documentElement.dataset.heroSkipped === "1") return false;
    if (window.scrollY > heroHeight + 120) return false;
    return true;
  }

  function wakeLoop() {
    if (!rafId && shouldRun()) {
      lastTs = performance.now();
      rafId = requestAnimationFrame(tick);
    }
  }

  function tick(now) {
    rafId = 0;
    if (!shouldRun()) {
      if (pauseBtn) pauseBtn.classList.add("gone");
      chipEl.classList.remove("on");
      return;
    }

    const dt = clamp((now - lastTs) / 1000, 0.001, 0.05);
    lastTs = now;

    // Update ambient drift unless paused or reduced-motion
    const sy = window.scrollY || 0;
    const scrollRange = Math.max(520, vh * 0.88);
    const p = clamp(sy / scrollRange, 0, 1);

    if (!paused && !reducedMotion.matches && entranceReady && p < 0.96) {
      ambientYaw += AMBIENT_SPEED * dt;
      if (!casesHovered) caseAmbientYaw += CASE_AMBIENT_SPEED * dt;
    }

    // Damped mouse look-around (tau = 160ms)
    const alpha = reducedMotion.matches ? 1 : 1 - Math.exp(-dt / TAU_MOUSE);
    curNx += (targetNx - curNx) * alpha;
    curNy += (targetNy - curNy) * alpha;

    const totalYaw = ambientYaw - curNx * MAX_YAW;
    const pitchY = -curNy * 64 * scale;
    const perspOriginY = (50 + curNy * 9).toFixed(2);
    world.style.perspectiveOrigin = "50% " + perspOriginY + "%";
    world.style.perspective = Math.round(1100 * scale) + "px";

    // Scroll choreography
    const part = smoothstep(0.14, 0.84, p);
    const cardScrollFade = 1 - smoothstep(0.32, 0.70, p);
    const culled = p >= 0.90 || sy > heroHeight - vh * 0.25;

    if (culled !== lastCulled) {
      lastCulled = culled;
      world.classList.toggle("is-culled", culled);
    }

    // Entrance timing
    const elapsed = entranceReady ? (now - entranceStart) / 1000 : -1;
    const R = BASE_R * scale;
    const Zc = BASE_ZC * scale;
    const halfW = BASE_CARD_W * scale * 0.5;
    const yMargin = vh * 0.68 + 260;

    for (let i = 0; i < cards.length; i++) {
      const card = cards[i];
      if (culled || !entranceReady) {
        if (card.visible) {
          card.el.style.visibility = "hidden";
          card.el.style.opacity = "0";
          card.visible = false;
        }
        continue;
      }

      const theta = wrapAngle(card.col * D_THETA + totalYaw);
      const deg = (theta * 180) / Math.PI;
      const ry = -deg;

      // Symmetrical frustum cone matching baked.design (-82 .. +58 / +-76 deg)
      if (ry < -82 || ry > 82) {
        if (card.visible) {
          card.el.style.visibility = "hidden";
          card.visible = false;
        }
        continue;
      }

      const baseX = R * Math.sin(theta) - halfW;
      const baseZ = Zc - R * Math.cos(theta);
      const scaledY = card.baseY * scale;

      // Scroll-to-open radial parting: push left/right wings outward and advance +Z
      const rawSign = theta + card.tieSign * 0.015 >= 0 ? 1 : -1;
      const partWeight = 0.55 + 0.45 * Math.min(1, Math.abs(Math.sin(theta)) * 2.2);
      const x = baseX + rawSign * 640 * scale * part * partWeight;
      const z = baseZ + 520 * scale * part;
      const y = scaledY - (card.baseH * scale) * 0.5 + pitchY + 105 * scale * part;

      // Vertical & near-plane frustum check
      if (z > 520 * scale || y > yMargin || y + card.baseH * scale < -yMargin) {
        if (card.visible) {
          card.el.style.visibility = "hidden";
          card.visible = false;
        }
        continue;
      }

      // Entrance radial stagger
      const distNorm = clamp(Math.hypot(baseX / Math.max(1, vw * 0.55), scaledY / Math.max(1, vh * 0.55)) / 1.35, 0, 1);
      const entP = reducedMotion.matches ? 1 : easeOutCubic((elapsed - distNorm * 0.34) / 0.56);
      // Soft edge roll-off near outer rim of cylinder (-62..-82 deg)
      const rimFade = 1 - smoothstep(64, 81, Math.abs(ry)) * 0.35;
      const opacity = entP * cardScrollFade * rimFade;

      if (opacity <= 0.01) {
        if (card.visible) {
          card.el.style.visibility = "hidden";
          card.visible = false;
        }
        continue;
      }

      if (!card.visible) {
        card.el.style.visibility = "visible";
        card.visible = true;
      }
      card.el.style.opacity = opacity.toFixed(3);
      card.el.style.transform =
        "translate3d(" + x.toFixed(1) + "px," + y.toFixed(1) + "px," + z.toFixed(1) + "px) rotateY(" + ry.toFixed(2) + "deg)";
    }

    // .wh-book mouse scroll prompt -> Colosseum workbench CTA choreography
    const bookEnt = !entranceReady ? 0 : reducedMotion.matches ? 1 : easeOutCubic((elapsed - 0.45) / 0.45);
    const bookStartY = Math.round(vh * 0.47);
    const bookEndY = Math.round(vh * 0.795);
    const bookY = bookStartY + (bookEndY - bookStartY) * smoothstep(0.04, 0.66, p);
    const nextPhase = p < 0.35 ? "dome" : "colosseum";
    if (bookBtn.dataset.phase !== nextPhase) {
      bookBtn.dataset.phase = nextPhase;
      const nextText = nextPhase === "dome" ? "向下滚动探索" : "进入样式库";
      bookBtn.setAttribute("aria-label", nextText);
      if (bookLabel) bookLabel.textContent = nextText;
    }
    bookBtn.style.opacity = bookEnt.toFixed(3);
    bookBtn.style.transform = "translate(-50%, " + bookY.toFixed(1) + "px)";

    // .wh-hint visibility
    const hintShow = entranceReady && (reducedMotion.matches || elapsed >= 0.82);
    const hintAlpha = hintShow ? clamp(1 - p / 0.14, 0, 1) : 0;
    hintEl.style.opacity = hintAlpha.toFixed(3);

    // Interactive 14-Portal Roman Colosseum Diorama + 2.5D Chamber Parallax + Idle Spotlight Sweep
    const rev = smoothstep(0.24, 0.68, p);
    const dive = smoothstep(0.70, 1.0, p);
    world.style.pointerEvents = rev > 0.42 ? "none" : "auto";
    if (hitboxesEl) {
      hitboxesEl.style.pointerEvents = rev > 0.45 && !portalDiving ? "auto" : "none";
    }
    if (rev <= 0.42 && !portalDiving) {
      clearActivePortal();
      clearSweep();
    }
    if (colosseumEl) {
      colosseumEl.style.opacity = rev.toFixed(3);
      colosseumEl.style.perspective = Math.round(1300 * scale) + "px";
      colosseumEl.style.perspectiveOrigin =
        (50 - curNx * 3.5).toFixed(2) + "% " + (45 + curNy * 4).toFixed(2) + "%";
      if (rev > 0.01 && !portalDiving) {
        const driftX = reducedMotion.matches ? 0 : Math.sin(ambientYaw * 1.1) * 6 * scale;
        const driftY = reducedMotion.matches ? 0 : Math.cos(ambientYaw * 0.9) * 3 * scale;
        const shX = (20 - curNx * 15).toFixed(1) + "px";
        const shY = (22 - curNy * 11).toFixed(1) + "px";
        if (draftCompass) {
          const rot = (curNx * 4.5 + (reducedMotion.matches ? 0 : ambientYaw * 5)).toFixed(2);
          draftCompass.style.transform =
            "translate(-50%, -50%) scale(" + (0.94 + rev * 0.06 + dive * 0.12).toFixed(3) + ") rotate(" + rot + "deg)";
        }
        if (dioramaEl) {
          dioramaEl.style.setProperty("--colo-shx", shX);
          dioramaEl.style.setProperty("--colo-shy", shY);
          // 2.5D recessed chamber parallax: interior Roman pedestals shift counter to the stone facade
          dioramaEl.style.setProperty("--px", (-curNx * 6.5 * scale).toFixed(2) + "px");
          dioramaEl.style.setProperty("--py", (-curNy * 4.2 * scale).toFixed(2) + "px");
          const dx = -curNx * 14 * scale + driftX;
          const dy = -curNy * 8 * scale + driftY + (1 - rev) * 26 + dive * 24;
          const dz = -30 * scale + rev * 36 * scale + dive * 150 * scale;
          const rx = -curNy * 2.2;
          const ry = curNx * 4.2;
          const ps = 0.95 + rev * 0.05 + dive * 0.14;
          dioramaEl.style.transform =
            "translate(-50%, -50%) translate3d(" + dx.toFixed(1) + "px," + dy.toFixed(1) + "px," + dz.toFixed(1) + "px) rotateX(" + rx.toFixed(2) + "deg) rotateY(" + ry.toFixed(2) + "deg) scale(" + ps.toFixed(3) + ")";
        }
        // Subtle museum spotlight sweep across the 14 arched chambers when idle
        if (rev > 0.55 && !activePortalId && !reducedMotion.matches && hitboxes.length > 0) {
          const sweepIdx = Math.floor(now / 2400) % hitboxes.length;
          const nextSweepId = hitboxes[sweepIdx].dataset.portalId || "";
          if (nextSweepId !== sweepPortalId) {
            clearSweep();
            const ch = chambersById.get(nextSweepId);
            if (ch) {
              ch.setAttribute("data-sweep", "1");
              sweepPortalId = nextSweepId;
            }
          }
        } else if (activePortalId) {
          clearSweep();
        }
      }
    }
    if (casesEl) {
      casesEl.style.opacity = rev.toFixed(3);
      casesEl.style.pointerEvents = rev > 0.5 ? "auto" : "none";
      casesEl.style.transform = "translateY(" + ((1 - rev) * 8).toFixed(1) + "px)";
      if (rev > 0.02 && caseCards.length > 0) {
        const spanRad = caseCards.length * CASE_D_THETA;
        const halfCard = 222 * 0.5;
        for (let i = 0; i < caseCards.length; i++) {
          const item = caseCards[i];
          let a = ((i * CASE_D_THETA - caseAmbientYaw) % spanRad + spanRad) % spanRad;
          if (a > spanRad * 0.5) a -= spanRad;
          const deg = (a * 180) / Math.PI;
          const cx = CASE_R * Math.sin(a) - halfCard;
          const cz = 1480 - CASE_R * Math.cos(a);
          item.el.style.transform =
            "translate3d(" + cx.toFixed(1) + "px, 0px, " + cz.toFixed(1) + "px) rotateY(" + (-deg).toFixed(2) + "deg)";
        }
      }
    }

    // Dismiss fixed .wh-pause and .wh-topnav before sticky stage unsticks into #studio-header
    const nearRelease = sy >= heroHeight - vh * 0.92;
    if (pauseBtn) pauseBtn.classList.toggle("gone", nearRelease);
    if (topnav) topnav.classList.toggle("fading", sy >= heroHeight - vh * 1.05);
    if (culled || p > 0.14) chipEl.classList.remove("on");

    // Continue rAF while actively in hero viewport
    rafId = requestAnimationFrame(tick);
  }

  window.addEventListener("scroll", () => {
    chipEl.classList.remove("on");
    if (!portalDiving) clearActivePortal();
    wakeLoop();
  }, { passive: true });

  window.addEventListener("resize", () => {
    applyCardDimensions();
    wakeLoop();
  }, { passive: true });

  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) wakeLoop();
  });

  window.addEventListener("oculi-hero-visibility-changed", () => {
    if (shouldRun()) {
      wakeLoop();
    } else {
      if (pauseBtn) pauseBtn.classList.add("gone");
      chipEl.classList.remove("on");
      clearActivePortal();
      clearSweep();
    }
  });

  window.addEventListener("oculi-hero-replay", () => {
    setPaused(false);
    entranceReady = true;
    entranceStart = performance.now();
    wakeLoop();
  });

  // Start rAF immediately (cards stay hidden briefly while preloadAssets settles <= 420ms)
  wakeLoop();
  preloadAssets(420).then(() => {
    entranceReady = true;
    entranceStart = performance.now();
    wakeLoop();
  });
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", initOpeningHero, { once: true });
} else {
  initOpeningHero();
}
`;
