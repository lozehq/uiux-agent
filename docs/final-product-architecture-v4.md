# UIUX Cloud Platform · 严格四层极简施工架构 V4

![UIUX Cloud Platform 严格四层极简施工架构 V4](./final-product-architecture-v4.svg)

## 定位与与 V3 的关系

- **`V3`（`docs/final-product-architecture-v3.md`）**：作为**远期产品全景参考**（保留 SDK/API 完整调用协议、时序图与远期商业化/评测全景）。
- **`V4`（本文与 `final-product-architecture-v4.svg`）**：作为**当前工程落地与 AI 协作的唯一施工蓝图**，严格按 **SRP、KISS、YAGNI、适度 DRY、严格分层架构** 五条原则对 V3 进行去噪、拆口袋、消跳线与分期裁剪。

> **范围红线**：未来自研 Design Agent 仅作为 Layer 1 公开 SDK 的标准调用方之一预留，不享有私密直连后门，本阶段不展开其内部编排实现。

---

## V3 → V4 五大工程原则优化对照

| 原则 | V3 存在的问题 | V4 具体优化动作 |
| :--- | :--- | :--- |
| **1. 单一职责（SRP）** | `M6` 混入全局 SSE 事件流；`M7` 混杂预览、导出与反馈；`M8` 同时打包入库、存储、素材与评测；编号 `M1~M8` 排障仍需查表 | 彻底拆掉大口袋模块，改用**语义模块 ID 与独立错误前缀**：SSE 状态归 `IR`；`M7` 拆为独立的 `PREV（托管预览）` 与 `EXP（脱敏导出）`；`M8` 拆为在线 `DATA（Repository）`、离线 `INGEST（准入）`、`EVAL（评测）` |
| **2. KISS（保持简单）** | 画布高达 `1920×1760`、401 个元素、3 条绕边总线；在顶层塞入多模型分层路由等内部优化细节 | 收束至 `1920×1380`，彻底删除 3 条外围总线与模型分层细节，把元素密度降约 40%，主调用链与安全边界一眼看穿 |
| **3. YAGNI（先做必做）** | Python SDK、OAuth/RBAC、计费、无头浏览器池、VLM 自审、黄金评测与一期能力画成同等必选项 | 强制图例区分：**实线 = Phase 1 MVP（现在必做）**，**虚线 `[Later]` = 后续按需扩展（一期不写）**，防止 AI 顺手过度设计 |
| **4. 适度 DRY** | 双平面说明、回退规则、Session 职责在多处重复出现；同时预览与导出被硬揉进同一个模块 | 共享契约集中到左轨 `@uiux-agent/schema`；层内回退闭环只在 Layer 3 底部写一次；**不强行抽象**，将安全与并发特征完全不同的 `PREV` 与 `EXP` 独立分治 |
| **5. 严格分层架构** | 存在 3 处跨层跳线（Zone 5 直连 Zone 2、Zone 4B 旁路直插 Zone 3、Zone 3/4 上下失真） | 重构为**严格四层相邻通信**：`L1 接入 → L2 网关 → L3 并列业务 → L4 在线数据访问`，**0 跨层跳线**；多轮 `/patch` 统一经 `L1 → L2` 进入；离线管道物理隔离于 Layer 4 之下，只离线更新存储底座 |

---

## 严格四层依赖约束（仅相邻层交互）

```text
@uiux-agent/schema（左轨共享契约：Zod Schema · DiagnosticEnvelope · Repository 接口 · 零运行时依赖）
    │
    ▼  所有层面向 schema 接口编程，禁止跨层直连底层实现
Layer 1 · 接入层（packages/sdk）
    │  仅通过 HTTPS /v1/*（含 /patch）与 SSE 调用 Layer 2；客户端本地 0 母源码
    ▼
Layer 2 · 接口网关层（packages/server 路由与护栏）
    │  只管鉴权、Namespace 隔离、防拖库/全链路暴露上限、幂等、诊断信封封装；不含业务逻辑，严禁直连 DB
    ▼
Layer 3 · 核心业务层（6 个按 SRP 并列的高内聚服务，仅通过 schema 契约层内协作）
    │  IR · DISC · PLAN → SYNTH · GATE · PREV · EXP
    ▼
Layer 4 · 在线数据访问层（packages/core Repository 封装）
       Session/IR 库 · Plane A 索引（0 源码） · Plane B 源码金库（仅 SYNTH 可读） · 产物与审计库
═════════════════════════════════ 在线 / 离线物理隔离边界 ═════════════════════════════════
Offline · 离线工具面（不进入在线租户请求路径）
       INGEST（packages/ingest）离线清洗落库  |  EVAL（evals/，Later）  |  Studio（packages/studio，仅内网调试）
```

---

## 语义模块边界与故障快速指路表

