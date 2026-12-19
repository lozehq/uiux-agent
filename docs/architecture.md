# UIUX-Agent 系统架构与防泄露安全设计文档

> 版本：v0.1.0 · 更新日期：2026-11-23  
> 适用范围：UIUX-Agent 云端组件资产中枢、多框架增量入库流水线、混合检索引擎、云端 UI 合成服务与客户端零源码 SDK。

---

## 1. 核心目标与设计约束

本项目的核心目标是：**通过汇聚、二次加工大量高质量开源/私有组件资产，让已调校的 AI Agent 能够精准复用与扩展这些“千变万化”的组件，按需生成任意定制化的高质感界面与交互效果**；同时满足一条刚性安全约束：

> **安全红线：母组件源码、内部交互引擎与扩展指南绝不随客户端安装在用户电脑上，也不在任何公开接口中向用户侧明文下发。**

如果仅仅把组件文件搬到服务器、再暴露一个 `GET /components/:id/source` 接口，依然无法防泄露——攻击者可以通过抓包、查看 Agent 工具日志或编写脚本循环探测检索接口，把整套资产逐个套走。

因此，系统在架构层强制推行 **双平面物理隔离（Dual-Plane Anti-Leak Architecture）**。

---

## 2. 双平面隔离架构总览

```text
┌─────────────────────────── 用户电脑（不可信域）────────────────────────────┐
│  外部已调校的 Agent ──▶ @uiux-agent/sdk（极薄客户端，本地 0 组件源码）       │
│  工具集：uiux_get_taxonomy / uiux_search_capabilities /                    │
│          uiux_get_design_tokens / uiux_generate_custom_ui                  │
└────────────────────────────────────┬───────────────────────────────────────┘
                                     │ HTTPS + Bearer API Key
                                     │ + 频控 / 禁通配符 / 唯一暴露上限风控
┌────────────────────────────────────▼───────────────────────────────────────┐
│                      云端服务 @uiux-agent/server（受控域）                  │
│                                                                            │
│  ┌─ Plane A · 对外能力契约平面（绝对零源码）─────────────────────────────┐  │
│  │ • GET  /v1/taxonomy             L0 能力地图（类目/框架/交互原语/Token）│  │
│  │ • POST /v1/capabilities/search  L1 脱敏能力卡片（严禁源码与内部路径）  │  │
│  │ • GET  /v1/tokens               公开设计系统 Design Tokens            │  │
│  │ • 防拖库中间件（AntiScrapingGuard）+ 安全审计落库（audit_events）      │  │
│  └──────────────────────────────────────────────────────────────────────┘  │
│                                                                            │
│  ┌─ Plane B · 私密金库与云端合成平面（源码仅服务端内网可读）──────────────┐  │
│  │ • Private Component Vault       原始源码 + 传递性内部模块 + 扩展不变量 │  │
│  │ • ClaudeUiComposer (Opus 5.5)   服务端私有工具读取源码 + esbuild 自愈  │  │
│  │ • POST /v1/generate             云端合成定制 UI + Level 1/2 安全打包   │  │
│  │ • GET  /v1/previews/:id?ticket= HMAC-SHA256 短期签名预览（无源码）     │  │
│  └──────────────────────────────────────────────────────────────────────┘  │
│                                                                            │
│  ┌─ Admin Plane · 独立管理员密钥隔离（x-admin-key）───────────────────────┐  │
│  │ • POST /admin/ingest            触发开源/私有组件目录增量入库          │  │
│  │ • GET  /admin/audit             查看租户访问、拦截与生成审计日志       │  │
│  └──────────────────────────────────────────────────────────────────────┘  │
└────────────────────────────────────────────────────────────────────────────┘
```

---

## 3. 三层渐进式上下文供给（Progressive Disclosure）

直接把组件源码切片做传统 RAG 会破坏 Props 类型、内部依赖关系和 CSS Variables，同时浪费大量上下文 Token。本系统采用三级渐进供给模型：

| 层级 | 所在平面 | 数据载体 | Token 预算 | 用途 |
| :--- | :--- | :--- | :--- | :--- |
| **L0 · 能力地图** | Plane A（对外） | `TaxonomyResponse` | ~0.5k | 让用户侧 Agent 了解云端资产库的分类、框架、交互原语与可用 Token 域 |
| **L1 · 能力卡片** | Plane A（对外） | `CapabilityCard[]`（基于 `PublicComponentContract`） | 受请求 `maxTokens` 严格裁剪（默认 2500） | 返回语义摘要、适用/禁用场景、Props/Events/Slots 契约、可定制维度与匹配理由；**零源码** |
| **L2 · 完整依赖闭包** | **Plane B（仅云端内网）** | `PrivateBundleClosure` | 仅在服务端合成时按需加载 | 包含主组件源码 + 伴随样式 + 传递性内部模块（如 `lib/cn.ts`）+ 外部依赖清单 + `extensionGuide` 与不变量 |

