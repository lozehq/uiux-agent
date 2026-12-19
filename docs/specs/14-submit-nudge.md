# Step 14 实施方案：让模型稳定地用工具交付结果

- **对应架构**：V4 Layer 3 `PLAN`（Plane A 规划）+ `SYNTH`（Plane B 合成与单节点补丁）的模型工具循环。
- **起因**：2026-11-25 真实试跑 Step 13 共 5 次（4 次 `auto/claude-opus-5-5`，1 次 `auto/kimi-k3.1-pro`），全部失败在提交之前：模型把结果写成文字收尾，没调用提交工具。挂载槽校验一次都没被真实模型触发。
- **状态**：方案第 2 版已实施（2026-11-25，第 7 节取舍全部按推荐），离线测试 276/276 通过，结果和真实试跑见第 8 节。第 1 版只在模型不提交时追问一轮，属于事后补救；用户要求「重新优化」后，本版先从根上减少「写成文字」的诱因，追问只当最后兜底。
- **写法依据**：2026-11-25 只读核对的工作区代码（含 Step 13 未提交改动）和 `@anthropic-ai/sdk@1.12.0` 的 `lib/tools/BetaToolRunner.js`。

---

## 0. 查到的事实

### 5 次试跑

| 次数 | 模型 | 阶段 | 发生了什么 | 结果 |
| :--- | :--- | :--- | :--- | :--- |
| 1 | Opus 路由组 | 规划 | 最后一轮写了约 4900 token 文字，没调用 `plan_submit_blueprint` | 500 `ERR_PLAN_INVALID_BLUEPRINT` |
| 2 | Opus 路由组 | 合成 | 规划通过；合成读完组件后把整页写成约 2 万字 markdown，没调用 `vault_submit_synthesized_ui` | 500 `ERR_SYNTH_FAILED` |
| 3 | Opus 路由组 | 规划 | 两次 `plan_submit_blueprint` 调用没进到 `run`（SDK 先做 zod 校验就拒了），随后改写文字 | 500 `ERR_PLAN_INVALID_BLUEPRINT` |
| 4 | Opus 路由组 | 规划 | 没有调用被拒；直接把一份完整蓝图 JSON 写在文字代码块里，`end_turn` | 500 `ERR_PLAN_INVALID_BLUEPRINT` |
| 5 | Kimi 3.1 Pro | 合成 | 规划正常提交通过；合成把模块和 CSS 写成约 8400 字文字，`end_turn`。文字里两个挂载槽的 `<div>` 被拆成多行，不是逐字照抄 | 500 `ERR_SYNTH_FAILED` |

两个模型都在合成这一步写成文字，说明问题主要在我们给模型的任务形态，不在某个模型。小的工具调用（12 个元素）走同一网关两个模型都正常。

### 根因（按影响从大到小）

1. **提示词在要求「写出代码」，交付方式放在最后一句。** 合成提示开头是「produce a self-contained mountApp module and CSS」，中间几十行都在讲代码怎么写，最后一段才说「Call vault_submit_synthesized_ui」。规划提示同样是「Produce a concise UiBlueprint」，最后才说「Call plan_submit_blueprint exactly once when ready」。两处都没说「文字回复会被丢弃」。模型读到的主任务是「写出来」，于是写在文字里。
2. **提交工具的描述读起来像「可选的校验器」，不是「交付入口」。** 合成：「Validate node integrity and esbuild-compile the synthesized UI.」规划：「Submit the source-free UiBlueprint for compatibility solving.」模型很容易理解成「写完后可以顺手校验一下」。
3. **合成的一次提交太大。** 一次工具调用要同时填 `title`、`designRationale`、`usedCapabilities`、`css`、`appModuleTs`，再加 6 个字段的 `decisionLog`，合计约 1–2 万字，而且整页 HTML 作为模板字符串放在 JSON 字符串里，引号和转义层层叠加。模型对「在工具参数里写一大段转义代码」明显更回避，第 2、5 次都是在要填这一大份时转成文字。
4. **宿主模式要求模型逐字照抄挂载槽。** 每个槽是一段 600–900 字、满是 `&quot;` 的 `<div>`，要原样抄进模板字符串。这既放大了提交体积，又容易抄错（第 5 次 Kimi 就把属性拆成多行），抄错会被挂载槽校验拒绝，再多一轮。
5. **宿主模式下模型仍读到已挂载组件的完整私有源码。** `vault_read_component_bundle` 返回整个依赖闭包，包括那些已经由服务端原生挂载、模型根本不用写的组件。几千行源码进上下文，既增加 token，也把模型往「把组件重写一遍」的方向带。
6. **规划的字段限制没写进提示词，校验失败走 SDK 通用错误。** `UiBlueprintSchema` 有长度和数量上限（标题 120、摘要 500、理由 400、节点最多 6 个），提示词里没写。超限时 SDK 在调用 `run` 之前就拒掉，模型只拿到通用错误（第 3 次）。提示词里的「exactly once」还会让模型在被拒后不敢再交。

