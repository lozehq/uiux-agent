# Step 4 执行单：预览隔离与 XSS 防护（PREV / Studio）

- **对应架构**：`docs/final-product-architecture-v4.md` 的 `PREV` 与内网 `Studio` 预览边界。
- **前置依赖**：Step 1 诊断、Step 2 网关安全、Step 3 虚拟打包与 AST 脱敏已完成。
- **开发方式**：Test-First（先写失败测试 → 最小实现 → 全量验证 → 独立安全复核 → 单步提交）。
- **当前事实**：Server 预览没有 HTTP CSP；Studio 部分 iframe 使用 `allow-scripts allow-forms`，动态 Morph iframe 缺少 `sandbox`；当前没有自定义 404 HTML 反射页，保留默认文本 404，不新造错误页。

---

## 1. 目标与非目标

### 本步必做（Scope）

1. **Server 托管预览 CSP 与 sandbox**：
   - 在 `packages/composer/src/bundler.ts` 集中导出 `HOSTED_PREVIEW_CSP`，HTML `<meta>` 与 `packages/server/src/app.ts` 的 HTTP `Content-Security-Policy` 共用同一策略，避免两处漂移。
   - 策略保留当前自包含预览所需的 `script-src 'unsafe-inline'`、`style-src 'unsafe-inline'`、`img-src data: https:`、`font-src data:`，并包含：
     - `default-src 'none'`
     - `connect-src 'none'`
     - `object-src 'none'`
     - `base-uri 'none'`
     - `form-action 'none'`
     - `frame-ancestors 'self'`
     - `sandbox allow-scripts`（不授予 `allow-same-origin`）
   - 保留 `Cache-Control: no-store`、`X-Content-Type-Options: nosniff`、`X-Frame-Options: SAMEORIGIN`、`Referrer-Policy: no-referrer`，不改变 HMAC 票据流程。

2. **Studio 预览 CSP 与 iframe sandbox 收敛**：
   - `studioPreviewPolicy` 改为可测试的 `STUDIO_PREVIEW_CSP` 导出常量，保留本地 vendor 与声明过的 HTTPS 模块加载能力，增加明确的 `default-src 'self'`、`connect-src 'self'`、`style-src`、`img-src`、`font-src` 限制，并保留 `object-src 'none'`、`base-uri 'none'`、`form-action 'none'`、`frame-ancestors 'self'`。
   - CSP `sandbox` 与所有 iframe 统一为 **`allow-scripts`**，移除不必要的 `allow-forms`，不得出现 `allow-same-origin`。静态 HTML、动态 `setAttribute` 和 `morph-engine.ts` 的 JSX iframe 全部覆盖。
   - 保留 Studio 内部交互和本地模块加载；不把 Server 的 `default-src 'none'` 生搬到需要本地 vendor 的 Studio。

3. **404 路径反射回归**：
   - 不新增自定义 404 HTML 页面；用带 `<script>`、事件属性、引号和 `&` 的恶意路径验证现有默认文本 404 不反射可执行 HTML。
   - 如果最新代码中发现任何动态 HTML 错误页，必须先用统一的 `escapeHtml` 处理路径、标题和文案，再纳入本步最小改动。

### 本步明确不做（YAGNI 非目标）

- 不实现 `/v1/sessions`、`/patch`、UI IR、SSE 或 G3~G5 浏览器质量门禁。
- 不重写 Studio 页面、样式、组件交互或 vendor 依赖体系。
- 不开放 `allow-same-origin`、任意 `connect-src *`、表单外发或顶层页面导航。
- 不修改样式库同步脚本、无关 Studio 功能或外部测试。

---

## 2. 安全契约

### 2.1 Server 自包含预览

```text
HOSTED_PREVIEW_CSP =
  default-src 'none';
  script-src 'unsafe-inline';
  style-src 'unsafe-inline';
  img-src data: https:;
  font-src data:;
  connect-src 'none';
  object-src 'none';
  base-uri 'none';
  form-action 'none';
  frame-ancestors 'self';
  sandbox allow-scripts
```

HTTP 响应头与 HTML `<meta http-equiv="Content-Security-Policy">` 必须语义一致；禁止 `allow-same-origin`。

