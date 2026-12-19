# Step 6 执行单：style-library 离线准入、双平面统一目录与 SDK Session 工具（INGEST + DATA + SDK）

- **对应架构**：`docs/final-product-architecture-v4.md` 的离线 `INGEST`（`packages/ingest`）、Layer 4 `DATA` / Layer 3 `DISC`（`packages/core`）与 Layer 1 接入层（`packages/sdk`）。
- **前置依赖**：Step 1~5 已完成并合入主分支；工作区 Studio 与样式库同步改动已归类提交（`d463d32`、`56fab10`）。
- **开发方式**：先确认执行单 → Test-First（先写失败测试 → 最小实现 → 全量验证 → 独立复核 → 单步提交）。

---

## 1. 现状与核心缺口

1. **双库割裂**：
   - `style-library/catalog.sqlite` + `style-library/sources/<sourceId>/<slug>/` 已同步 **85 个来源、20,749 条记录**（涵盖 React / HTML-CSS / Vue / React Native / Go 与 14 种许可文本），但仅服务于内网 `packages/studio`。
   - 云端在线服务（`packages/server` + `packages/core`）使用的双平面存储 `data/registry.sqlite`（Plane A `public_contracts` + `contracts_fts`；Plane B `private_vault` + `private_shared_modules`）目前仅支持扫描 `fixtures/components` 目录，尚未打通 `style-library`。
2. **准入与许可风险**：
   - 实测 `style-library/catalog.sqlite` 包含 `MIT + Commons Clause`（2,067 条）、`Open Registry`（582 条）、`MIT / Free Tier`（120 条）、`Transitions Snippet License`（34 条）以及非 Web 框架（`react-native` 186 条、`go` 16 条）和 `source_only = 1` 记录（924 条）。
   - 不能把未做许可核查、未做类型过滤的记录直接灌入云端可商用金库。
3. **大规模检索性能瓶颈**：
   - `HybridRetriever.search()` 当前先调用 `listPublicContractsByFilter(namespace, filters)` 全量反序列化并 Zod 校验该 namespace 下的全部合约，再执行 FTS5。组件数在 5 个时无感知；当统一目录扩展至数千条资产时，每次检索全表 `JSON.parse + Zod.parse` 会造成明显延迟抖动。
4. **SDK Agent Tool Adapter 缺口**：
   - `packages/sdk/src/claude-tools.ts` 的 `createUiuxAgentTools(client)` 仅暴露 4 个无状态工具，尚未封装 Step 5 已落地的有状态 `client.sessions`（create / get / generate / patch），且 `uiux_generate_custom_ui` 未复用 `UniqueComponentIdsSchema`。

---

## 2. 目标与非目标

### 本步必做（Scope）

