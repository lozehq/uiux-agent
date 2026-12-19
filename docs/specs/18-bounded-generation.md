# 18 · 有界规划与上下文预取（2026-11-26）

## 目标

减少页面生成的串行模型往返。改动限于 composer 内的 PLAN、SYNTH 和已有工具循环；公开 API 请求/响应、SDK、数据库与门禁顺序不变。沿用本项目母组件原生挂载、节点 Patch 和服务端装配，不引入新的 Agent 编排框架。

## 已实施

### PLAN：准备上下文与停止规则归一处

`plane-a/planning-context.ts` 负责请求级上下文和检索预算：

- 显式 `componentIds`：批量读公开契约和设计令牌，不做检索，不向规划模型提供搜索工具。
- 未指定资产：服务端先按需求召回最多 6 个公开候选；仅允许最多 2 个新的补充查询。
- 查询按去掉首尾空白、合并空白和小写归一，相同查询的不同 limit 共享同一个 Promise；返回按调用方 limit 裁剪。
- 并发查询先扣预算再 await，不会因同时调用突破预算。补充查询没有引入新资产时停止新的检索；已经在途的查询可以完成。
- 候选再次经 `projectPublicContract` 投影；缓存只在当前请求内，不混租户或命名空间。
- 规划器首个请求附候选、tokens 与剩余搜索预算。明确要求简短 rationale，并在证据足够时直接提交。
- 规划回合上限：显式资产最多 3 次，自动发现最多 6 次，调用方给出的更小上限仍优先。规划 effort 从 high 调到 medium，保留原 token 上限以避免硬截断完整蓝图。

### SYNTH：已有数据直接提供

- 生成和节点 Patch 的 userPayload 都附 `designTokens`；没有令牌时明确为 null。
- 保留原 token 读取工具兼容旧调用，但它只读同一份内存数据，提示词要求不为重复读取而调用。
- 原生挂载节点的源码不送模型。只对需要模型自行实现的闭包保留源码读取工具；闭包为空时不提供空工具。
- 优先交付完整 CSS、模块和交互，减少叙述与重复决策日志；effort 改 medium，原 `max_tokens` 上限与所有门禁保留。

### 工具循环：交付已验证则立即结束

- 新增内部 opt-in `stopOnDelivery`，PLAN/SYNTH 均启用。
- 仅正常 `stop_reason=tool_use` 时调用 SDK 的 `generateToolResponse()`；SDK 缓存结果，不重复运行工具。验证后的 `pendingTool()` 为 null 时结束，不再请求一轮“已完成”的文本。
- 校验失败继续原有修复循环；拒绝、截断、异常结束与 end_turn 兼容逻辑保持独立。没有该 SDK 方法的测试替身/包装器保持原行为；实际包装器需透传此方法才能获得提前结束的收益。

## 验证与效果边界

- 新增 `planning-context.test.ts`：显式路径、投影、归一去重、并发预算、无新候选停止、请求隔离和真实模型入参契约。
- 新增 `synthesis-context.test.ts`：tokens 直送、仅一次存储读取、空闭包工具隐藏、私有挂载源码不进入请求、fallback 读取、节点 Patch、实际编译。
- `planner-sdk-delivery.test.ts` 使用真实 SDK + 离线 SSE，证明成功路径只发 1 次模型请求，先错后修只发 2 次；不会为了收尾再多发请求。
- 更新原测试中与新工具可用性、规划预算冲突的断言，保留无泄漏、编译及结构一致性校验。

上述结果证明请求/工具数量减少，并不证明真实模型质量或耗时已经达到某个秒数。提供方是否遵循 effort 需要真实试跑验证。已有在途 Kimi 请求不会加载这些新行为；本次没有为了验证提速额外并发发起付费请求。

### 提交草稿：空占位字段不得抹掉已保存内容

真实 Kimi 样例曾返回 201，但交付的 page.css 只剩系统基础规则；视觉验收为失败。提交工具存在可复现的空字段覆盖路径：先通过写工具保存完整 CSS，再在最终元信息中带 css 空字符串，会把草稿抹掉。

最终提交现在把已有草稿上的空/纯空白 css、appModuleTs 当作省略，不覆盖已保存内容；非空内联修正仍有效。需要有意清空时走明确的写工具，未有草稿时合法的空 CSS 仍可交给已有组件样式处理。`synthesis-draft-preservation.test.ts` 验证样式、模块和编译结果保留。该缺陷路径已复现，但旧样例未记录最终提交原文，不能据此证明旧样例的确切原因。

## 模型协议与紧凑页面一次提交（2026-11-26 补充）

`model-request-policy.ts` 集中管理模型请求参数，不承载鉴权、传输或编排。根据 Kimi 官方接口说明（https://platform.kimi.ai/docs/api/chat），Kimi 3 始终启用推理，原生 effort 为 low/high/max，默认 max，不接受关闭 thinking。识别到 Kimi 3 路由时显式发送 `reasoning_effort: low`，并将 Messages 兼容层的 `output_config.effort` 也设为 low，不发送 `thinking`；两次交付追问均为普通追问，不再关闭推理强制工具。其他模型保留 adaptive/medium 及现有兜底。真实 SDK 离线 SSE 测试断言了逐轮线上请求 JSON，而不仅是 helper 返回值。兼容网关是否有效转发该预算仍须看真实运行。

