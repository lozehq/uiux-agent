/**
 * Built-in OCULI Studio Traffic & Component Usage Analytics Dashboard (`/admin/analytics`).
 * Self-contained Swiss Porcelain & Dark Obsidian HTML UI with native SVG trend charts
 * and zero external CDN dependencies.
 */

import type { Hono } from "hono";
import type { AnalyticsRange, StudioAnalyticsStore } from "./analytics-store.js";

function parseRange(raw: string | undefined): AnalyticsRange {
  if (raw === "today" || raw === "7d" || raw === "30d" || raw === "all") return raw;
  return "7d";
}

export function renderAnalyticsDashboardHtml(options: {
  publicMode: boolean;
  hasAdminKey: boolean;
}): string {
  return `<!doctype html>
<html lang="zh-CN" data-appearance="porcelain">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>OCULI · 网站流量与组件调用后台</title>
  <link rel="icon" type="image/png" href="/favicon.png" />
  <script>
    try {
      const saved = localStorage.getItem("uiux.studio.appearance");
      if (saved === "dark" || saved === "porcelain") {
        document.documentElement.dataset.appearance = saved;
      }
    } catch {}
  </script>
  <style>
    :root {
      color-scheme: light;
      --bg: #f6f4ef;
      --surface: #ffffff;
      --inset: #f0ede6;
      --border: #e3dfd6;
      --border-strong: #cdc7ba;
      --text: #151618;
      --secondary: #4e5158;
      --muted: #787b83;
      --primary: #151618;
      --on-primary: #ffffff;
      --accent: #9e3a2b;
      --accent-2: #2f6b5f;
      --positive: #15803d;
      --mono: ui-monospace, "Cascadia Code", Menlo, Consolas, monospace;
      --shadow: 0 1px 2px rgb(20 18 14 / 4%), 0 8px 24px rgb(20 18 14 / 5%);
    }
    :root[data-appearance="dark"] {
      color-scheme: dark;
      --bg: #121316;
      --surface: #1a1c20;
      --inset: #15171b;
      --border: #2a2d34;
      --border-strong: #3e434d;
      --text: #f3f2ed;
      --secondary: #b7bac2;
      --muted: #848994;
      --primary: #f3f2ed;
      --on-primary: #121316;
      --accent: #df8b6b;
      --accent-2: #68b8a8;
      --positive: #4ade80;
      --shadow: 0 2px 10px rgb(0 0 0 / 28%), 0 12px 32px rgb(0 0 0 / 32%);
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      min-height: 100vh;
      background: var(--bg);
      color: var(--text);
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif;
      -webkit-font-smoothing: antialiased;
    }
    a { color: inherit; text-decoration: none; }
    button { font: inherit; color: inherit; }

    .topbar {
      position: sticky; top: 0; z-index: 30;
      background: color-mix(in srgb, var(--surface) 88%, transparent);
      backdrop-filter: blur(14px);
      border-bottom: 1px solid var(--border);
    }
    .topbar-inner {
      max-width: 1320px; margin: 0 auto; padding: 12px 20px;
      display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 12px;
    }
    .brand { display: flex; align-items: center; gap: 10px; }
    .brand img { height: 28px; width: auto; display: block; }
    :root[data-appearance="dark"] .brand img { filter: invert(1) brightness(1.06); }
    .brand-name { font-family: Georgia, "Times New Roman", serif; font-size: 17px; font-weight: 700; letter-spacing: .16em; }
    .pill-tag {
      padding: 3px 9px; border-radius: 999px; border: 1px solid var(--border);
      background: var(--inset); font-size: 11px; font-weight: 600; color: var(--secondary);
    }
    .online-pill {
      display: inline-flex; align-items: center; gap: 6px;
      padding: 4px 10px; border-radius: 999px; border: 1px solid var(--border);
      background: var(--surface); font: 600 11.5px/1 var(--mono); color: var(--text);
    }
    .online-dot {
      width: 7px; height: 7px; border-radius: 999px; background: var(--positive);
      box-shadow: 0 0 0 3px color-mix(in srgb, var(--positive) 22%, transparent);
    }
    .controls { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
    .seg {
      display: inline-flex; padding: 3px; border-radius: 999px;
      border: 1px solid var(--border); background: var(--inset); gap: 2px;
    }
    .seg button {
      border: 0; background: transparent; cursor: pointer;
      padding: 5px 12px; border-radius: 999px; font-size: 12px; font-weight: 600;
      color: var(--secondary); transition: background 140ms ease, color 140ms ease;
    }
    .seg button[aria-pressed="true"] {
      background: var(--primary); color: var(--on-primary);
    }
    .btn {
      display: inline-flex; align-items: center; gap: 6px;
      padding: 6px 12px; border-radius: 8px; border: 1px solid var(--border);
      background: var(--surface); font-size: 12px; font-weight: 600; cursor: pointer;
      transition: border-color 140ms ease, background 140ms ease;
    }
    .btn:hover { border-color: var(--border-strong); background: var(--inset); }

    .container { max-width: 1320px; margin: 0 auto; padding: 20px 20px 48px; display: grid; gap: 16px; }
    .notice {
      padding: 11px 14px; border-radius: 10px; border: 1px dashed var(--border-strong);
      background: var(--surface); font-size: 12.5px; color: var(--secondary); line-height: 1.55;
    }
    .notice code {
      padding: 1px 6px; border-radius: 5px; background: var(--inset);
      font-family: var(--mono); font-size: 11.5px; color: var(--text);
    }

    .kpi-grid {
      display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); gap: 12px;
    }
    .card {
      background: var(--surface); border: 1px solid var(--border);
      border-radius: 12px; padding: 16px 18px; box-shadow: var(--shadow);
    }
    .kpi-label { font: 600 11px/1.2 var(--mono); letter-spacing: .08em; color: var(--muted); text-transform: uppercase; }
    .kpi-val {
      margin-top: 8px; font-size: 28px; font-weight: 700; letter-spacing: -.03em;
      font-variant-numeric: tabular-nums; line-height: 1.1;
    }
    .kpi-sub { margin-top: 7px; font-size: 11.5px; color: var(--muted); font-variant-numeric: tabular-nums; }

    .card-head {
      display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between;
      gap: 10px; margin-bottom: 14px;
    }
    .card-title { margin: 0; font-size: 14.5px; font-weight: 700; letter-spacing: -.015em; }
    .card-sub { font-size: 11.5px; color: var(--muted); }
    .legend { display: flex; flex-wrap: wrap; gap: 14px; font-size: 11.5px; color: var(--secondary); }
    .legend-item { display: inline-flex; align-items: center; gap: 6px; }
    .swatch { width: 10px; height: 3px; border-radius: 2px; display: inline-block; }

    .chart-wrap { position: relative; width: 100%; height: 248px; }
    .chart-wrap svg { width: 100%; height: 100%; display: block; overflow: visible; }
    .chart-tip {
      position: absolute; pointer-events: none; top: 8px; right: 8px;
      padding: 6px 10px; border-radius: 8px; border: 1px solid var(--border);
      background: color-mix(in srgb, var(--surface) 94%, transparent);
      font: 500 11.5px/1.4 var(--mono); color: var(--text);
    }

    .two-col { display: grid; grid-template-columns: minmax(0, 1.35fr) minmax(0, 1fr); gap: 16px; }
    .stack { display: grid; gap: 16px; align-content: start; }

    table { width: 100%; border-collapse: collapse; font-size: 12.5px; }
    th {
      text-align: left; font: 600 10.5px/1.2 var(--mono); letter-spacing: .06em;
      color: var(--muted); padding: 0 8px 9px; border-bottom: 1px solid var(--border);
    }
    td { padding: 8px; border-bottom: 1px solid color-mix(in srgb, var(--border) 65%, transparent); vertical-align: middle; }
    tr:last-child td { border-bottom: 0; }
    .num { text-align: right; font-family: var(--mono); font-variant-numeric: tabular-nums; }
    .code-chip {
      display: inline-block; padding: 2px 7px; border-radius: 5px;
      border: 1px solid var(--border); background: var(--inset);
      font: 600 11px/1.3 var(--mono); color: var(--text);
    }
    .code-chip:hover { border-color: var(--border-strong); }

    .bar-list { display: grid; gap: 10px; }
    .bar-row { display: grid; gap: 4px; }
    .bar-meta { display: flex; align-items: center; justify-content: space-between; gap: 10px; font-size: 12.5px; }
    .bar-name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .bar-track { height: 6px; border-radius: 999px; background: var(--inset); overflow: hidden; }
    .bar-fill { height: 100%; border-radius: 999px; background: var(--primary); opacity: .82; }
    .bar-fill.is-accent { background: var(--accent); }
    .bar-fill.is-teal { background: var(--accent-2); }

    .ev-badge {
      display: inline-block; padding: 2px 7px; border-radius: 999px;
      font: 600 10px/1.3 var(--mono); border: 1px solid var(--border); background: var(--inset);
    }
    .ev-badge.is-bot { color: var(--muted); opacity: .75; }
    .ev-badge.is-api { border-color: color-mix(in srgb, var(--accent-2) 45%, transparent); color: var(--accent-2); }
    .ev-badge.is-pv { border-color: color-mix(in srgb, var(--accent) 45%, transparent); color: var(--accent); }
    .empty { padding: 20px 8px; text-align: center; font-size: 12.5px; color: var(--muted); }

    @media (max-width: 1080px) {
      .kpi-grid { grid-template-columns: repeat(3, minmax(0, 1fr)); }
      .two-col { grid-template-columns: minmax(0, 1fr); }
    }
    @media (max-width: 640px) {
      .kpi-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
      .kpi-val { font-size: 22px; }
    }
  </style>
</head>
<body>
  <header class="topbar">
    <div class="topbar-inner">
      <div class="brand">
        <img src="/studio-assets/oculi-logo.png" alt="OCULI" />
        <span class="brand-name">OCULI</span>
        <span class="pill-tag">流量与调用后台</span>
        <span class="online-pill" title="最近 5 分钟内活跃的独立访客">
          <i class="online-dot" aria-hidden="true"></i>
          <span id="online-now">0</span> 在线
        </span>
      </div>
      <div class="controls">
        <div id="range-group" class="seg" role="group" aria-label="统计时间范围">
          <button type="button" data-range="today" aria-pressed="false">今日</button>
          <button type="button" data-range="7d" aria-pressed="true">近 7 天</button>
          <button type="button" data-range="30d" aria-pressed="false">近 30 天</button>
          <button type="button" data-range="all" aria-pressed="false">全部</button>
        </div>
        <button id="btn-refresh" type="button" class="btn">刷新</button>
        <button id="btn-theme" type="button" class="btn">深色</button>
        <a href="/" class="btn">返回样式库</a>
        ${options.hasAdminKey ? `<form method="post" action="/admin/logout" style="margin:0"><button type="submit" class="btn">退出后台</button></form>` : ""}
      </div>
    </div>
  </header>

  <main class="container">
    ${
      !options.hasAdminKey
        ? `<div class="notice">当前为本地调试模式（未设置 <code>STUDIO_ADMIN_KEY</code>）。公网开放网站时，请配置 <code>STUDIO_PUBLIC_MODE=1</code> 与强随机 <code>STUDIO_ADMIN_KEY</code>（至少 16 位）；如前置 Nginx / Cloudflare 反代，请同时设置 <code>STUDIO_TRUST_PROXY=1</code> 以准确获取访客真实 IP 进行每日匿名去重。</div>`
        : ""
    }

    <section class="kpi-grid" aria-label="核心流量指标">
      <article class="card">
        <div class="kpi-label">页面浏览量 · PV</div>
        <div id="kpi-pv" class="kpi-val">—</div>
        <div id="kpi-pv-sub" class="kpi-sub">今日 — · 累计 —</div>
      </article>
      <article class="card">
        <div class="kpi-label">独立访客 · UV</div>
        <div id="kpi-uv" class="kpi-val">—</div>
        <div id="kpi-uv-sub" class="kpi-sub">今日 — · 累计 —（每日换盐无 Cookie）</div>
      </article>
      <article class="card">
        <div class="kpi-label">开放 API 调用</div>
        <div id="kpi-api" class="kpi-val">—</div>
        <div id="kpi-api-sub" class="kpi-sub">今日 — · 累计 —</div>
      </article>
      <article class="card">
        <div class="kpi-label">组件检视 &amp; 复制</div>
        <div id="kpi-actions" class="kpi-val">—</div>
        <div id="kpi-actions-sub" class="kpi-sub">检视 — · 复制 —</div>
      </article>
      <article class="card">
        <div class="kpi-label">平均停留 / 过滤爬虫</div>
        <div id="kpi-health" class="kpi-val">—</div>
        <div id="kpi-health-sub" class="kpi-sub">已拦截 — 次爬虫/探针</div>
      </article>
    </section>

    <section class="card" aria-label="访问趋势">
      <div class="card-head">
        <div>
          <h2 class="card-title">访问与调用趋势</h2>
          <div id="chart-meta" class="card-sub">加载中…</div>
        </div>
        <div class="legend">
          <span class="legend-item"><i class="swatch" style="background:var(--primary)"></i> PV 浏览量</span>
          <span class="legend-item"><i class="swatch" style="background:var(--accent)"></i> UV 独立访客</span>
          <span class="legend-item"><i class="swatch" style="background:var(--accent-2)"></i> API 调用</span>
        </div>
      </div>
      <div class="chart-wrap">
        <svg id="trend-svg" viewBox="0 0 1000 230" preserveAspectRatio="none" aria-label="流量趋势折线图"></svg>
        <div id="chart-tip" class="chart-tip" hidden></div>
      </div>
    </section>

    <section class="two-col">
      <article class="card">
        <div class="card-head">
          <div>
            <h2 class="card-title">热门组件 Top 20</h2>
            <div class="card-sub">按组件编号聚合：网页检视 + 源码复制 + API 取码</div>
          </div>
        </div>
        <div style="overflow-x:auto">
          <table>
            <thead>
              <tr>
                <th>组件编号</th>
                <th class="num">网页检视</th>
                <th class="num">复制源码</th>
                <th class="num">API 取码</th>
                <th class="num">总计</th>
              </tr>
            </thead>
            <tbody id="top-components-body">
              <tr><td colspan="5" class="empty">加载中…</td></tr>
            </tbody>
          </table>
        </div>
      </article>

      <div class="stack">
        <article class="card">
          <div class="card-head">
            <h2 class="card-title">热门页面路径</h2>
            <span class="card-sub">PV / UV</span>
          </div>
          <div id="top-pages-list" class="bar-list"></div>
        </article>

        <article class="card">
          <div class="card-head">
            <h2 class="card-title">流量来源（Referrer）</h2>
            <span class="card-sub">访问次数</span>
          </div>
          <div id="top-referrers-list" class="bar-list"></div>
        </article>

        <article class="card">
          <div class="card-head">
            <h2 class="card-title">终端与浏览器分布</h2>
            <span class="card-sub">过滤爬虫后统计</span>
          </div>
          <div id="devices-list" class="bar-list"></div>
        </article>
      </div>
    </section>

    <section class="card" aria-label="最近实时访问流">
      <div class="card-head">
        <div>
          <h2 class="card-title">最近实时事件流（匿名脱敏）</h2>
          <div class="card-sub">不记录任何明文 IP 与 Cookie，仅保留最近 25 条脱敏事件</div>
        </div>
        <span id="updated-at" class="card-sub"></span>
      </div>
      <div style="overflow-x:auto">
        <table>
          <thead>
            <tr>
              <th>时间</th>
              <th>事件类型</th>
              <th>路径 / 组件编号</th>
              <th>来源</th>
              <th>终端 / 浏览器</th>
              <th class="num">停留</th>
            </tr>
          </thead>
          <tbody id="recent-body">
            <tr><td colspan="6" class="empty">加载中…</td></tr>
          </tbody>
        </table>
      </div>
    </section>
  </main>

  <script>
    let currentRange = "7d";
    let lastSeries = [];

    function esc(v) {
      return String(v ?? "")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#39;");
    }

    function fmtNum(n) {
      return Number(n || 0).toLocaleString("zh-CN");
    }

    function fmtDuration(ms) {
      const sec = Math.round(Number(ms || 0) / 1000);
      if (sec <= 0) return "—";
      if (sec < 60) return sec + "s";
      const m = Math.floor(sec / 60);
      const s = sec % 60;
      return m + "m " + s + "s";
    }

    function syncThemeBtn() {
      const isDark = document.documentElement.dataset.appearance === "dark";
      document.getElementById("btn-theme").textContent = isDark ? "瑞士瓷白" : "深色";
    }
    syncThemeBtn();
    document.getElementById("btn-theme").addEventListener("click", () => {
      const next = document.documentElement.dataset.appearance === "dark" ? "porcelain" : "dark";
      document.documentElement.dataset.appearance = next;
      try { localStorage.setItem("uiux.studio.appearance", next); } catch {}
      syncThemeBtn();
    });

    function renderBars(containerId, items, labelFn, valueFn, barClass = "") {
      const el = document.getElementById(containerId);
      if (!items || !items.length) {
        el.innerHTML = '<div class="empty">暂无数据</div>';
        return;
      }
      const maxVal = Math.max(1, ...items.map((it) => Number(valueFn(it) || 0)));
      el.innerHTML = items.map((it) => {
        const val = Number(valueFn(it) || 0);
        const pct = Math.max(4, Math.round((val / maxVal) * 100));
        return (
          '<div class="bar-row">' +
            '<div class="bar-meta">' +
              '<span class="bar-name" title="' + esc(labelFn(it)) + '">' + esc(labelFn(it)) + '</span>' +
              '<span class="num">' + esc(it._rightLabel || fmtNum(val)) + '</span>' +
            '</div>' +
            '<div class="bar-track"><div class="bar-fill ' + barClass + '" style="width:' + pct + '%"></div></div>' +
          '</div>'
        );
      }).join("");
    }

    function renderTrendChart(series) {
      lastSeries = series || [];
      const svg = document.getElementById("trend-svg");
      const tip = document.getElementById("chart-tip");
      if (!lastSeries.length) {
        svg.innerHTML = '<text x="500" y="115" text-anchor="middle" fill="var(--muted)" font-size="13">暂无趋势数据</text>';
        tip.hidden = true;
        return;
      }

      const W = 1000, H = 230;
      const padL = 42, padR = 16, padT = 18, padB = 28;
      const plotW = W - padL - padR;
      const plotH = H - padT - padB;
      const maxY = Math.max(
        4,
        ...lastSeries.map((d) => Math.max(d.pv || 0, d.uv || 0, d.apiCalls || 0)),
      );
      const stepX = lastSeries.length > 1 ? plotW / (lastSeries.length - 1) : plotW;
      const xOf = (i) => padL + (lastSeries.length > 1 ? i * stepX : plotW / 2);
      const yOf = (v) => padT + plotH - (Math.max(0, v) / maxY) * plotH;

      const buildPath = (key) =>
        lastSeries
          .map((d, i) => (i === 0 ? "M" : "L") + xOf(i).toFixed(1) + "," + yOf(d[key] || 0).toFixed(1))
          .join(" ");

      const pvPath = buildPath("pv");
      const uvPath = buildPath("uv");
      const apiPath = buildPath("apiCalls");
      const areaPath =
        pvPath +
        " L" + xOf(lastSeries.length - 1).toFixed(1) + "," + (padT + plotH).toFixed(1) +
        " L" + xOf(0).toFixed(1) + "," + (padT + plotH).toFixed(1) + " Z";

      const gridLines = [0, 0.25, 0.5, 0.75, 1].map((t) => {
        const y = padT + plotH * (1 - t);
        const val = Math.round(maxY * t);
        return (
          '<line x1="' + padL + '" y1="' + y.toFixed(1) + '" x2="' + (W - padR) + '" y2="' + y.toFixed(1) + '" stroke="var(--border)" stroke-dasharray="3 4" />' +
          '<text x="' + (padL - 8) + '" y="' + (y + 3.5).toFixed(1) + '" text-anchor="end" fill="var(--muted)" font-size="10.5" font-family="var(--mono)">' + val + '</text>'
        );
      }).join("");

      const labelStride = Math.max(1, Math.ceil(lastSeries.length / 8));
      const xLabels = lastSeries.map((d, i) => {
        if (i !== 0 && i !== lastSeries.length - 1 && i % labelStride !== 0) return "";
        return '<text x="' + xOf(i).toFixed(1) + '" y="' + (H - 6) + '" text-anchor="middle" fill="var(--muted)" font-size="10.5" font-family="var(--mono)">' + esc(d.label) + '</text>';
      }).join("");

      const hitCols = lastSeries.map((d, i) => {
        const cx = xOf(i);
        const colW = Math.max(12, stepX);
        return (
          '<g class="pt-group" data-idx="' + i + '">' +
            '<circle cx="' + cx.toFixed(1) + '" cy="' + yOf(d.pv || 0).toFixed(1) + '" r="3.2" fill="var(--primary)" />' +
            '<circle cx="' + cx.toFixed(1) + '" cy="' + yOf(d.uv || 0).toFixed(1) + '" r="2.8" fill="var(--accent)" />' +
            '<rect x="' + (cx - colW / 2).toFixed(1) + '" y="' + padT + '" width="' + colW.toFixed(1) + '" height="' + plotH + '" fill="transparent" style="cursor:crosshair" />' +
          '</g>'
        );
      }).join("");

      svg.innerHTML =
        '<defs><linearGradient id="pvArea" x1="0" y1="0" x2="0" y2="1">' +
          '<stop offset="0%" stop-color="var(--primary)" stop-opacity="0.16" />' +
          '<stop offset="100%" stop-color="var(--primary)" stop-opacity="0.0" />' +
        '</linearGradient></defs>' +
        gridLines +
        xLabels +
        '<path d="' + areaPath + '" fill="url(#pvArea)" />' +
        '<path d="' + apiPath + '" fill="none" stroke="var(--accent-2)" stroke-width="1.6" stroke-dasharray="4 3" />' +
        '<path d="' + uvPath + '" fill="none" stroke="var(--accent)" stroke-width="2" />' +
        '<path d="' + pvPath + '" fill="none" stroke="var(--primary)" stroke-width="2.2" />' +
        hitCols;

      svg.querySelectorAll(".pt-group").forEach((g) => {
        g.addEventListener("pointerenter", () => {
          const d = lastSeries[Number(g.dataset.idx)];
          if (!d) return;
          tip.hidden = false;
          tip.textContent = d.bucket + "  |  PV " + d.pv + "  ·  UV " + d.uv + "  ·  API " + d.apiCalls + "  ·  Bot " + d.botHits;
        });
      });
      svg.onpointerleave = () => { tip.hidden = true; };
    }

    const EVENT_LABELS = {
      pageview: ["浏览页面", "is-pv"],
      engagement: ["停留心跳", ""],
      component_inspect: ["检视组件", ""],
      code_copy: ["复制源码", ""],
      api_catalog: ["API 目录", "is-api"],
      api_code_fetch: ["API 取码", "is-api"],
      preview_view: ["独立预览", ""],
      search: ["搜索组件", ""],
    };

    const DEVICE_LABELS = {
      desktop: "桌面端",
      mobile: "移动端",
      tablet: "平板",
      api: "API / CLI 客户端",
      bot: "爬虫",
    };

    async function loadSummary() {
      try {
        const res = await fetch("/api/admin/analytics/summary?range=" + encodeURIComponent(currentRange));
        if (res.status === 401) {
          window.location.reload();
          return;
        }
        if (!res.ok) throw new Error("HTTP " + res.status);
        const data = await res.json();

        document.getElementById("online-now").textContent = fmtNum(data.onlineNow);
        document.getElementById("kpi-pv").textContent = fmtNum(data.totals.pv);
        document.getElementById("kpi-pv-sub").textContent =
          "今日 " + fmtNum(data.today.pv) + " · 累计 " + fmtNum(data.allTime.pv);

        document.getElementById("kpi-uv").textContent = fmtNum(data.totals.uv);
        document.getElementById("kpi-uv-sub").textContent =
          "今日 " + fmtNum(data.today.uv) + " · 累计 " + fmtNum(data.allTime.uv);

        document.getElementById("kpi-api").textContent = fmtNum(data.totals.apiCalls);
        document.getElementById("kpi-api-sub").textContent =
          "今日 " + fmtNum(data.today.apiCalls) + " · 累计 " + fmtNum(data.allTime.apiCalls);

        document.getElementById("kpi-actions").textContent = fmtNum(
          (data.totals.componentInspects || 0) + (data.totals.codeCopies || 0),
        );
        document.getElementById("kpi-actions-sub").textContent =
          "检视 " + fmtNum(data.totals.componentInspects) + " · 复制 " + fmtNum(data.totals.codeCopies);

        document.getElementById("kpi-health").textContent = fmtDuration(data.totals.avgDurationMs);
        document.getElementById("kpi-health-sub").textContent =
          "已自动剔除 " + fmtNum(data.totals.botHits) + " 次爬虫/探针";

        const rangeNames = { today: "今日 24 小时分时趋势", "7d": "近 7 天每日趋势", "30d": "近 30 天每日趋势", all: "历史全周期趋势" };
        document.getElementById("chart-meta").textContent = rangeNames[data.range] || "";
        document.getElementById("updated-at").textContent =
          "更新于 " + new Date(data.generatedAt).toLocaleTimeString("zh-CN");

        renderTrendChart(data.series);

        const compBody = document.getElementById("top-components-body");
        if (!data.topComponents.length) {
          compBody.innerHTML = '<tr><td colspan="5" class="empty">暂无组件交互或 API 取码记录</td></tr>';
        } else {
          compBody.innerHTML = data.topComponents.map((c) => (
            '<tr>' +
              '<td><a class="code-chip" href="/api/v1/components/' + encodeURIComponent(c.code) + '/code" target="_blank" rel="noopener">' + esc(c.code) + '</a></td>' +
              '<td class="num">' + fmtNum(c.inspects) + '</td>' +
              '<td class="num">' + fmtNum(c.copies) + '</td>' +
              '<td class="num">' + fmtNum(c.apiCalls) + '</td>' +
              '<td class="num"><strong>' + fmtNum(c.total) + '</strong></td>' +
            '</tr>'
          )).join("");
        }

        renderBars(
          "top-pages-list",
          data.topPages.map((p) => ({ ...p, _rightLabel: fmtNum(p.pv) + " PV / " + fmtNum(p.uv) + " UV" })),
          (p) => p.path,
          (p) => p.pv,
        );
        renderBars(
          "top-referrers-list",
          data.topReferrers.map((r) => ({ ...r, _rightLabel: fmtNum(r.visits) + " 次 (" + fmtNum(r.uv) + " UV)" })),
          (r) => r.referrer,
          (r) => r.visits,
          "is-accent",
        );

        const deviceItems = [
          ...data.devices.map((d) => ({ label: DEVICE_LABELS[d.device] || d.device, count: d.count })),
          ...data.browsers.map((b) => ({ label: "浏览器 · " + b.browser, count: b.count })),
        ];
        renderBars("devices-list", deviceItems, (d) => d.label, (d) => d.count, "is-teal");

        const recentBody = document.getElementById("recent-body");
        if (!data.recentActivity.length) {
          recentBody.innerHTML = '<tr><td colspan="6" class="empty">暂无访问记录</td></tr>';
        } else {
          recentBody.innerHTML = data.recentActivity.map((ev) => {
            const [lbl, cls] = EVENT_LABELS[ev.eventType] || [ev.eventType, ""];
            const t = new Date(ev.tsMs).toLocaleTimeString("zh-CN");
            return (
              '<tr>' +
                '<td class="num" style="text-align:left;white-space:nowrap">' + esc(t) + '</td>' +
                '<td><span class="ev-badge ' + (ev.isBot ? "is-bot" : cls) + '">' + esc(ev.isBot ? "爬虫 · " + lbl : lbl) + '</span></td>' +
                '<td>' + (ev.targetCode ? '<span class="code-chip">' + esc(ev.targetCode) + '</span> ' : '') + '<span style="font-family:var(--mono);font-size:11.5px;color:var(--secondary)">' + esc(ev.path) + '</span></td>' +
                '<td style="color:var(--secondary)">' + esc(ev.referrerHost || "直接访问") + '</td>' +
                '<td style="color:var(--secondary)">' + esc((DEVICE_LABELS[ev.deviceType] || ev.deviceType) + " · " + ev.browser) + '</td>' +
                '<td class="num">' + esc(fmtDuration(ev.durationMs)) + '</td>' +
              '</tr>'
            );
          }).join("");
        }
      } catch (err) {
        document.getElementById("chart-meta").textContent = "加载失败：" + err.message;
      }
    }

    document.querySelectorAll("#range-group button").forEach((btn) => {
      btn.addEventListener("click", () => {
        currentRange = btn.dataset.range || "7d";
        document.querySelectorAll("#range-group button").forEach((b) => {
          b.setAttribute("aria-pressed", String(b === btn));
        });
        loadSummary();
      });
    });
    document.getElementById("btn-refresh").addEventListener("click", loadSummary);

    loadSummary();
    setInterval(() => {
      if (!document.hidden) loadSummary();
    }, 15000);
  </script>
</body>
</html>`;
}

export function registerAnalyticsAdminRoutes(
  app: Hono,
  analytics: StudioAnalyticsStore,
  options: { publicMode: boolean; hasAdminKey: boolean },
): void {
  app.get("/admin/analytics", (c) => {
    c.header("Cache-Control", "private, no-store");
    return c.html(renderAnalyticsDashboardHtml(options));
  });

  app.get("/api/admin/analytics/summary", (c) => {
    const range = parseRange(c.req.query("range"));
    c.header("Cache-Control", "private, no-store");
    return c.json(analytics.getSummary(range));
  });
}
