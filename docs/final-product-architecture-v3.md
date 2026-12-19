# UIUX Cloud Platform · 在线 SDK / API 产品架构设计 V3

![UIUX Cloud Platform 在线 SDK / API 产品架构设计图 V3](./final-product-architecture-v3.svg)

## 一句话定位

**一套面向任意外部与内部 Agent 的高内聚云端 UIUX 能力服务（SDK / OpenAPI / MCP）：通过清晰的多租户在线接口边界、有状态设计会话（Stateful UI IR）、双平面防泄露合成引擎、分级隔离质量门禁与统一故障指路诊断协议，让任何 Agent 都能零母源码泄露地完成 UIUX 发现、生成、局部微调、质量验证与工程交付。**

> **范围边界声明**：未来自研 Design Agent 在本架构中**仅作为标准 SDK 调用方之一预留**（与 Claude Code、Cursor、Codex、OpenAI Agents、LangGraph 等外部 Agent 走同一套公开 SDK/API，不享有任何私密引擎直连后门）。本版不提前展开自研 Design Agent 的内部架构设计。

---

## V3 相比 V2 的核心升级

| 维度 | V2（单体产品架构） | V3（开放 SDK/API 平台架构） |
| :--- | :--- | :--- |
| **产品形态与入口** | 面向单一 UIUX Agent 的端到端流水线 | 升级为 **Open UIUX Cloud Platform**：提供 TS/Python SDK、REST/OpenAPI + SSE、MCP/Tool Adapters，支持任意第三方 Agent 与 CI 流水线接入 |
| **在线接口边界** | 客户端直连编排层，缺少独立 API 契约面 | 显式划出 **Zone 2 在线 API 网关与四大公开接口域**（发现 / 会话 / 异步流与验证 / 预览导出反馈），并与 `/admin/*` 管理面物理隔离 |
| **多租户治理与安全** | 偏向局部防拖库规则 | 统一收口到 **M1 网关层**：API Key/OAuth、Namespace 白名单、RPM/并发限流、**检索+生成全链路暴露上限**、`Idempotency-Key` 幂等、`baseRevision` 乐观并发锁、计量计费与全链路 TraceID |
| **高内聚分域与故障指路** | 按流程划分，缺少模块错误码归属与排障映射 | 强制按 **M1 ~ M8 高内聚领域模块** 拆分单职责边界，统一 `DiagnosticEnvelope` 错误诊断信封（`traceId + errorCode + ownerModule + faultDomain + targetRef + suggestedAction`），**出问题秒级指路该改哪一层、哪个包、哪个资产** |
| **异步与流式协议** | 仅概念描述“快门禁流式预览 + 异步精修” | 固化 **Job + SSE 事件协议**（`plan.done` / `preview.ready` / `gate.refined` / `job.failed`），兼容短超时 Agent Tool Call 与长耗时深度质量门禁 |

---

## 高内聚领域边界（M1 ~ M8 单职责与代码归属矩阵）

为了保证系统**高内聚、低耦合、单点修改不连带爆炸**，整个平台严格划分为 8 个高内聚领域模块。跨模块只能通过 `@uiux-agent/schema` 中的显式契约交互，禁止跨层直接查底层表或绕过安全边界。

