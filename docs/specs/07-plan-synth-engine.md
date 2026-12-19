# Step 7 执行单：核心生成大脑设计 — PLAN 体验规划、SYNTH 兼容求解与双轨局部 Patch

- **对应架构**：`docs/final-product-architecture-v4.md` Layer 3 核心业务层 `PLAN`（Plane A 零源码规划）+ `SYNTH`（Plane B 兼容契约求解与私密合成）+ `IR`（富语义 UI IR 与真实 `/patch`）。
- **前置依赖**：Step 1~6 已完成并合入主分支（底座安全红线、虚拟沙箱 G1、AST 脱敏导出、托管预览隔离、有状态会话闭环、`style-library` 离线准入管道均已落地，115 个测试全绿）。
- **阶段定位**：Phase 2（核心产品功能设计）第一步。
- **开发方式**：先确认本规格单 → Test-First（先写失败测试 → 最小内聚实现 → 全量验证 → 独立视角审查 → 单步提交）。

---

## 1. 现状盘点与核心缺口

盘点 `packages/composer/src/claude-composer.ts`、`packages/schema/src/{generation,session,diagnostics}.ts` 与 `packages/server/src/{generation-service,session-service}.ts` 后，当前存在 5 个核心缺口：

1. **Plane A 规划与 Plane B 合成混在单文件中，未物理隔离**：
   - `ClaudeUiComposer` 与 `DeterministicTemplateComposer` 共处于 542 行的 `packages/composer/src/claude-composer.ts`。
   - `ClaudeUiComposer.compose()` 没有显式的 Plane A 规划阶段，直接把检索工具与 `vault_read_component_bundle` 混在同一轮模型循环里自由发挥，缺少结构化 `UiBlueprint` 与 `reuse / extend / create` 路由决策。
2. **缺少 Plane B 兼容契约求解器（Compatibility Solver）**：
   - 当前合成前直接拿 `targetIds` 读取私有金库，不校验资产是否存在、是否存在跨框架混拼（如 `react-tsx` 与 `vue-sfc`）、样式系统冲突或动效运行时冲突。
   - 随着 Step 6 接入多来源多框架的 `style-library` 目录，缺少兼容求解会导致静默丢弃或硬拼出坏页面。
3. **UI IR 语义过薄，无法表达页面结构与局部设计指令**：
   - 当前 `UiIrNode` 仅有 `{ nodeId, componentId, title, summary }`，缺少布局区域（`region`）、路由策略（`strategy`）、变体（`variant`）与节点指令（`instructions`）。
   - `DeterministicTemplateComposer` 仍把所有组件渲染成千篇一律的平铺卡片列表，未按页面蓝图（`layoutArchetype` / `region`）组织布局，也未在 DOM 中输出稳定的节点锚点（`data-uiux-node`）。
4. **多轮 `/patch` 在 Claude 模式下被硬禁用**：
   - `packages/server/src/session-service.ts:549-552` 硬编码拒绝所有 `composer.mode !== "deterministic"` 的 `/patch` 请求（返回 `ERR_IR_PATCH_UNSUPPORTED`）。
   - `UiComposerEngine` 缺少 `patchNode` 契约，Session 存储未保留上一次内部合成输出用于局部微调，也没有校验“非目标节点不被静默篡改”的守卫。
5. **规划与兼容错误码缺失，故障指路粒度不足**：
   - `packages/schema/src/diagnostics.ts` 中 `PLAN` 错误码为 0 个，`SYNTH` 仅有笼统的 `ERR_SYNTH_FAILED`；`generation-service.ts` 将所有 composer 异常统一吞为 `500 ERR_SYNTH_FAILED`，无法区分资产不存在、框架冲突、蓝图非法或局部 Patch 越界破坏。

---

## 2. 目标与非目标

### 本步必做（Scope）

1. **共享契约扩展（`packages/schema`，100% 向后兼容）**：
   - 新增 `packages/schema/src/blueprint.ts`：定义 `UiBlueprint`、`BlueprintNode`、`NodeRoutingStrategy`（`reuse | extend | create`）、`BlueprintRegion`、`LayoutArchetype`、`CompatibilityIssue`、`CompatibilityResolution`。
   - 向后兼容扩展 `UiIrNodeSchema`、`UiIrSchema`、`NodeOverrideSchema`、`SessionPatchChangesSchema`、`GenerateUiResponseSchema`（所有新增字段均为可选，不破坏既有 115 个测试与调用方）。
   - 扩展 `DiagnosticCodeSchema` 与 `FaultDomainSchema`，补齐 `ERR_PLAN_*` 与 `ERR_SYNTH_*` 精准语义错误码。