每个模块对应**单一职责、单一语义前缀、明确代码目录**。所有外部 4xx/5xx 响应均返回统一 `DiagnosticEnvelope`（`traceId`、`code`、`ownerModule`、`faultDomain`、`targetRef`、`suggestedAction`），出问题直接按前缀定位文件：

| 所在层 | 模块 ID | 模块名称 | 单一核心职责 | 错误码前缀 | 阶段 | 代码归属 |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **Layer 2** | `GW` | 接口网关与护栏 | API Key 鉴权、租户隔离、防拖库、检索+生成双扣暴露上限、幂等、诊断封装 | `ERR_GW_*` | MVP | `packages/server` (middleware / guard) |
| **Layer 3** | `IR` | 会话与 UI IR | Session 生命周期、Page Graph 持久化、`baseRevision` 乐观锁、`/patch`、SSE 状态 | `ERR_IR_*` | MVP | `packages/core` (session / ui-ir) |
| **Layer 3** | `DISC` | 能力发现（Plane A） | Plane A 只读检索、Taxonomy / Tokens、宿主栈摘要解析（**0 母源码**） | `ERR_DISC_*` | MVP | `packages/core` (retriever) |
| **Layer 3** | `PLAN` | Plane A 体验规划 | 意图抽取、蓝图规划、资产 ID 选型与复用/扩展/新造路由（**0 母源码**） | `ERR_PLAN_*` | MVP | `packages/composer` (plane-a) |
| **Layer 3** | `SYNTH` | Plane B 私密合成 | 兼容契约求解（防混库）、内网直读源码依赖闭包、按栈基线生成代码 | `ERR_SYNTH_*` | MVP | `packages/composer` (plane-b) |
| **Layer 3** | `GATE` | 隔离沙箱门禁 | `G1` 虚拟 FS + 白名单编译、`G2` 静态安全/Token/泄露扫描；`[Later]` G3~G5 深度门禁 | `ERR_GATE_*` | MVP + Later | `packages/composer`（后续独立 `packages/sandbox`） |
| **Layer 3** | `PREV` | 托管预览服务 | 专职只读 Level-1 预览：短时效 HMAC 票据、严格 CSP、`sandbox` 隔离防 XSS | `ERR_PREV_*` | MVP | `packages/server` (preview) |
| **Layer 3** | `EXP` | 脱敏导出服务 | 专职 Level-2 源码交付：租户导出白名单校验、AST 元信息剥离与残留验证 | `ERR_EXP_*` | MVP | `packages/server` (export) |
| **Layer 4** | `DATA` | 在线数据访问 | Repository 封装（SQLite 读写、事务、乐观锁、隔离查询），未来可平滑切换 PG | `ERR_DATA_*` | MVP | `packages/core` (store) |
| **Offline** | `INGEST` | 离线资产准入管道 | 打通 `style-library` 与云端库：AST 依赖闭包、许可核查、双平面分流落库 | `ERR_INGEST_*` | MVP | `packages/ingest` |
| **Offline** | `EVAL` | 离线黄金评测 | 发版前固定评测集回归、遥测评分聚合与资产健康分更新 | `ERR_EVAL_*` | **Later** | `evals/` |

---

## YAGNI 范围硬切分：Phase 1 MVP vs Later

为了避免过度工程化，明确划分当前施工边界：

- **Phase 1 MVP（实线模块 — 现在只写这些）**
  1. **共享契约（`@uiux-agent/schema`）**：`DiagnosticEnvelope` + 上述语义错误码枚举 + Session/Patch 契约。
  2. **安全底线加固（`GW` / `GATE` / `PREV` / `EXP`）**：禁用生产默认密钥、`/generate` 补齐暴露上限、`esbuild` 禁用 `resolveDir: process.cwd()` 改虚拟 FS + `onResolve` 白名单、Level-2 真实 AST 脱敏校验、预览响应头强制 CSP + 正确 `sandbox` + 404 HTML 转义。
  3. **最小有状态会话闭环（`IR` + 薄 TS SDK）**：`POST /v1/sessions`、`/generate`、`/patch`、`baseRevision` 乐观锁、`Idempotency-Key` 幂等，以及 `packages/sdk` 最小薄封装。
  4. **资产链路打通（`INGEST` + `DATA`）**：以离线方式把清洗校验通过的 `style-library` 资产写入双平面存储。
- **Later（虚线 `[Later]` 模块 — 当前严禁提前写代码）**
  - Python SDK、MCP/Tool Adapters、Webhook、自研 Design Agent 内部实现；
  - OAuth / RBAC、商业化计量计费；
  - 无头浏览器集群、`G3~G5` VLM 视觉自审与真实性能指标采集、多模型分层路由；
  - 独立离线黄金评测平台与遥测自动晋升池（一期先用 `Vitest` 契约与安全测试兜底）。
