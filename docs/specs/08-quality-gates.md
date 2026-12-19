# Step 8 执行单：GATE G1/G2 快门禁、结构化质量报告与有限自动修复闭环

- **对应架构**：`docs/final-product-architecture-v4.md` Layer 3 `GATE`，复用 Step 7 `PLAN → SYNTH → GATE` 主链路及 `IR`、`PREV`、`EXP`。
- **前置依赖**：Step 1~7 已合入主分支；Step 7 commit `6300db1`；全量 14 文件 / 126 用例通过。
- **开发方式**：先确认本执行单 → Test-First → 最小实现 → 全量验证 → 独立审查 → 单步提交。

---

## 1. 现状与缺口

1. **G1 已隔离编译，但故障归属不准确**：`packages/composer/src/bundler.ts` 已使用虚拟 FS 和唯一入口白名单，然而编译语法错误、被阻止 import 和空产物最终都可能变成 `500 ERR_SYNTH_FAILED`，无法直接定位 `GATE`。
2. **G2 尚未落地**：当前没有针对生成代码的危险脚本、网络外联、金库元信息、内部路径、Token 引用和基础可访问性的统一静态门禁。
3. **修复反馈不统一**：Claude 的 `vault_submit_synthesized_ui` 能返回 `compile_error`，但没有标准化 G1/G2 `gateId`、规则 ID、脱敏问题和修复建议，也没有明确的最大尝试次数及最终熔断错误。
4. **成功响应缺少质量证据**：调用方无法知道本次产物是否经过 G1/G2、实际尝试次数及非阻断 warning；失败时也不应返回 Artifact 或推进 Session revision。

---

## 2. 目标与非目标

### 本步必做（Scope）

1. **统一 Tier-1 快门禁入口（`packages/composer/src/gates/`）**：
   - 新增 `runTier1Gates(output, tokens, options?)`：先执行 G2 静态检查，再复用现有 G1 虚拟 FS esbuild 编译；成功返回 `{ bundle, report }`，失败抛出结构化 `ComposerError`（`ownerModule: "GATE"`）。
   - G1 保持现有虚拟 FS、`onResolve` 白名单、CSP、HTML 转义与零宿主磁盘解析，不另起一套编译器。
   - 所有门禁 issue 只包含 `gateId`、`ruleId`、安全消息、`targetRef` 与修复建议，**不包含源码片段、完整内部路径、堆栈或金库内容**。

2. **G1 精准诊断与产物阻断**：
   - 虚拟沙箱阻止 import → `ERR_GATE_G1_DISALLOWED_IMPORT`。
   - TypeScript/CSS 编译失败、空 JS 产物 → `ERR_GATE_G1_COMPILE_FAIL`。
   - 所有失败发生在 Artifact 保存、预览票据签发、Level-2 导出和 Session `commitRevision` 之前。

3. **G2 静态安全、泄露、Token 与基础 A11y 检查**：
   - 使用 TypeScript AST 检查 `appModuleTs` 和 `specializedPageTsx`，字符串字面量与 CSS 分别检查，避免只靠全局正则误报注释或标识符。
   - **危险脚本 / 外联（阻断）**：`eval`、`Function` 构造器、字符串形式的 `setTimeout/setInterval`、动态 `import()`、`fetch`、XHR、WebSocket、EventSource、`sendBeacon`、`document.write`、动态创建 `<script>`、cookie/storage 访问、`javascript:` URL 和字符串 HTML 中的 inline event handler。
   - **金库与内部路径泄露（阻断）**：`@vault`、`@sourceRepo`、`extensionGuide`、`VAULT_PROPRIETARY_*`、Windows 用户路径及常见 Unix 私有绝对路径。公开诊断不重复命中的敏感文本。
   - **CSS 安全（阻断）**：`@import`、CSS `expression(...)`、`javascript:` URL；普通 HTTPS 图片继续遵循现有 CSP，不在本步扩大为全量资源审计。
   - **Token 一致性（阻断 + 可选 warning）**：`var(--token)` 必须定义于 `DesignTokens`、当前输出 CSS，或带非空 fallback；未解析 Token 返回 `ERR_GATE_G2_TOKEN_VIOLATION`。不把所有 hex/rgba 一律视为错误，避免与现有主题实现冲突。
   - **基础静态 A11y（阻断）**：只对可静态提取的 HTML/JSX 检查 `<img>` 缺少 `alt`、非隐藏 `<input>` 缺少可访问名称、`href="javascript:..."`、`target="_blank"` 缺少 `rel=noopener/noreferrer`。动态 DOM 无法证明时记录 warning，不声称完成浏览器级 A11y 验证。