2. **拆分 `packages/composer` 为高内聚双平面模块（SRP，单文件 ≤ ~400 行）**：
   - `plane-a/planner.ts`（`PLAN`）：编译期只接受只读 Plane A 接口（物理隔离 `private_vault`），提供 `DeterministicPlanner` 与 `ClaudePlanner`，产出 `UiBlueprint`。
   - `plane-b/compat-solver.ts`（`SYNTH` 兼容求解器）：独立于 Planner 输出预先校验全部显式资产，避免模型遗漏或替换指定 ID；校验资产存在性、框架一致性、样式系统协调与动效冲突；自动选型支持同类别备选替换或降级，显式传参硬冲突返回 `ERR_SYNTH_COMPAT_CONFLICT` / `ERR_SYNTH_ASSET_NOT_FOUND`。Hosted HTML 混用与 ID 顺序无关。
   - `plane-b/synth-engine.ts`（`SYNTH` 合成执行器）：升级确定性合成器为蓝图驱动渲染（支持 `layoutArchetype`、`region`、`variant`、`instructions`、`data-uiux-node` 锚点及 `create` 节点）；升级 Claude 合成器以蓝图 + 求解后依赖闭包驱动，并支持 `patchNode`。
   - `plane-b/static-markup.ts` + `plane-b/patch-guard.ts`（局部 Patch 完整性守卫）：通过 TypeScript AST 仅提取实际静态赋值给 `innerHTML` 的节点 fragment，重复/可变词法绑定不做猜测，注释或无关字符串中的锚点无效；逐字比较非目标 DOM 与 capability 元数据，并要求目标 fragment 之外的页面 DOM、可执行代码和字符串保持不变；共享 CSS 必须不变，Level-2 TSX 只允许目标 JSX 子树同步变化，目标预览必须实际生效，no-op 不得伪造成功，无法证明时 fail-closed。
   - `errors.ts`：统一结构化 `ComposerError`，承载 `ownerModule`、`code`、`faultDomain`、`httpStatus`、`targetRef`、`suggestedAction`。
   - `claude-composer.ts`：瘦身为薄门面，保持 `UiComposerEngine`、`ClaudeUiComposer`、`DeterministicTemplateComposer` 既有导出签名不变。
3. **打通真实双轨 `/patch` 与内部状态持久化（`packages/core` + `packages/server`）**：
   - `packages/core/src/session-store.ts`：在 `design_sessions` 表增加内部列 `last_output_json`（平滑兼容旧表迁移），仅用于服务内 `/patch` 增量参考，**绝不通过 `GET /v1/sessions/:id` 暴露给客户端**。
   - `packages/server/src/generation-service.ts`：精准透传 `ComposerError` 为对应的语义 `DiagnosticEnvelope` 与 HTTP 状态码，并在 `GenerateUiResponse` 中返回零源码的 `plan` 与 `compatibility` 决策摘要。
   - `packages/server/src/session-service.ts`：解除 `mode !== "deterministic"` 的 `/patch` 硬限制，支持经由 `composer.patchNode(...)` 执行双轨局部微调，并用 `blueprint` 构建富语义 `UiIr`。
4. **SDK 契约自动对齐（`packages/sdk`）**：
   - `packages/sdk/src/claude-tools.ts` 与 `client.ts` 已直接复用 `@uiux-agent/schema` 中的 `SessionPatchChangesSchema`、`NodeOverrideSchema`、`GenerateUiResponse` 等，本步确保 `variant` / `instructions` 在 SDK Session Patch 工具中透传且保持零母源码。

### 本步明确不做（YAGNI 非目标）

- 不实现 `GATE` G2 静态安全/Token/无障碍深度扫描与自动自修复重试环（排在 **Step 8**）。
- 不实现宿主项目栈自动采集（`HostContext`）与 SSE 流式阶段推送（排在 **Step 9**）。
- 不执行 `style-library` 全量 2 万条灌库或引入多模型分层路由（排在 **Step 10 / Later**）。
- 不编写任何自研 Design Agent 内部编排代码。

---

## 3. 核心架构与数据流