### 代码现在怎么收尾

- `planner.ts` 和 `claude-synth.ts` 都是 `for await (const stream of runner)` 消费完后检查有没有提交，没有就直接抛错，不给模型第二次机会。
- SDK 循环在 `end_turn` 且没有工具调用时停止；如果循环体里调用过 `pushMessages` / `setMessagesParams`，会照常再发一轮。`tool_choice`、`thinking` 可以改，`system`、`tools` 不能改。API 不允许思考模式和强制工具同时用。这是第 4.6 节兜底的依据。

---

## 1. 总体思路

按根因逐个改，越靠前越便宜、越可能单独见效：

| 层 | 做法 | 对应根因 | 改动大小 |
| :--- | :--- | :--- | :--- |
| A | 提示词和工具描述改成「交付契约」 | 1、2、6 | 小 |
| B | 挂载槽改成短占位符，由服务端填入 | 3、4 | 中 |
| C | 合成提交拆成三步：先写 CSS，再写模块，最后提交 | 3 | 中 |
| D | 宿主模式只给模型需要自己写的组件的源码 | 5 | 小 |
| E | 放宽规划提交 schema，字段错误走结构化反馈 | 6 | 小 |
| F | 模型仍不调工具时追问一轮（兜底） | 全部 | 小 |

---

## 2. 不做的

- **不从模型文字里解析 JSON 当结果**：会绕过工具的结构校验，而合成结果必须经过挂载槽、防泄漏、编译三道闸门，只认工具提交一个入口最简单。
- **不按节点拆成多次提交、由服务端拼整页**：要改「整页是一个静态模板字符串」的契约、跨节点交互脚本怎么写，以及补丁定位逻辑，改动远大于本次。如果 A–D 之后仍不稳定，再单独出方案。
- **不关掉正常路径的思考模式**：只在兜底追问那一轮关。
- **`studio/src/morph-engine.ts` 的工具循环**：不在这次范围。

---

## 3. 各层做法

### 3.A 交付契约（提示词 + 工具描述）

- 合成、补丁、规划三份系统提示的**第一段**改成交付契约，例如合成：
  「你只能通过工具交付结果：先 `vault_write_css`，再 `vault_write_app_module`，最后 `vault_submit_synthesized_ui`。不要在文字回复里写代码、CSS 或 JSON，文字回复会被丢弃，请求会失败。工具返回错误时按提示修正后重新调用，直到返回 `compiled_ok`。」
  原来的设计与安全规则保留，挪到契约后面。
- 提交工具描述改为交付语义，例如：「Deliver the page. This is the only way to return your result; text replies are discarded.」写入类工具描述同理。
- 规划提示补上字段上限（标题 120 字、意图摘要 500 字、节点理由 400 字、节点 1–6 个、nodeId 唯一），把「exactly once」改成「调用直到返回 blueprint_ok」。
- 修正工具返回的提示文字（`HOST_MOUNT_HINT` 等），与 B、C 的新契约一致。

### 3.B 挂载槽占位符

