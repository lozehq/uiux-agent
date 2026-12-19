# Step 1 执行单：统一故障指路信封与语义错误码（`DiagnosticEnvelope`）

- **对应架构**：`docs/final-product-architecture-v4.md`（共享契约轨 `@uiux-agent/schema` + `GW` / `DISC` / `SYNTH` / `PREV` / `EXP` / `INGEST` + `packages/sdk`）
- **开发方式**：Test-First（先写失败测试 → 最小实现 → `pnpm typecheck && pnpm test` → 独立复核 → 单步提交）

---

## 1. 目标与非目标

### 本步必做（Scope）
1. 在 `packages/schema` 定义并导出全局统一的 `OwnerModuleSchema`、`FaultDomainSchema`、`DiagnosticCodeSchema` 与 `DiagnosticEnvelopeSchema`。
2. 在 `packages/server` 接入 `traceId` 中间件（支持透传合法请求头 `x-trace-id`，否则生成 `trc_<16hex>`，所有响应统一回写 `x-trace-id` 响应头），并将 `auth.ts` 与 `app.ts` 的全部 4xx/5xx 响应（含 `notFound` 与 `onError`）统一收口到单一 `jsonDiagnostic()` 辅助函数。
3. 升级 `packages/sdk` 中的 `UiuxApiError`，自动解析服务端返回的 `DiagnosticEnvelope`（含 `code`、`traceId`、`ownerModule`、`faultDomain`、`retryable`、`targetRef`、`suggestedAction`），并对非标准旧错误响应保持降级兼容。

### 本步明确不做（YAGNI 非目标）
- **不改**密钥校验逻辑或 `/v1/generate` 暴露上限（归 Step 2）。
- **不改** `esbuild` 打包沙箱、AST 脱敏或预览 CSP/`sandbox`（归 Step 3 ~ 4）。
- **不新增** `/v1/sessions`、`/patch`、`baseRevision` 或 SSE 接口（归 Step 5）。
- **不提前枚举**未排期模块的几十个占位错误码，仅定义当前在线路径实际会触发的错误码，后续步骤按需增量追加。

---

## 2. 接口与错误码契约

### 2.1 `packages/schema/src/diagnostics.ts` 核心结构

```ts
export const OwnerModuleSchema = z.enum([
  "GW", "IR", "DISC", "PLAN", "SYNTH", "GATE", "PREV", "EXP", "DATA", "INGEST", "EVAL",
]);

export const FaultDomainSchema = z.enum([
  "auth",
  "tenant_isolation",
  "rate_limit",
  "anti_scraping",
  "request_validation",
  "routing",
  "discovery",
  "synthesis",
  "preview_auth",
  "preview_delivery",
  "delivery_policy",
  "asset_ingest",
  "internal",
]);

export const DiagnosticTargetRefSchema = z.object({
  namespace: z.string().optional(),
  artifactId: z.string().optional(),
  componentId: z.string().optional(),
  field: z.string().optional(),
  path: z.string().optional(),
});

export const DiagnosticEnvelopeSchema = z.object({
  code: DiagnosticCodeSchema,           // 语义模块错误码，如 ERR_GW_SCRAPING_BLOCKED
  error: z.string().min(1),             // 保留旧短名（如 scraping_blocked），兼容未升级的 HTTP 调用方
  message: z.string().min(1),           // 始终非空的可读说明
  traceId: z.string().min(1),           // 与响应头 x-trace-id 一致
  ownerModule: OwnerModuleSchema,       // 直接指路负责修复的 V4 模块
  faultDomain: FaultDomainSchema,       // 故障域分类
  retryable: z.boolean(),               // 调用方 Agent 是否值得重试
  targetRef: DiagnosticTargetRefSchema.optional(),
  suggestedAction: z.string().min(1).optional(),
  issues: z.array(z.unknown()).optional(), // 仅参数校验失败时附带 Zod issues
});
```

### 2.2 本步落地的语义错误码映射（覆盖 `auth.ts` 与 `app.ts` 全部错误分支）

