# Step 2 执行单：网关与鉴权安全加固（生产密钥 + 生成路径曝光上限）

- **对应架构**：`docs/final-product-architecture-v4.md` 的 Layer 2 `GW` 与 Layer 3 `SYNTH` 入口边界。
- **前置依赖**：Step 1 已完成 `DiagnosticEnvelope`、`ERR_GW_EXPOSURE_CAP`、`traceId` 和 SDK 错误解析。
- **开发方式**：Test-First（先写失败测试 → 最小实现 → 全量验证 → 独立复核 → 单步提交）。

---

## 1. 目标与非目标

### 本步必做（Scope）

1. **生产启动不再回退到开发默认密钥**：
   - 当 `NODE_ENV=production` 时，`UIUX_TENANT_KEYS_JSON`、`UIUX_ADMIN_KEY`、`UIUX_SIGNING_SECRET` 必须显式提供且非空。
   - 生产环境即使显式填写已知的开发默认值（`uiux_client_dev_key`、`uiux_admin_dev_key`、`dev-signing-secret-change-in-production`）也必须拒绝启动。
   - 配置校验在创建 SQLite Store、Claude Composer 和调用 `serve()` 之前完成，错误信息只指出配置项名称，不打印密钥内容。
   - 非生产环境保留当前开发默认配置和显式测试配置，避免破坏本地开发与现有测试。

2. **堵住 `/v1/generate` 绕过组件曝光上限**：
   - 在合成前，对请求显式传入的 `componentIds` 调用现有 `AntiScrapingGuard.recordAndCheckExposure()`，超限时不调用 Composer。
   - 在合成后、保存预览产物前，对 `composed.output.usedCapabilities.map((item) => item.id)` 再调用一次同一守卫，覆盖未传 `componentIds` 或 Composer 改选/增加组件的情况。
   - 复用现有 `tenantId + namespace + componentId` 的 `Set` 计数与一小时滚动窗口；同一组件重复生成不重复增加唯一曝光数量，不修改 `/v1/capabilities/search` 的计数规则。
   - 预检或复核超限均返回 `429 ERR_GW_EXPOSURE_CAP`，响应复用 Step 1 诊断信封；复核失败不得保存 Artifact、签发预览票据或返回 Level-2 导出内容。
   - 为防探测，已在合成前登记的显式 ID 不因后续合成失败或最终超限而回滚；同一 ID 的重复登记仍然去重。

### 本步明确不做（YAGNI 非目标）

- 不改 `esbuild` 沙箱、AST 脱敏、预览 CSP/`sandbox`（归 Step 3 ~ 4）。
- 不新增 `/v1/sessions`、`/patch`、UI IR 或 SSE（归 Step 5）。
- 不引入 OAuth/RBAC、计费、密钥轮换、外部 Secret Manager 或分布式配额存储。
- 不改变开发模式默认端口、数据库、Composer 选择或公开成功响应结构。

---

## 2. 配置与错误契约

### 2.1 新增纯配置加载边界

新增 `packages/server/src/config.ts`，导出：

```ts
export interface ServerSecurityConfig {
  tenants: TenantPolicy[];
  adminKey: string;
  signingSecret: string;
}

export function loadServerSecurityConfig(
  env?: NodeJS.ProcessEnv,
): ServerSecurityConfig;
```

行为约定：

| 场景 | 预期行为 |
| :--- | :--- |
| 非生产且未提供三项配置 | 保留当前 `tenant-dev` / 开发 Admin Key / 开发 HMAC Secret 默认值 |
| `NODE_ENV=production` 缺少任一必需项 | 抛出包含缺失环境变量名称的启动错误，不包含任何密钥值 |
| 生产使用已知开发默认值 | 拒绝启动，并指出对应环境变量名称 |
| 生产提供合法显式配置 | 返回经 `TenantPolicySchema` 校验的配置；租户数组至少包含一个租户 |
| JSON 非法或租户契约非法 | 保留明确解析/校验失败，不回退到默认租户 |

`packages/server/src/server.ts` 只负责读取该配置并组装服务，不再各自散落默认密钥逻辑；配置校验先于 Store/Composer/网络监听。

### 2.2 生成路径超限响应

不新增错误码，复用：

```json
{
  "code": "ERR_GW_EXPOSURE_CAP",
  "error": "enumeration_blocked",
  "message": "Unique capability exposure limit (...) exceeded.",
  "traceId": "trc_<16hex>",
  "ownerModule": "GW",
  "faultDomain": "anti_scraping",
  "retryable": false,
  "targetRef": { "namespace": "default" },
  "suggestedAction": "Reuse already exposed capabilities or request a higher exposure quota."
}
```