```text
GenerateUiRequest / SessionPatchRequest
  │
  ▼  Layer 2 (GW): 鉴权 · Namespace · 限流 · 请求级暴露上限校验
  │
  ▼  Layer 3 (PLAN · Plane A 零母源码): packages/composer/src/plane-a/planner.ts
  │  输入: Request + PublicComponentContract[] + DesignTokens (类型层面禁止读 Vault)
  │  输出: UiBlueprint { layoutArchetype, targetFramework, nodes[region, strategy, componentId, ...] }
  │
  ▼  Layer 3 (SYNTH · 兼容求解): packages/composer/src/plane-b/compat-solver.ts
  │  校验: 资产存在性 · 框架冲突 · 样式协调 · 动效约束
  │  行为: 显式硬冲突 → ERR_SYNTH_ASSET_NOT_FOUND / ERR_SYNTH_COMPAT_CONFLICT
  │        自动选型冲突 → 备选资产替换或降级 create + warnings
  │
  ▼  Layer 3 (SYNTH · 私密合成 / 双轨 Patch): packages/composer/src/plane-b/synth-engine.ts
  │  读取: 仅求解通过后的 componentIds 的 Plane B PrivateBundleClosure
  │  输出: SynthesizedUiOutput (含 data-uiux-node 锚点)
  │        Patch 模式额外经 patch-guard.ts 校验非目标节点完整性 → 违规则 ERR_SYNTH_PATCH_INTEGRITY
  │
  ▼  Layer 3 (GATE G1): bundler.ts 虚拟 FS 白名单 esbuild 编译
  │
  ▼  Layer 2 / Layer 3 (GW / EXP / PREV / IR):
     实际暴露上限二次扣减 · AST 脱敏导出(Level-2) · 预览签名 · Session Revision 原子提交
```

---

## 4. 接口与契约设计

### 4.1 `UiBlueprint` 与 `CompatibilityResolution`（`packages/schema/src/blueprint.ts`）

```ts
export const NodeRoutingStrategySchema = z.enum(["reuse", "extend", "create"]);

export const BlueprintRegionSchema = z.enum([
  "header",
  "hero",
  "toolbar",
  "main",
  "grid",
  "detail",
  "sidebar",
  "footer",
]);

export const LayoutArchetypeSchema = z.enum([
  "landing",
  "dashboard",
  "workspace",
  "catalog",
  "form-flow",
  "custom",
]);

export const BlueprintNodeSchema = z.object({
  nodeId: z.string().min(1),
  region: BlueprintRegionSchema,
  strategy: NodeRoutingStrategySchema,
  componentId: z.string().min(1), // reuse/extend 为真实资产 ID；create 为 "custom/<slug>"
  title: z.string().min(1).max(120),
  summary: z.string().max(500),
  variant: z.string().trim().min(1).max(60).optional(),
  instructions: z.string().trim().min(1).max(600).optional(),
  rationale: z.string().min(1).max(400),
});

export const UiBlueprintSchema = z.object({
  blueprintVersion: z.literal("1.0").default("1.0"),
  title: z.string().min(1).max(120),
  intentSummary: z.string().min(1).max(500),
  targetFramework: ComponentFrameworkSchema,
  layoutArchetype: LayoutArchetypeSchema,
  nodes: z.array(BlueprintNodeSchema).min(1).max(6),
});

export const CompatibilityIssueCodeSchema = z.enum([
  "MISSING_ASSET",
  "FRAMEWORK_MISMATCH",
  "STYLE_CONFLICT",
  "MOTION_CONFLICT",
  "EXCEEDS_NODE_LIMIT",
]);

export const CompatibilityIssueSchema = z.object({
  severity: z.enum(["error", "warning"]),
  code: CompatibilityIssueCodeSchema,
  nodeIds: z.array(z.string()),
  componentIds: z.array(z.string()),
  message: z.string(),
  resolution: z.string().optional(),
});

export const CompatibilityResolutionSchema = z.object({
  compatible: z.boolean(),
  targetFramework: ComponentFrameworkSchema,
  selectedComponentIds: z.array(z.string()),
  replacedNodes: z.array(
    z.object({
      nodeId: z.string(),
      fromComponentId: z.string(),
      toComponentId: z.string(),
      reason: z.string(),
    }),
  ),
  issues: z.array(CompatibilityIssueSchema),
});
```

> **安全边界**：`UiBlueprint` 与 `CompatibilityResolution` 仅包含公开组件 ID、区域、策略、理由与框架/样式元信息，绝不包含任何源码路径、代码片段或金库元信息。

### 4.2 Session 与 Patch 契约向后兼容扩展（`packages/schema/src/{session,generation}.ts`）