---

## 4. 数据协议与物理分表设计

唯一真相源定义于 `packages/schema/src/`：

### 4.1 Plane A：`PublicComponentContractSchema`（`.strict()` 严格模式）
- 存储表：`public_contracts` + `contracts_fts`（FTS5 全文索引）+ `contract_embeddings`（可选向量表）。
- 仅包含脱敏契约字段：`id`, `namespace`, `name`, `displayName`, `version`, `tier`, `category`, `framework`, `styleSystem`, `summary`, `useCases`, `antiPatterns`, `visualTags`, `interactionPrimitives`, `motionProfile`, `propsContract`, `events`, `slots`, `customizableDimensions`, `variants`, `designTokenRefs`, `externalPackageNames`, `qualityScore`。
- 每次查询返回前经过 `projectPublicContract()` 二次白名单投影，从类型与运行时双重杜绝金库字段误序列化。

### 4.2 Plane B：`PrivateComponentVaultSchema`（仅服务端可见）
- 存储表：`private_vault` + `private_shared_modules`。
- 包含 `contentHash`（SHA-256 增量哈希）、`entryFile`、`exports`、`sourceFiles[]`、`internalDeps[]`、`externalDeps{}`、`extensionGuide`（安全修改点、不可破坏不变量、组合建议、状态钩子）、`examples[]` 以及 `provenance`（开源出处、协议、上游仓库）。

---

## 5. 多框架自动化增量入库流水线（`@uiux-agent/ingest`）

面向从多个开源仓库精选与改造的异构组件集合，入库流水线执行 5 个确定性阶段：

1. **目录扫描与共享模块分离**：自动识别 `lib/`、`utils/`、`hooks/`、`shared/`、`helpers/` 下的共享工具模块写入 `private_shared_modules`，建立跨组件传递性依赖图。
2. **多框架静态解析（零幻觉）**：
   - **React TSX / JSX**：基于 `ts-morph` 完整 AST 解析导出符号、`*Props` 接口/类型、JSDoc 注释、事件回调（`on*`）、插槽（`children` / `ReactNode` / `render*`）、变体联合类型、相对/外部依赖以及 `var(--*)` Token 引用。
   - **Vue SFC（`.vue`）**：提取 `defineProps`、`defineEmits`、`<slot>`、导入依赖与 CSS Variables。
   - **原生 HTML + CSS**：提取 `data-*` 定制属性、伴随样式与 CSS Variables。
3. **人工 Sidecar 覆写（`*.uiux.json`）**：组件旁放置可选 `*.uiux.json`，人工填写的 `extensionGuide`、`antiPatterns`、`provenance`、`qualityScore` 永远优先于自动推断。
4. **SHA-256 增量跳过**：对入口源码、伴随样式、Sidecar 和富化模式计算 `contentHash`，未变更组件直接跳过。
5. **Claude Opus 5.5 结构化语义富化**：
   - 使用 `claude-opus-5-5` + 自适应思考（`thinking: { type: "adaptive" }`）+ `output_config: { effort: "medium", format: betaZodOutputFormat(ComponentEnrichmentSchema) }`；
   - 对冻结的架构师系统提示词开启 `cache_control: { type: "ephemeral" }` 降低批量入库成本；
   - 默认启用服务端拒答回退（`betas: ["server-side-fallback-2026-07-01"]`, `fallbacks: "default"`）；
   - 同时提供 `--no-llm` 零成本启发式模式用于快速本地调试与 CI 验证。

---

## 6. 中英双语混合检索引擎（`@uiux-agent/core`）

针对中文和英文混合的 UI/UX 检索需求，**不直接对原始代码做 Embedding**，而是对脱敏后的语义与交互特征建多路索引：

1. **结构化 Facet 预过滤**：按 `namespace`、`tier`、`category`、`framework`、`styleSystem`、`interactionPrimitives`、`visualTags`、`minQualityScore` 精准收窄候选集。
2. **三路并行召回**：
   - **双语 BM25（SQLite FTS5）**：`buildBilingualSearchTokens()` 自动切分英文单词/连字符词干 + **中文二元组（CJK Bigrams）**，无需外挂分词扩展即可精准命中中文查询（如“聚光灯 便当网格”、“快捷键 命令面板”、“定价方案 周期切换”）。
   - **可选语义向量召回**：通过 `EmbeddingProvider` 接口支持任意 OpenAI 兼容 Embedding 服务（如 Voyage AI、OpenAI、DashScope、自建 TEI/vLLM），未配置时优雅降级为 `NoopEmbeddingProvider`。
   - **交互原语与视觉标签结构化打分**：强化动效/交互特征命中权重。
3. **RRF 融合重排 + 质量/技术栈加权**：使用 Reciprocal Rank Fusion（`k=60`）融合多路排名，叠加 `qualityScore`（0.85×–1.15×）与目标技术栈重合度加权。
4. **Token 预算硬裁剪**：按请求的 `maxTokens` 逐张累加估算 Token，超出预算即停止返回并标记 `truncatedByTokenBudget: true`。