| 模块 ID | 模块名称 | 单一核心职责 | 输入 / 输出契约 | 错误码前缀 | 严禁越界行为 | 对应 Monorepo 归属 |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **M1** | **Gateway & Guard**（在线网关与安全治理） | 鉴权、租户/Namespace 隔离、限流、防拖库、检索+生成双扣暴露上限、幂等、计量与审计 | HTTP Request → 鉴权上下文 `TenantContext` / 4xx 拦截 | `ERR_GW_*` | 不含业务规划与代码生成逻辑 | `packages/server`（middleware / guard / billing） |
| **M2** | **Discovery & Context**（Plane A 能力发现与宿主探测） | Taxonomy/Tokens 查询、中英混合检索、性能画像过滤、宿主项目栈（`package.json`/Tailwind/Figma）解析 | 搜索意图 / 宿主清单 → 脱敏 L1 契约卡与 `HostStackProfile` | `ERR_DISC_*` | **绝对禁止访问 Plane B 源码字段** | `packages/core`（retriever / host-analyzer） |
| **M3** | **Session & UI IR**（有状态会话与页面实例图） | 会话生命周期、`Stateful UI IR` 持久化、节点 ID 索引、`baseRevision` 乐观并发锁、快照 Diff 与回滚、`/patch` 局部路由 | Session 创建 / Patch 指令 → 新 Revision 快照与局部变更范围 | `ERR_IR_*` | 不直接拼接代码或运行浏览器 | `packages/core`（session / ui-ir） |
| **M4** | **Planner & Skill Engine**（Plane A 体验规划与技能路由） | 意图抽取、性能预算分配、调用可执行设计技能生成 Blueprint、按匹配置信度路由（复用/扩展/新造） | `TaskSpec` + `HostStackProfile` → `ExperienceBlueprint` + 资产 ID 选型 | `ERR_PLAN_*` | **零母源码可见**；不负责底层 CSS/代码拼装 | `packages/composer`（plane-a planner / skills） |
| **M5** | **Compat Solver & Synthesizer**（Plane B 兼容求解与私密合成） | 确定性兼容契约求解（锁死唯一 CSS/动效/图标/Slot）、内网读取母源码与传递依赖闭包、融合/按需创造、按版本化 Stack Baseline 生成工程代码 | `ExperienceBlueprint` + 资产 ID → `SynthesizedBundle` + AST 节点映射 | `ERR_SYNTH_*` | 不做公网暴露；不绕过兼容求解直接硬拼异构库 | `packages/composer`（plane-b solver / synthesizer） |
| **M6** | **Sandbox & Quality Gates**（隔离执行沙箱与分级质量门禁） | 虚拟文件系统编译、依赖白名单校验、Tier 1（G1/G2）快门禁、Tier 2（G3 DOM+VLM / G4 交互与 A11y / G5 性能与合规）深门禁、定向回退决策 | `SynthesizedBundle` → `QualityReport` + `RefinementPatch` / 回退指令 | `ERR_GATE_*` | 不允许访问宿主本地文件系统或未授权外网；单任务严格限 2~3 轮回退 | `packages/sandbox`（独立沙箱与门禁执行器，从 `composer` 拆分） |
| **M7** | **Delivery & Artifact**（产物封装、预览与脱敏交付） | HMAC 短期签名隔离预览、独立子域 CSP 策略、AST 级 Level-2 源码脱敏清理、租户水印、许可证归属清单、Git Diff/CLI/MCP 交付格式封装 | 通过门禁的产物 → `PreviewTicket` / `Level2ExportPackage` | `ERR_DELIV_*` | 未经 Tier 2 放行与租户白名单校验禁止签发 Level-2 源码 | `packages/server`（artifact / preview / exporter） |
| **M8** | **Asset Ops & Unified Vault**（离线入库、标准化、金库与黄金评测） | `/admin/*` 多源入库、AST 依赖闭包与许可核查、沙箱预编译与性能画像、Tier 1/2 分级、统一注册表（打通目录与云端金库）、候选资产晋升与黄金回归评测 | 上游仓库 / 候选组件 → 标准化 Plane A 索引 + Plane B 金库 | `ERR_ASSET_*` | 严禁在线请求直接消费未经闸门验证的原始仓库 | `packages/ingest` + `packages/core`（unified vault） + `evals/` |

---

## 五大架构分层与信任边界说明

### Zone 1 · 外部调用方与薄客户端 SDK / 协议适配层（不可信客户端域）
- **任意调用方无差异接入**：Coding Agents（Claude Code、Cursor、Codex）、通用框架（OpenAI Agents、LangGraph、Vercel AI SDK）、业务应用与 CI/CD 流水线，以及未来自研 Design Agent，全部处于同一不可信客户端域。
- **薄客户端设计原则**：SDK 包内 **0 母组件源码、0 私有模板、0 内网密钥**，只包含强类型契约校验、SSE 事件流消费、幂等键管理、指数退避重试与宿主上下文采集。
- **多形态适配器**：
  - **TypeScript SDK（`@uiux-agent/sdk`）** 与 **Python SDK（`uiux-agent`）**：一等公民强类型客户端。
  - **Agent Tool Adapters**：开箱即用的 MCP Server、Anthropic `betaZodTool`、OpenAI Function Calling / JSON Schema Tool Pack。
  - **REST / OpenAPI 3.1 + SSE**：语言无关底层协议，支持 Webhook 回调。
  - **宿主上下文采集器（Host Context Collector）**：在客户端本地脱敏提取 `package.json` 依赖版本、Tailwind 配置、设计 Token/Figma 变量、目标路由与性能预算（只上传结构化元数据，不上传业务私密代码）。

