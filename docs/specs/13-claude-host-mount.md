# Step 13 实施方案：Claude 合成模式按宿主栈原生挂载母组件

- **对应架构**：V4 Layer 3 `SYNTH`（按栈基线生成代码）+ `GATE`（G1 虚拟 FS 编译、G2 静态扫描、编译产物防泄漏）；是 `docs/specs/09-host-stack-synthesis.md` 里「未做：Claude 模式的原生挂载」那一项。
- **状态（2026-11-25）**：已实施，未提交 git。第 7 节两个取舍都按建议定为「是」（extend 节点也原样挂载；props 只由服务端生成）。13A–13F 完成，`pnpm typecheck`、`pnpm test`、`pnpm build` 全绿。实际落地和方案的出入见第 8 节。
- **写法依据**：2026-11-25 只读核对的工作区代码，基线是 `b73ec37`（工作区除 `.bridge-history/` 外无未提交改动）。

---

## 0. 现状核对（读代码得出的事实）

1. **确定性合成已经能原生挂载**：请求带 `hostStack` 时，`deterministic-synth.ts` 调 `prepareHostStack()`（`plane-b/host-runtime.ts`），把选中组件的母源码、样式和动效放进虚拟模块表，生成 `uiux-host:runtime` 挂载运行时（`host-mount-source.ts`），页面外壳由 `host-page.ts` 的 `buildHostAppModule()` 生成：`appModuleTs` 只多一行 `import { mountHostNodes } from "uiux-host:runtime"`，每个挂载节点是一个带 `data-uiux-mount`、`data-component-id`、`data-uiux-props` 的静态 `<section>`。编译走 `runTier1Gates(..., { host })`，再过 `bundle-gate.ts`（`ERR_GATE_BUNDLE_LEAK`）。
2. **Claude 合成完全没接这条路**：`claude-composer.ts` 已经把 `hostStack` 用在检索、规划和兼容求解上，但 `synthesizeWithClaude()` 的上下文里没有 `hostStack`；`SYNTH_PROMPT` 明确要求 `appModuleTs` 「no imports, React, or JSX」；`runTier1Gates` 调用时不传 `host`，所以就算模型写了 runtime import 也会被 G1 拦成 `ERR_GATE_G1_DISALLOWED_IMPORT`。结果是 Claude 模式下母组件只被当作「参考源码」，页面是模型自己重写的原生 HTML。
3. **兼容求解已为原生挂载留了口子**：`compat-solver.ts` 在宿主栈下找不到同框架替代时记 `HOST_STACK_MISMATCH`，resolution 是 `native-runtime`（「在隔离预览里跑自己的运行时」），这条对两种模式都成立。
4. **一个必须堵的口子**：宿主打包插件（`host-bundle.ts`）放行 `react`、`vue`、`motion` 等白名单包。一旦 Claude 的提交走 `host` 编译，模型在 `appModuleTs` 里写 `import React from "react"` 也能编过，这会让 patch-guard 依赖的「静态 innerHTML 锚点」模型失效。所以 Claude 模式不能只是「把 `host` 传给编译」，还要在编译前单独校验 import。
5. **会话补丁**：确定性模式的 patch 是整页重合成；Claude 模式的 patch 是只改目标节点（`node-patch.ts` 拼接 + `patch-guard.ts` 校验非目标节点逐字不变），重编译时同样没传 `host`。
6. **文件体量**：`claude-synth.ts` 已 542 行，超过 `AGENTS.md` 第 3 条约 400 行的拆分线，这次加逻辑前要先拆。

---

## 1. 目标与非目标

### 要做

- 请求（或会话）带 `hostStack` 时，Claude 合成和确定性合成一样，把能挂载的母组件**原样**挂进托管预览（自己的样式和动效），模型负责页面编排、文案、挂载节点周围的布局与样式，以及无法挂载的节点。
- 不能挂载的节点（框架不支持、依赖不在白名单、源码带残留 vault 标记、编译失败）由**模型自己写**，而不是像确定性模式那样退成模板卡片。这是 Claude 模式相对确定性模式的主要价值。
- 会话补丁在挂载模式下照常只改目标节点。
- G2、G1、编译产物防泄漏闸门、输出防泄漏闸门全部覆盖新路径；决策记录写清哪些节点是原生挂载、哪些是模型写的、为什么。

