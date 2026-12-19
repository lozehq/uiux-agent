# Step 5 执行单：最小有状态设计会话与真实节点 Patch（IR）

- **对应架构**：`docs/final-product-architecture-v4.md` 的 Layer 3 `IR`，复用 `GW`、`SYNTH`、`PREV`、`EXP` 与 Layer 4 `DATA`。
- **前置依赖**：Step 1~4 的诊断、曝光上限、虚拟打包、AST 脱敏、CSP 和 sandbox 已完成。
- **开发方式**：Test-First（先写失败测试 → 最小实现 → 全量验证 → 独立复核 → 单步提交）。

---

## 1. 目标与非目标

### 本步必做（Scope）

1. **有状态 Session 与公开 UI IR**：
   - 新增 `POST /v1/sessions`、`GET /v1/sessions/:id`、`POST /v1/sessions/:id/generate`、`POST /v1/sessions/:id/patch`。
   - Session 由 `tenantId + sessionId` 隔离，保存 `namespace`、当前 `revision`、原始生成约束、UI IR、Artifact/预览引用和时间戳；其他租户读取或修改统一按不存在处理，避免枚举。
   - 公开 UI IR 只包含 `nodeId`、`componentId`、`title`、`summary` 和节点列表，不包含母组件源码、私有依赖、扩展指南或金库字段。
   - 使用 `@uiux-agent/core` 的 `DesignSessionStore` 接口与 SQLite 实现，生产复用配置的数据库路径；测试可用 `:memory:`，不绕过 Repository 直连 SQL。

2. **真实局部 Patch，而非换皮整页生成**：
   - `revision = 0` 创建 Session，首次 `/generate` 成功后为 `revision = 1`，并产生 UI IR 与预览。
   - `/patch` 请求必须包含 `nodeId`、`baseRevision` 和 `changes`。MVP 只支持结构化的 `title` / `summary` 节点文本修改，至少一项非空；不承诺任意自然语言代码改写。
   - 在共享生成契约中增加受约束的 `nodeOverrides`，确定性 Composer 将其应用到目标 `componentId` 的卡片数据；Claude 请求上下文也携带同一约束，但**当前 MVP 只有确定性 Composer 支持 Patch**，其他 Composer 返回 `ERR_IR_PATCH_UNSUPPORTED`，不假装能保证节点隔离。
   - 正确 Patch 后 `revision + 1`。允许确定性重新打包当前托管产物，但不得重新执行 Plane A 规划或把整页节点树重置；Patch 的 UI IR 直接基于上一版节点树更新，只有目标节点的字段改变，不从 Composer 输出重建节点顺序或身份。

3. **乐观并发与幂等**：
   - `/patch` 的 `baseRevision` 必须等于当前版本，否则返回 `409 ERR_IR_REVISION_CONFLICT`，不得调用 Composer 或覆盖新版本。
   - `/generate` 与 `/patch` 都要求 `Idempotency-Key`。同一 tenant/session/key 重试返回首次响应，不重复调用 Composer、创建 Artifact、推进 revision 或增加唯一曝光计数；key 同时绑定操作类型、canonical body 和 baseRevision 指纹，不匹配返回 `ERR_IR_IDEMPOTENCY_CONFLICT`。
   - 通过 SQLite `BEGIN IMMEDIATE` 原子认领 `pending/completed` 操作，同 key 并发只允许一个执行，另一个返回 `ERR_IR_IDEMPOTENCY_IN_PROGRESS`；revision 提交时持久化操作快照，`completeSessionOperation` 将 delivery 与幂等完成放入同一事务，所有记录校验都在 COMMIT 前完成，恢复后的路由会重新加载 Session，交付失败或 pending 超时崩溃恢复时恢复快照、删除新 Artifact 并释放 pending，允许安全重试。

4. **最小 SDK 会话封装**：
   - 增加 `client.sessions.create/get/generate/patch`，使用 Zod 响应校验，自动注入或透传 `Idempotency-Key`，继续复用 `UiuxApiError` 的诊断字段。
   - 保留旧 `/v1/generate` 和 `generateUi()` 行为；会话生成与旧入口必须调用同一内部生成服务，禁止复制一条绕过配额/清洗/预览安全的路径。

### 本步明确不做（YAGNI 非目标）