### Zone 2 · 在线 API 网关、多租户治理与核心接口边界（M1 + M2/M3/M6/M7 入口）
- **物理隔离公网租户面与内网管理面**：租户流量走 `/v1/*`（Bearer API Key / OAuth），运营入库与审计走 `/admin/*`（独立内网网络 + Admin Key + MFA/mTLS）。
- **全链路防拖库与暴露上限修复**：不仅对 `/v1/capabilities/search` 计入租户每小时唯一组件暴露上限，对 `/v1/sessions/:id/generate` 与 `/patch` 中传参的 `componentIds` 与实际合成使用的能力 ID 同样强制扣额校验，堵住绕过搜索直接枚举生成的漏洞。
- **乐观并发与幂等**：所有写操作支持 `Idempotency-Key`（防 Agent 超时重试产生重复扣费与重复页面）；所有 `/patch` 必须携带 `baseRevision`，冲突返回 `409 ERR_IR_REVISION_CONFLICT`。

### Zone 3 · 云端共享 UIUX 编排与双平面合成引擎（M3 + M4 + M5）
- **Plane A / Plane B 显式虚线信任边界**：
  - **M4 Plane A（01 理解 → 02 规划 → 03 检索与置信路由）** 只读公共能力索引与性能画像，跨边界仅向 Plane B 传递 `assetId@version`、`ExperienceBlueprint` 与性能预算。
  - **M5 Plane B（04 兼容契约求解 → 05 融合/扩展/按需新造 → 06 工程化代码生成）** 运行于受控内网，写代码前先用确定性求解器锁死唯一 CSS、动效、图标与 Slot 协议，再读取母源码与传递依赖闭包完成统一 Token 融合或按需新造。
- **Stateful UI IR + 多轮微调快路径**：每次生成产出结构化 Page Graph（含 `nodeId`、插槽、Token 覆写与 `revision`）。后续多轮调用 `POST /v1/sessions/:id/patch` 时直接按 `nodeId` 走快路径局部改写并生成 `revision + 1`，保护页面其他已确认区域不被误改。
- **异步任务队列 + 模型分层卸载**：长耗时生成/深门禁通过任务队列异步驱动并向客户端推送 SSE；简单意图与节点定位走轻量快模型，架构规划与视觉评审走强推理/VLM，依赖闭包/兼容求解/编译校验全部卸载到 0-Token 确定性工具。

### Zone 4 · 隔离执行沙箱、分级质量门禁与产物交付（M6 + M7）
- **沙箱安全边界（M6）**：编译打包强制启用虚拟文件系统（Virtual FS）与 `onResolve` 白名单（禁止 `resolveDir: process.cwd()` 穿透宿主目录）；预览托管在**独立不可信预览子域**（与 API 主域名隔离 Origin），强制严格 CSP 与 `sandbox="allow-scripts"`（绝不混用 `allow-same-origin`），并施加 CPU/内存/超时/出网硬配额。
- **分级门禁（Tier 1 快 + Tier 2 深）**：
  - **Tier 1（G1 编译/类型/依赖白名单 + G2 静态 Token/安全扫描）**：秒级完成，通过即发 SSE `preview.ready`，让 Agent 立刻拿到可交互预览。
  - **Tier 2（G3 DOM 几何 + VLM 视觉自审、G4 真实交互与 A11y、G5 真实性能预算与合规审计）**：后台异步精修并推 `gate.refined`，同时作为 Level-2 源码导出与发布的强阻断门禁。
  - **定向回退与熔断（上限 2~3 轮）**：编译错回退 `M5(06)`；视觉/布局/交互不达标回退 `M5(05)` 或 `M4(02)`；确认母组件自身缺陷则回退 `M4(03)` 换用备选组件并自动通知 `M8` 扣减原资产健康分。
- **双级权限交付与反馈（M7）**：
  - **Level 1（默认，0 源码）**：HMAC 短期签名隔离运行预览 URL + 节点元信息。
  - **Level 2（租户白名单 + Tier 2 放行）**：基于 AST 真实清理验证（非简单正则替换）的特化组件源码、租户水印、Design Tokens、质量体检报告与许可证归属清单，支持 SDK JSON、CLI 落盘、MCP 写入或 Git Diff / PR 补丁。

### Zone 5 · 离线资产运营、双平面统一资产底座与黄金评测面（M8）
- **打通统一资产注册表**：彻底消除当前目录库（Studio catalog）与云端金库（Cloud registry）割裂的问题；所有开源/自研/晋升资产统一过离线准入闸门（AST 依赖闭包 → 许可证核查 → 沙箱预编译与实测性能画像 → Token 映射与兼容矩阵声明 → 划分 `Tier 1 规范资产` / `Tier 2 参考资产`）。
- **四大资产底座**：组件资产库、设计系统与版本化 Stack Baseline、可执行设计技能、视觉素材与领域真实内容语料，物理分写入 Plane A 检索索引与 Plane B 私密源码金库。
- **离线黄金评测与契约回归（Golden Eval & Contract CI）**：任何 SDK 协议改动、设计技能更新、检索排序调整、模型路由切换或资产基线升级，上线前必须跑通多行业黄金评测集与协议兼容性回归，防止静默质量退化。

