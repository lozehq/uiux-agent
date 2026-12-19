import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { StyleCatalogStore } from "../packages/studio/src/catalog.js";
import { LivePreviewCompiler } from "../packages/studio/src/preview-compiler.js";

const { values } = parseArgs({ options: { source: { type: "string" }, json: { type: "string" } } });
const catalog = new StyleCatalogStore(process.env.UIUX_STYLE_LIBRARY_DIR || fileURLToPath(new URL("../style-library/", import.meta.url)));
if (!catalog.isReady()) throw new Error("未找到 Studio 组件目录。请先同步样式库。");
const compiler = new LivePreviewCompiler(catalog);
const items = [];
for (let offset = 0; ; offset += 120) {
  const page = catalog.searchComponents({ source: values.source, webOnly: true, limit: 120, offset });
  items.push(...page.items);
  if (items.length >= page.total || page.items.length === 0) break;
}

interface Diagnostic {
  id: string;
  mode: "raw";
  compileError: string | null;
  warnings: string[];
}
const diagnostics: Diagnostic[] = [];
let next = 0;
let previews = 0;
const workers = Array.from({ length: 4 }, async () => {
  while (next < items.length) {
    const record = items[next++]!;
    const detail = catalog.getComponentDetail(record.id, false);
    if (!detail) {
      diagnostics.push({ id: record.id, mode: "raw", compileError: "组件详情不存在", warnings: [] });
      continue;
    }
    previews++;
    try {
      const { compileError, warnings } = await compiler.compileComponentPreview(detail, { mode: "raw", embed: true });
      if (compileError || warnings.length) diagnostics.push({ id: detail.id, mode: "raw", compileError, warnings });
    } catch (error) {
      diagnostics.push({ id: detail.id, mode: "raw", compileError: String(error), warnings: [] });
    }
  }
});
await Promise.all(workers);

diagnostics.sort((a, b) => a.id.localeCompare(b.id) || a.mode.localeCompare(b.mode));
const failed = diagnostics.filter(({ compileError }) => compileError !== null);
console.log(`Studio 预览编译：${items.length} 个画廊组件，${previews} 次预览；${failed.length} 次失败，${diagnostics.filter((d) => d.warnings.length).length} 次有警告。`);
for (const d of failed) {
  const lines = d.compileError!.split("\n");
  console.log(`  ${d.id} [${d.mode}] ${lines.find((line) => line.includes("ERROR:")) ?? lines[0]}`);
}
console.log("此审计只运行本地编译，不验证浏览器中的依赖加载、WebGL 或组件交互。");
if (values.json) writeFileSync(values.json, JSON.stringify({ entries: items.length, previews, diagnostics }, null, 2), { flag: "wx" });
if (failed.length || !items.length) process.exitCode = 1;