### 不做（YAGNI）

- 不做 Level-2 按宿主栈导出（`specializedPageTsx` 的栈适配、导出编译检查、水印），那是一期第 2 块，单独出方案。这次 `specializedPageTsx` 的规则保持不变。
- 不让模型改挂载组件的内部结构或 props（见第 2 节取舍）。
- 不改确定性模式的选型、规划和挂载效果；只为统一运行时契约做一处小调整（第 3 节 13A）。
- 不加新依赖。

---

## 2. 设计

### 2.1 核心思路：服务端准备挂载槽，模型原样放进节点

1. 合成前，服务端用**同一个** `prepareHostStack()` 准备挂载（和确定性模式共用，规则只维护一处）。
2. 先做一次**挂载预检编译**：只用挂载运行时和母源码模块、配一个最小入口编一遍。预检失败（母源码本身编不过）就整次关闭挂载模式、退回现在的纯原生合成，并记入决策记录。这样后面模型提交时出的 G1 错误一定是模型自己代码的问题，可以安全地把编译器原文回给模型自修复。
3. 对每个可挂载节点，服务端生成一段**挂载槽** `slotHtml`，例如：

   ```html
   <div class="uiux-host-root" data-uiux-mount="react" data-component-id="spotlight-bento" data-uiux-props="{&quot;title&quot;:…}"></div>
   ```

   props 由服务端按组件自己的 props 类型和节点文案生成（现有 `host-props.ts`），模型不能改。
4. 模型照常写静态 innerHTML 页面，只多两条规则：`appModuleTs` 的第一行必须是固定的 `import { mountHostNodes } from "uiux-host:runtime";`，并在设置 innerHTML 之后调用 `mountHostNodes(root)`；每个挂载节点的根元素里**逐字包含一次**它的 `slotHtml`，节点根元素、标题、说明和周围样式由模型决定。
5. 服务端在提交工具里校验（新增 `validateHostSlots`），不通过就回结构化的 `host_mount_error` 让模型自修复。

选这个方案而不是「让模型自己写 React/Vue 挂载代码」的原因：模型产出仍然是纯静态 HTML 字符串，patch-guard、节点锚点、G2 扫描全部原样适用；挂载运行时、props 和母源码始终由服务端控制，模型没有任何新的执行能力。

### 2.2 运行时契约统一（小改动）

现在挂载属性挂在节点 `<section>` 上。为了让模型能自由写节点根元素，把挂载属性**移到槽元素本身**：运行时查找 `[data-uiux-mount]`，挂载到该元素，`nodeId` 取 `closest("[data-uiux-node]")`，失败样式加在所属节点上。确定性模式的 `hostNodeMarkup()` 同步改成「节点 section + 同一个槽元素」，于是两种模式共用一个槽生成函数和一个运行时，不需要运行时兼容两种写法。确定性预览的视觉不变。

### 2.3 校验规则（`validateHostSlots`，提交时、编译前）

| 规则 | 违规时 |
| :--- | :--- |
| `appModuleTs` 的 import 只能是那一行固定 runtime import；有挂载时必须有，并且调用了 `mountHostNodes(` | `host_mount_error`：`disallowed-import` / `missing-runtime-import` / `missing-mount-call` |
| 每个可挂载节点的静态片段里恰好包含一次自己的 `slotHtml`（逐字，含 props） | `missing-slot` / `duplicate-slot` / `slot-tampered` |
| 页面其他任何位置都不出现 `data-uiux-mount`（不在别的节点里、不在外壳里） | `stray-mount` |
| 无挂载时（预检失败或一个都挂不了），规则退回现在的「no imports」 | 沿用现有 `blueprint_integrity_error` |

反馈只含规则 id、节点 id 和应放入的 `slotHtml`（服务端生成的文本，不含母源码或路径）。达到 `maxIterations` 仍不通过时，抛新错误码 `ERR_SYNTH_HOST_MOUNT`（`ownerModule: SYNTH`，422，`targetRef.nodeId` 指向第一个出错节点，`suggestedAction`：重试，或不带 `hostStack` 生成）。

### 2.4 提示词和载荷怎么变