- 给模型的 `hostMounts` 不再给整段 `slotHtml`，只给一行固定占位符，例如 `<uiux-host-slot node="node-spotlight-bento"></uiux-host-slot>`（约 60 字）。
- 模型把占位符放进对应节点根元素里；服务端在挂载槽校验之前把占位符逐个替换成真正的 `slotHtml`，之后的校验、防泄漏、编译都不变。
- 挂载槽校验改为检查：每个占位符恰好出现一次、在自己节点里、模型没有自己写 `data-uiux-mount`、没有未知占位符。
- 补丁模式：`previousNodeHtml` 里服务端先把槽换回占位符再给模型，提交后再换回去，`targetHostSlotHtml` 换成 `targetHostSlot` 占位符。
- 这改了 Step 13 的契约（原来是「模型逐字放置 slotHtml」），spec 13 第 8 节要补一条说明；对外 API 不变，生成结果不变。

### 3.C 合成提交拆成三步

新增两个写入工具，提交工具变小：

| 工具 | 参数 | `run` 立即做的检查 |
| :--- | :--- | :--- |
| `vault_write_css` | `css` | CSS 静态规则（@import、expression、未定义变量） |
| `vault_write_app_module` | `appModuleTs` | 宿主模式下导入行、占位符、`mountHostNodes(root)` 调用；静态安全规则 |
| `vault_submit_synthesized_ui` | `title`、`designRationale`、`usedCapabilities`、`decisionLog?` | 用已写入的 CSS 和模块走原来的完整流程：蓝图完整性 → 挂载槽 → 防泄漏 → 编译 |

- 每次调用体积约原来的三分之一到一半，错误也能只改一部分：比如编译报 CSS 错，只重写 CSS 再提交。
- 后写的覆盖先写的；没写过就提交，返回结构化错误说明缺哪一份。
- 单节点补丁本来就小（只交一个节点），保持一次提交不拆。
- `pipeline.accepted` 的含义不变，`claude-synth.ts` 收尾逻辑不变。

### 3.D 宿主模式收窄源码

- 宿主模式下 `vault_read_component_bundle` 只返回需要模型自己写的节点（`hostFallbacks` 和没有挂载槽的节点）的闭包；全部节点都已挂载时返回空闭包，并说明无需阅读。
- 防泄漏闸门照旧用完整闭包检查（不放松）。
- 非宿主模式不变。

### 3.E 规划提交 schema

- `plan_submit_blueprint` 的 `inputSchema` 放宽为「对象」，字段在 `run` 里用 `UiBlueprintSchema.safeParse` 校验（现在已经这么做），失败返回 `{ status: "blueprint_error", issues, hint }`，`hint` 列出字段上限。
- 工具描述里写明字段要点，弥补少了 JSON Schema 的字段提示。

### 3.F 兜底追问（第 1 版方案的核心，降为兜底）

- 新建 `packages/composer/src/tool-loop.ts` 的 `drainToolRunner`，替换两处手写循环，同时累计 usage。
- 某一轮结束时如果还没有被接受的提交、这一轮没有工具调用、追问次数没用完：把本轮回复推回（去掉 thinking 块），追加固定追问「你还没有调用工具交付结果，文字回复会被丢弃，现在调用 `<下一步工具名>`」，下一轮 `tool_choice` 强制该工具、`thinking: disabled`。
- 合成时「下一步工具」按进度选：CSS 没写就是 `vault_write_css`，模块没写就是 `vault_write_app_module`，否则是提交工具。
- 每个阶段最多 1 次；用完还不交，抛原错误，并在 trace 和错误信息里写明「模型没有调用提交工具」。

---

## 4. 改动文件

| 文件 | 层 | 改动 |
| :--- | :--- | :--- |
| `packages/composer/src/plane-b/claude-prompts.ts` | A B C | 三份提示改为契约开头；宿主规则改为占位符；各类 hint 同步 |
| `packages/composer/src/plane-a/planner.ts` | A E F | 规划提示加字段上限、去掉 exactly once；提交工具描述与 schema；接 `drainToolRunner` |
| `packages/composer/src/plane-b/claude-submit-tools.ts` | A C | 新增 `vault_write_css`、`vault_write_app_module`；提交工具改为读已写入的草稿；描述改为交付语义 |
| `packages/composer/src/plane-b/claude-submit.ts` | C | `SubmitPipeline` 加草稿存放（css、appModuleTs） |
| `packages/composer/src/plane-b/host-slots.ts` | B | 占位符生成、替换、校验规则 |
| `packages/composer/src/plane-b/claude-host-mode.ts` | B D | 给模型的 payload 改为占位符；按节点收窄闭包 |
| `packages/composer/src/plane-b/claude-synth.ts` | B C D F | 工具列表加两个写入工具；补丁上下文的槽换占位符；接 `drainToolRunner` |
| `packages/composer/src/tool-loop.ts`（新） | F | 循环、usage 累计、兜底追问，约 80 行 |
| 测试 mock（6 个文件） | C F | 假 runner 补空 `pushMessages` / `setMessagesParams`；按新三步调用改写合成提交的脚本 |
| `docs/specs/13-claude-host-mount.md` | B | 第 8 节补「挂载槽改为占位符」 |