---

## 在线 API 接口边界与协议规范（`/v1/*`）

### 1. 公开在线接口清单（Tenant Plane）

| 域 | Method & Path | 所属模块 | 作用 | 关键请求/响应要点 | 幂等 / 并发 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **A · 发现** | `GET /v1/taxonomy` | M2 | 获取 L0 能力分类、交互原语与风格标签 | 支持 `namespace`；响应可带 ETag 缓存 | 只读天然幂等 |
| **A · 发现** | `GET /v1/tokens` | M2 | 获取语义 Design Tokens（支持按 `domain` 裁剪） | 严格返回公开语义变量，0 源码 | 只读天然幂等 |
| **A · 发现** | `POST /v1/capabilities/search` | M2 | 中英混合语义 + 性能画像过滤检索 L1 能力契约 | 校验禁通配符与租户暴露上限；返回 `tokenBudget` 裁剪后的契约卡 | 只读 |
| **A · 发现** | `POST /v1/contexts/analyze` | M2 | 解析宿主项目栈清单，生成标准化 `HostStackProfile` | 输入 `package.json` 片段、Tailwind/Figma 摘要；返回兼容栈建议与告警 | 只读 |
| **B · 会话** | `POST /v1/sessions` | M3 | 创建有状态设计会话，绑定宿主栈、品牌与性能预算 | 返回 `sessionId`、初始 `revision: 0` 与生效约束 | `Idempotency-Key` |
| **B · 会话** | `GET /v1/sessions/:id` | M3 | 读取会话元信息、当前 `revision` 与 UI IR 节点树摘要 | 仅返回结构化 UI IR（`nodeId`/组件角色/状态），**绝不返回母源码** | 只读 |
| **B · 会话** | `POST /v1/sessions/:id/generate` | M3/M4/M5 | 发起冷启动整页/区块生成任务 | 支持 `sync`（短等待）或 `async`（返回 `202` + `jobId` + `eventsUrl`） | `Idempotency-Key` |
| **B · 会话** | `POST /v1/sessions/:id/patch` | M3/M5 | 多轮局部微调（按 `nodeId`、Token 或自然语言增量修改） | **必填 `baseRevision`**；走 UI IR 快路径产出 `revision + 1` | `Idempotency-Key` + 乐观锁 |
| **B · 会话** | `GET /v1/sessions/:id/revisions` | M3 | 列出修订历史与节点级 Diff | 支持回滚接口 `POST /v1/sessions/:id/revisions/:rev/restore` | 恢复需幂等键 |
| **C · 验证** | `GET /v1/jobs/:jobId/events` | M6/M3 | SSE 订阅生成/微调/门禁实时进度流 | 推送结构化阶段事件，支持 `Last-Event-ID` 断线续传 | 只读流 |
| **C · 验证** | `POST /v1/sessions/:id/verify` | M6 | 对指定 `revision` 显式触发 Tier 2 深门禁或定制视口复测 | 返回 `jobId`，产出完整 DOM/VLM/A11y/性能报告 | `Idempotency-Key` |
| **C · 验证** | `GET /v1/sessions/:id/quality-report` | M6 | 拉取最新质量体检报告（得分、问题清单、截图坐标、指标） | 每条缺陷均带 `targetRef` 与建议修复动作，便于外部 Agent 自决策 | 只读 |
| **D · 交付** | `GET /v1/previews/:artifactId?ticket=...` | M7 | 访问 Level 1 HMAC 短期签名托管预览页 | 部署在独立预览子域；强制 `CSP` + `no-store` + 过期失效 | 只读 |
| **D · 交付** | `POST /v1/sessions/:id/export` | M7 | 申请产物交付（`hosted-bundle` / `specialized-export` / `git-diff`） | Level 2 强制校验租户白名单 + Tier 2 门禁通过 + AST 脱敏水印 | `Idempotency-Key` |
| **D · 交付** | `POST /v1/sessions/:id/feedback` | M7/M8 | 回传用户采纳状态、评分、缺陷标签与真实使用遥测 | 异步驱动资产健康分更新、候选晋升与失败样本沉淀 | `Idempotency-Key` |

> **向后兼容过渡**：现有仓库中的无状态接口 `POST /v1/generate` 可保留为轻量语法糖（内部自动创建临时 Session 并委托给 `sessions/:id/generate`），平滑兼容早期 SDK 调用方。