| 触发场景 | HTTP | `code`（语义错误码） | `error`（旧短名） | `ownerModule` | `retryable` |
| :--- | :---: | :--- | :--- | :---: | :---: |
| 缺少 API Key | 401 | `ERR_GW_AUTH_MISSING` | `unauthorized` | `GW` | `false` |
| API Key 无效 | 401 | `ERR_GW_AUTH_INVALID` | `unauthorized` | `GW` | `false` |
| Admin Key 缺失或无效 | 403 | `ERR_GW_ADMIN_FORBIDDEN` | `forbidden` | `GW` | `false` |
| 请求体非合法 JSON | 400 | `ERR_GW_INVALID_JSON` | `invalid_json` | `GW` | `false` |
| 请求参数 Zod 校验失败 | 400 | `ERR_GW_VALIDATION` | `validation_error` | `GW` | `false` |
| 访问未授权 Namespace | 403 | `ERR_GW_NAMESPACE_FORBIDDEN` | `forbidden` | `GW` | `false` |
| 触发每分钟请求限流 | 429 | `ERR_GW_RATE_LIMITED` | `rate_limited` | `GW` | `true` |
| 触发通配符/拖库语义拦截 | 400 | `ERR_GW_SCRAPING_BLOCKED` | `scraping_blocked` | `GW` | `false` |
| 超过每小时唯一组件暴露上限 | 429 | `ERR_GW_EXPOSURE_CAP` | `enumeration_blocked` | `GW` | `false` |
| 未匹配路由 | 404 | `ERR_GW_NOT_FOUND` | `not_found` | `GW` | `false` |
| 网关未捕获异常 | 500 | `ERR_GW_INTERNAL` | `internal_error` | `GW` | `true` |
| Namespace 未配置 Design Tokens | 404 | `ERR_DISC_TOKENS_NOT_FOUND` | `not_found` | `DISC` | `false` |
| 非法 Token domain 参数 | 400 | `ERR_DISC_INVALID_TOKEN_DOMAIN` | `validation_error` | `DISC` | `false` |
| 租户无 Level-2 源码导出权限 | 403 | `ERR_EXP_FORBIDDEN` | `forbidden` | `EXP` | `false` |
| 云端合成或打包失败 | 500 | `ERR_SYNTH_FAILED` | `generation_failed` | `SYNTH` | `true` |
| 预览缺少签名票据 | 401 | `ERR_PREV_TICKET_MISSING` | `unauthorized` | `PREV` | `false` |
| 预览票据非法或已过期 | 401 | `ERR_PREV_TICKET_INVALID` | `unauthorized` | `PREV` | `false` |
| 预览产物不存在或已过期 | 404 | `ERR_PREV_NOT_FOUND` | `not_found` | `PREV` | `false` |
| SDK 拉取预览非 JSON 失败降级 | 4xx/5xx | `ERR_PREV_FETCH_FAILED` | `preview_fetch_failed` | `PREV` | `429/5xx: true`；其他 `false` |
| 管理面离线入库执行异常 | 500 | `ERR_INGEST_FAILED` | `ingest_failed` | `INGEST` | `false` |

### 2.3 兼容性策略
- **HTTP 响应体**：保留 `error` 旧字段并新增完整 `DiagnosticEnvelope` 字段，确保直接解析 `body.error` 的旧 HTTP 调用方不中断。
- **SDK `UiuxApiError`**：`err.code` 升级为语义错误码（优先读取 `parsed.code`，若对接旧服务端则回退 `parsed.error`），同时暴露 `err.legacyError`、`err.traceId`、`err.ownerModule`、`err.faultDomain`、`err.retryable`、`err.targetRef`、`err.suggestedAction`、`err.diagnostic`。
- **现有测试对齐**：更新 `tests/e2e-anti-leak.test.ts` 中 3 处断言（`validation_error` → `ERR_GW_VALIDATION`、`scraping_blocked` → `ERR_GW_SCRAPING_BLOCKED`、`enumeration_blocked` → `ERR_GW_EXPOSURE_CAP`），并同步验证 `legacyError`、`traceId`、`ownerModule`。

---

## 3. 改动文件边界（严格守住四层依赖）

| 文件 | 变更类型 | 职责 | 依赖检查 |
| :--- | :---: | :--- | :--- |
| `packages/schema/src/diagnostics.ts` | 新增 | 定义 `DiagnosticEnvelope` 与语义错误码契约 | 仅依赖 `zod` |
| `packages/schema/src/index.ts` | 修改 | 导出 `./diagnostics.js` | 无外部依赖 |
| `packages/server/src/diagnostics.ts` | 新增 | `traceIdMiddleware` 与 `jsonDiagnostic()` 统一响应构建器 | 仅依赖 `@uiux-agent/schema`、`hono`、`node:crypto` |
| `packages/server/src/auth.ts` | 修改 | 鉴权错误改为调用 `jsonDiagnostic()` | 仅依赖同包 `./diagnostics.js` |
| `packages/server/src/app.ts` | 修改 | 挂载 `traceIdMiddleware`、`notFound`、`onError`，全部错误收口至 `jsonDiagnostic()` | 不新增跨层依赖 |
| `packages/sdk/src/client.ts` | 修改 | 升级 `UiuxApiError` 与 `requestJson` / `fetchPreviewHtml` 诊断信封解析 | 仅依赖 `@uiux-agent/schema`（0 后端包依赖） |
| `tests/diagnostics-envelope.test.ts` | 新增 | Step 1 专项契约、网关指路与 SDK 解析单测 | 测试代码 |
| `tests/e2e-anti-leak.test.ts` | 修改 | 更新 3 处 `UiuxApiError.code` 断言并校验诊断字段 | 测试代码 |