`packages/schema` 不改：输出结构、trace 状态都沿用现有值。不装新依赖，不提交 git。

---

## 5. 测试（全部离线）与实施步骤

| 步骤 | 内容 | 新测试 |
| :--- | :--- | :--- |
| 14A | 提示词与工具描述（A） | 快照式断言：三份提示第一段是交付契约；工具描述含「only way」 |
| 14B | 占位符（B） | 占位符被替换后通过挂载槽校验并编译；占位符缺失、重复、放错节点、模型自写 `data-uiux-mount` 各自被拒；补丁模式的占位符往返 |
| 14C | 三步提交（C） | 正常三步通过；没写 CSS 就提交被拒并说明缺什么；只重写 CSS 修好编译错 |
| 14D | 收窄源码（D） | 全部挂载时闭包为空；有回退节点时只含它的组件；防泄漏仍用完整闭包 |
| 14E | 规划 schema（E） | 字段超限收到 `blueprint_error` 和 hint，再交通过 |
| 14F | 兜底追问（F） | 只写文字 → 追问 → 交付成功；追问轮参数为强制工具、关思考、无 thinking 块；追问后仍不交按原错误码报错且只追问 1 次；第一次就交付时不追问 |
| 14G | 全量验证 | `pnpm build`、`pnpm typecheck`、`pnpm test`；更新本文件与 spec 13 第 8 节 |

Step 13 已有的挂载槽测试（14 + 9 例）按占位符契约改写，覆盖面不减。预计新增约 18 例，全量从 260 到约 278。

---

## 6. 真实网关试跑与 token 估算

确认并通过离线测试后，用 `auto/kimi-k3.1-pro`（用户指定）跑：先 1 次 React，通过了再 1 次 Vue，最多 2 次生成。仍用 `data/trial-runs/13-claude-host/` 的脚本，记录每步是否走工具、是否触发兜底追问、挂载槽校验和自修复轮数、token。

估算依据：第 5 次 Kimi 实测（规划约 6k 输入、6k 输出；合成两轮约 11k 输入、5.6k 输出）。新方案合成多两轮工具调用（每轮重发上下文），但 D 去掉了已挂载组件的源码，B 缩小了提交体积：

| 部分 | 输入 token | 输出 token |
| :--- | ---: | ---: |
| 规划 | 6k–12k | 4k–7k |
| 合成（读 tokens + 三步交付 + 可能 1 次自修复） | 20k–35k | 8k–15k |
| **一次生成合计** | **约 26k–47k** | **约 12k–22k** |

两次生成合计约 5–9 万输入、2.5–4.5 万输出。

**风险**：这个网关是路由组，背后的模型不一定和名称一致；强制工具如果被网关忽略，兜底追问也救不回来。A–D 是降低模型「写成文字」的倾向，不能保证 100%，所以保留 F。

---

## 7. 需要你确认的取舍