- `SYNTH_PROMPT` 拆成「公共部分 + 两种工程规则」：无挂载时用现在的规则，**逐字不变**（有测试锁定）；有挂载时把「no imports」换成 2.1 第 4 点的两条规则，并说明「挂载组件自带样式和动效，不要重写它的内部标记；可以给节点根元素和周围加样式；无法挂载的节点由你按 capability 自己实现」。
- 用户载荷新增：`hostStack` 摘要（framework、styleSystem、metaFramework，不含依赖清单）；`hostMounts`：`[{ nodeId, componentId, kind, slotHtml }]`；`hostFallbacks`：`[{ nodeId, componentId, reason }]`（原因是服务端固定文案，不含路径）。
- `vault_read_component_bundle` 不变，模型仍可读闭包源码来让手写节点和挂载组件视觉一致。
- `PATCH_PROMPT`：目标节点是挂载节点时，载荷带 `targetHostSlotHtml`，规则新增「nodeHtml 必须逐字包含它一次」。

### 2.5 会话补丁

- 补丁沿用上一版的渲染模式：上一版 `appModuleTs` 有 runtime import 才走挂载补丁，否则走现在的路径（不在补丁时切换模式，否则 patch-guard 会因为 import 变化拒绝）。
- 挂载补丁时，服务端按补丁后的蓝图重新 `prepareHostStack()`，目标节点的 `slotHtml` 随新标题、说明更新；非目标节点的槽由同样输入生成，逐字不变，现有 patch-guard 不用改。
- 校验顺序：`applyNodePatchManifest` → `validateHostSlots`（只看目标节点 + 全局 stray 检查）→ 输出防泄漏 → `runTier1Gates(..., { host })` → `bundle-gate`。

### 2.6 门禁与防泄漏覆盖

| 环节 | 覆盖方式 |
| :--- | :--- |
| G2 静态扫描 | 现有 `scanTier1G2` 已扫 `appModuleTs`、`css`，有 `host` 时还扫生成的挂载运行时；新路径只是传入 `host`，规则不变 |
| G1 编译 | 走现有宿主插件：虚拟 FS、母源码只从内存表读、npm 运行时只能从 `node_modules` 白名单解析，不引入 `resolveDir: process.cwd()` |
| import 越权 | 新增的 `validateHostSlots` 在编译前拦，弥补「宿主插件放行 react」这一口子（第 0 节第 4 点） |
| 输出防泄漏 | `checkOutputForVaultLeak(candidate, closure)` 照常跑；`slotHtml` 里只有服务端生成的 props JSON，不含源码 |
| 编译产物防泄漏 | 和确定性模式一样，挂载模式下对编译后的 HTML 强制跑 `assertBundleClean()`，失败 `ERR_GATE_BUNDLE_LEAK` |
| 发给模型的载荷 | 测试断言载荷 JSON 不含 vault 标记和私有路径（槽里只有 componentId） |

### 2.7 决策记录要记什么

- 把确定性模式里的 `traceRendering()` 抽成两种模式共用的 `trace/host-rendering.ts`，Claude 模式记：
  - `rendering = host-stack native mount (N node(s): …)`，`source: host-stack`；预检失败或一个都挂不了时记 `rendering = model-written`，说明原因。
  - 每个未挂载节点一条 note：「由模型实现，因为 …」。
- 新步骤：`host_prepare`（准备了几个、退回几个）、`host_mount_probe`（预检编译 ok / 失败，失败只说失败，不带可能含私有路径的编译器原文）、每次提交的 `host_mount_error`（规则 id + 节点 id，按 attempt 编号，和现有自修复记录同一格式）、`bundle_gate`。
- 模型的 `decisionLog.componentChoices` 提示词里要求对每个节点写明「原生挂载」还是「自己实现」，便于内部复盘，仍过同一道防泄漏检查。

---

## 3. 分步实施（每步先写失败测试；按你的要求不提交 git）

### 13A · 统一挂载槽契约（确定性模式小改）

- 新 `plane-b/host-slots.ts`：`buildHostSlotHtml(nodeId, mount)`、`HOST_RUNTIME_IMPORT` 常量、`validateHostSlots()`（13B 补全）。
- `host-mount-source.ts`：运行时从槽元素读属性，`nodeId` 用 `closest`，失败样式加到节点上。
- `host-page.ts`：`hostNodeMarkup()` 用 `buildHostSlotHtml()`；`buildHostAppModule()` 用 `HOST_RUNTIME_IMPORT`。
- 测试：`tests/host-stack-synthesis.test.ts` 现有 6 例零回归；新增一例断言挂载属性在槽元素上、`section` 上不再有。