### 2.2 Studio 预览

`STUDIO_PREVIEW_CSP` 至少满足：

- `default-src 'self'`、`connect-src 'self'`；
- 仅保留当前运行所需的 `script-src` / `style-src` / `img-src` / `font-src` 白名单；
- `object-src 'none'`、`base-uri 'none'`、`form-action 'none'`、`frame-ancestors 'self'`；
- `sandbox allow-scripts`，不包含 `allow-forms` 或 `allow-same-origin`。

---

## 3. 改动文件边界

| 文件 | 变更类型 | 单一职责 |
| :--- | :---: | :--- |
| `packages/composer/src/bundler.ts` | 修改 | 定义并复用 Server 自包含预览 CSP，保持打包行为不变 |
| `packages/server/src/app.ts` | 修改 | 预览响应写入同一 CSP，保留票据与缓存安全头 |
| `packages/studio/src/app.ts` | 修改 | 导出 Studio 预览 CSP 并用于 Morph 预览响应 |
| `packages/studio/src/studio-ui.ts` | 修改 | 统一静态和动态 iframe 的 `sandbox="allow-scripts"` |
| `packages/studio/src/morph-engine.ts` | 修改 | 给动态 Morph iframe 增加同样的 sandbox |
| `tests/preview-isolation.test.ts` | 新增 | CSP、sandbox、404 XSS 与现有预览交互回归 |
| `docs/specs/04-preview-isolation.md` | 本文件 | 本步执行与验收边界 |

只基于最新文件做最小编辑，不覆盖工作区中其他 Studio、样式库、脚本或锁文件改动。

---

## 4. 安全与异常边界

1. **同源权限最小化**：任何 iframe 不得同时包含 `allow-scripts` 与 `allow-same-origin`；本步也不授予 `allow-forms`。
2. **策略与环境匹配**：Server 自包含预览禁止连接；Studio 只允许自身连接，保留其显式模块白名单，不引入通配符连接权限。
3. **策略单一来源**：Server 的 HTML meta 与 HTTP 头引用同一 `HOSTED_PREVIEW_CSP`，避免只改一处造成安全假象。
4. **404 默认安全**：未知路径只返回默认文本或脱敏错误，不把 URL 原文拼入 HTML。
5. **交互回归**：本地预览仍应能执行允许的脚本和组件交互；不得因 sandbox 改动把正常预览变成空白页。

---

## 5. 验收测试清单（Test-First）

先在 `tests/preview-isolation.test.ts` 编写并确认旧实现失败，再实现：

1. **Server CSP 响应**：生成合法预览后，HTTP `Content-Security-Policy` 包含 `default-src 'none'`、`connect-src 'none'`、`object-src 'none'`、`base-uri 'none'`、`form-action 'none'`、`frame-ancestors 'self'`、`sandbox allow-scripts`，且不包含 `allow-same-origin`；HTML meta 与响应头一致。
2. **Server 兼容安全头**：`no-store`、`nosniff`、`SAMEORIGIN`、`no-referrer` 和 HMAC 票据失败行为不回归。
3. **Studio CSP**：`STUDIO_PREVIEW_CSP` 包含 `default-src 'self'`、`connect-src 'self'`、必要资源白名单与 `sandbox allow-scripts`，不包含 `allow-forms` / `allow-same-origin`，Morph 预览响应使用该策略。
4. **全部 iframe 覆盖**：静态 HTML、动态 iframe 创建代码和 Morph JSX 都只有 `allow-scripts`，没有缺失 sandbox 的预览 iframe，也没有 `allow-same-origin`。
5. **404 XSS 回归**：请求包含 `<script>`、`onerror=`、引号和 `&` 的未知路径，响应不包含可执行的原始标记或事件属性，保留默认 404 文本行为。
6. **正常预览回归**：现有 `tests/e2e-anti-leak.test.ts`、Studio 预览测试和 Step 3 测试通过，合法预览仍能渲染和执行允许的本地交互。
7. **回归门槛**：`pnpm typecheck`、`pnpm test`、`pnpm build` 全部执行并通过，完成独立安全复核后单独提交。