生产启动配置错误发生在 HTTP 服务启动前，不构造 `DiagnosticEnvelope`。

---

## 3. 改动文件边界

| 文件 | 变更类型 | 单一职责 |
| :--- | :---: | :--- |
| `packages/server/src/config.ts` | 新增 | 纯函数加载、校验开发与生产安全配置，无副作用 |
| `packages/server/src/server.ts` | 修改 | 在创建 Store/Composer/监听器前消费安全配置 |
| `packages/server/src/index.ts` | 修改 | 导出配置加载函数供测试与内部调用 |
| `packages/server/src/app.ts` | 修改 | 在 `/v1/generate` 合成前/后接入同一曝光守卫，复用诊断响应 |
| `packages/core/src/guard.ts` | 原则上不改 | 复用现有 `recordAndCheckExposure()`；若确实需要只补充注释，不新增第二套计数逻辑 |
| `.env.example` | 修改 | 标明示例值仅限开发，生产三项配置必须显式设置且禁止开发默认值 |
| `tests/security-hardening.test.ts` | 新增 | 生产配置、直接生成枚举、重复 ID、实际组件复核与 Artifact 阻断测试 |
| `docs/specs/02-security-hardening.md` | 本文件 | 记录本步边界与验收契约 |

不得将当前工作区中无关的 Studio、脚本或其他测试改动纳入本步提交。

---

## 4. 安全与异常边界

1. **失败 fast-fail**：生产配置错误在打开数据库或启动监听前暴露；启动错误只能列环境变量名，不能回显密钥或完整租户 JSON。
2. **先权限后曝光**：`/v1/generate` 保持现有鉴权、Namespace、限流和 Level-2 权限顺序；无导出权限的请求先返回 `ERR_EXP_FORBIDDEN`，不进入 Composer。
3. **两段覆盖**：显式 ID 预检必须在 Composer 前；实际使用 ID 复核必须在 Artifact 保存、预览签名和导出之前。
4. **去重语义**：曝光唯一键继续使用 `${namespace}:${componentId}`，不同 Namespace 的同名组件分别计数，同一 Namespace 重复 ID 只计一次。
5. **内部原因与外部响应分离**：曝光拦截可写现有 `guard.blocked` 审计；不得因为拦截而返回私有组件源码、内部闭包或堆栈。

---

## 5. 验收测试清单（Test-First）

先在 `tests/security-hardening.test.ts` 编写并确认以下用例在当前实现上失败，再写最小实现：

### A. 生产配置加载

1. 非生产缺少配置时保留当前开发默认行为；显式测试配置可正常解析。
2. `NODE_ENV=production` 分别缺少 `UIUX_TENANT_KEYS_JSON`、`UIUX_ADMIN_KEY`、`UIUX_SIGNING_SECRET` 时均启动校验失败，并指出缺失变量名。
3. 生产使用任意已知开发默认密钥时拒绝启动；合法的非默认显式配置通过。
4. 空租户数组、非法 JSON 或非法 TenantPolicy 不被静默替换为开发租户；错误文本不包含密钥值。

### B. `/v1/generate` 曝光守卫

5. **显式 ID 预检**：上限为 2 时直接请求 3 个 `componentIds`，返回 `429 ERR_GW_EXPOSURE_CAP`，且 Composer 调用次数为 0；不调用 `/v1/capabilities/search` 也会触发。
6. **重复 ID 去重**：同一组件连续两次生成均成功；再使用第二个不同组件仍成功；第三个新组件被拦截，证明重复生成不会重复扣减唯一额度。
7. **实际组件复核**：不传 `componentIds` 时，确定性 Composer 默认检索并实际使用 3 个组件，在上限为 2 时返回 `429 ERR_GW_EXPOSURE_CAP`；Composer 可被调用，但 Artifact Store 保持为空且响应不含 `previewUrl` / `specializedExport`。
8. **诊断与兼容性**：所有超限响应的 `ownerModule: "GW"`、`faultDomain: "anti_scraping"`、`retryable: false`、`targetRef.namespace` 和 body/header `traceId` 一致；现有搜索限流、正常生成和 Level-2 权限行为不回归。

### C. 回归门槛

9. `pnpm typecheck`、`pnpm test`、`pnpm build` 全部通过，并完成一次独立安全边界复核后单独提交。