1. **挂载槽改成短占位符、由服务端填入（B，建议做）。** 模型不再抄 600–900 字的槽，抄错的问题直接消失，提交也小很多。代价是改了 Step 13 的契约，已有的挂载槽测试要按新契约改写。另一种是保留逐字照抄，只在提示里强调「不换行、不改空白」，改动小但抄错和体积问题都还在。
2. **合成提交拆成三步（C，建议做）。** 每次调用小一半以上，出错只重写一部分。代价是多两轮调用，每次生成约多 5–10k 输入 token。另一种是保持一次提交，只把 `decisionLog` 挪到提交成功后的单独小工具，体积减少约两成。
3. **宿主模式只给模型需要自己写的组件源码（D，建议做）。** 少几千 token，也不再把模型往重写组件的方向带。防泄漏检查不放松。
4. **兜底追问保留，每个阶段最多 1 次（F，建议做）。** 前面几层失效时才用，追问那一轮关思考、强制调用工具。
5. **A（交付契约）和 E（规划 schema 放宽、写明字段上限）** 改动小、没有明显代价，建议直接做，不单独征求意见。

---

## 8. 实施结果（2026-11-25）

### 落地的改动

| 文件 | 内容 |
| :--- | :--- |
| `plane-b/claude-prompts.ts` | 合成、补丁提示词开头就是交付契约（「文字回复会被丢弃」）；三个合成工具名常量；`deliveryNudge()` 追问文案 |
| `plane-b/claude-submit-tools.ts` | 新增 `vault_write_css`、`vault_write_app_module` 两个草稿工具；`vault_submit_synthesized_ui` 用草稿编译，仍接受内联 css/appModuleTs；补丁提交先换回占位符 |
| `plane-b/host-slots.ts` | 占位符 `hostSlotPlaceholder`、展开（普通字符串、JSON 转义、模板字符串都处理）、`collapseHostSlots`、`collapseNodeMounts`、`hasLeftoverPlaceholder` |
| `plane-b/claude-submit.ts` | 草稿存放、展开占位符、`unknown-slot` 规则；挂载错误只回占位符；模型一次工具都没调时错误信息写明 |
| `plane-b/claude-host-mode.ts` | `hostMounts` 改为 `placeholder`；`componentIdsToWrite()` 缩小给模型的源码 |
| `plane-b/claude-synth.ts` | 接入草稿工具、缩小的源码、占位符补丁载荷、`drainToolRunner` |
| `tool-loop.ts`（新） | `drainToolRunner`：汇总用量；某轮没调工具且还没交付时，带回上一轮回复（去掉思考块）追问 1 次，强制调用下一步工具、关思考，之后交还工具选择 |
| `plane-a/planner.ts` | 提示词写明交付契约和全部字段上限；提交工具入参放宽，字段错误回 `path` 和 `hint`；接入追问；`maxIterations` 4→6（`claude-composer.ts` 的上限同步） |
| `plane-b/scoped-css.ts` | 修 G2 误报：`behavior` 只在整个属性名时拦，`scroll-behavior`、`overscroll-behavior` 放行（真实试跑发现） |

### 和方案的出入

1. **补丁时目标节点的旧挂载元素按元素收成占位符**（`collapseNodeMounts`）：补丁会给目标节点生成新槽（props 跟着新标题变），旧槽不再和任何新槽逐字相等，只按逐字替换收不回来。离线测试发现。
2. **规划的迭代上限从 4 调到 6**，给一次字段错误重交和一次追问留位置。
3. **G2 的 `behavior` 误报**不在方案里，真实试跑撞到，顺手修了，见下。

### 测试

- `tests/claude-host-mount.test.ts` 改成占位符契约，新增「只给要写节点的源码、三步提交、只重存模块」和「手写挂载元素、未知占位符」两类用例（10 例）。
- `tests/submit-delivery.test.ts`（新，12 例）：占位符各种写法和三种字符串里的展开；按 SDK `BetaToolRunner` 行为写的假 runner 上测追问（正常路径不追问、去思考块、强制工具 + 关思考、之后交还、最多 1 次、只有思考块时的占位文字、不能操控的 runner 不追问）；规划的字段上限、宽入参、`blueprint_error` 带 `hint`、永不提交时报规划错误；合成端到端：纯文字回复被追问进第一步 `vault_write_css` 再三步交付，永不调工具时只追问 1 次且不交付。
- `tests/gate-g2-static-scan.test.ts` 新增 3 例：`behavior` 紧凑写法和大写仍拦；`scroll-behavior`、`overscroll-behavior` 放行。
- `pnpm build`、`pnpm typecheck` 通过，`pnpm test` 276/276（实施前 260）。