- 不做任意自然语言代码 Patch、CRDT、实时多人协同、完整 revision 历史 UI、Git Diff/PR 或分布式任务队列。
- 不做 G3~G5、VLM、模型分层、自研 Design Agent 内部编排。
- 不把原始代码、私有 IR 或数据库 SQL 暴露到 SDK；不改变旧无状态生成响应结构。

---

## 2. 接口与错误契约

### 2.1 最小接口

```http
POST /v1/sessions
{ "namespace": "default" }
→ 201 { sessionId, namespace, revision: 0, uiIr: { nodes: [] }, ... }

GET /v1/sessions/:id
→ 200 { sessionId, namespace, revision, uiIr, artifactId?, previewUrl?, ... }

POST /v1/sessions/:id/generate
Idempotency-Key: <key>
{ "prompt": "...", "componentIds": ["aurora-hero-stage"], "deliveryMode": "hosted-bundle" }
→ 201 { sessionId, revision: 1, uiIr, generation: GenerateUiResponse }

POST /v1/sessions/:id/patch
Idempotency-Key: <key>
{
  "nodeId": "node-aurora-hero-stage",
  "baseRevision": 1,
  "changes": { "title": "Patched Hero", "summary": "Only this node changed" }
}
→ 201 { sessionId, revision: 2, uiIr, generation: GenerateUiResponse }
```

### 2.2 增量错误码

| 场景 | HTTP | `code` | `ownerModule` | `faultDomain` |
| :--- | :---: | :--- | :--- | :--- |
| Session 不存在或不属于当前租户 | 404 | `ERR_IR_SESSION_NOT_FOUND` | `IR` | `session` |
| Patch 目标节点不存在 | 404 | `ERR_IR_NODE_NOT_FOUND` | `IR` | `session` |
| `baseRevision` 已过期 | 409 | `ERR_IR_REVISION_CONFLICT` | `IR` | `concurrency` |
| 缺少 `Idempotency-Key` | 400 | `ERR_IR_IDEMPOTENCY_KEY_REQUIRED` | `IR` | `request_validation` |
| 同 key 不同操作/body | 409 | `ERR_IR_IDEMPOTENCY_CONFLICT` | `IR` | `concurrency` |
| 同 key 操作进行中 | 409 | `ERR_IR_IDEMPOTENCY_IN_PROGRESS` | `IR` | `concurrency` |
| Composer 无法保证确定性 Patch | 400 | `ERR_IR_PATCH_UNSUPPORTED` | `IR` | `session` |
| Session 读取失败 | 500 | `ERR_DATA_SESSION_READ` | `DATA` | `persistence` |
| Session 持久化/补偿失败 | 500 | `ERR_DATA_SESSION_WRITE` | `DATA` | `persistence` |

所有错误继续使用 Step 1 的 `traceId`、`legacy error`、`retryable`、`targetRef` 与 `suggestedAction`。`FaultDomainSchema` 增量加入 `session`、`concurrency`、`persistence`；重复 `componentIds` 在请求校验阶段拒绝，避免重复 `nodeId`。

---

## 3. 改动文件边界

| 文件 | 变更类型 | 单一职责 |
| :--- | :---: | :--- |
| `packages/schema/src/session.ts` | 新增 | Session、UI IR、Patch、公开响应与 `nodeOverrides` 契约 |
| `packages/schema/src/generation.ts` / `diagnostics.ts` / `index.ts` | 修改 | 共享生成字段、增量错误码与导出 |
| `packages/core/src/session-store.ts` | 新增 | `DesignSessionStore` 接口、SQLite Session/IR/幂等持久化、版本冲突异常 |
| `packages/core/src/index.ts` | 修改 | 导出 Session Store |
| `packages/server/src/generation-service.ts` | 新增或提取 | 旧 `/v1/generate` 与会话路由共用的配额、合成、清洗、Artifact、票据逻辑 |
| `packages/server/src/app.ts` / `server.ts` | 修改 | 增加 Session 路由与生产 SessionStore 装配，保留旧入口 |
| `packages/sdk/src/client.ts` | 修改 | `sessions.create/get/generate/patch` 薄封装与幂等键处理 |
| `packages/composer/src/claude-composer.ts` | 修改 | 将 `nodeOverrides` 应用于确定性卡片数据，并传入 Claude 约束上下文 |
| `tests/session-ir-loop.test.ts` | 新增 | 完整 Session/Patch/并发/幂等/SDK/防泄露测试 |
| `docs/specs/05-session-ir-loop.md` | 本文件 | 本步边界与验收清单 |

