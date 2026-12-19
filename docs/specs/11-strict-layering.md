# Step 11 执行单：严格分层收口（网关不直连存储 · 在线服务摘除离线入库）

- **对应架构**：`docs/final-product-architecture-v4.md`「严格四层依赖约束」：Layer 2 网关「只管鉴权、隔离、防拖库、幂等、诊断封装；不含业务逻辑，严禁直连 DB」；离线 `INGEST`「物理隔离于在线租户请求路径之外，只离线更新存储底座」。
- **状态**：已实施（2026-11-25），未提交 git。网关的发现类路由和生成链路改走 `core` 的 `DiscoveryService`，`/admin/ingest` 和 server 对 `ingest` 的依赖已删除；`tests/strict-layering.test.ts` 覆盖。lockfile 因离线安装缺 `@types/three` 元数据而手工删掉 server 的 ingest 三行；`packages/server/node_modules/@uiux-agent/ingest` 软链接仍在，不影响运行，下次联网 `pnpm install` 会清掉。
- **开发方式**：确认本执行单 → Test-First → 最小实现 → `pnpm typecheck && pnpm test`（跨包导出变化时加 `pnpm build`）→ 按 AGENTS.md 逐项复核。按用户要求不提交 git。

---

## 1. 现状与缺口

在线网关 `packages/server` 里有 5 处绕过 Layer 3 直接读 Layer 4，另有 1 处把离线管道挂在在线服务上：

| # | 位置 | 现在的做法 | 问题 |
| :-: | :--- | :--- | :--- |
| 1 | `app.ts` `GET /v1/taxonomy` | `deps.store.getTaxonomy()` | L2 直连存储 |
| 2 | `app.ts` `POST /v1/capabilities/search` | `deps.retriever.search()` | L2 直接调检索实现，DISC 无独立入口 |
| 3 | `app.ts` `GET /v1/tokens` | `deps.store.getDesignTokens()`，domain 校验也写在路由里 | L2 直连存储，DISC 业务规则（domain 合法性、`ERR_DISC_*`）散在路由层 |
| 4 | `app.ts` `GET /admin/audit` | `deps.store.listAuditEvents()` | L2 直连存储；审计写入已由 guard 负责，读取却绕开它 |
| 5 | `generation-service.ts` 实际暴露复核 | `deps.store.getPublicContractsByIds()` | L2 直连存储 |
| 6 | `session-service.ts` UI IR 摘要 | `deps.store.getPublicContract()` | L2 直连存储 |
| 7 | `app.ts` `POST /admin/ingest` + `server/package.json` 依赖 `@uiux-agent/ingest` | 在线进程里同步跑 `ingestComponentDirectory`，可读任意 `sourceDir` | 违反 V4 在线/离线物理隔离；在线管理面能触发读本机任意目录 |

`generation-service` 把 `store`/`retriever` 作为依赖注入传给 composer（L3 使用 L4），这是允许的方向，本步不动。

---

## 2. 目标与非目标

### 本步必做

1. **新增 DISC 服务入口（Layer 3，`packages/core/src/discovery-service.ts`）**
   - `class DiscoveryService`，构造参数 `(store: RegistryStore, retriever: HybridRetriever)`，只提供网关需要的 5 个只读方法：
     - `getTaxonomy(namespace)`
     - `searchCapabilities(request)`（内部调 retriever）
     - `getTokens(namespace, domain?)`：未配置返回 `ERR_DISC_TOKENS_NOT_FOUND`，非法 domain 返回 `ERR_DISC_INVALID_TOKEN_DOMAIN`（规则从路由层移到这里，只维护一处）
     - `filterKnownCapabilityIds(namespace, ids)`：给网关的暴露复核用，只返回 ID
     - `getPublicSummary(namespace, componentId)`：给会话 UI IR 用，只返回公开 summary 字符串
   - 返回值全部是 Plane A 公开投影（0 母源码），失败用新的 `DiscoveryError`（带 `code` / `httpStatus` / `targetRef` / `suggestedAction`），与现有 `ComposerError` 同样由网关映射成 `DiagnosticEnvelope`。
2. **网关改为只调 Layer 3**
   - `app.ts`、`generation-service.ts`、`session-service.ts` 中上表 1~6 全部改走 `DiscoveryService` 或 guard。
   - `UiuxServerDeps` 的公开形状**不变**（仍接收 `store`、`retriever`），`DiscoveryService` 在 `createUiuxApp` 内部组装；现有调用方和各测试文件里建 app 的代码不用改。
   - `GenerationServiceDeps` 新增 `discovery` 字段（内部类型，`createUiuxApp` 负责填）。
3. **审计读取归 guard**：`AntiScrapingGuard` 增加 `listAuditEvents(limit)`，`/admin/audit` 改调它。响应体不变。
4. **在线服务摘除离线入库**
   - 删除 `POST /admin/ingest` 路由、`AdminIngestBodySchema`、`UiuxServerDeps.adminEnricher`。删除后该路径返回现有的 `404 ERR_GW_NOT_FOUND`。
   - `packages/server/package.json` 移除 `@uiux-agent/ingest` 依赖（见第 5 节「需要你确认」）。
   - 入库只通过已有的离线 CLI：`pnpm ingest:demo`、`pnpm ingest:style-library`（`packages/ingest/src/cli.ts`），行为不变。
5. **用测试把分层钉住**：新增静态分层测试，防止以后再出现跳线（见第 4 节）。
6. **同步规则文档**：`AGENTS.md` 第 2 节表格 `packages/server` 的允许依赖从 `schema, core, composer, ingest` 改为 `schema, core, composer`，职责描述里的「独立管理面（`/admin/*`）」保留（traces/audit 仍在）。