### 2. 隔离管理面接口清单（Admin Plane · 仅内网）
- `POST /admin/assets/ingest`：触发 M8 离线准入闸门（同步 → AST 闭包 → 许可核查 → 预编译画像 → Tier 分级）。
- `POST /admin/assets/:id/promote`：审核并晋升候选新造组件进入正式资产库。
- `POST /admin/evals/run`：触发离线黄金评测集与 SDK 协议回归测试。
- `GET /admin/audit`：按 `tenantId` / `traceId` / `errorCode` 检索全链路审计日志。

---

## SDK 能力设计与跨生态 Agent 接入

### 1. TypeScript SDK 核心能力接口（`@uiux-agent/sdk` V3 规划）

```ts
export interface UiuxCloudClientV3 {
  // M2 · 能力发现与宿主上下文探测（Plane A）
  getTaxonomy(namespace?: string): Promise<TaxonomyResponse>;
  getDesignTokens(opts?: { namespace?: string; domain?: DesignTokenDomain }): Promise<DesignTokenSystem>;
  searchCapabilities(req: CapabilitySearchRequest): Promise<CapabilitySearchResponse>;
  analyzeHostContext(req: HostContextInput): Promise<HostStackProfile>;

  // M3 · 有状态设计会话管理
  sessions: {
    create(req: CreateSessionRequest, opts?: RequestOptions): Promise<DesignSession>;
    get(sessionId: string): Promise<DesignSession>;
    generate(sessionId: string, req: GenerateInSessionRequest, opts?: RequestOptions): Promise<JobHandle>;
    patch(sessionId: string, req: PatchSessionRequest, opts?: RequestOptions): Promise<JobHandle>;
    listRevisions(sessionId: string): Promise<RevisionSummary[]>;
    restoreRevision(sessionId: string, revision: number, opts?: RequestOptions): Promise<DesignSession>;
    verify(sessionId: string, req?: VerifyRequest, opts?: RequestOptions): Promise<JobHandle>;
    getQualityReport(sessionId: string, revision?: number): Promise<QualityReport>;
    export(sessionId: string, req: ExportRequest, opts?: RequestOptions): Promise<ExportResult>;
    submitFeedback(sessionId: string, req: FeedbackRequest): Promise<void>;
  };

  // M6 · SSE 流式事件订阅（支持 async iterator 与断点续传）
  jobs: {
    get(jobId: string): Promise<JobStatus>;
    streamEvents(jobId: string, opts?: { lastEventId?: string; signal?: AbortSignal }): AsyncIterable<UiuxJobEvent>;
    waitForReady(jobId: string, target?: "preview" | "verified"): Promise<JobTerminalResult>;
  };
}
```

### 2. 跨生态 Agent Tool Pack（统一语义，零厂商锁定）

所有适配器均只是对 `UiuxCloudClientV3` 的极薄封装，对外暴露一致的 7 个高内聚原子工具：

| 标准 Tool 名称 | 对应 API | 典型 Agent 使用时机 |
| :--- | :--- | :--- |
| `uiux_analyze_host_context` | `POST /v1/contexts/analyze` | 进入用户项目后，先识别框架版本、Tailwind/CSS 栈与设计规范 |
| `uiux_discover_capabilities` | `GET /v1/taxonomy` + `POST /v1/capabilities/search` | 按意图检索可用组件能力契约与性能画像（不碰源码） |
| `uiux_create_session` | `POST /v1/sessions` | 锁定宿主栈、品牌色与性能预算，建立有状态上下文 |
| `uiux_generate_ui` | `POST /v1/sessions/:id/generate` + 等待 `preview.ready` | 首次生成页面/模块，快速拿到隔离预览 URL 与 UI IR 节点树 |
| `uiux_patch_ui` | `POST /v1/sessions/:id/patch` | 按 `nodeId` 与 `baseRevision` 做局部微调，保护其余设计 |
| `uiux_inspect_quality` | `GET /v1/sessions/:id/quality-report` | 读取 DOM/VLM/交互/性能报告，决定继续微调还是放行交付 |
| `uiux_export_artifact` | `POST /v1/sessions/:id/export` | 在 Tier 2 门禁通过后导出 Level 1 托管包或 Level 2 工程补丁/Diff |

- **MCP Server（`@uiux-agent/mcp`）**：供 Claude Code、Cursor、Windsurf、Codex 等原生 MCP 客户端即插即用。
- **Anthropic / OpenAI / Vercel AI SDK Adapters**：自动导出带严格 Zod / JSON Schema 的工具定义与结构化错误摘要。