4. **复用 Claude 提交循环做有限自修复**：
   - `vault_submit_synthesized_ui` 的统一顺序：Schema → Step 7 Blueprint/Patch Integrity → G2 → G1。
   - 每次候选提交返回结构化 `gate_error` / `compile_error`；Claude 可在当前 tool runner 内修正并重新提交。
   - 默认最多 **3 次门禁候选尝试**（首次 + 2 次修正），同时仍受 `maxIterations` 限制；禁止无限重试或另起模型编排。
   - 达到上限仍失败时，使用最后一个 G1/G2 具体错误码熔断，响应附带脱敏 `issues` 与 `attempts`；Artifact 不保存、Session revision 不推进、原预览保持不变。
   - Deterministic Composer 不伪装成 LLM 自修复：其输出必须通过相同门禁，失败直接返回对应 `GATE` 错误，由代码回归测试定位生成器缺陷。

5. **零源码质量报告与公开契约**：
   - 新增 `QualityReport` / `QualityIssue` Schema；成功响应增加可选 `quality`：`status`、`attempts`、错误/警告计数、脱敏 issues 和通过的 gate IDs。
   - `/v1/generate`、Session `/generate` 与 `/patch` 共用同一报告投影；SDK 通过现有 `GenerateUiResponseSchema` 自动支持。
   - 保持所有新增响应字段可选，旧调用方和既有测试不被迫修改。

### 本步明确不做（YAGNI 非目标）

- 不做 G3 DOM 几何/VLM 视觉自审、G4 真实浏览器交互、G5 性能/合规深门禁。
- 不引入无头浏览器、Worker 集群、后台 Job、SSE（Step 9）、多模型路由或独立 Design Agent。
- 不重写 Step 7 Patch 完整性规则，不放宽其 fail-closed 约束。
- 不扫描私有母组件源码作为公开检查内容；G2 只扫描待交付的合成输出。

---

## 3. 门禁契约与错误码

### 3.1 `QualityReport`（`packages/schema/src/quality.ts`）

```ts
export const QualityGateIdSchema = z.enum(["G1", "G2"]);

export const QualityIssueSchema = z.object({
  gateId: QualityGateIdSchema,
  ruleId: z.string().min(1),
  severity: z.enum(["error", "warning"]),
  message: z.string().min(1),
  targetRef: DiagnosticTargetRefSchema.optional(),
  suggestedAction: z.string().min(1).optional(),
});

export const QualityReportSchema = z.object({
  status: z.literal("passed"),
  passedGateIds: z.array(QualityGateIdSchema),
  attempts: z.number().int().positive(),
  errorCount: z.literal(0),
  warningCount: z.number().int().nonnegative(),
  issues: z.array(QualityIssueSchema),
});
```

失败报告不进入成功响应，而是进入对应 `DiagnosticEnvelope.issues`；公开 message 不带候选源码。

### 3.2 增量错误码

| 场景 | HTTP | `code` | `ownerModule` | `faultDomain` |
| :--- | :---: | :--- | :--- | :--- |
| G1 引用被虚拟 FS 白名单拒绝 | 422 | `ERR_GATE_G1_DISALLOWED_IMPORT` | `GATE` | `security_boundary` |
| G1 TS/CSS 编译失败或空产物 | 422 | `ERR_GATE_G1_COMPILE_FAIL` | `GATE` | `quality_gate` |
| G2 危险脚本、外联或动态 script | 422 | `ERR_GATE_G2_UNSAFE_SCRIPT` | `GATE` | `security_boundary` |
| G2 金库标记或私有路径残留 | 422 | `ERR_GATE_G2_VAULT_LEAK` | `GATE` | `security_boundary` |
| G2 未解析 Token 引用 | 422 | `ERR_GATE_G2_TOKEN_VIOLATION` | `GATE` | `quality_gate` |
| G2 可静态证明的 A11y 违规 | 422 | `ERR_GATE_G2_A11Y_VIOLATION` | `GATE` | `quality_gate` |

`DiagnosticTargetRefSchema` 增加可选 `gateId`、`ruleId`，保持已有 `namespace`、`nodeId`、`componentId` 等字段。

### 3.3 成功响应投影

```ts
quality?: {
  status: "passed";
  passedGateIds: ["G2", "G1"];
  attempts: number;
  errorCount: 0;
  warningCount: number;
  issues: QualityIssue[];
}
```

---

## 4. 调用时序