---

## 4. 安全与异常边界

1. **`x-trace-id` 防注入**：客户端传入 `x-trace-id` 时仅接受长度 `4~64` 且匹配 `/^[a-zA-Z0-9._-]+$/` 的安全字符，否则丢弃并由服务端重新生成 `trc_<16hex>`，避免日志/响应头污染。
2. **禁止泄露敏感内部栈**：`app.onError` 与 `ERR_SYNTH_FAILED` / `ERR_INGEST_FAILED` 返回可读 `message`，不向外部透出原始 `stack` 或源码路径。
3. **非 JSON 错误响应兜底**：`UiuxCloudClient.requestJson` 与 `fetchPreviewHtml` 在收到网关/代理返回的非 JSON 文本错误时不得抛出 `SyntaxError`，应稳定包装为 `UiuxApiError`。

---

## 5. 验收测试清单（Test-First）

实施前先在 `tests/diagnostics-envelope.test.ts` 编写以下用例并确认初始失败，再写最小实现直至全量测试通过：

1. **Schema 校验**：`DiagnosticEnvelopeSchema` 接受完整合法信封，拒绝非法 `ownerModule` 或缺失 `traceId`/`code`。
2. **TraceID 透传与防注入**：
   - 未带 `x-trace-id` 请求时，成功响应（`/health`）与失败响应（`401`）均返回 `x-trace-id: trc_*`，且错误体 `traceId` 与响应头严格一致；
   - 携带合法 `x-trace-id: agent-req-001` 时原样回传；
   - 携带含换行或非法字符的 `x-trace-id` 时自动丢弃并重新生成安全 `trc_*`。
3. **多模块精准指路覆盖**：
   - 鉴权缺失/错误 → `401 ERR_GW_AUTH_MISSING` / `ERR_GW_AUTH_INVALID`（`ownerModule: "GW"`）
   - Admin 越权 → `403 ERR_GW_ADMIN_FORBIDDEN`（`ownerModule: "GW"`）
   - 无效 JSON / 参数校验失败 → `400 ERR_GW_INVALID_JSON` / `ERR_GW_VALIDATION`（含 `issues`、`ownerModule: "GW"`）
   - 未知路由 → `404 ERR_GW_NOT_FOUND`（`ownerModule: "GW"`）
   - 缺失 Tokens / 非法 domain → `404 ERR_DISC_TOKENS_NOT_FOUND` / `400 ERR_DISC_INVALID_TOKEN_DOMAIN`（`ownerModule: "DISC"`）
   - 标准租户请求 Level-2 导出 → `403 ERR_EXP_FORBIDDEN`（`ownerModule: "EXP"`）
   - 预览缺票据 / 篡改票据 / 产物不存在 → `401 ERR_PREV_TICKET_MISSING` / `ERR_PREV_TICKET_INVALID` / `404 ERR_PREV_NOT_FOUND`（`ownerModule: "PREV"`）
   - 合成异常 → `500 ERR_SYNTH_FAILED`（`ownerModule: "SYNTH"`、`retryable: true`）
4. **SDK `UiuxApiError` 解析与容错**：
   - `UiuxCloudClient` 捕获服务端错误后，`UiuxApiError` 正确填充 `code`、`legacyError`、`traceId`、`ownerModule`、`faultDomain`、`retryable`、`suggestedAction`；
   - `fetchPreviewHtml` 遇到服务端 `401/404` JSON 诊断信封时也能还原 `ERR_PREV_*` 与 `traceId`；
   - 遇到上游反代返回的纯文本/HTML `502` 错误时不抛 `JSON.parse` 崩溃，稳定抛出 `UiuxApiError`。
5. **回归门槛**：`pnpm typecheck` 与 `pnpm test` 全量通过（现有 32 用例 + 新增用例全绿）。