---

## 标准端到端调用协议

### 1. 完整交互时序（冷启动 → 流式预览 → 深门禁精修 → 多轮微调 → 授权导出）

```mermaid
sequenceDiagram
  autonumber
  participant Agent as 任意调用方 Agent
  participant SDK as Thin SDK / MCP
  participant GW as M1 API 网关
  participant Engine as M2-M5 云端引擎
  participant Gate as M6 隔离沙箱门禁
  participant Deliv as M7 交付与预览

  Agent->>SDK: 采集宿主上下文 + 用户意图
  SDK->>GW: POST /v1/sessions (Idempotency-Key)
  GW->>Engine: 校验配额并初始化 Session (rev=0)
  Engine-->>SDK: 201 { sessionId, revision: 0 }

  Agent->>SDK: 发起冷启动生成
  SDK->>GW: POST /v1/sessions/:id/generate
  GW->>Engine: M4 规划检索(Plane A) -> M5 求解合成(Plane B)
  GW-->>SDK: 202 { jobId, eventsUrl }

  SDK->>GW: GET /v1/jobs/:jobId/events (SSE)
  Engine->>Gate: 送入 Tier 1 快门禁 (G1/G2)
  Gate->>Deliv: Tier 1 通过，签发 HMAC 预览
  Deliv-->>SDK: SSE event: preview.ready { rev: 1, previewUrl, uiIrSummary }
  SDK-->>Agent: 秒级展示可交互预览

  par 后台异步深门禁精修
    Gate->>Gate: Tier 2 (G3 DOM+VLM / G4 交互 / G5 性能合规)
    Gate-->>Engine: 若不达标则按根因定向回退(≤3轮)
    Gate-->>SDK: SSE event: gate.refined { rev: 2, qualityReport }
  end

  Agent->>SDK: 局部修改指定节点 (nodeId + baseRevision: 2)
  SDK->>GW: POST /v1/sessions/:id/patch
  GW->>Engine: 走 UI IR 快路径局部更新 (rev: 3)
  Engine->>Gate: 局部增量验证 -> 推送新预览

  Agent->>SDK: 申请生产交付 (Level 2 / Git Diff)
  SDK->>GW: POST /v1/sessions/:id/export
  GW->>Deliv: 校验白名单 + Tier 2 通过 + AST 脱敏水印
  Deliv-->>SDK: 200 { files, diffPatch, licenseNotice, qualityReport }
```

### 2. SSE 标准化事件流契约（`GET /v1/jobs/:jobId/events`）

| `event` 类型 | 触发时机 | 关键 Payload 字段 |
| :--- | :--- | :--- |
| `stage.progress` | M4/M5 各阶段推进 | `stage`（`understand`/`plan`/`match`/`resolve`/`compose`/`engineer`）, `percent`, `traceId` |
| `preview.ready` | Tier 1 快门禁通过 | `revision`, `artifactId`, `previewUrl`, `expiresAt`, `uiIrNodes[]`（含 `nodeId` 与角色） |
| `gate.refined` | Tier 2 深门禁精修完成 | `revision`, `previewUrl`, `qualityScore`, `fixedIssues[]`, `exportEligible: true` |
| `gate.retrying` | 触发定向回退修复 | `round`（`1..3`）, `errorCode`, `ownerModule`, `backtrackTarget`（`06`/`05`/`02`/`03`） |
| `job.completed` | 全链路终态完成 | `revision`, `qualityReportUrl`, `usage`（Token/沙箱时长/计费单位） |
| `job.failed` | 熔断或不可恢复异常 | **完整 `DiagnosticEnvelope`**（精准指路根因与修复建议） |

---

## 高内聚故障快速指路体系（出问题立刻知道改哪里）

这是 V3 工程落地的核心护城河：**任何接口报错、门禁拦截、渲染缺陷或性能退化，都不允许只抛一句模糊的 `500 generation_failed`**。系统强制输出统一的 **结构化故障指路信封（`DiagnosticEnvelope`）**，同时服务两类对象：
1. **对调用方 Agent**：能根据 `faultDomain` 与 `suggestedAction` 自动决定重试、换参数、刷版本还是降级；
2. **对平台研发工程师**：通过 `errorCode + ownerModule + targetRef + replaySnapshotId`，10 秒内精准定位到唯一该改的代码模块、资产或规则文件。

### 1. 统一错误与诊断信封协议（`DiagnosticEnvelope`）

