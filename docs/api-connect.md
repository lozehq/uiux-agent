# API 地址 + Key 即用

平台接入只需要两个配置：

```text
baseUrl = 你的 API 服务根地址
apiKey = 平台颁发的租户 API Key
```

调用方需要 HTTP 请求工具，但不必安装 UIUX SDK，也不必阅读项目源码或提供模型供应商 Key。模型凭据由服务端配置。普通网页聊天窗口不会因为收到一个 URL 就自动具备 HTTP 调用能力。

本机默认 API 端口是 8787；若启动时改为 8788，使用实际地址 `http://127.0.0.1:8788`。公网接入必须部署到调用方能访问的 HTTPS 地址，Studio 不是公网 API。

## 1. 从根地址发现协议

`GET /` 无需鉴权，只返回固定服务信息、鉴权格式与链接，不枚举资产或租户。

```json
{
  "service": "uiux-agent-cloud",
  "apiVersion": "v1",
  "sdkRequired": false,
  "authentication": {
    "header": "Authorization",
    "scheme": "Bearer",
    "alternativeHeader": "x-api-key",
    "credential": "tenant-api-key"
  },
  "links": {
    "bootstrap": "/v1/bootstrap",
    "openapi": "/openapi.json",
    "health": "/health"
  }
}
```

上面省略了实际响应的 `instructions`。将相对链接解析到配置的 API origin。租户 Key 不是管理 Key，也不是 Anthropic/Kimi 等模型 Key。

下面是 PowerShell 的只读接入示例。两个环境变量由调用方的安全凭据配置提供，不要把真实 Key 写进示例或聊天：

```powershell
$base = $env:UIUX_BASE_URL.TrimEnd("/")
$headers = @{ Authorization = "Bearer $env:UIUX_TENANT_KEY" }
$index = Invoke-RestMethod -Method Get -Uri "$base/"
$bootstrap = Invoke-RestMethod -Method Get -Uri "$base$($index.links.bootstrap)" -Headers $headers
$openapi = Invoke-RestMethod -Method Get -Uri "$base$($index.links.openapi)" -Headers $headers
```

也可只使用 `x-api-key` 请求头，二选一即可。URL 查询参数和 `x-admin-key` 不能代替租户鉴权。不要向第三方 URL 转发 Key，也不要自动跟随携带凭据的跨源重定向。

## 2. 读取这个 Key 能做什么

`GET /v1/bootstrap` 需要租户鉴权：

- `namespaceAccess.allowed`：Key 获准的命名空间，`*` 表示通配授权，不表示返回全部库名。
- `namespaceAccess.default`：本次接入优先使用的命名空间。显式传入，不要假设总是 `default`。
- `permissions.deliveryModes`：允许的 `hosted-bundle` / `specialized-export`。
- `permissions.hostSourceExport`：是否同时获得宿主源码导出许可；仍受组件许可证约束。
- `limits`：配置的请求/分钟、唯一组件曝光/小时、搜索数量和显式选型数量上限；不是剩余额度。
- `composerMode`：`claude` 使用模型，`deterministic` 是离线演示模式。
- `workflow`：按角色给出 OpenAPI `operationId` 和调用建议。
- `conventions`：幂等、异步、版本冲突、错误处理、交付及质量边界。
- `skills`：按任务组织的公开技能说明与请求示例，不是开发机内部技能文件。
- `quickstart`：首次调用推荐技能、步骤顺序和适合该 Key 配额的轮询间隔。
- `readiness`：区分 API 可访问和生成服务是否经过检查。`generation=not_checked` 不代表模型已就绪，`demo_only` 表示确定性演示。

Bootstrap 与 OpenAPI 共用现有租户请求限流，不消耗组件曝光额度；响应为 `private, no-store`，不能跨租户缓存。

### 直接按技能说明操作

| 技能 ID | 用途 |
| --- | --- |
| `discover_components` | 查找组件、读取设计令牌、按需分析宿主 |
| `generate_ui` | 创建会话并异步生成新组件或页面预览 |
| `edit_ui` | 读取最新版本并修改目标节点 |
| `inspect_result` | 等待任务终态或打开已获得的预览 |
| `export_ui` | 生成授权的可集成源码 |

每项技能包含 `title`、`whenToUse`、`authorized`、`prerequisites`、`inputs`、`steps`、`nextAction`。拒绝导出时 `authorized=false`、`steps=[]`，并给出 `authorizationReason` 和可用替代方式；技能存在不等于已授权。

每个 step 的方法、路径和 schema 链接从 OpenAPI 派生，使用方式如下：