```ts
// NodeOverrideSchema & SessionPatchChangesSchema 同步扩展：
export const NodeOverrideSchema = z.object({
  title: z.string().trim().min(1).max(120).optional(),
  summary: z.string().trim().min(1).max(500).optional(),
  variant: z.string().trim().min(1).max(60).optional(),
  instructions: z.string().trim().min(1).max(600).optional(),
});

// SessionPatchChangesSchema: 至少提供 title / summary / variant / instructions 之一

// UiIrNodeSchema 保持原有 4 字段必填，新增 4 个可选富语义字段：
export const UiIrNodeSchema = z.object({
  nodeId: z.string().min(1),
  componentId: z.string().min(1),
  title: z.string().min(1),
  summary: z.string(),
  region: BlueprintRegionSchema.optional(),
  strategy: NodeRoutingStrategySchema.optional(),
  variant: z.string().optional(),
  instructions: z.string().optional(),
});

// UiIrSchema 新增可选页面级字段：
export const UiIrSchema = z.object({
  layoutArchetype: LayoutArchetypeSchema.optional(),
  targetFramework: ComponentFrameworkSchema.optional(),
  nodes: z.array(UiIrNodeSchema),
});

// GenerateUiResponseSchema 新增可选零源码决策摘要：
plan?: {
  layoutArchetype: LayoutArchetype;
  targetFramework: ComponentFramework;
  nodes: Array<{
    nodeId: string;
    region: BlueprintRegion;
    strategy: NodeRoutingStrategy;
    componentId: string;
    rationale: string;
  }>;
};
compatibility?: {
  compatible: boolean;
  warningsCount: number;
  replacedCount: number;
  issues: CompatibilityIssue[];
};
```

### 4.3 新增语义错误码与 HTTP 映射（`packages/schema/src/diagnostics.ts`）

| 错误码 | `ownerModule` | `faultDomain` | HTTP | 触发场景与排障指路 |
| :--- | :--- | :--- | :--- | :--- |
| `ERR_PLAN_EMPTY_CATALOG` | `PLAN` | `planning` | `422` | 命名空间下无匹配可用资产且请求要求严格复用 |
| `ERR_PLAN_INVALID_BLUEPRINT` | `PLAN` | `planning` | `500` | Planner 产出无法通过 `UiBlueprintSchema` 校验 |
| `ERR_SYNTH_ASSET_NOT_FOUND` | `SYNTH` | `compatibility` | `404` | 调用方显式指定的 `componentIds` 中存在未入库组件 |
| `ERR_SYNTH_COMPAT_CONFLICT` | `SYNTH` | `compatibility` | `422` | 显式指定的多个资产存在不可化解的框架/导出模式硬冲突 |
| `ERR_SYNTH_PATCH_INTEGRITY` | `SYNTH` | `synthesis` | `422` | 局部 Patch 产物缺失节点锚点或越界篡改非目标节点 |

### 4.4 `PlaneAReadOnlyCatalog` 物理隔离接口（`packages/composer/src/plane-a/planner.ts`）

```ts
export interface PlaneAReadOnlyCatalog {
  searchCapabilities(query: string, limit: number): Promise<PublicComponentContract[]>;
  getPublicContractsByIds(ids: string[]): PublicComponentContract[];
  getDesignTokens(): DesignTokenSystem | null;
}
```

- Planner **只接收 `PlaneAReadOnlyCatalog`**，绝不接收 `RegistryStore` 实例，在 TypeScript 编译期保证 `PLAN` 层无法触碰 `getPrivateVault` / `getPrivateBundleClosure`。

### 4.5 兼容求解规则（`packages/composer/src/plane-b/compat-solver.ts`）

| 检查项 | 自动规划选出的节点 | 调用方显式传入的 `componentIds` |
| :--- | :--- | :--- |
| 资产不存在 | 记 `warning` 并降级为 `create` 节点 | 立即失败 `ERR_SYNTH_ASSET_NOT_FOUND`（指明缺失 `componentId`） |
| 框架硬冲突（如 `react-tsx` + `vue-sfc`） | 从同 `category` 的 `targetFramework` 候选池替换并记录 `replacedNodes`；无备选则降级为 `create` | 立即失败 `ERR_SYNTH_COMPAT_CONFLICT`（列出冲突框架与 `componentIds`） |
| `html-css-js` 与 `react-tsx`/`vue-sfc` 混用 | `hosted-bundle` 下允许共存并记 `warning`；`specialized-export` 下按框架硬冲突处理 | 同左 |
| `styleSystem` 混合（如 `tailwind` + `scss`） | 允许共存，记 `warning` 并由合成层生成统一 CSS 变量桥接 | 同左 |
| 重型动效冲突（`gsap` + `framer-motion` 或多个 `webgl`） | 记 `warning`，建议降级非主节点动效 | 同左 |