```json
{
  "error": {
    "code": "ERR_GATE_G1_DISALLOWED_IMPORT",
    "message": "Synthesized module imports disallowed package 'fs/promises' outside host allowlist.",
    "traceId": "trc_9f8e7d6c5b4a",
    "sessionId": "ses_01JXYZ...",
    "revision": 2,
    "jobId": "job_01JXYZ...",
    "ownerModule": "M5.Synthesizer",
    "detectedBy": "M6.GateG1",
    "faultDomain": "compat_or_synth",
    "retryable": true,
    "targetRef": {
      "nodeId": "node_hero_pricing_02",
      "componentId": "pricing-matrix@1.4.0",
      "file": "virtual:/src/sections/Pricing.tsx",
      "line": 14,
      "gateId": "G1"
    },
    "suggestedAction": {
      "forAgent": "wait_auto_backtrack_or_retry_with_strict_stack",
      "forEngineer": "检查 packages/composer 中 Stack Baseline 的依赖白名单提示词与 06 工程化代码生成模板，并核查 pricing-matrix@1.4.0 的传递依赖闭包声明。",
      "replayCmd": "pnpm replay:trace trc_9f8e7d6c5b4a"
    }
  }
}
```

### 2. 全链路故障快速指路手册（Fault Triage & Fix Playbook）

| 典型故障现象 | 错误码示例 | 唯一责任模块 | 责任归属域 (`faultDomain`) | 外部 Agent 自动动作 | 平台研发直接去哪改（精准指路） |
| :--- | :--- | :--- | :--- | :--- | :--- |
| API 鉴权失败 / 越权 Namespace / 触发防拖库或暴露上限 | `ERR_GW_UNAUTHORIZED` / `ERR_GW_EXPOSURE_CAP` | **M1** | `caller_input` | 停止重试，缩小查询范围或申请配额 | `packages/server` 鉴权中间件、租户策略配置与 `AntiScrapingGuard` |
| 搜索结果不准、找不到合适中文意图组件或宿主栈误判 | `ERR_DISC_NO_MATCH` / `ERR_DISC_HOST_PARSE` | **M2** | `host_context` / `discovery` | 补充明确交互关键词或显式传入 `preferredStack` | `packages/core` 双语分词/混合检索权重、宿主上下文解析器 |
| 多轮微调并发覆盖冲突或目标 `nodeId` 不存在 | `ERR_IR_REVISION_CONFLICT` / `ERR_IR_NODE_NOT_FOUND` | **M3** | `caller_input` | 拉取 `GET /v1/sessions/:id` 获取最新 `revision` 与节点树后重发 `/patch` | `packages/core` Session 状态机与 UI IR 节点映射器 |
| 页面信息架构混乱、缺少关键状态或选错组件置信度路由 | `ERR_PLAN_SKILL_VIOLATION` / `ERR_PLAN_BUDGET_EXCEEDED` | **M4** | `planner_skill` | 放宽或明确布局/性能预算后重试 | `packages/composer` Plane A 规划器与对应可执行设计技能版本（跑 Golden Eval 验证） |
| 跨库 CSS/Tailwind/动效库打架（样式错乱或依赖冲突） | `ERR_SYNTH_COMPAT_CONFLICT` | **M5** | `compat_or_synth` | 自动触发换用兼容备选组件或降级单栈 | `packages/composer` **04 兼容契约求解器** 规则矩阵，以及对应资产在 M8 的兼容声明 |
| 沙箱编译失败、引用未声明依赖或尝试读取本地文件 | `ERR_GATE_G1_COMPILE_FAIL` / `ERR_GATE_G1_DISALLOWED_IMPORT` | **M6** 检测 → **M5** 负责 | `compat_or_synth` | 等待系统定向回退 `06` 自动修复（≤3 轮） | `packages/composer` 06 代码生成与 Stack Baseline；若是白名单漏配则改 `packages/sandbox` 依赖白名单 |
| 预览中出现母组件内部注释、路径或高危 XSS 脚本 | `ERR_GATE_G2_VAULT_LEAK` / `ERR_GATE_G2_UNSAFE_SCRIPT` | **M6** 阻断 → **M5/M7** 负责 | `security_boundary` | 阻断交付，不得绕过 | `packages/composer` 合成剥离器 + `packages/server` AST 脱敏导出器（加安全回归单测） |
| 真实页面文字截断、元素遮挡、对比度过低或视觉粗糙 | `ERR_GATE_G3_DOM_OVERFLOW` / `ERR_GATE_G3_VLM_REJECT` | **M6** 检测 → **M4/M5** 负责 | `visual_quality` | 等待 Tier 2 `gate.refined` 补丁或按 `targetRef.nodeId` 发 `/patch` | 按 `targetRef.componentId` 查母组件响应式规则，或调整 M4 布局设计技能与 M6 G3 视觉自审 rubric |
| 点击无效、表单校验缺失、键盘无法聚焦或性能超预算 | `ERR_GATE_G4_INTERACTION_FAIL` / `ERR_GATE_G5_PERF_BUDGET` | **M6** 检测 → **M5/M8** 负责 | `interaction_or_perf` | 切换低动效预算或换用轻量组件 | 若单次生成代码缺陷改 `M5`；若该母组件持续超预算则改 **M8** 性能画像并降低检索健康分 |
| 某母组件反复导致回退失败或许可证不合规 | `ERR_ASSET_DEFECTIVE_COMPONENT` / `ERR_ASSET_LICENSE_BLOCKED` | **M8** | `asset_defect` | 自动回退 `03` 切换备选组件，对调用方透明兜底 | `packages/ingest` 离线准入闸门与统一资产金库下架/降级该组件（Tier 1 → Tier 2/隔离） |
| 预览链接打不开、过期或 Level-2 导出无权限/水印失败 | `ERR_DELIV_TICKET_EXPIRED` / `ERR_DELIV_EXPORT_FORBIDDEN` | **M7** | `delivery_policy` | 重新申请签名票据或降级为 Level 1 预览交付 | `packages/server` HMAC 签发器、独立预览子域网关配置或租户 Level-2 白名单策略 |

