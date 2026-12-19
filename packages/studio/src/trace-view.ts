import type { GenerationTrace, GenerationTraceSummary } from "@uiux-agent/schema";

/**
 * Server-rendered pages for generation decision traces (internal Studio only).
 * Every value is escaped: traces carry prompts and model text, which are data.
 */

export function escapeHtml(value: unknown): string {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

const e = escapeHtml;

const STYLE = `
:root{--bg:#0b0d12;--panel:#141821;--line:#262c38;--text:#e7eaf0;--muted:#97a0b2;--ok:#3fb27f;--warn:#e0a83a;--bad:#e5534b;--accent:#7c9cff}
@media (prefers-color-scheme: light){:root{--bg:#f6f7f9;--panel:#fff;--line:#e2e5ea;--text:#151922;--muted:#5d6676;--accent:#3557d6}}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--text);font:14px/1.55 system-ui,-apple-system,"Segoe UI","PingFang SC","Microsoft YaHei",sans-serif}
main{max-width:1180px;margin:0 auto;padding:24px 16px 64px}
a{color:var(--accent);text-decoration:none}a:hover{text-decoration:underline}
h1{font-size:22px;margin:0 0 4px}h2{font-size:16px;margin:28px 0 10px;padding-bottom:6px;border-bottom:1px solid var(--line)}
.muted{color:var(--muted)}.mono{font-family:ui-monospace,SFMono-Regular,Consolas,monospace;font-size:12.5px}
.panel{background:var(--panel);border:1px solid var(--line);border-radius:10px;padding:14px 16px;margin:10px 0}
.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(180px,1fr));gap:10px}
.kv b{display:block;font-size:12px;color:var(--muted);font-weight:500}
table{width:100%;border-collapse:collapse;font-size:13px}th,td{text-align:left;padding:6px 8px;border-bottom:1px solid var(--line);vertical-align:top}
th{color:var(--muted);font-weight:500}.scroll{overflow-x:auto}
.pill{display:inline-block;padding:1px 8px;border-radius:999px;font-size:12px;border:1px solid var(--line);white-space:nowrap}
.ok{color:var(--ok);border-color:color-mix(in srgb,var(--ok) 40%,transparent)}.warn{color:var(--warn);border-color:color-mix(in srgb,var(--warn) 40%,transparent)}.bad{color:var(--bad);border-color:color-mix(in srgb,var(--bad) 40%,transparent)}
ul{margin:6px 0;padding-left:20px}li{margin:2px 0}
.notes li{color:var(--warn)}
.step{display:grid;grid-template-columns:34px 1fr;gap:8px;padding:8px 0;border-bottom:1px solid var(--line)}
.step:last-child{border-bottom:0}.idx{color:var(--muted);font-variant-numeric:tabular-nums}
`;

function page(title: string, body: string): string {
  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${e(title)} · OCULI</title><link rel="icon" type="image/png" href="/favicon.png"><style>${STYLE}</style></head><body><main>${body}</main></body></html>`;
}

function statusPill(status: string): string {
  const tone = status === "succeeded" || status === "ok" || status === "compiled_ok"
    ? "ok"
    : status === "running" || status === "skipped"
      ? "warn"
      : "bad";
  return `<span class="pill ${tone}">${e(status)}</span>`;
}

export function renderTraceListHtml(traces: GenerationTraceSummary[], traceDir: string): string {
  const rows = traces.map((t) => `<tr>
    <td><a href="/traces/${encodeURIComponent(t.traceId)}">${e(t.title ?? t.promptPreview)}</a><div class="muted mono">${e(t.traceId)}</div></td>
    <td>${statusPill(t.status)}</td>
    <td>${e(t.composerMode)} / ${e(t.kind)}</td>
    <td>${e(t.tenantId)}<div class="muted">${e(t.namespace)}</div></td>
    <td>${t.componentIds.map((id) => `<div class="mono">${e(id)}</div>`).join("")}</td>
    <td>${t.stepCount}${t.selfHealAttempts > 0 ? ` <span class="pill warn">自愈 ${t.selfHealAttempts}</span>` : ""}</td>
    <td>${t.qualityNoteCount > 0 ? `<span class="pill warn">${t.qualityNoteCount}</span>` : "0"}</td>
    <td class="muted">${e(t.startedAt.replace("T", " ").slice(0, 19))}${t.durationMs !== undefined ? `<div>${Math.round(t.durationMs)} ms</div>` : ""}</td>
  </tr>`).join("");
  const body = `<h1>生成决策记录</h1>
  <p class="muted">每次生成为什么选这些组件、组件来自哪个库、每一步怎么走的。只在内部查看，不会出现在给租户的结果里。目录：<span class="mono">${e(traceDir)}</span></p>
  ${traces.length === 0
    ? `<div class="panel muted">还没有记录。启动服务端并生成一次界面后，这里会出现新的记录。</div>`
    : `<div class="panel scroll"><table><thead><tr><th>标题 / 记录</th><th>状态</th><th>模式</th><th>租户</th><th>用到的组件</th><th>步骤</th><th>质量提示</th><th>时间</th></tr></thead><tbody>${rows}</tbody></table></div>`}`;
  return page("生成决策记录", body);
}

function list(items: string[] | undefined, cls = ""): string {
  if (!items || items.length === 0) return `<span class="muted">无</span>`;
  return `<ul class="${cls}">${items.map((item) => `<li>${e(item)}</li>`).join("")}</ul>`;
}

export function renderTraceDetailHtml(trace: GenerationTrace): string {
  const req = trace.request;
  const head = `<p><a href="/traces">← 全部记录</a></p>
  <h1>${e(trace.output?.title ?? trace.plan?.title ?? req.prompt.slice(0, 80))}</h1>
  <p class="muted mono">${e(trace.traceId)}${trace.artifactId ? ` · artifact ${e(trace.artifactId)}` : ""} · <a href="/api/traces/${encodeURIComponent(trace.traceId)}">JSON</a></p>
  <div class="panel grid">
    <div class="kv"><b>状态</b>${statusPill(trace.status)}</div>
    <div class="kv"><b>模式</b>${e(trace.composerMode)} / ${e(trace.kind)}</div>
    <div class="kv"><b>租户 / 命名空间</b>${e(trace.tenantId)} / ${e(trace.namespace)}</div>
    <div class="kv"><b>耗时</b>${trace.durationMs !== undefined ? `${Math.round(trace.durationMs)} ms` : "未结束"}</div>
    <div class="kv"><b>交付方式</b>${e(req.deliveryMode)}</div>
    ${trace.usage ? `<div class="kv"><b>模型用量</b>${e(trace.usage.model)}：输入 ${trace.usage.inputTokens}，输出 ${trace.usage.outputTokens}</div>` : ""}
  </div>
  ${trace.failure ? `<div class="panel"><b class="bad">失败：</b><span class="mono">${e(trace.failure.code)}</span> ${e(trace.failure.message)}</div>` : ""}
  <div class="panel"><b>提示词</b><div>${e(req.prompt)}</div>
    ${req.requestedComponentIds.length ? `<div class="muted">指定组件：<span class="mono">${req.requestedComponentIds.map(e).join(", ")}</span></div>` : ""}
    ${Object.keys(req.customizations).length ? `<div class="muted">定制：<span class="mono">${e(JSON.stringify(req.customizations))}</span></div>` : ""}
  </div>`;

  const notes = `<h2>质量提示（效果可能在哪里打了折扣）</h2><div class="panel">${list(trace.qualityNotes, "notes")}</div>`;

  const plan = trace.plan
    ? `<h2>规划</h2><div class="panel">
      <div class="grid"><div class="kv"><b>规划器</b>${e(trace.plan.planner)}</div><div class="kv"><b>布局</b>${e(trace.plan.layoutArchetype)}</div><div class="kv"><b>目标框架</b>${e(trace.plan.targetFramework)}</div></div>
      <div class="scroll"><table><thead><tr><th>节点</th><th>区域</th><th>策略</th><th>组件</th><th>规划理由</th></tr></thead><tbody>
      ${trace.plan.nodes.map((n) => `<tr><td class="mono">${e(n.nodeId)}</td><td>${e(n.region)}</td><td>${e(n.strategy)}</td><td class="mono">${e(n.componentId)}${n.variant ? ` (${e(n.variant)})` : ""}</td><td>${e(n.rationale)}</td></tr>`).join("")}
      </tbody></table></div></div>`
    : "";

  const components = `<h2>选用的组件与来源</h2>${trace.components.length === 0
    ? `<div class="panel muted">没有用到组件库里的组件。</div>`
    : trace.components.map((c) => `<div class="panel">
      <div><b>${e(c.displayName)}</b> <span class="mono muted">${e(c.componentId)}</span> ${c.fromLibrary ? "" : `<span class="pill warn">新建，非组件库</span>`}</div>
      <div class="grid" style="margin-top:8px">
        <div class="kv"><b>来源库</b>${e(c.source?.library ?? "未知")}</div>
        <div class="kv"><b>许可</b>${e(c.source?.license ?? "未记录")}</div>
        <div class="kv"><b>来源类型</b>${e(c.source?.originType ?? "未记录")}</div>
        <div class="kv"><b>上游</b>${c.source?.upstreamUrl ? `<span class="mono">${e(c.source.upstreamUrl)}</span>` : "无"}</div>
        <div class="kv"><b>区域 / 策略</b>${e(c.region)} / ${e(c.strategy)}${c.variant ? ` / ${e(c.variant)}` : ""}</div>
        <div class="kv"><b>分类 / 框架</b>${e(c.category ?? "-")} / ${e(c.framework ?? "-")} · ${e(c.styleSystem ?? "-")}</div>
        <div class="kv"><b>质量分</b>${c.qualityScore ?? "-"}</div>
        <div class="kv"><b>检索</b>${c.retrieval ? `第 ${c.retrieval.rank} 名，分数 ${c.retrieval.score.toFixed(4)}` : "非检索得到"}</div>
        ${c.source?.sourceFileCount !== undefined ? `<div class="kv"><b>私有源文件</b>${c.source.sourceFileCount} 个（只记数量）</div>` : ""}
      </div>
      <div style="margin-top:8px"><b>为什么选它</b>${list(c.why)}</div>
    </div>`).join("")}`;

  const rejected = `<h2>没选的候选</h2>${trace.rejected.length === 0
    ? `<div class="panel muted">无</div>`
    : `<div class="panel scroll"><table><thead><tr><th>组件</th><th>环节</th><th>名次 / 分数</th><th>原因</th></tr></thead><tbody>
      ${trace.rejected.map((r) => `<tr><td>${e(r.displayName ?? "")}<div class="mono muted">${e(r.componentId)}</div></td><td>${e(r.stage)}</td><td>${r.rank ?? "-"} / ${r.score !== undefined ? r.score.toFixed(4) : "-"}</td><td>${e(r.reason)}</td></tr>`).join("")}
      </tbody></table></div>`}`;

  const retrieval = `<h2>检索</h2>${trace.retrieval.length === 0
    ? `<div class="panel muted">没有检索。</div>`
    : trace.retrieval.map((r) => `<div class="panel">
      <div><b>查询</b> <span class="mono">${e(r.query)}</span> <span class="muted">（${e(r.requestedBy)}，取前 ${r.limit}，${Math.round(r.latencyMs)} ms${r.truncatedByTokenBudget ? "，因篇幅截断" : ""}）</span></div>
      <div class="scroll"><table><thead><tr><th>#</th><th>组件</th><th>分类 / 框架</th><th>质量</th><th>分数</th><th>命中原因</th><th>结果</th></tr></thead><tbody>
      ${r.candidates.map((c) => `<tr><td>${c.rank}</td><td>${e(c.displayName)}<div class="mono muted">${e(c.componentId)}</div></td><td>${e(c.category)} / ${e(c.framework)} · ${e(c.styleSystem)}</td><td>${c.qualityScore}</td><td>${c.score.toFixed(4)}</td><td>${e(c.matchReasons.join("; "))}</td><td>${c.outcome === "returned" ? `<span class="pill ok">给了规划器</span>` : `<span class="pill">排名靠后</span>`}</td></tr>`).join("")}
      </tbody></table></div></div>`).join("")}`;

  const compat = trace.compatibility && (trace.compatibility.replacedNodes.length || trace.compatibility.issues.length)
    ? `<h2>兼容性调整</h2><div class="panel">
      ${trace.compatibility.replacedNodes.map((n) => `<div>节点 <span class="mono">${e(n.nodeId)}</span>：<span class="mono">${e(n.fromComponentId)}</span> → <span class="mono">${e(n.toComponentId)}</span>，${e(n.reason)}</div>`).join("")}
      ${list(trace.compatibility.issues.map((i) => `[${i.severity}] ${i.code}: ${i.message}`))}
    </div>`
    : "";

  const design = `<h2>设计取值</h2>${trace.design.length === 0
    ? `<div class="panel muted">无</div>`
    : `<div class="panel scroll"><table><thead><tr><th>方面</th><th>取值</th><th>来自</th><th>理由</th></tr></thead><tbody>
      ${trace.design.map((d) => `<tr><td>${e(d.aspect)}</td><td class="mono">${e(d.value)}</td><td>${e(d.source)}</td><td>${e(d.reason)}</td></tr>`).join("")}
      </tbody></table></div>`}`;

  const log = trace.modelRationale?.decisionLog;
  const model = trace.modelRationale
    ? `<h2>模型自述的设计思路</h2><div class="panel">
      ${trace.modelRationale.decisionLogWithheld ? `<div class="bad">模型的决策记录没通过防泄漏检查，已丢弃。</div>` : ""}
      ${trace.modelRationale.designRationale ? `<div><b>设计说明</b><div>${e(trace.modelRationale.designRationale)}</div></div>` : ""}
      ${log ? `
        ${log.layoutReasoning ? `<div style="margin-top:8px"><b>布局</b><div>${e(log.layoutReasoning)}</div></div>` : ""}
        ${log.componentChoices?.length ? `<div style="margin-top:8px"><b>组件</b><ul>${log.componentChoices.map((c) => `<li><span class="mono">${e(c.nodeId)}${c.componentId ? ` · ${e(c.componentId)}` : ""}</span>：${e(c.why)}${c.adaptations?.length ? `<div class="muted">改动：${e(c.adaptations.join("; "))}</div>` : ""}</li>`).join("")}</ul></div>` : ""}
        ${log.tokenChoices ? `<div style="margin-top:8px"><b>颜色与字号</b><div>${e(log.tokenChoices)}</div></div>` : ""}
        ${log.motionChoices ? `<div style="margin-top:8px"><b>动效</b><div>${e(log.motionChoices)}</div></div>` : ""}
        ${log.tradeoffs?.length ? `<div style="margin-top:8px"><b>取舍</b>${list(log.tradeoffs)}</div>` : ""}
        ${log.knownWeaknesses?.length ? `<div style="margin-top:8px"><b>模型自认的不足</b>${list(log.knownWeaknesses, "notes")}</div>` : ""}
      ` : ""}
    </div>`
    : "";

  const steps = `<h2>运行过程</h2><div class="panel">${trace.steps.map((s) => `<div class="step"><div class="idx">${s.index + 1}</div><div>
      <div><span class="pill">${e(s.stage)}</span> <b class="mono">${e(s.name)}</b> ${statusPill(s.status)}${s.attempt ? ` <span class="pill ${s.attempt > 1 ? "warn" : ""}">第 ${s.attempt} 次提交</span>` : ""}</div>
      <div>${e(s.detail)}</div>
      ${s.violations?.length ? `<div class="bad">${list(s.violations)}</div>` : ""}
      ${s.leakGate ? `<div class="muted">防泄漏：${s.leakGate.passed ? "通过" : "未通过"}，相似字符 ${s.leakGate.totalCopiedChars}${s.leakGate.findings.length ? `；${e(s.leakGate.findings.join("; "))}` : ""}</div>` : ""}
    </div></div>`).join("")}</div>`;

  const output = trace.output
    ? `<h2>产出</h2><div class="panel grid">
      <div class="kv"><b>HTML</b>${trace.output.htmlBytes} 字节</div><div class="kv"><b>JS</b>${trace.output.jsBytes} 字节</div><div class="kv"><b>CSS</b>${trace.output.cssBytes} 字节</div>
      <div class="kv"><b>声明用到的能力</b>${trace.output.usedCapabilities.map((u) => `<div class="mono">${e(u.id)}</div>`).join("") || "无"}</div>
    </div>`
    : "";

  return page(`决策记录 ${trace.traceId}`, head + notes + plan + components + rejected + retrieval + compat + design + model + steps + output);
}