1. **离线 `style-library` 准入管道（`packages/ingest`）**：
   - 新增独立模块 `packages/ingest/src/style-library-ingest.ts` 并从 `@uiux-agent/ingest` 导出 `ingestStyleLibrary(options)` 与许可判定函数 `isLicenseAllowed(...)`。
   - **严格离线隔离**：只读取 `style-library/catalog.sqlite`（只读 + `timeout: 5000`）与 `style-library/sources/<sourceId>/<slug>/`；**严禁**依赖 `packages/studio`，**严禁**在线租户路径 `/v1/*` 触发。
   - **四道离线准入门禁**：
     1. **许可核查（License Gate，Fail-Closed 白名单）**：默认仅放行显式审计过的商业友好白名单：`Internal`、`MIT`、`Apache-2.0`、`BSD-2-Clause`、`BSD-3-Clause`、`ISC`、`Unlicense`、`CC0-1.0` 以及实测仓库内已审计的 7 种 `MIT (...)` 范围标注（`MIT (core source)`、`MIT (free component source)`、`MIT (React package)`、`MIT (public source)`、`MIT (public React source)`、`MIT (component source)`、`MIT (Community code)`），同时对 `Commons Clause` / `Free Tier` / `GPL/AGPL/LGPL` 等做纵深黑名单拦截；未审计的括号附加条款一律默认拒绝；关联 `demo_id` 同样强制经过许可与 `source_only` 校验。拒绝项记入 `skippedByLicense` 并按许可归类计数。支持调用方通过 `allowedLicenses` 显式覆盖（仅供内网实验 namespace）。
     2. **框架映射与过滤**：`react → react-tsx`、`vue → vue-sfc`、`html-css → html-css-js`；其余框架（如 `react-native`、`go`）记入 `skippedUnsupportedFramework`。
     3. **可渲染资产与类型过滤**：跳过 `source_only = 1`（记入 `skippedSourceOnly`）；默认仅入库 `kind` 为 `component`、`block` 的可视化资产（支持参数 `kinds` 覆盖），`kind === "lib"` 默认不进 Plane A，避免把辅助脚本暴露给 Agent 选型。
     4. **路径安全与入口校验**：`packages/ingest/src/style-library-guard.ts` 对主组件与关联 `demo_id` 统一实施词法边界、Windows 盘符（`:` / `D:foo`）、`realpathSync` 符号链接/junction 逃逸与 `statSync().isFile()` 普通文件校验；任一文件试图路径穿越的污点组件整条拒绝；无有效入口文件（`.tsx`/`.jsx`/`.vue`/`.html`）时安全跳过并记录 `warnings`，不中断整批任务。
   - **AST 提取、官方 Demo 绑定与双平面分流**：
     - 保留统一资产 ID `<sourceId>/<slug>`（与 Studio 及审计报告 1:1 对齐，零二次映射）。
     - 复用 `parseComponentSource(...)` 提取主入口的 props/events/slots/CSS vars/externalDeps/internalDeps，合并同目录伴随 CSS 与 helper 文件。
     - 将 `style-library` 的 `title`、`description`、`category`、`tags_json`、`dependencies_json`、`license`、`homepage`、`source_url` 构造为结构化 `SidecarMetadata` 交给 `ComponentEnricher`（默认 `HeuristicComponentEnricher`，零 LLM 成本）。
     - 若存在关联 `demo_id` 且磁盘可读，将示例代码仅附加到 **Plane B** `privateVault.examples`，绝不进入 Plane A。
     - 全部 Plane A 合约强制经过 `projectPublicContract(...)` 严格白名单裁剪，确保 0 母源码、0 `sourceUrl`、0 `provenance`、0 `examples` 泄漏。
     - 计算稳定 `contentHash`（覆盖上游 hash、实际源码内容、enricher 模式与入库格式版本），支持增量跳过（`skippedUnchanged`）、`--force` 重写与 `--dry-run` 仅输出准入审计摘要。
   - **离线 CLI 与脚本入口**：
     - 扩展 `packages/ingest/src/cli.ts`，支持 `--style-library <dir>`、`--sources <a,b>`、`--kinds <component,block>`、`--limit <n>`、`--dry-run`，兼容保留现有 `--source <dir>` 行为。
     - 在根 `package.json` 增加 `ingest:style-library` 离线脚本（默认 `--no-llm` 增量入库到 `data/registry.sqlite`）。

2. **统一目录大规模检索性能与并发稳健性（`packages/core`）**：
   - `SqliteRegistryStore` 初始化增加 `{ timeout: 5000 }`，与 `SessionStore` / `Studio` 保持一致，避免多进程 WAL 并发读锁抖动。
   - 新增按 ID 批量读取方法 `getPublicContractsByIds(namespace, ids, filters?)`（或 FTS 优先候选收窄）：`HybridRetriever.search()` 在有 FTS 命中时优先只对 FTS Top-K + 向量召回候选执行 `JSON.parse + projectPublicContract` 与 Facet 过滤，避免千级/万级组件库每次搜索全表反序列化；当 FTS 命中为空或不足时再走受控回退，保持现有排序、中英双语召回与 Token 预算截断语义不变。
   - 保持 `getTaxonomy(namespace)` 零源码投影，优化为按需聚合（不反复做冗余全量深校验，仍保证返回结构符合 `TaxonomyResponseSchema`）。

3. **补齐 SDK Session Tool Adapters（`packages/sdk`）**：
   - 在 `packages/sdk/src/claude-tools.ts` 的 `createUiuxAgentTools(client)` 中新增 4 个有状态工具：
     - `uiux_create_session`：调用 `client.sessions.create({ namespace })`
     - `uiux_get_session`：调用 `client.sessions.get(sessionId)`
     - `uiux_session_generate`：调用 `client.sessions.generate(sessionId, body, { idempotencyKey })`
     - `uiux_session_patch`：调用 `client.sessions.patch(sessionId, body, { idempotencyKey })`
   - 输入 Schema 直接复用 `@uiux-agent/schema` 中的 `UniqueComponentIdsSchema`、`UiCustomizationOptionsSchema`、`DeliveryModeSchema`、`NodeOverrideSchema`、`SessionPatchChangesSchema`，确保无状态与有状态工具校验一致。
   - 保持 `packages/sdk` 严格零后端依赖、零母源码约束。

### 本步明确不做（YAGNI 非目标）

- 不在 `/v1/*` 在线租户路径开放直接查询或读取 `style-library/` 的旁路；不扩展 `/admin/ingest` 去扫任意本地 SQLite 路径（避免扩大在线管理面的磁盘攻击面）。
- 不改造 `packages/composer` 的实时编译管线去兼容所有 85 个第三方库的任意 npm 运行时（Composer 仍遵循现有虚拟沙箱白名单与确定性/Claude 合成链路）。
- 不做向量数据库替换、不做后台任务队列、不做 MCP Server 或自研 Design Agent 内部编排。
- 不修改 `style-library/catalog.sqlite` 本身（绝对只读）。

