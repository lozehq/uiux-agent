# Step 3 执行单：隔离打包与真实 AST 脱敏导出（GATE / EXP）

- **对应架构**：`docs/final-product-architecture-v4.md` 的 `GATE`（隔离编译）与 `EXP`（Level-2 受控导出）。
- **前置依赖**：Step 1 诊断信封与 Step 2 生成路径安全守卫已完成。
- **开发方式**：Test-First（先写失败测试 → 最小实现 → 全量验证 → 独立安全复核 → 单步提交）。

---

## 1. 目标与非目标

### 本步必做（Scope）

1. **虚拟文件系统打包**：
   - 移除 `compileHostedPreviewBundle()` 中的 `resolveDir: process.cwd()`。
   - 使用单一虚拟入口 `virtual:/entry.ts` 和显式 esbuild `onResolve` / `onLoad` 插件；入口内容由当前请求的 `output.appModuleTs` 与挂载代码组成。
   - MVP 只把该虚拟入口放入允许集合。任何 `node:fs`、相对/绝对宿主路径或未显式登记的 package import 都拒绝，不得读取宿主磁盘后再决定失败。
   - 保留现有自包含 HTML、CSS 压缩、IIFE、`mountApp` 和 `</script` / `</style` 防逃逸行为。

2. **真实 AST 级 Level-2 脱敏**：
   - 新增专职 `export-sanitizer.ts`，使用 TypeScript Compiler API 解析 TS/TSX，按 AST 节点关联的注释范围移除带 `@vault`、`@internal`、`@provenance`、`@sourceRepo`、`@extensionGuide` 或 `VAULT_PROPRIETARY_*` 标记的注释；普通注释与可执行代码保留。
   - 对 `specializedPageTsx`（优先）或 `appModuleTs`（回退）执行解析、清洗和残留校验；CSS 注释也清理并校验。
   - 清洗后若仍有上述标记、金库 sentinel 或未处理的私有元信息，必须 fail closed，抛出 `SpecializedExportSanitizationError`，不得返回 `strippedVaultMetadata: true`。字符串字面量中的残留也不得靠改写运行时代码来“通过”。
   - 只有通过全部校验后，才附加 `UIUX Cloud Specialized Export` 水印并返回 `strippedVaultMetadata: true`。

3. **导出交付顺序与故障指路**：
   - 在 `packages/server/src/app.ts` 中先计算 Level-2 清洗结果，再保存 Artifact、签发预览票据和构造成功响应，避免清洗失败留下可交付的部分产物。
   - 新增 `ERR_EXP_SANITIZE_FAILED` 到 Step 1 的错误码枚举；清洗异常返回 `ownerModule: "EXP"`、`faultDomain: "delivery_policy"`、`retryable: false` 的脱敏诊断信封，不误报为 `ERR_SYNTH_FAILED`。
   - 打包沙箱异常仍归 `SYNTH` / 后续 `GATE`，不改变正常成功响应结构。

### 本步明确不做（YAGNI 非目标）

- 不处理预览 HTTP CSP、iframe `sandbox` 或 404 HTML 转义（归 Step 4）。
- 不新增 `/v1/sessions`、`/patch`、SSE、G3~G5 浏览器门禁或多模型路由。
- 不开放任意 npm 依赖、宿主文件系统路径或外部网络；依赖白名单扩展另行设计。
- 不重写 Composer 的规划/合成算法，不改动 Studio 和样式库同步脚本。

---

## 2. 契约与实现边界

### 2.1 虚拟入口与拒绝规则

```text
output.appModuleTs + mountApp bootstrap
        │
        ▼
virtual:/entry.ts  (namespace: uiux-virtual)
        │
        ├─ onResolve: entry 或显式虚拟文件才允许
        ├─ onLoad: 仅从内存 Map 读取内容
        └─ 其他 import → 明确拒绝，禁止宿主路径解析
        │
        ▼
esbuild bundle / minify / self-contained HTML
```

`packages/composer/package.json` 增加与仓库版本一致的 `typescript` 运行时依赖，并更新 `pnpm-lock.yaml`；不通过 `packages/ingest` 间接借用 AST 依赖，保持包边界。

### 2.2 导出清洗异常