不修改无关 Studio、样式库、脚本或锁文件内容；Composer 只增加结构化定制，不重写规划器。

---

## 4. 安全与异常边界

1. **租户隔离**：所有 Session 读取、生成、Patch 和幂等查询都绑定当前 tenant，不能用 sessionId 跨租户探测。
2. **零源码 UI IR**：公开节点只含稳定的结构摘要与可编辑文本，不能返回 `sourceFiles`、`extensionGuide`、私有闭包或原始生成代码。
3. **冲突先阻断**：过期 revision 在 Composer 前阻断；版本更新失败不能保存可交付 Artifact。
4. **幂等重放不重复副作用**：相同 key 先原子认领并校验操作指纹，命中已完成结果才直接返回；不同 body/操作返回冲突，进行中返回可重试状态，不得以重试名义再次扣额或递增版本。
5. **复用安全链路**：会话生成仍经过 Namespace、限流、曝光上限、Level-2 权限、虚拟打包、AST 清洗、CSP 和 HMAC 预览。
6. **失败不假装局部成功**：只有真实修改目标节点数据并推进 revision 后才返回 Patch 成功；其他节点的 IR 与卡片数据必须保持原值。

---

## 5. 验收测试清单（Test-First）

先在 `tests/session-ir-loop.test.ts` 编写并确认旧实现失败，再实现：

1. **创建与隔离**：创建 Session 返回 `revision: 0`、空 UI IR；其他租户 GET/Patch 返回 `ERR_IR_SESSION_NOT_FOUND`，不泄露另一个租户的节点信息。
2. **首次生成**：带幂等键生成后返回 `revision: 1`、节点列表、预览 URL 与 `GenerateUiResponse`；响应 JSON 不含 `sourceFiles`、`extensionGuide` 或母源码 sentinel。
3. **真实局部 Patch**：对目标节点修改 `title` / `summary` 后返回 `revision: 2`，新预览包含新文本，其他节点标题/摘要保持原值，只有目标 IR 字段改变。
4. **乐观锁**：用过期 `baseRevision` 再 Patch 返回 `409 ERR_IR_REVISION_CONFLICT`，Composer 调用次数不增加，当前 revision 不变。
5. **节点错误**：不存在节点返回 `ERR_IR_NODE_NOT_FOUND`，缺少幂等键返回 `ERR_IR_IDEMPOTENCY_KEY_REQUIRED`，诊断包含 `ownerModule: "IR"` 和 `targetRef`。
6. **生成幂等**：相同 key 重放生成返回同一 `artifactId` 与 `revision: 1`，Composer 只调用一次，Artifact 不增加，曝光唯一计数不重复。
7. **Patch 幂等**：相同 key 重放 Patch 返回同一 `revision: 2`，不重复调用 Composer或再次推进 revision。
8. **SQLite 持久化**：关闭并重新打开 SessionStore 后能读取 Session、UI IR、当前 revision 与幂等结果。
9. **SDK 闭环**：`client.sessions.create/get/generate/patch` 能完成上述流程；冲突时 `UiuxApiError` 保留 `code`、`traceId`、`ownerModule`、`faultDomain`、`targetRef`。
10. **并发与冲突**：同 key 并发只有一个执行，另一个返回 `ERR_IR_IDEMPOTENCY_IN_PROGRESS`；同 key 不同 body/操作类型返回 `ERR_IR_IDEMPOTENCY_CONFLICT`；重复 `componentIds` 被 400 拒绝。
11. **失败补偿与崩溃恢复**：交付持久化失败时 revision 回滚、Artifact 删除、pending 释放，同 key 可重试成功；revision 已提交但未完成交付的 pending 超时后恢复快照并可重新认领，不产生永久冲突；非确定性 Composer 返回 `ERR_IR_PATCH_UNSUPPORTED`，不产生伪造局部成功。
12. **回归门槛**：旧 `/v1/generate`、Step 1~4 测试、`pnpm typecheck`、`pnpm test`、`pnpm build` 全部执行并通过，独立复核后单独提交。