小页面优先通过已有 `vault_submit_synthesized_ui` 一次提交完整 CSS、模块和元信息；大页面仍可使用写草稿工具分步提交，修复只重写错误部分。两条路径共用 `SubmitPipeline`，没有新旁路。真实 SDK 离线 API 集成测试在仅两个模拟模型请求（PLAN 一次、SYNTH 一次）内拿到 201 和带页面 CSS 的 200 预览，门禁完整执行。

## 原生 Kimi 传输与分段计时（2026-11-26 补充）

一次带计数的 Messages 兼容层试跑定位到：SYNTH 首事件在约 15.3 秒出现，到六分钟总截止前输出约 42,563 个推理字符，工具 JSON 为零。这说明该次主要时间消耗在推理输出，而非全程排队或本地打包。原生 Chat Completions 的小型 CSS 工具诊断用时 25.8 秒成功返回，任务复杂度不同，不能当作整页提速倍数。

`kimi-transport.ts` 是显式选择的 fetch 适配器：只对同源 Kimi 3 Messages 请求转换到原生 `/chat/completions`，其他模型原样透传。只支持本项目使用的文本与本地函数工具，未知内容类型拒绝；原生推理内容仅在调用历史中保留以满足 Preserved Thinking，不写入 trace/公开页面。适配器将流事件转换回 SDK 事件，工具执行、预算、PLAN/SYNTH 门禁仍由原有代码管理。上游失败不伪装为成功；截断映射为 max_tokens，未终结的流拒绝。

调用方在已有 Anthropic 客户端上配置 `fetch: kimiMessagesFetch(fetch)` 即可选择该通路，网关必须在同一 origin 提供两个 API；不得把此适配器指向不支持 Chat Completions 的服务。Kimi 请求禁用 SDK 的 Messages thread 扩展，直接携带完整历史，避免无用的协议探测。每轮上限为 12,288（推理和工具输出合计；实跑 8,192 时已在 176 秒生成约 21,471 个工具参数字符，但完整页面被截断，因此按实测调高），大型页面仍可分写草稿；若截断仍拒绝交付，不能靠放行半页来满足延迟目标。其他模型的输出上限不变。

试跑仅记录请求头等待、首事件、字节数、事件数、推理/文字/工具 JSON 字符数，禁止保存思维内容；页面是否合格仍以完整门禁和本地浏览器验收为准。

## 指定组件快路径与实际工具 schema 兼容

`ClaudeUiComposerOptions.planningMode = "selected-components"` 是服务端显式选择：仅请求确有 componentIds 时用既有 DeterministicPlanner 生成蓝图，再走同一个兼容求解器和真实模型合成；未指定资产或未开启该模式时保留模型规划。没有新的租户 API 开关，不能由客户端绕过选型或门禁。真实 SDK 离线测试证明该路径一次模型请求可完成经门禁的预览，缺失资产仍由兼容求解拒绝。

原生网关实跑出现过明确上游拒绝：`properties.props.propertyNames: $ref is not allowed in this schema`。`tool-schema.ts` 在传输边界展开本地 JSON Schema 引用，不改原始工具的校验；约束冲突保留为 allOf，循环、外部、缺失引用直接拒绝，不访问外部地址。原生流适配同时保留 Request 的 method/headers/signal；取消下游会先取消上游读取，避免 pending next() 挂起。

## 小范围 CSS 修复优先于模型重写

完整真实 Kimi 草稿曾在母组件门禁被 8 项 CSS 问题拦下：根容器的继承字号/行高、非布局 transition 和未使用的选择器。现有 `stripMotherViolations` 能将 15,975 字符安全清理为 15,250 字符，重新检查无剩余 G-MOTHER 问题；不必让模型再生成整页。

普通合成提交现在在返回 mother_integrity_error 前尝试已有的确定性修复，但要求保留至少 90% CSS 文本，且仍有真实样式声明；超过该范围、标记/脚本问题继续交给模型。小修复仍走泄漏、G2、G1，最终导出仍单独清洗并编译。任何阶段清理成空/仅注释 CSS 都拒绝；Patch 的最终完整性重验保留，不能将空修改当成功。

`data/export-samples/kimi-agent-console-20261126-revalidated` 是原始真实模型草稿的离线 HTTP API 复验产物（201，0.3 秒），不是一次新的模型生成；README 和 receipt 明确记录来源。新的实时完整生成另行验收，不把回放耗时算成模型耗时。

## 已完成的技术通路验证（不代表正式组件库效果验收）

样例：`data/export-samples/kimi-agent-console-20261126-composed`。

**验收结论更正：** 用户明确指出 UI 质量不合格。本例使用 `:memory:` 临时库，资产是试跑时创建的状态标记和此前 Kimi 生成的整页包装，没有从正式 `data/registry.sqlite` 的现有组件中检索组合。因此只能证明一次真实模型调用、原生挂载和导出通路可用；不能作为正式组件库的视觉质量或生成速度验收。此前浏览器 PASS 仅覆盖样式存在、响应式和少量交互，不代表设计效果合格。