1. `request` 是业务内容可替换的示例；填入用户真正的需求，不因读取说明就自动执行。
2. `authentication=tenant-key` 时使用配置的租户鉴权头；`signed-url` 只使用结果 URL，不另附 Key。
3. `resultBindings` 把响应 JSON Pointer 指向的值保存为变量。例如 `{"sessionId":"/sessionId"}`。
4. `bindings.path` 把变量填入 `{sessionId}` 等路径参数；`bindings.headers` 将新建的 `operationKey` 放入 `Idempotency-Key`。
5. `bindings.body` 的键是请求体 JSON Pointer，值是变量名。例如 `"/baseRevision":"baseRevision"`，赋值时保留数字类型，不转成字符串。
6. `bindings.url` 指向已有的完整签名预览 URL；检查同源，不重新拼接票据。
7. 有 `completion` 时，HTTP 成功码仅表示状态查询成功。必须按其中的 JSON Pointer 和终态值等待；尚未完成时不要使用缺失的结果变量。

首次生成按 `quickstart.skillId` 找到技能，再按 `quickstart.stepIds` 执行：创建会话 → 提交异步生成 → 等待成功 → 打开预览。`operationKey` 由调用方为每个新逻辑操作创建，同一操作重试不更换。修改前再次读取会话，示例默认绑定首个节点，实际应根据用户意图选择节点。

已有 `previewUrl` 的调用方可直接使用 `inspect_result` 的 preview 步骤；只有 `jobId` 时先用 status。技能列表不是必须全部执行的流水线。

这些是新增可选响应字段，新契约仍能解析不带它们的旧 bootstrap。旧客户端若固定使用“拒绝任何未知字段”的输出校验，需要刷新 OpenAPI/Schema；原有请求路径、字段和鉴权不变。

## 3. 需要完整参数时读取 OpenAPI

### 原生渲染约定

- 同时传入非空 `componentIds` 和 `hostStack` 表示**强制原生**。服务端在付费模型规划前检查依赖闭包与原生编译；失败返回 `422 ERR_SYNTH_NATIVE_REQUIRED`，不会用模型仿写后冒充原组件。异步任务则进入 failed 终态并携带该错误。
- 这是有意收紧的默认行为。仅带 `hostStack`、省略组件 ID 时，仍允许自动选型和 best-effort 合成；不带 `hostStack` 的路径不变。旧混合页面的 patch 保留已有原生节点，不把原来的生成节点突然升级为强制原生。
- 成功响应的可选 `rendering` 来自服务端：`nodes[].mode` 为 `native` 或 `generated`，`selectionSource` 区分 `caller-pinned`、`planner`、`previous-session`，生成节点另有安全的分类 `reason`。不要把模型说明或 compatibility 的 compatible 值当作实际原生挂载证据。
- `evidence: "compiled"` 与 `runtimeVerification: "not-performed"` 只表示编译和源码槽位核验，**不代表浏览器交互、视觉质量或业务状态已验收**。必须打开预览测试。Phase A 的三组件基线不包含完整聊天消息状态引擎。

`GET /openapi.json` 同样需要租户 Key。请求和响应结构从公开 Zod 契约生成，文档不包含管理接口或私有数据契约。不要硬猜路径，按 `workflow[].operationId` 在 `paths` 中查找对应方法、路径、参数和请求体。

推荐流程：

1. 可选 `getTaxonomy` / `searchCapabilities`：按具体需求检索，不做全量枚举。选用返回的 `cards[].contract.id`。
2. 可选 `analyzeHostContext`：发送宿主依赖名称与版本，不上传源码、密钥或锁文件；生成时把同一份摘要放进 `hostStack`。
3. `createSession`：传入授权的 namespace，保存 `sessionId`。
4. `generateSession`：传入需求和可选的 `componentIds`、`customizations`、`hostStack`；不指定组件时平台自动选型。
5. 推荐加 `Prefer: respond-async`，收到 202 后通过 `statusUrl` 或 `eventsUrl` 等待终态。
6. 成功后读取 `result.generation.previewUrl` 和 `result.uiIr`，打开预览检查真实效果。
7. 可选 `getSession` / `patchSession`：使用现有 `nodeId` 和当前 `baseRevision` 修改目标节点。

长任务示意：

```http
POST /v1/sessions/<sessionId>/generate
Authorization: Bearer <tenant-key>
Content-Type: application/json
Idempotency-Key: <为本次逻辑操作生成的唯一值>
Prefer: respond-async

{
  "prompt": "设计一个浅色 AI Agent 工作台，支持任务历史、消息输入与执行反馈",
  "deliveryMode": "hosted-bundle",
  "customizations": { "copyLanguage": "zh-CN", "tone": "清爽浅色工作台" }
}
```