### 真实试跑：Kimi 3.1 Pro，React，1 次

| 项 | 结果 |
| :--- | :--- |
| 规划 | 搜索 2 次、读 tokens、一次 `blueprint_ok`，没写成文字 |
| 合成 | 读 tokens → `vault_write_css`（约 1 万字符）→ `vault_write_app_module`（约 4400 字符）→ `vault_submit_synthesized_ui`，三步全走工具 |
| 占位符 | 两个挂载节点各放 1 次，位置正确；载荷里没有 `data-uiux-mount` |
| 结果 | 422 `ERR_GATE_G2_UNSAFE_SCRIPT`：CSS 里减少动效的 `scroll-behavior: auto` 被 G2 误判（已修）。模型随后回了一句「我将修复 CSS…」就结束，没再调用工具 |
| 追问 | 0 次：试跑脚本包了一层 runner，没把 `setMessagesParams` 传过去，追问被关掉了（脚本已修；产品代码没有这层包装） |
| 用时与 token | 242 秒；输入 25.3k（其中缓存读 19.5k）、输出 10.3k，在第 6 节估算范围内 |

结论：交付契约、三步提交和占位符在真实模型上生效，之前 5 次都卡住的「写成文字不提交」这次没出现。两个拦路问题都已修，复跑结果见下。

### 修复后复跑：Kimi 3.1 Pro，React 1 次 + Vue 1 次（用户确认「再跑一次」）

| 项 | React | Vue |
| :--- | :--- | :--- |
| 结果 | 201 交付 | 201 交付 |
| 规划 | 一次 `blueprint_ok` | 一次 `blueprint_ok` |
| 合成工具 | 读 tokens → 同一轮写 CSS + 模块 → 提交 | 读 tokens → 写 CSS → 写模块 → 自己又重写一遍 CSS 和模块 → 提交 |
| 提交 / 自修复 | 1 次提交 `compiled_ok`，0 轮自修复 | 1 次提交 `compiled_ok`，0 轮自修复 |
| 追问 | 0 次 | 0 次 |
| 占位符 | 两个挂载节点各 1 次 | 1 个挂载节点 1 次 |
| 预览里的原生挂载 | 两个 React 母组件都在 | Vue 母组件在 |
| 防泄漏 | 预览和 trace 里没有 vault 标记、私有路径 | 预览里没有 vault 标记、私有路径 |
| 用时 | 244 秒 | 179 秒 |
| token（输入 / 缓存读 / 输出） | 27.8k / 7.7k / 13.6k | 22.7k / 18.6k / 13.5k |

两次 token 都在第 6 节估算范围内。Vue 预览里还剩两处 `uiux-host-slot` 字样：模型在 CSS 里同时写了 `.kanban-region>uiux-host-slot` 和 `.kanban-region>[data-uiux-mount]` 两个选择器，占位符元素已被换掉，前一个选择器不再命中任何元素，无害。

## 9. 母组件页面上 Kimi 两次失败后的修正（2026-11-25）

在「AI 产品落地页，聚光灯便当网格 + 快捷键命令面板 + 动态定价矩阵」（真实风格库、specialized-export）上用 Kimi 3.1 Pro 跑了 2 次，都没交付：

1. **合成用完迭代上限**（`ERR_SYNTH_FAILED`）：挂载文案被拒 2 次（模型给服务端固定为空的快捷键列表填了值），模块先写成文字、追问后只写了 51 字符，第一次提交 `blueprint_integrity_error`，改好后的第 8 轮提交因到达上限没执行。G-MOTHER 没跑到。
2. **规划提交被拒后不再提交**（`ERR_PLAN_INVALID_BLUEPRINT`）：错误回复说顶层字段全缺（模型把蓝图包在一层里），模型回「我现在修正并提交」就结束；强制工具的追问经网关返回空回复（usage 0/0）。

另外查到：SDK `BetaToolRunner` 在调 `run()` 之前先用 zod `parse` 校验入参，失败直接回 `is_error`，提交管线和 trace 都看不到，也没有我们写的修复提示。