```json
{
  "code": "ERR_EXP_SANITIZE_FAILED",
  "error": "export_sanitization_failed",
  "message": "Specialized export was blocked because sanitization could not verify a clean result.",
  "traceId": "trc_<16hex>",
  "ownerModule": "EXP",
  "faultDomain": "delivery_policy",
  "retryable": false,
  "targetRef": { "namespace": "default" },
  "suggestedAction": "Inspect the EXP sanitizer and regenerate without vault metadata."
}
```

`SpecializedExportSanitizationError` 只用于服务端内部识别，不把原始代码、堆栈或私有路径返回给调用方。

---

## 3. 改动文件边界

| 文件 | 变更类型 | 单一职责 |
| :--- | :---: | :--- |
| `packages/composer/src/bundler.ts` | 修改 | 仅用虚拟 FS + onResolve/onLoad 编译托管预览 |
| `packages/composer/src/export-sanitizer.ts` | 新增 | TS/TSX AST 清洗、CSS 清理、残留验证、导出水印与专用异常 |
| `packages/composer/src/index.ts` | 修改 | 导出脱敏器公共内部契约 |
| `packages/composer/package.json` / `pnpm-lock.yaml` | 修改 | 声明直接使用 TypeScript Compiler API |
| `packages/schema/src/diagnostics.ts` | 修改 | 增量加入 `ERR_EXP_SANITIZE_FAILED` |
| `packages/server/src/app.ts` | 修改 | 导出先清洗后交付，按 EXP/SYNTH 分类异常 |
| `tests/sandbox-export.test.ts` | 新增 | 沙箱逃逸、AST 清洗、残留 fail-closed、导出顺序测试 |
| `docs/specs/03-sandbox-export.md` | 本文件 | 本步执行与验收边界 |

不纳入当前工作区其他 Studio、样式库、脚本或外部测试改动。

---

## 4. 安全与异常边界

1. **先解析后编译**：所有模块解析必须发生在虚拟命名空间；不允许以宿主 `resolveDir` 作为兜底。
2. **默认拒绝**：未显式登记的 import 一律拒绝，不能因文件存在就允许读取。
3. **清洗后必须复扫**：任何残留、解析失败或 CSS 未通过校验都视为导出失败；不得只改布尔标记。
4. **先清洗后落盘**：Level-2 清洗在 Artifact 保存、票据生成和成功响应之前完成。
5. **公开响应脱敏**：内部日志可记录带 `traceId` 的安全原因，外部只返回固定错误说明，不返回原始导出代码或异常堆栈。

---

## 5. 验收测试清单（Test-First）

先在 `tests/sandbox-export.test.ts` 编写并确认旧实现失败，再实现：

### A. 虚拟 FS / onResolve

1. 自包含 `appModuleTs` 仍可编译为带 `mountApp` 的 HTML，现有 CSS、压缩和标签逃逸行为不回归。
2. `import "node:fs/promises"`、导入仓库现有相对 TS 文件、导入临时宿主绝对路径均被拒绝；错误含模块拒绝信息，不包含宿主文件内容。
3. 打包源码中不再使用 `resolveDir: process.cwd()`；未被白名单登记的 import 不得通过“文件存在”而成功打包。

### B. AST 脱敏与残留阻断

4. 带 `@vault` 行注释、带 `@internal` / `@sourceRepo` 块注释的 TSX 能被清除；普通注释、组件代码和水印保留，覆盖 `specializedPageTsx` 与 `appModuleTs` 回退。
5. 字符串字面量、普通代码或 CSS 中残留 `VAULT_PROPRIETARY_*` / 私有标记时抛出 `SpecializedExportSanitizationError`； malformed TS/TSX 同样失败，不得返回清洗成功标记。
6. CSS 中带金库标记的注释被清理；CSS 残留无法确认时同样 fail closed。

### C. 服务端交付顺序

7. 允许 Level-2 的租户遇到无法清洗的合成输出时，返回 `ERR_EXP_SANITIZE_FAILED`、`ownerModule: "EXP"`，Artifact Store 为空，响应不含 `previewUrl` / `specializedExport`，且不泄露原始代码。
8. 现有合法 Level-2 导出仍返回 `uiux-wm-*` 水印、无 `@vault`，正常 Level-1 预览和 Step 2 曝光守卫不回归。

### D. 回归门槛

9. `pnpm typecheck`、`pnpm test`（当前外部样式库失败单独记录）、`pnpm build` 全部执行；本步范围内测试通过并完成独立安全复核后单独提交。