---

## 7. 云端 UI 合成引擎与两级防泄露交付（`@uiux-agent/composer`）

### 7.1 服务端 Claude Opus 5.5 合成闭环
- 仅在云端受控环境运行，挂载 4 个**服务端私有工具**（均开启 `eager_input_streaming: true` + `stream: true`）：
  1. `vault_search_capabilities`：补充检索互补组件；
  2. `vault_read_component_bundle`：直接从 `PrivateComponentVault` 拉取完整母组件源码 + 传递性内部依赖 + `extensionGuide`；
  3. `vault_read_design_tokens`：拉取命名空间 Design Tokens；
  4. `vault_submit_synthesized_ui`：提交合成的交互 TS 模块与 CSS，并在工具内部**实时调用 `esbuild` 编译验证**——若存在语法或类型错误，工具立即返回报错明细让 Claude 在循环内自动修复，确保产出 100% 可编译运行。
- 采用 `claude-opus-5-5` + `thinking: { type: "adaptive" }` + `output_config: { effort: "high" }` + 冻结提示词 Prompt Caching + `fallbacks: "default"`。

### 7.2 两级防泄露交付等级

| 等级 | `deliveryMode` | 权限策略 | 交付产物 | 防泄露机制 |
| :--- | :--- | :--- | :--- | :--- |
| **Level 1（默认推荐）** | `hosted-bundle` | 所有租户 | 短期签名预览 URL（`/v1/previews/:id?ticket=...`） | `esbuild` 编译 + Tree-shaking + 去注释压缩为自包含 HTML5 IIFE；严格 CSP 头、`Cache-Control: no-store`、HMAC-SHA256 票据绑定 `artifactId + tenantId + exp` |
| **Level 2（受控企业导出）** | `specialized-export` | 仅 `allowSpecializedExport: true` 的白名单租户（普通租户返回 403） | 仅针对当前页面的特化代码与 CSS | 自动剥离 `@vault` / `@internal` / `@provenance` / `@sourceRepo` / `@extensionGuide` 等内部注释与未选变体，植入 SHA-256 租户归属水印 `uiux-wm-*` |

---

## 8. 威胁模型与防护矩阵

| 攻击/泄露路径 | 防护措施 | 实现位置 |
| :--- | :--- | :--- |
| 用户本地逆向客户端安装包提取组件源码 | 客户端仅安装 `@uiux-agent/sdk`，零组件代码、零私有模板 | `packages/sdk/` |
| 抓包窃取云端返回的母组件源码 | Plane A 无源码字段；Level 1 仅下发压缩 IIFE 预览产物 | `packages/schema/src/contracts.ts`, `packages/composer/src/bundler.ts` |
| 遍历翻页 / 通配符拖库（`*`、`全部组件`、`list all`） | 不设全量列表接口；强制语义查询长度与意图校验；拦截通配符并记入审计 | `packages/core/src/guard.ts` |
| 自动化脚本高频探测整个组件目录 | 每租户滑动窗口频控（`maxRequestsPerMinute`）+ 每小时唯一组件暴露上限（`maxUniqueComponentsPerHour`）触发 429 熔断 | `packages/core/src/guard.ts` |
| 预览链接泄露或跨租户盗用 | HMAC-SHA256 短期签名票据（`timingSafeEqual` 校验）绑定 `artifactId + tenantId + exp` | `packages/core/src/signer.ts`, `packages/composer/src/artifact-store.ts` |
| 普通租户越权导出源码或调用入库接口 | `allowSpecializedExport` 租户策略开关 + 独立 `x-admin-key` 隔离 Admin 路由 | `packages/server/src/auth.ts`, `packages/server/src/app.ts` |

---

## 9. 生产演进路线图

1. **阶段 1（已完成）**：Monorepo 6 包骨架、双平面 SQLite + 双语 FTS5、多框架 AST/Claude 增量入库、混合 RRF 检索、防拖库风控、Claude Opus 5.5 服务端合成与 `esbuild` Level 1/2 打包、端到端防泄露测试（6/6 通过）。
2. **阶段 2（真实组件资产入库）**：基于 `docs/component-sources.md` 与 `docs/component-sources.json`，按 `core-primitives` → `motion-blocks` → `ai-native` 三层精选并改造开源组件入库。
3. **阶段 3（云端生产升级）**：
   - 实现 `PgVectorRegistryStore`（PostgreSQL + `pgvector` + `tsvector`）替换单机 SQLite；
   - 升级 `bundler.ts` 支持虚拟文件系统（esbuild plugin）在云端直接编译打包真实 React + Tailwind + Motion 组件运行时；
   - 增加 Redis 分布式限流/产物缓存与对象存储（S3/OSS）托管预览包；
   - 补齐 MCP Server 封装，让任意支持 MCP 的 IDE/Agent 零代码接入。
