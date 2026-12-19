# AGENTS.md — UIUX-Agent 项目开发规则

本项目定位为 **UIUX Cloud Platform**：一套面向任意 Agent 的高内聚云端 UIUX 能力服务与在线 SDK/API。
- **当前施工蓝图**：`docs/final-product-architecture-v4.md`（严格四层架构、MVP vs Later 裁剪、语义模块边界）
- **远期全景与协议参考**：`docs/final-product-architecture-v3.md`（完整 SDK 契约与端到端调用时序）

> **范围红线**：未来自研 Design Agent 仅作为公开 SDK 的标准调用方之一预留。除非用户明确要求，否则不要提前设计或编写自研 Design Agent 的内部编排代码。

---

## 1. 技术栈与常用命令

- **运行时与工具链**：Node `>= 24`、`pnpm@10.18.0`、TypeScript `5.8`、Vitest `3.2`、Zod `v4`、Hono、`esbuild`、`ts-morph`。
- **TypeScript 规范**：`strict: true`、`noUncheckedIndexedAccess: true`、`moduleResolution: "NodeNext"`（ESM 相对导入必须显式带 `.js` 后缀）。
- **核心校验命令**（每次提交前必须全部通过）：
  - `pnpm typecheck`：全仓类型检查
  - `pnpm test`：运行 `tests/**/*.test.ts` 全量 Vitest 测试
  - `pnpm build`：全仓编译检查（改动跨包导出时必跑）

---

## 2. 高内聚分层边界与依赖方向

跨包通信必须面向 `@uiux-agent/schema` 中的显式 Zod / TypeScript 接口契约编程，严禁跨层直连底层存储或制造循环依赖。

| 包 / 目录 | 单一核心职责 | 允许依赖的内部包 | 严禁越界行为 |
| :--- | :--- | :--- | :--- |
| `packages/schema` | 全局公开与内部数据契约、Zod Schema、错误码枚举 | 无 | 禁止引入任何运行时业务逻辑、I/O 或数据库依赖 |
| `packages/sdk` | 不可信客户端薄 SDK、Agent Tool Adapters、宿主上下文采集 | `schema` | **绝对禁止**依赖 `core`/`composer`/`ingest`/`server`，本地保持 0 母源码 |
| `packages/core` | 持久化访问（SQLite）、Plane A 检索、Session/UI IR、防拖库守卫 | `schema` | 禁止在 Plane A 查询结果中返回任何母源码或私有模板字段 |
| `packages/ingest` | 离线资产准入、AST 依赖闭包提取、许可核查与入库 | `schema`, `core` | 禁止被在线租户请求路径直接同步触发 |
| `packages/composer` | Plane A 规划与 Plane B 兼容求解/私密合成/编译打包 | `schema`, `core` | 禁止绕过兼容契约硬拼异构库；禁止在无白名单下访问宿主文件系统 |
| `packages/server` | 多租户在线 API 网关（`/v1/*`）、预览与导出交付、独立管理面（`/admin/*`，只读 traces/audit） | `schema`, `core`, `composer` | 禁止在路由层堆砌复杂业务算法；禁止路由直连 Store/Retriever（经 `core` 的 `DiscoveryService` 等 Layer 3 服务）；禁止在线触发 `ingest`（只走离线 CLI）；管理面与租户面必须保持独立鉴权 |
| `packages/studio` | 内部组件图库与交互预览调试台 | `schema`, `core`, `composer` | 禁止作为多租户公网服务直接暴露；预览必须严格沙箱隔离 |
| `tests/` | 单元测试、安全防泄露测试、端到端集成测试 | 按需引用 workspace 包 | 禁止写依赖外部公网或不稳定状态的脆弱测试 |

---

## 3. 核心工程原则

1. **高内聚、单一职责（SRP）**：一个文件、类或函数只负责一件事、只因一个原因修改。单文件膨胀（如超过 ~400 行）或承担多职责时，优先按职责拆分。
2. **KISS（保持简单）**：用最简单直接且清晰的实现解决问题，禁止为了“架构好看”堆砌多层抽象、无意义的 Factory/Strategy/Manager 包装类。
3. **YAGNI（不做未来假设）**：只写当前已确认任务需要的代码。不要顺手提前实现尚未排期的功能（如提前写 Python SDK、计费系统、分布式集群或未要求的配置项）。
4. **适度 DRY**：同一业务规则或安全校验只维护一处；但两段代码只是碰巧结构相似、业务演进方向不同时，宁可分开写，不做强行抽象。
5. **面向接口编程**：先定 `packages/schema` 中的输入/输出契约与错误类型，再写具体实现，确保底层实现（存储、检索、模型、沙箱）可独立替换。