### 4.6 双轨 `/patch` 策略与完整性守卫（`packages/composer/src/plane-b/patch-guard.ts`）

1. **确定性快路径（Deterministic Path）**：
   - `DeterministicTemplateComposer.patchNode(...)` 始终直接沿用 `previousUiIr` 节点结构（顺序、`nodeId`、`componentId`、`region`、`strategy` 不变），仅应用目标节点的 `changes`（`title` / `summary` / `variant` / `instructions`），重新编译并通过 `patch-guard` 校验。
   - `ClaudeUiComposer.patchNode(...)`：
     - 将 `previousUiIr`、`targetNodeId`、`changes`、上一次内部产出（`previousOutput`）及**仅目标节点相关**的私有闭包提供给 Claude；
     - 每次 `vault_submit_synthesized_ui` 调用时，必须同时通过 **`validatePatchIntegrity(...)` + `compileHostedPreviewBundle(...)`**；
     - 若 `patch-guard` 报错（例如漏掉非目标节点锚点 `data-uiux-node="<id>"`、擅自删改非目标 `usedCapabilities`），把结构化修复提示返回给 Claude 在当前轮次内修正（受 `maxIterations` 约束）；超出仍不合规时抛出 `ERR_SYNTH_PATCH_INTEGRITY`，由 `session-service` 原子回滚，保持原 revision 完好。
2. **安全隔离**：
   - `last_output_json` 仅保存在 `design_sessions` 表的服务端记录 `DesignSessionRecord.lastOutput` 中；
   - `toPublicDesignSession(...)` 继续通过 `DesignSessionSchema.parse(...)` 投影，确保 `GET /v1/sessions/:id` 永远不泄露 `lastOutput`、`appModuleTs` 或任何母源码。
3. **不越权计费/暴露上限**：
   - `create` 策略节点不读取 `private_vault`，不计入 `AntiScrapingGuard` 暴露配额。真实资产与虚拟节点通过 Registry 记录和 `strategy` 区分，**不依赖 `custom/` 字符串前缀**；因此真实 `custom/*` 资产仍严格计入配额并正常读取闭包，虚拟 ID 发生碰撞时生成稳定无碰撞标识。

---

## 5. 受影响文件清单

| 文件路径 | 变更类型 | 核心职责 |
| :--- | :--- | :--- |
| `packages/schema/src/blueprint.ts` | 新增 | `UiBlueprint`、`BlueprintNode`、`CompatibilityResolution` 等契约 |
| `packages/schema/src/diagnostics.ts` | 修改 | 新增 `planning`/`compatibility` 故障域与 `ERR_PLAN_*`/`ERR_SYNTH_*` 错误码 |
| `packages/schema/src/generation.ts` | 修改 | 扩展 `NodeOverrideSchema`（`variant`/`instructions`）与 `GenerateUiResponseSchema`（`plan`/`compatibility`） |
| `packages/schema/src/session.ts` | 修改 | 扩展 `UiIrNodeSchema`、`UiIrSchema`、`SessionPatchChangesSchema`（向后兼容） |
| `packages/schema/src/index.ts` | 修改 | 导出 `blueprint.ts` |
| `packages/composer/src/errors.ts` | 新增 | 结构化 `ComposerError` |
| `packages/composer/src/plane-a/planner.ts` | 新增 | 零母源码 `DeterministicPlanner` + `ClaudePlanner` |
| `packages/composer/src/plane-b/compat-solver.ts` | 新增 | 兼容契约求解器（存在性、框架、样式、动效） |
| `packages/composer/src/plane-b/static-markup.ts` | 新增 | TypeScript AST 静态 innerHTML 与精确节点 fragment 提取，拒绝注释伪锚点 |
| `packages/composer/src/plane-b/patch-guard.ts` | 新增 | 初始 Blueprint 与局部 Patch 完整性守卫（非目标 DOM 和元数据保护） |
| `packages/composer/src/plane-b/synth-engine.ts` | 新增 | 蓝图驱动 `DeterministicSynthesizer` 与 `ClaudeSynthesizer`（含 `patchNode`） |
| `packages/composer/src/claude-composer.ts` | 修改 | 瘦身为薄门面，串联 `PLAN → CompatSolver → SYNTH → G1`，保持对外导出兼容 |
| `packages/composer/src/index.ts` | 修改 | 导出 `errors`、`plane-a`、`plane-b` 公共类型与实现 |
| `packages/core/src/session-store.ts` | 修改 | 增加内部列 `last_output_json`（平滑迁移，仅服务端内部使用） |
| `packages/server/src/generation-service.ts` | 修改 | 透传 `ComposerError` 为精准诊断信封；填充 `plan`/`compatibility`；支持 `patchContext` |
| `packages/server/src/session-service.ts` | 修改 | 解除 `Claude` 模式 `/patch` 硬限制，接入 `patchNode` 与富语义 `UiIr` 构建，持久化 `lastOutput` |
| `tests/plan-synth-engine.test.ts` | 新增 | Step 7 完整 Test-First 契约、安全、兼容与双轨 Patch 测试套件 |
| `docs/specs/07-plan-synth-engine.md` | 本文件 | Step 7 设计规格单与验收清单 |