---

## 与现有 Monorepo 的平滑演进路径（现状 → V3）

为了把 V3 架构直接落到当前仓库（`packages/{schema,core,ingest,composer,server,sdk,studio}`）且不推倒重来，建议按以下高内聚分期推进：

1. **Phase 1 · 守住安全底线与高内聚模块切分（P0 必做）**
   - 在 `@uiux-agent/schema` 中定义 `DiagnosticEnvelope` 与 `M1~M8` 标准错误码枚举。
   - 补齐 M1 网关安全漏洞：去除默认硬编码密钥、对 `/generate` 强制执行暴露上限、增加预览页严格 CSP 与独立子域隔离。
   - 从 `packages/composer` 抽离独立沙箱打包器（禁用 `resolveDir: process.cwd()`，强制虚拟 FS + `onResolve` 白名单），并将 Level-2 正则脱敏升级为 AST 级清理验证。
2. **Phase 2 · 统一资产底座（M8）与有状态会话协议（M3）**
   - 打通 `style-library/catalog.sqlite` 与 `data/registry.sqlite`，落地离线准入闸门（AST 传递依赖闭包、许可核查、Tier 1/2 分级）。
   - 在 `packages/server` 与 `packages/core` 中新增 `/v1/sessions`、`/generate`、`/patch`、`baseRevision` 乐观锁、UI IR 持久化与 SSE `/v1/jobs/:jobId/events`。
3. **Phase 3 · 开放 SDK V3 与跨生态 Tool Adapters（Zone 1）**
   - 升级 `packages/sdk` 为 `UiuxCloudClientV3`（强类型会话管理 + SSE 订阅 + `Idempotency-Key` 自动注入 + 结构化 `UiuxApiError` 诊断透传）。
   - 交付 `@uiux-agent/mcp`、OpenAI/Anthropic Tool Packs 与客户端宿主上下文采集器。
4. **Phase 4 · 分级质量门禁（M6）与黄金评测（M8）**
   - 接入无头浏览器池执行 G3（DOM + VLM 视觉自审）、G4（真实交互/A11y）、G5（实测性能反哺画像），上线定向回退熔断与离线 Golden UIUX Eval CI。

---

## 核心产品与工程原则（V3）

1. **接口即产品，任意 Agent 无缝接入**：一切核心能力通过稳定、版本化、强类型的在线 SDK/API 暴露，零厂商绑定。
2. **高内聚分域（M1~M8）与故障秒级指路**：每个模块单一职责、错误码带域前缀、诊断信封直指模块与复现快照，修问题不猜不扫全库。
3. **有状态 UI IR 驱动多轮局部 Patch**：通过 `nodeId + baseRevision` 乐观并发保护已确认设计，把多轮精修变成低成本确定性操作。
4. **双平面 + 隔离沙箱守住安全底线**：客户端 0 母源码、全链路暴露上限、虚拟 FS 编译白名单与独立子域预览隔离。
5. **快门禁流式预览 + 深门禁视觉精修**：兼顾外部 Agent 调用响应速度与最终产品级视觉、交互和性能体验。
6. **自研 Agent 未来亦为标准调用方**：不在底层开特权后门，用统一的公开 SDK/API 保证平台契约长期演进一致。