### 13B · 挂载槽校验器

- 补全 `validateHostSlots()`，纯函数，复用 `static-markup.ts` 的节点片段提取，import 检查用 `ts.preProcessFile`（不手写正则）。
- 测试 `tests/host-slots.test.ts`：合法；缺槽；重复；槽放错节点；props 被改一个字符；外壳里多出 `data-uiux-mount`；`import React from "react"`；`import "uiux-host:runtime"` 写法不对；漏调 `mountHostNodes`；无挂载时任何 import 都拒。

### 13C · 拆分 `claude-synth.ts`（纯重构）

- 提示词移到 `plane-b/claude-prompts.ts`；提交工具的公共校验链（schema → 完整性 → 防泄漏 → 门禁 → 记录）移到 `plane-b/claude-submit.ts`。`claude-synth.ts` 只剩编排，预计 ~300 行。
- 测试：现有 Claude 相关测试（`plan-synth-engine`、`generation-trace`、`leak-gate-and-hardening`、`gate-g2-static-scan`、`design-quality-and-scoped-css`）全绿，行为零变化。

### 13D · Claude 生成接入挂载

- `claude-composer.ts`：把解析好的 `hostStack` 传进 `synthesizeWithClaude` 上下文。
- 新 `plane-b/claude-host-mode.ts`：准备 + 预检 + 生成 `hostMounts` / `hostFallbacks` 载荷 + 选提示词规则；提交工具在完整性校验后、防泄漏前调用 `validateHostSlots`；编译时传 `host`，通过后跑 `assertBundleClean`。
- `host-runtime.ts`：新增 `probeHostBundle(prepared)`（用现有 `compileHostedPreviewBundle` 编最小入口）。
- `packages/schema/src/diagnostics.ts` 与 `composer/src/errors.ts`：新增 `ERR_SYNTH_HOST_MOUNT`。
- 测试 `tests/claude-host-mount.test.ts`（照 `generation-trace.test.ts` 的脚本化 mock client，离线、不花 API 费用，走 `/v1/generate` 全链路）：
  1. React 宿主：模型按槽提交 → 201，预览含 `data-uiux-mount="react"`，`bundle_gate` ok，决策记录 rendering 为 host-stack native mount；响应、预览、trace 都不含 vault 标记和私有路径。
  2. 第一次漏放一个槽 → 收到 `host_mount_error`（带节点 id 和应放的槽）→ 第二次通过；trace 记一次自修复。
  3. 模型在 `appModuleTs` 里 `import React from "react"` → 被拒（即使宿主插件能编过）。
  4. 篡改槽里的 props → 被拒。
  5. 一直不修 → 422 `ERR_SYNTH_HOST_MOUNT` 信封（ownerModule、faultDomain、targetRef 正确），不保存 Artifact。
  6. 某组件不能挂载 → 不在 `hostMounts` 里、出现在 `hostFallbacks`，模型自己写的节点被接受；trace 有对应 note。
  7. 预检失败（夹具里放一个编不过的母组件）→ 载荷无 `hostMounts`，系统提示词和现在逐字一致，trace 记 `rendering = model-written`。
  8. Vue 宿主：Vue SFC 和 HTML 组件各挂一个。
  9. 不带 `hostStack`：系统提示词、载荷字段与现在逐字一致（回归）。
  10. 发给模型的载荷 JSON 不含 vault 标记和私有路径。

### 13E · Claude 会话补丁接入挂载

- `claude-synth.ts` 补丁分支：按上一版判断模式；挂载模式下重新准备、生成 `targetHostSlotHtml`、按 2.5 的顺序校验和编译。
- 测试并入 `tests/claude-host-mount.test.ts`：
  11. 挂载会话改目标节点标题 → 新槽含新标题、非目标节点逐字不变、预览仍挂载。
  12. 补丁里删掉目标槽 → `host_mount_error` → 修正后通过。
  13. 上一版是纯原生、这次请求带 `hostStack` → 仍按纯原生补丁，不切模式。

### 13F · 收尾