---

## 6. Test-First 测试清单（`tests/plan-synth-engine.test.ts`）

1. **Plane A 零母源码物理隔离**：
   - 验证 `DeterministicPlanner` 与 `ClaudePlanner`（Mock Anthropic client）仅调用 `PlaneAReadOnlyCatalog`，从不触碰 `getPrivateVault` / `getPrivateBundleClosure`，产出的 `UiBlueprint` 不含任何母源码或金库字段。
2. **Blueprint 布局与路由策略**：
   - 验证不同提示词（如落地页 / 数据看板 / 工具工作台）产出合理的 `layoutArchetype`、`region` 分配与 `reuse` / `extend` / `create` 策略；无匹配资产时自动降级为 `create` 节点且仍能编译出有效交互页面。
3. **CompatSolver 兼容求解（显式硬冲突 vs 自动替换）**：
   - 显式传入不存在的 `componentIds` → `HTTP 404` + `ERR_SYNTH_ASSET_NOT_FOUND`（`ownerModule: "SYNTH"`、`targetRef.componentId`）。
   - 显式同时传入 `react-tsx` 与 `vue-sfc` 组件 → `HTTP 422` + `ERR_SYNTH_COMPAT_CONFLICT`（`ownerModule: "SYNTH"`、`faultDomain: "compatibility"`），绝不硬拼。
   - 自动规划选出异构框架资产时 → 自动替换为同 `category` 目标框架备选资产，在 `compatibility.replacedCount` 与 `issues` 中透明记录，并成功合成。
   - 样式混合 / 动效冲突 → 产出结构化 `warning` 且不阻断合理合成。
4. **蓝图驱动合成与节点锚点**：
   - 验证合成出的 HTML/JS bundle 包含每个 `UiIrNode` 对应的 `data-uiux-node="<nodeId>"` 锚点，且按 `region` / `variant` / `instructions` 真实生效（不是固定写死卡片模板）。
5. **双轨局部 `/patch` 闭环**：
   - **Deterministic 模式**：patch 目标节点的 `title` / `summary` / `variant` / `instructions`，验证仅目标节点变更、非目标节点保持原样、预览包反映变更且 revision 递增。
   - **Claude 模式（Mock client）**：解除 `ERR_IR_PATCH_UNSUPPORTED`，通过 `POST /v1/sessions/:id/patch` 调用 `ClaudeUiComposer.patchNode(...)`，成功完成局部重构并返回新 revision。
   - **Patch 完整性守卫拦截**：模拟 Claude 在 Patch 时误删非目标节点、遗漏锚点、保留锚点但篡改非目标 DOM，或仅在注释中伪造锚点，验证第一次被打回修正；模拟持续违规时返回 `HTTP 422` + `ERR_SYNTH_PATCH_INTEGRITY`，且 Session 回滚到原 revision、旧预览完好无损。连续两次成功 Patch 必须保持页面级 UI IR。
6. **零母源码与防泄露回归**：
   - 验证 `GET /v1/sessions/:id`、`/v1/generate`、`/v1/sessions/:id/generate`、`/v1/sessions/:id/patch` 响应中的 `plan`、`compatibility`、`uiIr` 均不包含 `lastOutput`、`appModuleTs` 或任何私有金库源码片段。
7. **全量回归**：
   - `pnpm build`、`pnpm typecheck` 与 `pnpm test` 全部通过（既有 115 个用例零回归 + Step 7 新增 11 个契约、安全、重复 Patch 与迁移用例全绿）。