---

## 3. 接口与契约设计

### 3.1 `ingestStyleLibrary` 离线接口（`packages/ingest`）

```ts
export interface IngestStyleLibraryOptions {
  styleLibraryDir: string;
  store: RegistryStore;
  namespace?: string;
  tokensFile?: string;
  sources?: string[];            // 仅入库指定 sourceId 列表（如 ["uiux-native", "shadcn"]）
  kinds?: string[];              // 默认 ["component", "block"]
  allowedLicenses?: string[];    // 可选覆盖默认安全许可白名单
  includeSourceOnly?: boolean;   // 默认 false
  limit?: number;                // 可选截断条数，便于抽样与压测
  dryRun?: boolean;              // 默认 false；true 时只跑准入与审计，不写 store
  force?: boolean;               // 默认 false；true 时忽略 contentHash 增量跳过
  enricher?: ComponentEnricher;
  embeddings?: EmbeddingProvider;
}

export interface StyleLibraryIngestSummary {
  namespace: string;
  dryRun: boolean;
  scannedTotal: number;
  ingestedComponents: string[];
  skippedUnchanged: string[];
  skippedByLicense: Record<string, number>;
  skippedUnsupportedFramework: Record<string, number>;
  skippedSourceOnly: number;
  skippedByKind: Record<string, number>;
  skippedInvalidFiles: number;
  tokensUpdated: boolean;
  warnings: string[];
}
```

### 3.2 SDK Tool Adapter 清单（`packages/sdk/src/claude-tools.ts`）

| 工具名 | 映射方法 | 关键入参 | 返回值（JSON 字符串） |
| :--- | :--- | :--- | :--- |
| `uiux_get_taxonomy` | `client.getTaxonomy` | `namespace?` | `TaxonomyResponse` |
| `uiux_search_capabilities` | `client.searchCapabilities` | `query`, `namespace?`, `limit`, `maxTokens`, `filters?` | `CapabilitySearchResponse` |
| `uiux_get_design_tokens` | `client.getDesignTokens` | `namespace?`, `domain?` | `DesignTokenSystem` |
| `uiux_generate_custom_ui` | `client.generateUi` | `prompt`, `namespace?`, `componentIds?`（去重）, `customizations?`, `deliveryMode`, `targetTitle?` | `GenerateUiResponse` |
| `uiux_create_session` | `client.sessions.create` | `namespace?` | `DesignSession` |
| `uiux_get_session` | `client.sessions.get` | `sessionId` | `DesignSession` |
| `uiux_session_generate` | `client.sessions.generate` | `sessionId`, `prompt`, `componentIds?`, `customizations?`, `deliveryMode?`, `targetTitle?`, `nodeOverrides?`, `idempotencyKey?` | `SessionGenerationResponse` |
| `uiux_session_patch` | `client.sessions.patch` | `sessionId`, `nodeId`, `baseRevision`, `changes`, `idempotencyKey?` | `SessionGenerationResponse` |

---

## 4. 受影响文件清单

| 文件 | 变更类型 | 职责 |
| :--- | :--- | :--- |
| `packages/ingest/src/style-library-guard.ts` | 新增 | Fail-closed 许可白名单判定与目录/文件 `realpathSync`/Windows 盘符/普通文件安全守卫 |
| `packages/ingest/src/style-library-ingest.ts` | 新增 | `style-library` 只读读取、四道准入门禁、Demo 许可与安全绑定、AST 解析、双平面投影与分片增量入库 |
| `packages/ingest/src/cli.ts` | 修改 | 新增 `--style-library`、`--sources`、`--kinds`、`--limit`、`--dry-run` 严格参数校验与 `parseIngestCliArgs` 导出 |
| `packages/ingest/src/index.ts` | 修改 | 导出 `style-library-guard.ts`、`style-library-ingest.ts` 与 `parseIngestCliArgs` |
| `packages/core/src/store.ts` | 修改 | 补充 `getPublicContractsByIds(namespace, ids, filters?)` 接口方法 |
| `packages/core/src/sqlite-store.ts` | 修改 | 增加 `timeout: 5000`，实现 `getPublicContractsByIds`、分片 `getEmbeddings` 与轻量化 `getTaxonomy` 聚合 |
| `packages/core/src/retriever.ts` | 修改 | FTS5 优先候选收窄，避免大规模目录下全量反序列化；保持原有双语排序与回退语义 |
| `packages/sdk/src/claude-tools.ts` | 修改 | 补齐 4 个 Session Tool Adapters，复用 `UniqueComponentIdsSchema` 等共享契约 |
| `package.json` | 修改 | 增加 `ingest:style-library` 离线 CLI 脚本 |
| `tests/style-library-ingest.test.ts` | 新增 | Step 6 完整 Test-First 与审查回归测试（11 项：许可白名单、Demo 许可/`source_only`、框架/类型、路径穿越/symlink/盘符/污点拒绝、双平面防泄露、CLI 强校验、大规模检索、Session 闭环与 SDK Tools） |
| `tests/e2e-anti-leak.test.ts` | 修改 | 将 `createUiuxAgentTools` 期望工具数从 4 更新为 8（保持零源码防泄露遍历） |
| `docs/specs/06-style-library-unified-catalog.md` | 本文件 | Step 6 执行单与验收清单 |