- 抽 `trace/host-rendering.ts`，两种模式共用（13D 已用到时一并做）。
- 文档：更新 `docs/specs/09-host-stack-synthesis.md` 状态行（「Claude 模式的原生挂载」改为已做）、`README.md` 里合成模式说明（如有对应段落）。
- 跑 `pnpm typecheck && pnpm test && pnpm build`，报告测试数和 V4 / 一期完成度变化。

---

## 4. 涉及的包与文件

| 包 | 文件 | 变化 |
| :--- | :--- | :--- |
| `schema` | `diagnostics.ts` | 新错误码 `ERR_SYNTH_HOST_MOUNT` |
| `composer` | 新 `plane-b/host-slots.ts`、`plane-b/claude-host-mode.ts`、`plane-b/claude-prompts.ts`、`plane-b/claude-submit.ts`、`trace/host-rendering.ts` | 新增 |
| `composer` | `plane-b/claude-synth.ts`、`claude-composer.ts`、`plane-b/host-runtime.ts`、`plane-b/host-page.ts`、`plane-b/host-mount-source.ts`、`plane-b/deterministic-synth.ts`、`errors.ts` | 修改 |
| `server` / `core` / `sdk` / `ingest` / `studio` | 无 | 不改 |
| `tests` | 新 `host-slots.test.ts`、`claude-host-mount.test.ts`；`host-stack-synthesis.test.ts` 加一例 | |
| `docs` | 本文件；`09-host-stack-synthesis.md` 状态行 | |

依赖方向不变：全部改动在 `composer` 内部，只新增一个 `schema` 错误码；`server` 路由层不动。**不需要新依赖**（esbuild、typescript、react、vue、`@tailwindcss/browser` 都已在用）。

---

## 5. 怎么测

1. 每步先写该步失败测试，确认红，再最小实现到绿。
2. 每步跑 `pnpm typecheck && pnpm test`；13A、13D 改了跨包导出，再跑 `pnpm build`。
3. 全部离线：脚本化 mock Anthropic client，不连公网、不产生 API 费用。
4. 每步按 `AGENTS.md` 第 5 节自查：零母源码（载荷、响应、trace）、esbuild 虚拟 FS 未放宽、预览 CSP 不变（`HOSTED_PREVIEW_CSP` 不改）、错误码带模块前缀。
5. 收尾回归：基线 236 个测试全部保持通过。

---

## 6. 风险

1. **模型逐字抄长槽字符串**：props 是转义过的 JSON，模型可能抄错一个字符。缓解：自修复反馈直接给出完整槽文本；离线测试只能验证校验链，验证不了真实模型抄写率。如果实测失败率高，备选是把 props 移到服务端生成的运行时模块里，槽只留 `data-uiux-mount` 和 `data-component-id`，代价是确定性模式也要跟着改。
2. **模型 CSS 与母组件样式冲突**：母组件的全局类名可能被模型 CSS 覆盖。现在确定性模式也一样；先接受，在提示词里要求模型的选择器限定在自己的节点或页面外壳内。
3. **补丁时非目标槽漂移**：如果两次补丁之间组件被重新入库、props 类型变了，非目标节点的槽会变，patch-guard 会拒绝补丁，需要重新生成。这是正确的失败方式，但用户会看到一次补丁失败。
4. **重构回归**：13C 拆文件可能引入细微行为变化；用现有 5 个 Claude 相关测试文件兜底，且 13C 单独一步。
5. **真实模型效果未验证**：全部测试用 mock。建议实现完成后用真实 API 跑一两次 React 宿主样例看效果，会产生少量 API 费用，跑之前单独问你。

---

## 7. 需要你确认的取舍

1. **`extend` 节点也原生挂载（建议）。** 规划里 `strategy = extend` 的节点本意是「在母组件基础上改」。建议和 `reuse` 一样原样挂载，模型只能通过节点外壳、周围样式和 token 来适配；好处是视觉保真、规则简单。另一种是 `extend` 节点交给模型重写，适配更自由，但又回到「看起来不像原组件」的老问题。
2. **props 只由服务端生成（建议）。** 模型不能改挂载组件的 props，文案来自节点标题和说明。另一种是允许模型给每个挂载节点提交一组受限的文案 props（只限字符串、只限已存在的键、有长度上限），文案更贴页面，但多一套校验。

---

## 8. 实施结果（2026-11-25）

### 落地的文件

