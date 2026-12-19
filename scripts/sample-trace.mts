/**
 * Runs one deterministic generation over the demo fixtures (no model calls),
 * writes its decision trace to data/generation-traces and prints a summary.
 *
 *   pnpm trace:sample "AI 产品落地页，带极光首屏和聚光灯便当网格"
 *   UIUX_SAMPLE_HOST=react pnpm trace:sample   # mount on a React + Tailwind host
 *   UIUX_SAMPLE_HOST=vue pnpm trace:sample     # mount on a Vue host
 */
import path from "node:path";
import { fileURLToPath } from "node:url";
import { DeterministicTemplateComposer, GenerationTraceStore } from "../packages/composer/src/index.js";
import { HybridRetriever, SqliteRegistryStore } from "../packages/core/src/index.js";
import { HeuristicComponentEnricher, ingestComponentDirectory } from "../packages/ingest/src/index.js";
import { createUiuxApp } from "../packages/server/src/app.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const traceDir = path.resolve(process.env.UIUX_TRACE_DIR ?? path.join(root, "data", "generation-traces"));
const prompt = process.argv[2] ?? "AI 产品落地页，带极光首屏、聚光灯便当网格和快捷键命令面板";
const HOST_STACKS: Record<string, { dependencies: Record<string, string> }> = {
  react: { dependencies: { react: "^19.0.0", "react-dom": "^19.0.0", tailwindcss: "^4.0.0", typescript: "^5.0.0" } },
  vue: { dependencies: { vue: "^3.5.0", tailwindcss: "^4.0.0" } },
};
const hostStack = process.env.UIUX_SAMPLE_HOST ? HOST_STACKS[process.env.UIUX_SAMPLE_HOST] : undefined;
if (process.env.UIUX_SAMPLE_HOST && !hostStack) throw new Error(`UIUX_SAMPLE_HOST must be one of: ${Object.keys(HOST_STACKS).join(", ")}`);

const store = new SqliteRegistryStore(":memory:");
await ingestComponentDirectory({
  sourceDir: path.join(root, "fixtures", "components"),
  tokensFile: path.join(root, "fixtures", "tokens", "design-tokens.json"),
  namespace: "default",
  store,
  enricher: new HeuristicComponentEnricher(),
});

const traces = new GenerationTraceStore({ directory: traceDir });
const apiKey = "sk_sample_trace_local";
const adminKey = "sk_sample_trace_admin";
const app = createUiuxApp({
  store,
  retriever: new HybridRetriever(store),
  composer: new DeterministicTemplateComposer(),
  tenants: [{ tenantId: "sample", apiKey, namespaces: ["default"], allowSpecializedExport: false, maxRequestsPerMinute: 60, maxUniqueComponentsPerHour: 50 }],
  adminKey,
  signingSecret: "sample-trace-signing-secret-0123456789",
  traceStore: traces,
});

const res = await app.request("/v1/generate", {
  method: "POST",
  headers: { authorization: `Bearer ${apiKey}`, "content-type": "application/json" },
  body: JSON.stringify({ prompt, customizations: { brandColors: { primary: "#7c3aed" } }, deliveryMode: "hosted-bundle", ...(hostStack ? { hostStack } : {}) }),
});
const body = (await res.json()) as { artifactId?: string; code?: string; message?: string };
if (!body.artifactId) throw new Error(`Generation failed: ${body.code ?? res.status} ${body.message ?? ""}`);
const trace = traces.getByArtifact(body.artifactId);
if (!trace) throw new Error("No trace was recorded.");
store.close();

const line = (s = "") => console.log(s);
line(`决策记录 ${trace.traceId}（${trace.composerMode}，${trace.status}，${Math.round(trace.durationMs ?? 0)} ms）`);
line(`文件：${path.join(traceDir, `${trace.traceId}.json`)}`);
line(`提示词：${trace.request.prompt}`);
line(`布局：${trace.plan?.layoutArchetype}，框架：${trace.plan?.targetFramework}`);
line();
for (const r of trace.retrieval) {
  line(`检索 "${r.query}"（取前 ${r.limit}）`);
  for (const c of r.candidates) line(`  #${c.rank} ${c.componentId}  分数 ${c.score.toFixed(4)}  质量 ${c.qualityScore}  ${c.outcome === "returned" ? "给了规划器" : "排名靠后"}`);
}
line();
line("选用：");
for (const c of trace.components) {
  line(`  ${c.componentId}（${c.region}）来源库 ${c.source?.library ?? "未知"}，许可 ${c.source?.license ?? "未记录"}，类型 ${c.source?.originType ?? "未记录"}`);
  for (const why of c.why) line(`    - ${why}`);
}
line();
line("没选：");
for (const r of trace.rejected) line(`  ${r.componentId}（${r.stage}）${r.reason}`);
line();
line("设计取值：");
for (const d of trace.design) line(`  ${d.aspect} = ${d.value}（${d.source}）${d.reason}`);
line();
line("过程：");
for (const s of trace.steps) line(`  ${s.index + 1}. [${s.stage}] ${s.name} ${s.status}：${s.detail}`);
line();
line("质量提示：");
for (const n of trace.qualityNotes) line(`  ! ${n}`);