---

## 5. 安全与合规红线核查

1. **零母源码泄露**：`style-library` 入库后的 Plane A 记录全部通过 `projectPublicContract` 严格校验，`/v1/capabilities/search` 与 `/v1/taxonomy` 响应中不得出现 `sourceFiles`、源码片段、`sourceUrl`、`extensionGuide`、`examples` 或本地磁盘路径。
2. **许可隔离**：`MIT + Commons Clause`、`Open Registry`、`MIT / Free Tier`、`Transitions Snippet License` 默认被拒绝入库，不会进入默认云端金库。
3. **路径边界防护**：读取 `files_json` 时禁止 `..`、绝对路径或跳出 `style-library/sources/<sourceId>/<slug>/` 目录的文件读取。
4. **在线/离线物理隔离**：`packages/ingest` 仅离线执行；`packages/sdk` 仅依赖 `@uiux-agent/schema`、`@anthropic-ai/sdk`、`zod`；`style-library/catalog.sqlite` 全程以 `{ readOnly: true, timeout: 5000 }` 打开。

---

## 6. 验收测试清单（Test-First）

先在 `tests/style-library-ingest.test.ts` 编写以下测试并验证初始失败，再实施最小实现：

1. **许可准入门禁**：构造包含 `MIT`、`Apache-2.0`、`Internal`、`MIT (core source)`、`MIT + Commons Clause`、`Open Registry`、`MIT / Free Tier`、`Transitions Snippet License` 的临时 `catalog.sqlite`，验证仅安全白名单入库，受限许可全部计入 `skippedByLicense` 且不在 Plane A / Plane B 中出现。
2. **框架与类型过滤**：验证 `react`/`vue`/`html-css` 正确映射到 `react-tsx`/`vue-sfc`/`html-css-js`；`react-native`/`go` 计入 `skippedUnsupportedFramework`；`source_only = 1` 计入 `skippedSourceOnly`；`kind = "lib"` 默认不入 Plane A。
3. **路径穿越防护**：在 `files_json` 注入 `../../secret.tsx` 恶意文件名，验证被阻断且不会读取目录外文件。
4. **Demo 绑定与零源码防泄露**：带 `demo_id` 的组件入库后，Plane B `privateVault.examples` 保留示例代码；通过 `/v1/capabilities/search` 和 `/v1/taxonomy` 检索时，响应完全不含源码、demo 代码、vault 字段或 sentinel 字符串。
5. **增量入库与 Dry-Run**：`dryRun: true` 返回准确统计但不写入 `store`；首次入库后再执行二次入库，全部计入 `skippedUnchanged`；传入 `force: true` 时重新入库。
6. **端到端统一目录闭环（Search → Session Generate → Patch）**：从 `style-library` 真实入库样本（如 `uiux-native` + `shadcn` 抽样）写入临时 `SqliteRegistryStore`，经 HTTP `/v1/capabilities/search` 召回 `<sourceId>/<slug>`，再用该 ID 跑通 `POST /v1/sessions` → `/generate` → `/patch`，验证 `<sourceId>/<slug>` 在 UI IR、`nodeOverrides` 和预览中端到端可用。
7. **大规模目录检索性能与语义回归**：在临时库写入 ≥ 1,000 条合约并验证 `HybridRetriever.search()`（含中英文查询 + filters）能通过 FTS 优先收窄快速命中，且不破坏既有排序和空 FTS 回退测试。
8. **SDK Session Tool Adapters 闭环**：调用 `createUiuxAgentTools(client)`，验证共返回 8 个工具且可执行 `uiux_create_session` → `uiux_session_generate` → `uiux_session_patch` → `uiux_get_session`（含 `idempotencyKey` 透传、重复 `componentIds` 校验失败与 `UiuxApiError` 透传），且返回值零母源码。
9. **全量验证门槛**：`pnpm build`、`pnpm typecheck`、`pnpm test` 全部通过（含已有 104 个用例零回归），独立复核后单步提交。