| 文件 | 改动 |
| :--- | :--- |
| `checked-in-run.ts`（新） | `checkedInRun()`：把工具的 `parse` 换成原样返回，入参校验全部在 `run()` 里做，进 trace、带提示 |
| `plane-a/planner.ts` | 提交工具的 schema 列出全部顶层字段和节点字段（仍都可选）；包了一层或整个是 JSON 字符串的蓝图先拆开再校验；错误回复带 `receivedKeys`，缺顶层字段时提示写明「字段放在顶层」，并说明「下一条回复再调用，文字回复会结束请求」；`maxIterations` 6→8 |
| `plane-b/claude-submit-tools.ts` | 合成和补丁提交工具套 `checkedInRun`，schema 错误走已有的 `compile_error` 回复 |
| `tool-loop.ts` | 追问默认最多 2 次：第 1 次只带回回复追问、不改工具选择和思考；第 2 次才强制工具、关思考 |
| `claude-composer.ts` | 合成 `maxIterations` 默认 8→14（一页约 6 轮，每次被拒提交多 2 轮，再加 2 次追问）；规划上限 `min(8, …)` |
| `plane-b/mount-copy.ts` | `stripFixedEmptyLists()`：服务端固定为空的列表直接清空、不拒，保存回复里用 `keptEmpty` 告诉模型 |

对使用方可见的行为变化：最坏情况下单次请求多花几轮模型调用（规划最多 8 轮、合成最多 14 轮）；模型多给的空列表内容会被静默丢掉（回复里写明）；trace 里会多出 SDK 以前吞掉的 `compile_error` / `blueprint_error`。

测试：`tests/submit-delivery.test.ts` 按两步追问改写，新增包一层 / JSON 字符串的蓝图被接受、`receivedKeys` 和顶层提示、提交 schema 错误进 trace 并能修复后交付；`tests/mount-copy.test.ts` 新增固定空列表清空。

## 10. PLAN 终止标记兼容（2026-11-26）

离线使用已安装的 SDK `1.12.0` 和模拟 SSE 复现：同一份合法 `plan_submit_blueprint`，`stop_reason=tool_use` 会执行；`stop_reason=end_turn` 则使 SDK 结束而不执行提交。2026-11-25 的 Agent 工作台实跑只保存了汇总回执，未保存该次结束标记，因此不能认定本次兼容问题就是那次失败的根因。

- `tool-loop.ts` 提供显式 opt-in 的 `endTurnSubmission`。仅 PLAN 启用；等待 SDK 循环结束，最后一条响应须为 `end_turn`、恰好包含一个指定提交调用、且该工具块有 `content_block_stop`、原始 JSON 分片能被严格 `JSON.parse`，才通过同一个蓝图提交校验函数处理（不使用 SDK 对残缺 JSON 的宽松补全）。正常 SDK 已接受的结果不再提交；不会多发模型请求。
- 不从普通文字提取 JSON，不恢复多工具/重复提交、其他工具、未闭合工具块、截断或拒绝的响应。经过强制追问后也不放行截断的调用。合成工具的交付逻辑不变。
- 保留 HTTP 状态与 `ERR_PLAN_INVALID_BLUEPRINT`；在现有诊断 `issues` 中增加 `reason`（`missing_submission` / `invalid_blueprint` / `stop_reason_mismatch`）、白名单内的 `stopReason`、`turns`、`submissionAttempts`、`endTurnToolMismatch`、最多 20 项 `validationIssues`（仅 schema 字段路径和校验码）。不含回复文字、工具入参、未知字段名或思维内容。
- SDK 读取规划流抛出的非 `ComposerError` 统一转为不含原始异常正文/原因的 PLAN 诊断，`reason=model_stream_error`，避免非法 JSON 被归成 SYNTH 故障或把工具入参写入日志。
- `tests/planner-sdk-delivery.test.ts` 使用真实 SDK、本地 `fetch` 替身和 SSE 协议覆盖这些分支，并通过 `/v1/generate` 验证诊断和日志的脱敏；包括仅缺最后一个 `}`、但 SDK 仍可补出全部字段的反例。普通 `tool_use` 在最后一轮仍能正常提交。

本轮没有调用真实 Kimi，也没有生成新的界面样例；实测验收仍须通过项目 API 单独进行。