- 新的真实 Kimi 3.1 Pro 请求，原生 Chat Completions 传输，服务端 selected-components 规划，经项目 HTTP `/v1/generate` 返回 201；签名预览 GET 200。
- 27.6 秒、一次模型请求、552 个输出 token；首流事件约 15.08 秒。生成 9 个源码/清单/署名文件和一个自包含预览。
- 复用已通过验收的 Kimi AgentWorkbench 母组件，模型只写编排，不把整个页面再次生成；源代码保持服务端私有，按租户许可通过导出门禁交付。临时库不修改生产注册库。
- 浏览器验收 PASS：102 条 CSS 生效，1440×1000 桌面侧栏与正文网格正常，390×844 手机侧栏可折叠，两尺寸无横向溢出；工具详情展开/收起与本地输入反馈稳定，无阻断错误。截图和回执在样例目录。
- 这是组件复用路径的单次验收，不是从零写整页的同条件速度对比，不外推到所有需求或 p95。自由生成大页面仍受输出规模、模型推理与自修次数影响；截断和门禁失败仍拒绝交付。
- 本轮全仓构建、类型检查与 50 个测试文件/476 项回归通过，代码未提交。

## 正式 Assistant UI 资产接入

- `INGEST`：正式库的 Assistant UI `lib/utils.ts` 是 `export { cn } from "cn"` 的安装占位文件。离线闭包只对该来源、路径和确切占位形状使用既有 `clsx` / `tailwind-merge` helper；不改官方组件入口，不给在线解析器增加 `cn` 白名单。写入库的文件内容变了，原有内容哈希会让重入库自然更新。
- `SYNTH`：宿主预览的填参器识别 `readonly T[]` 与组件闭包内声明的类型别名；例如消息片段、计划步骤、工具项列表不再因缺省为 `undefined` 而在 React 渲染时出错。
- 在正式注册库的副本只重新入库 Assistant UI，并核对 `elements-message-pair`、`elements-agent-plan`、`elements-tool-group`、`elements-artifact-card` 的原生挂载和 MIT 许可原文。`elements-tool-call` 另需未获准的 `radix-ui`，不是这个样例所用资产。生产注册库和原始样式库文件没有修改。
- 先复现再修的回归见 `tests/library-closure.test.ts`、`tests/demo-props.test.ts`。全仓 build、typecheck、50 个测试文件 / 481 项通过。
- 正式样例 `data/export-samples/kimi-agent-console-formal-validated-20261126/`：Kimi 经项目 `POST /v1/generate` 两轮请求、163.9 秒生成，接口 201、签名预览 200。选择四个正式组件联合编译，导出入口每个 ID 各有一个原生挂载点；四个组件入口与库内原件 AST 相同（忽略注释和相对依赖路径重写）。25 个回执文件的 SHA-256 全部一致。数据为虚构演示，不能外推为从零生成耗时。

- 浏览器分别在桌面和手机确认了四件组件可见且工具组原生展开有效；单独的 `preview-components.html` 依据清单和已渲染的原生挂载点标注来源，未改动原始预览或导出。样例不是全面视觉/交互验收：原页完成数文案不一致，点击输入提交依赖被签名预览沙箱阻止的原生表单事件；本地键盘快捷键实测可用。合成提示已要求本地按钮绑定直接点击处理，不改 CSP。本次最新 build、typecheck 与 51 个测试文件 / 496 项均通过。

## 托管预览默认标注来源

`bundler.ts` 为新编译的签名预览装入 `preview-provenance.ts`。标注界面放在页面根之外并由 Shadow DOM 隔开，不重排应用或覆盖母组件样式。它默认显示，右下角可隐藏和恢复。

宿主运行时在 React 提交、Vue/HTML 挂载后记录真实状态，只把已经成功且显示出内容的原生组件标成蓝色（公开契约名和 ID）。挂载中、挂载失败、关闭且只剩宿主打开按钮的组件均不计为原生已显示；HTML 挂载物被替换会撤掉旧标注。没有原生挂载的区块用中性「生成区 · 非原生」标识，不展示候选资产或猜测来源，也不把确定性合成说成模型生成。

标签文案通过 DOM 的 `textContent` 赋值。没有新存储、请求、SDK 项或 CSP 权限；历史产物和 Level-2 源码导出不带预览控件。Vitest 验证默认包、运行时状态、会话 Patch 和导出隔离，另外在实际 CSP 的回环 Chrome 中验证了桌面/390px 布局、隐藏重开及回退不误标。

## 后续按基准推进

下一阶段再评估组件编排 IR 快路径、最多两路独立区块生成与渐进预览。它们需要独立的节点输出契约、状态所有权、整页装配校验和真实视觉/交互样本；不在本次改动中假装已实现。并行分工不得让多个生成器同时改全局样式或同一个节点，也不得绕过 G-MOTHER/G2/G1/导出校验。