```text
SYNTH candidate
  → Schema validation
  → Blueprint / Patch Integrity (Step 7)
  → G2 AST + CSS + Token + static A11y
  → G1 virtual FS esbuild + CSS compile
  → QualityReport
  → actual exposure post-check
  → EXP sanitize (if Level-2)
  → Session commitRevision / Artifact save / PREV ticket
```

- 任一阶段失败均不得保存 Artifact；Session 沿用现有 compensation / idempotency / crash recovery。
- Claude 候选失败只把脱敏门禁问题反馈给模型修正；公开错误不包含候选代码。

---

## 5. 受影响文件清单

| 文件 | 变更类型 | 单一职责 |
| :--- | :--- | :--- |
| `packages/schema/src/quality.ts` | 新增 | `QualityReport`、`QualityIssue`、Gate ID 契约 |
| `packages/schema/src/generation.ts` | 修改 | `GenerateUiResponseSchema.quality` 可选投影 |
| `packages/schema/src/diagnostics.ts` | 修改 | GATE 错误码、故障域、`gateId/ruleId` targetRef |
| `packages/schema/src/index.ts` | 修改 | 导出 quality 契约 |
| `packages/composer/src/gates/static-g2.ts` | 新增 | G2 TypeScript AST、安全、泄露与 CSS 规则 |
| `packages/composer/src/gates/markup-a11y.ts` | 新增 | 静态 HTML/JSX 基础 A11y 检查 |
| `packages/composer/src/gates/token-check.ts` | 新增 | CSS Token 定义与引用校验 |
| `packages/composer/src/gates/run-tier1.ts` | 新增 | G2 → G1 编排、报告和尝试次数 |
| `packages/composer/src/bundler.ts` | 修改 | G1 结构化错误映射，保持虚拟 FS 与 CSP 不变 |
| `packages/composer/src/errors.ts` | 修改 | 支持 `GATE` owner 与新错误码 |
| `packages/composer/src/types.ts` | 修改 | `ComposeResult.quality` |
| `packages/composer/src/plane-b/claude-synth.ts` | 修改 | 接入统一门禁、候选修复反馈和最多 3 次尝试 |
| `packages/composer/src/plane-b/deterministic-synth.ts` | 修改 | 接入统一门禁并返回报告 |
| `packages/server/src/generation-service.ts` | 修改 | 成功响应质量投影；继续复用 ComposerError 映射 |
| `packages/composer/src/index.ts` | 修改 | 导出门禁接口 |
| `tests/quality-gates.test.ts` | 新增 | Step 8 Test-First 门禁、修复、回滚、防泄露测试 |
| `docs/specs/08-quality-gates.md` | 本文件 | Step 8 执行单与验收清单 |

---

## 6. Test-First 验收清单

1. **G1 精准错误**：未允许 import 返回 `ERR_GATE_G1_DISALLOWED_IMPORT`；TS/CSS 语法错误和空产物返回 `ERR_GATE_G1_COMPILE_FAIL`，均为 `ownerModule: GATE` 且无 Artifact。
2. **G2 危险脚本与外联**：逐项覆盖 `eval`、`Function`、`fetch`、WebSocket、动态 import/script、字符串定时器、cookie/storage、inline handler 和 `javascript:`，返回 `ERR_GATE_G2_UNSAFE_SCRIPT`。
3. **G2 防泄露**：候选包含 vault 标记、Windows/Unix 私有路径时返回 `ERR_GATE_G2_VAULT_LEAK`；公开响应不得回显敏感源码或路径。
4. **Token 门禁**：未定义且无 fallback 的 `var(--missing)` 被阻断；DesignTokens、本地 `:root` 定义和 fallback 可通过；现有确定性输出无需放宽规则即可通过。
5. **A11y 门禁**：静态 img/input/链接违规被阻断；合法 label/alt/rel 通过；动态 DOM 只给 warning，不宣称 G4。
6. **Claude 自修复成功**：第一次候选触发 G2，工具返回脱敏 `gate_error`；第二次修正后 G2+G1 通过，`quality.attempts = 2`，公开响应零源码。
7. **Claude 修复熔断**：连续 3 次候选失败返回最后一个具体 GATE 错误，`issues` 脱敏、无 Artifact，无第 4 次门禁执行。
8. **Generate 与 Patch 回滚**：无状态生成不保存 Artifact；Session generate/patch 不推进 revision、不覆盖旧预览，幂等 pending 可安全重试。
9. **Deterministic 同门禁**：正常 generate/patch/specialized-export 通过并返回质量报告；注入不安全生成器时直接失败，不伪造 LLM 修复。
10. **全量回归**：`pnpm build`、`pnpm typecheck`、`pnpm test` 全部通过；独立安全与分层审查后单步提交。