### 本步不做（YAGNI）

- 不把 `RegistryStore` 等 Repository 接口从 `core` 搬到 `schema`（V4 左轨写了，但牵动全部包，另开一步）。
- 不改 composer 接收 `store`/`retriever` 的注入方式。
- 不给数据库异常加 `ERR_DATA_*` 映射：存储抛错仍按现状走 `ERR_GW_INTERNAL`，测试里「日志带 traceId、不泄露路径」的断言保持。
- 不新增在线入库替代接口（如异步入库任务、上传包）。
- 不改 `packages/studio`（内网调试台，依赖方向本身合规）。

---

## 3. 接口与行为变化

| 对象 | 变化 | 对调用方的影响 |
| :--- | :--- | :--- |
| `POST /admin/ingest` | 删除，返回 `404 ERR_GW_NOT_FOUND` | 依赖该接口入库的脚本需改用 `pnpm ingest:*` CLI。仓库内只有 `tests/diagnostics-envelope.test.ts` 在用 |
| `UiuxServerDeps.adminEnricher` | 删除 | 仓库内无调用方 |
| `/v1/taxonomy`、`/v1/capabilities/search`、`/v1/tokens`、`/admin/audit` | 内部改走 DISC/guard，请求和响应不变 | 无 |
| `@uiux-agent/core` 导出 | 新增 `DiscoveryService`、`DiscoveryError` | 只增不减 |
| `AntiScrapingGuard` | 新增 `listAuditEvents(limit)` | 只增不减 |
| 错误码 | 不新增；`ERR_DISC_*` 两个码改由 DISC 产生 | 响应内容不变 |

---

## 4. 受影响文件

| 文件 | 变更 | 说明 |
| :--- | :--- | :--- |
| `packages/core/src/discovery-service.ts` | 新增 | DISC 只读服务与 `DiscoveryError` |
| `packages/core/src/guard.ts` | 修改 | 增加 `listAuditEvents` |
| `packages/core/src/index.ts` | 修改 | 导出 discovery-service |
| `packages/server/src/app.ts` | 修改 | 4 条路由改调 DISC/guard；删 `/admin/ingest`、ingest import、`adminEnricher` |
| `packages/server/src/generation-service.ts` | 修改 | 暴露复核改调 `discovery.filterKnownCapabilityIds` |
| `packages/server/src/session-service.ts` | 修改 | UI IR 摘要改调 `discovery.getPublicSummary` |
| `packages/server/src/diagnostics.ts` | 可能修改 | 若需要，加一个 `DiscoveryError → envelope` 的小映射函数 |
| `packages/server/package.json`、`pnpm-lock.yaml` | 修改 | 移除 `@uiux-agent/ingest`（需 `pnpm install --offline` 刷新锁文件） |
| `AGENTS.md` | 修改 | 第 2 节 server 允许依赖 |
| `tests/strict-layering.test.ts` | 新增 | 见下 |
| `tests/diagnostics-envelope.test.ts` | 修改 | 两处 `/admin/ingest` 断言改为 404，并去掉对应的 INGEST 日志断言 |

---

## 5. 需要你确认的点

1. **`/admin/ingest` 直接删除**（推荐），而不是保留成「只允许白名单目录」的受限接口。删除最符合 V4 的在线/离线物理隔离，代价是以后入库只能跑 CLI。
2. **移除 server 对 ingest 的依赖要跑一次 `pnpm install --offline`**：只在本地重新链接 workspace 包、刷新 `pnpm-lock.yaml`，不下载任何新包。如果你不想动锁文件，可以只删 import、暂留 package.json 里的依赖声明，分层测试改为只检查源码 import。
3. **改 `AGENTS.md` 第 2 节表格**（server 不再允许依赖 ingest）。

---

## 6. Test-First 验收清单（`tests/strict-layering.test.ts`）

1. **静态分层**：读取 `packages/server/src/**/*.ts` 源码，断言
   - 不出现 `@uiux-agent/ingest` import；
   - 不出现对 `store.` 的直接方法调用和 `retriever.search(`（composer 依赖注入里的 `store: deps.store` 属性传递除外，测试按调用形态区分）；
   - `packages/server/package.json` 不再声明 `@uiux-agent/ingest`（若第 5 节第 2 点选择保留声明则去掉此条）。
2. **DISC 行为**：`DiscoveryService.getTokens` 对未配置命名空间、非法 domain 分别给出 `ERR_DISC_TOKENS_NOT_FOUND` / `ERR_DISC_INVALID_TOKEN_DOMAIN`；`filterKnownCapabilityIds` 只返回注册表里存在的 ID；所有返回值不含源码字段。
3. **网关回归**：`/v1/taxonomy`、`/v1/capabilities/search`、`/v1/tokens`（含 domain 过滤和两个 DISC 错误）、`/admin/audit` 响应与改造前一致；暴露上限仍同时覆盖检索与生成。
4. **离线隔离**：`POST /admin/ingest` 返回 `404 ERR_GW_NOT_FOUND`；离线 `ingestComponentDirectory` 直接调用仍正常（现有 e2e 测试已覆盖）。
5. **全量回归**：`pnpm typecheck`、`pnpm test`、`pnpm build` 通过；现有测试除第 4 节列出的两处外不改。

---

## 7. 风险

- 静态分层测试用源码匹配，写得太宽会误报、太窄会漏报。实现时只锁定已知的几种调用形态，并在测试里写明允许的例外。
- 若外部有脚本调 `/admin/ingest`，删除后会拿到 404；仓库内没有这类脚本。
- 新依赖：无。