---

## 4. 故障快速指路规范（语义模块分域）

新增或改造接口、门禁与核心服务时，必须保证**出问题能直接指路该改哪一层、哪个包**，禁止吞掉异常或仅返回模糊的 `500 generation_failed`。

| 所在层 | 模块 ID | 职责范围 | 错误码前缀 | 代码归属 |
| :--- | :--- | :--- | :--- | :--- |
| Layer 2 | `GW` | 在线网关、鉴权、防拖库、检索+生成双扣暴露上限、幂等 | `ERR_GW_*` | `packages/server` (middleware / guard) |
| Layer 3 | `IR` | 有状态会话、UI IR、`baseRevision` 乐观锁、`/patch`、SSE 状态 | `ERR_IR_*` | `packages/core` (session / ui-ir) |
| Layer 3 | `DISC` | Plane A 能力发现、Tokens、宿主栈摘要解析（0 母源码） | `ERR_DISC_*` | `packages/core` (retriever) |
| Layer 3 | `PLAN` | Plane A 意图解析、蓝图规划、资产选型路由（0 母源码） | `ERR_PLAN_*` | `packages/composer` (plane-a) |
| Layer 3 | `SYNTH` | Plane B 兼容契约求解、私密合成、代码生成 | `ERR_SYNTH_*` | `packages/composer` (plane-b) |
| Layer 3 | `GATE` | 隔离执行沙箱与质量门禁（一期 G1/G2，后续 G3~G5） | `ERR_GATE_*` | `packages/composer`（后续独立 `packages/sandbox`） |
| Layer 3 | `PREV` | 专职 Level-1 只读托管预览（HMAC 票据、严格 CSP、`sandbox`） | `ERR_PREV_*` | `packages/server` (preview) |
| Layer 3 | `EXP` | 专职 Level-2 受控脱敏源码导出（白名单、AST 清洗校验） | `ERR_EXP_*` | `packages/server` (export) |
| Layer 4 | `DATA` | 在线数据访问（Repository 封装、SQLite 事务与隔离查询） | `ERR_DATA_*` | `packages/core` (store) |
| Offline | `INGEST` | 离线资产准入管道（AST 依赖闭包、许可核查、双平面落库） | `ERR_INGEST_*` | `packages/ingest` |
| Offline | `EVAL` | 离线黄金评测与反馈评分（`[Later]`，不进入在线流量） | `ERR_EVAL_*` | `evals/` |

- 所有面向外部的错误响应应包含：`code`（带语义模块前缀）、`message`、`traceId`、`ownerModule`、`faultDomain`，必要时附带 `targetRef`（如 `nodeId`/`componentId`/`gateId`）与可执行的 `suggestedAction`。

---

## 5. 安全红线（零容忍）

1. **零母源码泄露**：Plane A 接口与 `packages/sdk` 永远不得暴露母组件源码、内部依赖源码或金库元数据。
2. **禁止默认生产密钥**：服务启动时不得在生产模式回退到硬编码默认 API Key、Admin Key 或 HMAC Secret。
3. **全链路暴露上限**：防拖库暴露配额必须同时覆盖能力检索与生成/微调路径，禁止通过传 `componentIds` 绕过。
4. **打包与执行沙箱隔离**：`esbuild` 打包禁止以 `resolveDir: process.cwd()` 无限制解析宿主磁盘文件，必须使用虚拟文件系统与显式 `onResolve` 白名单。
5. **真实 AST 脱敏导出**：Level-2 导出不得仅靠正则替换就标记 `strippedVaultMetadata: true`，必须经过 AST 清理与残留校验。
6. **预览隔离与防 XSS**：预览页必须设置严格 CSP 与正确 `sandbox` 属性（严禁同时启用 `allow-scripts` 与 `allow-same-origin`），所有动态路径/文案注入 HTML 前必须转义。

---

## 6. AI 协作与开发工作流

1. **先规划、确认，再写代码**：动手改代码前，先给出本次小任务的修改范围、接口契约变化、受影响文件与测试清单，经用户确认后再实施。
2. **测试优先（Test-First）**：修 bug 或加新功能时，先在 `tests/` 编写能复现问题或验证契约的测试，再编写最小实现直至测试全部通过。
3. **小步快跑 + 每步提交**：每个 Git 提交只包含一个内聚的小目标；提交前必跑 `pnpm typecheck && pnpm test`。
4. **独立视角审查**：关键模块或安全边界改动完成后，按本规则文件逐项复核（安全红线、依赖方向、重复代码、边界错误码）。
5. **禁止破坏未提交工作**：不随意清理、回退或覆盖与当前任务无关的文件。
