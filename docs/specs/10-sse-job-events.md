# Step 10：异步 Job 与 SSE 状态推送

- **对应架构**：V4 Layer 3 `IR`（SSE 状态归会话与 UI IR，错误码 `ERR_IR_*`）；协议参考 V3「SSE 标准化事件流契约」与 SDK `jobs.streamEvents` / `waitForReady`。
- **状态**：2026-11-25 已实施，未提交。测试在 `tests/session-sse-jobs.test.ts`（11 条）。

## 1. 行为

- **开启方式**：`POST /v1/sessions/:id/generate` 与 `/patch` 带 `Prefer: respond-async`（RFC 7240）时返回 `202` + `JobHandle`，附 `Location`（状态地址）和 `Preference-Applied: respond-async`。不带该头时仍是原来的同步 `201`，契约不变。
- **前置校验仍同步返回**：缺幂等键、命名空间越权、限流、`baseRevision` 冲突等在建 Job 之前就以 `DiagnosticEnvelope` 直接返回，不会进入事件流。
- **轮询**：`GET /v1/jobs/:jobId` 返回 `JobStatusResponse`（status / stage / percent / lastEventId / result / error）。原有 `GET /v1/sessions/:id` 轮询不受影响。
- **推送**：`GET /v1/jobs/:jobId/events`（`text/event-stream`）。先发 `retry: 3000`，按序重放已有事件，再实时推送，终态事件后关闭；默认每 15 秒一条 `: keep-alive` 注释。
- **断线续传**：请求头 `Last-Event-ID: n` 只回放 id 大于 n 的事件；格式不对返回 `400 ERR_GW_VALIDATION`。事件 id 是每个 Job 内的递增序号。

## 2. 事件

| 事件 | data | 说明 |
| --- | --- | --- |
| `stage.progress` | `jobId, stage, percent, traceId` | stage ∈ understand / plan / match / resolve / compose / engineer，percent 只增不减 |
| `preview.ready` | `jobId, sessionId, revision, artifactId, previewUrl, expiresAt, uiIrNodes` | 交付已落库、预览可访问 |
| `job.completed` | `jobId, sessionId, revision, result` | `result` 与同步 `201` 响应同形 |
| `job.failed` | `jobId, sessionId, httpStatus, error` | `error` 为标准 `DiagnosticEnvelope`，与同步失败一致 |

进度来自决策记录器的阶段回调，只向外传公开阶段名，不带计划细节、母组件或源码。V3 中 Tier 2 的 `gate.refined` / `gate.retrying` 仍为 [Later]。

## 3. 鉴权与隔离

- 两条 `/v1/jobs` 路由都走 `tenantAuth`（Bearer 或 `x-api-key`，不接受查询串密钥）和会话命名空间与限流守卫。
- Job 按租户存放：其他租户读取一律 `404 ERR_IR_JOB_NOT_FOUND`，不暴露 sessionId。
- 幂等：异步重试同一幂等键返回同一个 Job（进行中或已完成）；同步重试仍按原规则返回 `201` 重放或 `409`。失败的 Job 会释放幂等占用。

## 4. SDK

- `sessions.startGenerate()` / `startPatch()` 返回 `JobHandle`，自动注入幂等键。
- `jobs.get()` 轮询；`jobs.streamEvents()` 是 async iterator，断线或无终态结束时带 `Last-Event-ID` 重连（默认最多 3 次，遵守服务端 `retry`），网络错误、429、5xx 可重试，其他 4xx 直接抛出。
- `jobs.wait()` 订阅到终态并返回结果；失败时抛 `UiuxApiError`（来自 `job.failed` 的诊断）；流不可用时退化为一次轮询。
- `parseSseStream()` 单独导出，可用于自定义消费。

## 5. 已知限制

- Job 存在进程内存（`InMemoryJobStore`，保留 15 分钟、每租户最多 100 个已完成 Job），服务重启即丢失，多实例部署需要换成共享存储和消息通道。
- 无状态的 `POST /v1/generate` 没有异步模式，只覆盖会话的 generate / patch。
- 浏览器原生 `EventSource` 不能带 Bearer 头，浏览器端需用 fetch 流（SDK 即此方式）或服务端代理。
- 后台运行在同一进程的事件循环里，没有独立队列和并发上限。