这是结构示意，不包含真实密钥或会话 ID。`POST /v1/generate` 仍支持同步一次性生成，但没有异步模式及会话幂等保证，通常不作为长任务首选。

### 幂等与任务状态

- 会话 generate / patch 必须携带 `Idempotency-Key`，同步和异步都一样。
- 相同操作重试必须保持相同 body 和 Key；改变请求内容时使用新 Key。
- 202 仅表示已接受，不等于页面已生成。
- Job 状态为 `queued` / `running` / `succeeded` / `failed`。
- SSE 事件包括 `stage.progress`、`preview.ready`、`job.completed`、`job.failed`；`data` 是对应事件数据 JSON。以终态判断结果，不以首个进度或 HTTP 200 判断。
- 用 fetch 流发送鉴权头；浏览器原生 EventSource 不能直接设置 Bearer 头。断线用 `Last-Event-ID` 恢复，无法流式读取时使用状态接口并适当退避。
- Job 当前存在进程内存，重启或过期可能丢失。读取会话确认状态，必要时以原幂等键恢复同一操作，不创建重复任务。
- Patch 的 409 需区分版本冲突、幂等冲突和进行中状态；版本冲突先读最新会话。

### 预览与导出

- 预览使用返回的签名 URL，不改 ticket，不把票据写入公开日志。预览是沙箱界面，不代表已接真实业务后端。
- `specialized-export` 需额外许可；宿主母组件源码还需双重授权及可再分发许可证。
- 导出文件位于生成响应的 `specializedExport.files`，依赖、入口与哈希位于 `manifest`。安装依赖、接入宿主并验收，不覆盖调用方未提交的文件。
- 每个文件都有哈希。清单文件 `uiux-export/uiux-export.json` 不列入自己的 `manifest.files`，但自身仍带单独的文件哈希。

## 4. 错误处理与边界

错误响应包含 `code`、`message`、`traceId`、`ownerModule`、`faultDomain`，可能附带 `retryable`、`targetRef`、`suggestedAction`。

- 401：修正租户凭据，不能用模型 Key 或管理 Key 替代。
- 403：检查 namespace 和交付权限。
- 400 / 422：修正具体参数、兼容性或门禁问题，不原样无限重试。
- 429：退避；检索、生成及修改共享防拖库限制。
- 409：按具体错误码处理版本或幂等冲突。
- 500：根据语义模块与 traceId 排查；安全重试仍保持原逻辑操作的幂等键。
- 503 / `ERR_PLAN_MODEL_UNAVAILABLE`、`ERR_SYNTH_MODEL_UNAVAILABLE`：上游模型连接、超时或临时服务故障。查看 `issues` 的安全传输代码和 `retryable`，先由服务维护者恢复模型网关，不要更换租户 Key。
- 502 / `ERR_*_MODEL_REJECTED`：上游拒绝了模型请求，检查服务端模型凭据及 `UIUX_MODEL` 是否为网关支持的路由；这不是租户鉴权失败。
- 502 / `ERR_*_MODEL_PROTOCOL`：模型响应或流式工具协议处理失败。它与模型确实未提交有效蓝图的 `ERR_PLAN_INVALID_BLUEPRINT` 分开。

接口可发现并不等于模型供应商可用；`/health` 只证明服务进程健康。编译和静态检查也不等于页面好看、交互完整，生产交付仍需浏览器验收。

服务维护者使用 `ANTHROPIC_BASE_URL` 和模型凭据配置上游，用 `UIUX_MODEL` 指定网关实际公布的模型路由，例如 `auto/claude-opus-5-5`。不设置 `UIUX_MODEL` 时保留 composer 原默认模型；配置错误不会自动切换到其他模型。设置环境变量需在启动服务的同一个进程环境中完成，`.env.example` 不会被启动脚本自动加载。调用方仍只需要平台地址和租户 Key。

## 5. 已验证范围

`tests/api-bootstrap.test.ts` 使用实际本地 HTTP 监听及标准 fetch，不导入客户端 SDK：

- 从根地址发现 OpenAPI，检索、创建会话、异步生成、SSE/状态、签名预览、幂等重放及节点修改。
- 另一路只读取 bootstrap 的技能、示例和绑定，不加载 OpenAPI 或仓库文档，完成生成、等待结果、预览及修改。
- 检查技能与 OpenAPI 同源、权限过滤、低配额轮询建议，以及模型模式不冒充“已验收可用”。

这些测试使用离线确定性 composer，不声称验证真实模型的设计质量。
