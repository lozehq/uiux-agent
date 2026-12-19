/** Trusted browser chrome for self-contained hosted previews, never part of a source export. */
export const PREVIEW_PROVENANCE_ID = "uiux-preview-provenance";

// Like the host mount runtime, this is browser code compiled by the existing virtual esbuild entry.
export const PREVIEW_PROVENANCE_RUNTIME = String.raw`function(host, root, readMount, lang) {
  if (!host || typeof host.attachShadow !== "function") return;
  const labels = /^zh(?:-|$)/i.test(lang) ? {
    inspector: "组件来源", native: "原生", none: "未使用原生组件", generated: "生成区 · 非原生",
    pending: "等待挂载", failed: "挂载失败 · 非原生", empty: "未显示 · 非原生",
    show: "显示标注", hide: "隐藏标注",
  } : {
    inspector: "Component sources", native: "Native", none: "No native components", generated: "Generated · not native",
    pending: "Waiting to mount", failed: "Mount failed · not native", empty: "Not rendered · not native",
    show: "Show labels", hide: "Hide labels",
  };
  const shadow = host.attachShadow({ mode: "open" });
  function element(tag, className, text) {
    const el = document.createElement(tag);
    el.className = className;
    if (text !== undefined) el.textContent = text;
    return el;
  }
  const style = element("style", "",
    ":host {all:initial!important;position:fixed!important;inset:0!important;z-index:2147483647!important;pointer-events:none!important}" +
    "*{box-sizing:border-box}" +
    ".toolbar,.badge{font:12px/1.45 system-ui,sans-serif}" +
    ".toolbar{position:absolute;right:8px;bottom:8px;z-index:1;max-width:calc(100% - 16px);padding:5px 6px 5px 9px;display:flex;align-items:center;gap:6px 10px;flex-wrap:wrap;background:#fff;color:#23334e;border:1px solid #c2cce0;border-radius:8px;box-shadow:0 2px 10px #263b6020}" +
    ".toolbar button{pointer-events:auto;font:inherit;cursor:pointer;white-space:nowrap;padding:4px 7px;background:#edf2ff;border:1px solid #adc0eb;border-radius:5px;color:#243d78}" +
    ".toolbar button:focus-visible{outline:2px solid #2a56be;outline-offset:2px}" +
    ".layer{position:absolute;inset:0;overflow:hidden;pointer-events:none}" +
    ".layer[hidden]{display:none}" +
    ".outline,.badge{position:absolute}" +
    ".outline{border:1px dashed #827a6d;border-radius:5px}" +
    ".outline[data-native]{border-color:#587cc7}" +
    ".badge{padding:2px 6px;display:flex;gap:2px 6px;flex-wrap:wrap;overflow-wrap:anywhere;background:#f4f1e9;color:#4c4537;border:1px solid #b6ac98;border-radius:5px}" +
    ".badge[data-native]{background:#eaf1ff;color:#1c3976;border-color:#8da7e1}" +
    ".badge code{font:11px/1.45 ui-monospace,monospace;overflow-wrap:anywhere}");
  const layer = element("div", "layer");
  const toolbar = element("aside", "toolbar");
  toolbar.setAttribute("aria-label", labels.inspector);
  const status = element("span", "status", "");
  status.setAttribute("role", "status");
  const toggle = element("button", "toggle", labels.hide);
  toggle.type = "button";
  toggle.setAttribute("aria-pressed", "true");
  toolbar.append(element("strong", "heading", labels.inspector), status, toggle);
  shadow.append(style, layer, toolbar);

  function hasComponentContent(target) {
    // Ignore the runtime's own opener and closed/hidden roots. A box for the opener alone is not proof.
    return Array.from(target.childNodes).some(child => {
      if (child.nodeType === 3) {
        if (!child.textContent.trim()) return false;
        const range = document.createRange();
        range.selectNode(child);
        return Array.from(range.getClientRects()).some(rect => rect.width > 0 && rect.height > 0);
      }
      if (child.nodeType !== 1 || child.classList.contains("uiux-host-trigger")) return false;
      const css = window.getComputedStyle(child);
      if (css.visibility === "hidden" || css.visibility === "collapse") return false;
      return Array.from(child.getClientRects()).some(rect => rect.width > 0 && rect.height > 0);
    });
  }

  let queued = false;
  function update() {
    queued = false;
    const width = document.documentElement.clientWidth;
    const height = document.documentElement.clientHeight;
    const badges = document.createDocumentFragment();
    let nativeCount = 0;
    for (const node of root.querySelectorAll("[data-uiux-node]")) {
      // Native components may themselves contain node markers. Report only page-level sections.
      if (node.parentElement?.closest("[data-uiux-node]")) continue;
      const report = typeof readMount === "function" ? readMount(node) : undefined;
      const mounted = report?.state === "ready" && node.contains(report.target) && hasComponentContent(report.target);
      const area = (mounted ? report.target : node).getBoundingClientRect();
      if (!area.width || !area.height) continue;
      if (mounted) nativeCount++;
      if (layer.hidden || area.bottom <= 0 || area.right <= 0 || area.top >= height || area.left >= width) continue;

      const outline = element("div", "outline");
      outline.setAttribute("aria-hidden", "true");
      Object.assign(outline.style, { left: area.left + "px", top: area.top + "px", width: area.width + "px", height: area.height + "px" });
      const label = mounted ? labels.native + " · " + report.displayName
        : report?.state === "failed" ? labels.failed
        : report?.state === "pending" ? labels.pending
        : report ? labels.empty : labels.generated;
      const badge = element("div", "badge");
      badge.append(element("strong", "label", label));
      if (mounted) {
        outline.setAttribute("data-native", "");
        badge.setAttribute("data-native", "");
        badge.append(element("code", "id", report.componentId));
      }
      const left = Math.max(4, Math.min(area.left, width - 48));
      Object.assign(badge.style, {
        top: Math.max(4, area.top - 24) + "px",
        left: left + "px", maxWidth: Math.max(0, width - left - 4) + "px",
      });
      badges.append(outline, badge);
    }
    layer.replaceChildren(badges);
    const summary = nativeCount ? labels.native + " · " + nativeCount : labels.none;
    if (status.textContent !== summary) status.textContent = summary;
  }
  function schedule() {
    if (queued) return;
    queued = true;
    window.requestAnimationFrame(update);
  }
  toggle.addEventListener("click", () => {
    layer.hidden = !layer.hidden;
    toggle.textContent = layer.hidden ? labels.show : labels.hide;
    toggle.setAttribute("aria-pressed", String(!layer.hidden));
    schedule();
  });
  new MutationObserver(schedule).observe(root, {
    childList: true, subtree: true, attributes: true, attributeFilter: ["class", "hidden", "open"],
  });
  if (typeof ResizeObserver === "function") new ResizeObserver(schedule).observe(root);
  window.addEventListener("scroll", schedule, { capture: true, passive: true });
  window.addEventListener("resize", schedule);
  update();
}`;