| 文件 | 内容 |
| :--- | :--- |
| `plane-b/host-slots.ts` | 槽生成 `buildHostSlotHtml`、固定 import `HOST_RUNTIME_IMPORT`、校验器 `validateHostSlots`（import 用 TS AST 检查；也拦 `setAttribute`、`dataset` 这类只能由代码造出的挂载标记） |
| `plane-b/claude-prompts.ts` | 原生与挂载两套提示词；原生的 `SYNTH_PROMPT`、`PATCH_PROMPT` 与改动前逐字一致 |
| `plane-b/claude-submit.ts` | 提交校验链 `SubmitPipeline`：挂载槽 → 防泄漏 → G2 + G1，记录自修复，保留最后一次拒绝用于抛错；`ERR_SYNTH_HOST_MOUNT` 抛出函数 |
| `plane-b/claude-submit-tools.ts` | 两个提交工具（整页合成、单节点补丁），共用上面的校验链 |
| `plane-b/claude-host-mode.ts` | 准备挂载、预检编译、载荷字段、决策记录 |
| `plane-b/claude-synth.ts` | 只剩编排，542 行降到 312 行 |
| `trace/host-rendering.ts` | 两种模式共用的 `rendering = host-stack native mount` 记录 |
| `schema`：`diagnostics.ts`、`trace.ts` | 新错误码 `ERR_SYNTH_HOST_MOUNT`（422）；trace 步骤状态新增 `host_mount_error` |

### 和方案的出入

1. **预检放在 `claude-host-mode.ts`**，没有加到 `host-runtime.ts`，因为只有 Claude 模式用它；预检除了编译，还对预检产物跑一次 `checkBundleForVaultLeak`，不干净也关掉挂载模式。
2. **多拆了一个 `claude-submit-tools.ts`**，否则 `claude-submit.ts` 会超过 400 行。
3. **补丁的挂载判断只看上一版**：上一版 `appModuleTs` 含固定 runtime import 才走挂载补丁，不看这次请求有没有 `hostStack`。上一版是挂载模式、这次组件却准备不出来时，直接 422 `ERR_SYNTH_HOST_MOUNT`，不退回原生补丁。
4. **测试 13（上一版原生、这次带 `hostStack` 的补丁）没有单独写**：由第 3 点的判断保证，留作后续。

### 测试

- `tests/host-slots.test.ts`（14 例）：校验器各条规则。
- `tests/claude-host-mount.test.ts`（9 例，脚本化 mock client，离线、不花 API 费用，走 `/v1/generate` 与会话补丁全链路）：React 挂载全链路及载荷、响应、预览、trace 防泄漏；缺槽自修复；`import React` 与改 props 被拒；一直不修得 422 `ERR_SYNTH_HOST_MOUNT` 且不交付；挂不了的节点由模型写；预检编译失败退回原生提示词；Vue 宿主挂 Vue SFC 与 HTML；不带 `hostStack` 时提示词与载荷不变；挂载会话补丁（先缺槽被拒再通过，非目标节点逐字不变）。
- `tests/host-stack-synthesis.test.ts` 新增 1 例：挂载属性在槽元素上。

### 剩余限制

- 全部测试用 mock 模型，真实模型能否逐字抄对长槽字符串（第 6 节风险 1）还没验证；真实 API 试跑会产生费用，需要单独确认。
- 模型 CSS 可能覆盖母组件的全局类名（风险 2），目前只靠提示词约束。
- Level-2 按宿主栈导出仍未做。

### Step 14 之后的契约变化（2026-11-25）

真实试跑里模型从没走到提交，Step 14 改了模型这一侧的契约，服务端校验规则本身不变：

- **模型不再拿 `slotHtml`**：`hostMounts` 每项是 `{ nodeId, componentId, kind, placeholder }`，`placeholder` 形如 `<uiux-host-slot node="node-grid"></uiux-host-slot>`。模型只放占位符，服务端提交时换成真实挂载槽，再跑本文 2.3 的 `validateHostSlots`。
- 补丁载荷的 `targetHostSlotHtml` 改名 `targetHostSlot`（同样是占位符）；`previousNodeHtml` 里的挂载元素也显示成占位符。
- 挂载错误回给模型的是占位符和新规则 `unknown-slot`（占位符写错或节点不对），不再回 `slotHtml`。
- 挂载模式下 `vault_read_component_bundle` 只返回模型要自己写的节点的组件源码。
- 详见 `14-submit-nudge.md`。
