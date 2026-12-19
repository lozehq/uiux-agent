# Step 15 实施方案：Level-2 按宿主栈导出（带母组件、编译检查和水印）

- **对应架构**：V4 Layer 3 `EXP`（Level-2 受控脱敏导出：白名单、AST 清洗与残留校验）+ `GATE`（导出编译检查）+ `SYNTH`（导出与预览同源）；是 `docs/specs/09-host-stack-synthesis.md` 里「未做：9E 的 Level-2 按栈导出」那一项，也是 V4 一期剩下的「宿主栈代码导出，带编译检查和水印」。
- **状态（2026-11-25）**：已实施，未提交 git。第 7 节六个取舍按建议定下，取舍 3 选 B（入库保存许可证原文并已重新入库）。实施结果和与方案的出入见第 8 节。
- **写法依据**：2026-11-25 只读核对的工作区代码，基线 `b73ec37`，外加 Step 13、14 的未提交改动（保留，不 reset / checkout / clean）。

---

## 0. 现状核对（读代码得出的事实）

1. **Level-2 导出只有一个文件**：`generation-service.ts` 在保存 Artifact 前调 `stripForSpecializedExport()`（`composer/src/export-sanitizer.ts`），取 `specializedPageTsx`，没有就退回 `appModuleTs`，做 TS AST 去注释、CSS 去注释、残留复扫，加一行 `/* UIUX Cloud Specialized Export | Ref: uiux-wm-<16hex> */`。响应里 `specializedExport` 只有 `watermarkId`、`code`、`css`、`strippedVaultMetadata`。
2. **导出不带母组件**：确定性模式的 `specializedPage()` 只出一个带标题和段落的 React 占位组件；Claude 模式的提示词（`claude-prompts.ts`）根本不提 `specializedPageTsx`，挂载模式下多半退回 `appModuleTs`，也就是一段 `innerHTML` 字符串加一行 `import { mountHostNodes } from "uiux-host:runtime"`，用户项目里跑不起来。
3. **导出不做编译检查**：sanitizer 只做语法解析，不编译、不查 import。
4. **预览这边已经有现成的「母组件可交付」判断**：`prepareHostStack()`（`plane-b/host-runtime.ts`）会按 import 图从入口收集可达文件，去注释后再查 vault 标记，只放行 `host-bundle.ts` 白名单里的 npm 包；挂不了的节点进 `fallbacks`，带固定原因。props 由 `host-props.ts` 生成。Claude 模式和确定性模式共用它。
5. **许可证只有一个字符串**：vault 记录的 `provenance.license` 来自入库（`style-library-ingest.ts`），入库时用 `isLicenseAllowed()` 过一道商用安全白名单。库里**没有保存许可证原文和版权行**。`docs/style-library-coverage.md` 还记着几类「仅私库源码、不得再分发」的来源（Snippet License、Commons Clause、只允许成品使用的免费许可）。
6. **防泄漏规则会误伤署名**：sanitizer 的 `VAULT_METADATA_PATTERN` 把 `sourceRepo`、`extensionGuide` 这两个词本身当成泄漏，所以署名文件里不能出现这两个字段名。
7. **宿主栈与会话**：`GenerateUiRequestBaseSchema` 已有 `hostStack`，会话 generate 继承同一套字段，所以会话里的导出走同一条 `generation-service` 路径。
8. **不用新依赖就够**：`vue/compiler-sfc` 已在用，它的 `parse()` 能把页面 HTML 解析成元素树（拿来做 HTML→JSX 转换）；esbuild 已在用；没有 `@types/react`，所以本步做不了 React 全量类型检查，只能做编译和 import 解析检查。

---

## 1. 目标与非目标

### 要做

- 带 `hostStack` 且 `deliveryMode = specialized-export` 时，导出一个**多文件包**：宿主框架的页面文件 + 被挂载母组件的脱敏源码 + 样式 + 依赖清单 + 署名文件。用户把整个目录放进项目，装上清单里的依赖，就能直接用，母组件是原样的源码、样式和动效。
- **导出和预览同源**：导出页面由服务端从最终的预览页面（`appModuleTs` 里的静态 HTML + 挂载槽）确定性转换出来，不再让模型另写一份 `specializedPageTsx`。预览里挂了哪些组件，导出里就是哪些组件；会话补丁改了预览，导出自然跟着变。这也消掉了 09 里「预览和导出是两份实现」的代价。
- 每个导出文件过 AST 清洗和残留复扫，整包过一次编译检查，每个文件带水印，清单带每个文件的 sha256。
- 任何一步失败都 fail closed：不保存 Artifact、不签预览票据、不返回部分产物。

### 不做（YAGNI）

- 不带 `hostStack` 的 Level-2 导出保持现状，逐字节不变。
- 不做 git diff / PR 补丁、CLI 落盘、MCP 写入等交付形态（V3 的远期内容）。
- 不做不可去除的水印（源码水印本质上都能删，见 2.6）。
- 不做 React 全量类型检查（缺 `@types/react`，加依赖要另问你）。
- 不剥离单个文件内部的未选变体，只按 import 图丢掉没被引用的文件。
- 不改预览 CSP、不改 Plane A、不改 SDK 的 0 母源码约束。

---

## 2. 设计

### 2.1 导出包长什么样

以 React 宿主、页面名 `SynthesizedPage` 为例（目录名和页面名都由服务端生成、只含安全字符）：

```text
uiux-export/
  SynthesizedPage.tsx          页面：data-uiux-node 锚点、文案、布局，按节点 import 母组件
  page.css                     页面样式：和预览同一份页面 CSS 加宿主 token 默认值；母组件自己 import 的 CSS 留在组件目录里
  page-behaviors.ts            预览 mountApp 里的交互代码（去掉 innerHTML 赋值和 mountHostNodes 调用）
  components/<componentId>/…   被挂载母组件的脱敏源码：只含从入口可达的文件，保留原文件名
  shared/…                     闭包里的共享模块（如 lib/cn.ts），`@/` 导入改写成相对路径
  uiux-export.json             清单：水印、框架、样式体系、文件列表和 sha256、需要安装的 npm 包和版本、是否需要 Tailwind、每个组件的许可证
  THIRD_PARTY_NOTICES.md       每个母组件的许可证名称和上游地址
```

- **Vue 宿主**：页面是 `SynthesizedPage.vue`，`<template>` 基本就是预览的 HTML（Vue 模板本来就是 HTML），挂载槽换成 `<SpotlightBento v-bind="…" />`，交互代码放进 `onMounted`；母组件是原 `.vue` 文件。
- **HTML 宿主**：`index.html` 片段 + `page.css` + `page.js`；HTML 母组件直接内联进页面，`data-slot` 文案按预览的值填好。HTML 母组件里的 `<script>` 在预览里已经去掉，导出也一样。
- **向后兼容**：`specializedExport.code` / `css` 仍然返回页面文件和页面样式；新增 `files`、`manifest` 两个可选字段（2.7）。只认旧字段的调用方拿到的至少是页面本身。

### 2.2 页面怎么从预览转出来（`export/page-*.ts`）

1. 取最终输出的 `appModuleTs`，用现有 `static-markup.ts` 拿到唯一的静态 innerHTML 字符串（G 规则已保证它是静态的）。
2. 用 `vue/compiler-sfc` 的 `parse()` 把这段 HTML 解析成元素树（不加依赖）。
3. 按宿主框架生成页面：
   - **React**：元素树转 JSX（`class`→`className`、`for`→`htmlFor`、`style` 字符串→对象、空元素自闭合、`aria-*` / `data-*` 原样、文本转义）。挂载槽 `<div class="uiux-host-root" data-uiux-mount …>` 换成 `<div className="uiux-host-root"><SpotlightBento {...props} /></div>`。props 用挂载时同一份 `HostMountSpec`；受控 props（如 `open`）生成 `useState`，回调生成触发 `uiux:action` 事件的函数，行为和预览里的挂载运行时一致。
   - **Vue**：模板基本原样，槽换成组件标签加 `v-bind`。
   - **HTML**：槽换成母组件的 HTML（文案已填）。
4. 交互代码：从 `mountApp` 函数体里用 TS AST 去掉 `root.innerHTML = …` 和 `mountHostNodes(root)` 两条语句，剩下的放进 `page-behaviors.ts` 的 `wirePage(root)`，页面在 effect / `onMounted` 里调用一次（带「已绑定」标记，避免 React 开发模式双调用重复绑定）。
5. 母组件源码：按 `prepareHostStack()` 已经算出的可达文件集合复制，用 `ts.preProcessFile` 拿到 import 位置，把 `@/…` 和跨目录相对路径改写到新布局里。npm 包导入原样保留，`framer-motion` 这种在预览里被改写成 `motion/react` 的别名，导出里**保留原写法**，清单里列原包名。

### 2.3 哪些组件进导出（和预览共用一处判断）

在 `prepareHostStack()` 加一个 `exportMode` 选项，只在 `specialized-export` 时开启，规则只维护这一处，Claude 和确定性两种模式都走它：

| 规则 | 不满足时 |
| :--- | :--- |
| 组件许可证在「可再分发」白名单里（第 7 节取舍 2） | 该节点不挂载，进 `fallbacks`，原因「its license does not allow redistributing source」 |
| 组件框架与宿主相同，或是 HTML 组件（第 7 节取舍 4） | 同上，原因「it uses another framework than the host」 |
| 现有的所有规则（可达文件都在闭包里、白名单 npm 包、去注释后无 vault 标记、Vue SFC 能编译） | 现状不变 |

被挡下的节点在**预览里也不挂载**，由模型（Claude 模式）或模板卡片（确定性模式）实现。这样用户在预览里看到的就是导出拿到的。决策记录里每个被挡节点都有一条 note。

### 2.4 清洗与防泄漏（`EXP`，扩展 `export-sanitizer.ts`）

新增 `sanitizeHostExport(pkg, tenantId, artifactId)`，对包里每个文件按类型处理，规则沿用 Step 3：

| 文件类型 | 处理 |
| :--- | :--- |
| `.ts` / `.tsx` / `.js` / `.jsx` | 现有 `sanitizeTypeScript`：AST 去掉带标记的注释，解析失败 fail closed |
| `.vue` | `<script>` 走 TS 清洗；`<template>` 去 HTML 注释；`<style>` 走 CSS 清洗；清洗后再用 `compileVueSfc` 解析一遍 |
| `.css` | 现有 `sanitizeCss` |
| `.html` | 去 HTML 注释 |
| 清单 / 署名 | 服务端生成，只含许可证名、上游地址、包名版本、哈希；不出现 `sourceRepo`、`extensionGuide` 字段名 |

清洗完对**整包每个文件**复扫：`VAULT_METADATA_PATTERN`、`findVaultMarkers()`、以及 `bundle-gate.ts` 里用的私有路径检查（闭包里的原始绝对或内部路径不得出现）。任何一项命中都抛 `SpecializedExportSanitizationError`，返回现有的 `ERR_EXP_SANITIZE_FAILED`，不保存 Artifact。不复制 `demo` 角色文件、`examples`、`extensionGuide`、`provenance`（署名文件里只写许可证名和上游地址）。

### 2.5 编译检查（`GATE`，新 `export/export-gate.ts`）

清洗之后、加水印之前，对整包做一次离线编译：

- 虚拟文件系统：包里每个文件都在内存表里，`onResolve` 只认包内相对路径；清单里列出的 npm 包标 `external: true`，**不解析到磁盘**；其他 import（`node:fs`、`../../secret`、清单外的包）一律报错。
- React / HTML：esbuild 以页面文件为入口打包一次（`jsx: "automatic"`，不输出产物，只看错误）。
- Vue：每个 `.vue` 先过 `compileVueSfc`，产出的模块再进同一个 esbuild 检查。
- 额外断言：每个挂载节点在页面里恰好 import 并渲染了一次它的组件；`data-uiux-node` 锚点和预览一一对应。
- 失败报新错误码 `ERR_GATE_EXPORT_COMPILE`（`ownerModule: GATE`，422，`faultDomain: quality_gate`，`targetRef.componentId` 指向出错文件所属组件，`suggestedAction`：改用 `hosted-bundle` 或去掉该组件重试）。导出是服务端确定性生成的，编译失败说明是生成器或母源码的问题，不回给模型自修复。外部消息不带编译器原文（可能含路径），原文只进内部日志。

### 2.6 水印

- 每个文件第一行写水印注释：`/* UIUX Cloud Specialized Export | Ref: uiux-wm-<16hex> */`（HTML 和 Vue 用 `<!-- -->`）；页面根元素加 `data-uiux-wm="uiux-wm-<16hex>"`。水印 ID 算法不变（租户 + 产物 ID 的 sha256）。
- 清单记录每个文件清洗后的 sha256；审计日志 `ui.generate` 记 `watermarkId`、文件数和导出的组件 ID，方便以后按水印追溯是哪个租户拿走的。
- 和 README 现有说法一致：这是**明文、可删除**的溯源标识，不是加密水印。文档和响应字段都不宣称不可去除。

### 2.7 契约变化（`packages/schema`）

| 文件 | 变化 |
| :--- | :--- |
| `generation.ts` | `specializedExport` 加可选 `files: [{ path, contents, sha256 }]`（路径只允许包内相对路径，`.strict()`，数量和大小有上限）与可选 `manifest`（framework、styleSystem、`dependencies: Record<包名, 版本>`、`requiresTailwind`、`components: [{ componentId, license }]`） |
| `security.ts` | `TenantPolicySchema` 加 `allowHostSourceExport: boolean`，默认 `false`（第 7 节取舍 1） |
| `diagnostics.ts` | 新错误码 `ERR_GATE_EXPORT_COMPILE`（422） |
| `trace.ts` | 新步骤 `export_build`、`export_gate` 用现有状态值，不加新枚举 |

服务端顺序（`generation-service.ts`，沿用 Step 3「先清洗后交付」）：合成 → 暴露配额 → **构建导出包 → 清洗 → 编译检查 → 加水印** → 保存 Artifact → 签票据 → 响应。没有 `allowHostSourceExport` 的租户，带 `hostStack` 请求 Level-2 时走现在的单文件页面导出（不带母组件源码）。

导出包由 composer 构建（它手里有闭包和挂载信息），`ComposeResult` 加可选 `hostExport`；server 只调用 composer 导出的 `sanitizeHostExport` 和 `checkHostExport`，路由层不放规则，不直连 Store。

---

## 3. 分步实施（每步先写失败测试；按你的要求不提交 git）

### 15A · 契约

- 改 `schema/src/generation.ts`、`security.ts`、`diagnostics.ts`、`index.ts`；`server/src/config.ts` 读新租户开关（默认关）。
- 测试 `tests/host-export-contracts.test.ts`：新字段可选、旧响应照常通过；`files[].path` 含 `..`、绝对路径、盘符、反斜杠时拒绝；新错误码能构造完整诊断信封。

### 15B · 导出模式下的组件筛选

- `host-runtime.ts`：`prepareHostStack({ …, exportMode })` 加许可证和同框架两条规则；新 `export/export-license.ts` 放「可再分发」白名单（只这一处）。
- `deterministic-synth.ts`、`claude-host-mode.ts`：`specialized-export` 时传 `exportMode`。
- 测试并入 `tests/host-export.test.ts` 第一部分：受限许可组件在导出模式下不挂载、预览也不挂载、trace 有 note；同框架和 HTML 组件照常挂载；`hosted-bundle` 请求的挂载结果和现在逐字一致（回归）。

### 15C · 导出包构建

- 新 `composer/src/export/`：`host-export.ts`（编排）、`export-layout.ts`（路径和 import 改写）、`page-react.ts`、`page-vue.ts`、`page-html.ts`、`page-behaviors.ts`（从 `mountApp` 提交互代码）、`export-manifest.ts`（清单和署名）。每个文件控制在 400 行内。
- `types.ts`：`ComposeResult.hostExport?`；两种合成模式和 Claude 补丁分支在出结果前调用 `buildHostExport()`。
- 测试：React / Vue / HTML 宿主各一例，断言文件布局、页面里每个挂载节点 import 并渲染对应组件、props 和预览槽里的一致、`@/lib/cn` 被改写、`framer-motion` 保留原名并进清单、demo 文件和 examples 不在包里、页面锚点和预览一一对应。

### 15D · 清洗、复扫与水印

- 扩展 `export-sanitizer.ts`：`sanitizeHostExport()`，按 2.4 分类型清洗、整包复扫、加水印、算哈希。文件已近 200 行，按需把多文件逻辑拆到 `export/export-sanitize-files.ts`。
- 测试：母源码注释里的 `@vault` / `@internal` 被清掉、普通注释保留；字符串里残留 `VAULT_PROPRIETARY_*` → `ERR_EXP_SANITIZE_FAILED` 且 Artifact Store 为空、响应无 `previewUrl`；私有路径残留被拦；每个文件都有水印，清单哈希和文件内容一致；署名文件里没有 `sourceRepo`、`extensionGuide`。

### 15E · 编译检查

- 新 `export/export-gate.ts`：`checkHostExport(pkg)`，按 2.5。
- 测试：三种宿主的合法包通过；包里 import `node:fs`、`../../secret`、清单外的包都报 `ERR_GATE_EXPORT_COMPILE`；断言 esbuild 从未读宿主磁盘（`onLoad` 只命中虚拟命名空间）；语法错误的母组件（夹具）被拦且外部消息不含路径。

### 15F · 服务端接入与会话

- `generation-service.ts`：按 2.7 的顺序接入；没有新开关的租户走旧路径；审计记录水印。
- 测试（离线，确定性模式 + 脚本化 mock Claude client，照 `claude-host-mount.test.ts` 的写法）：`/v1/generate` 全链路三种宿主；Claude 挂载模式的导出页面来自模型提交的页面；会话补丁后导出跟着变、非目标节点对应的组件文件逐字不变；没有新开关的企业租户拿到旧的单文件导出；普通租户仍 403 `ERR_EXP_FORBIDDEN`；不带 `hostStack` 的 Level-2 响应逐字节不变；暴露配额照旧计入。

### 15G · 收尾

- 文档：本文件补实施结果；`09-host-stack-synthesis.md` 状态行把「9E 的 Level-2 按栈导出」改成已做；README 的 Level-2 一行补「宿主栈导出带母组件源码、编译检查、可删除水印」。
- 跑 `pnpm typecheck && pnpm test && pnpm build`，报告测试数和 V4 一期完成度。

---

## 4. 涉及的包与文件

| 包 | 文件 | 变化 |
| :--- | :--- | :--- |
| `schema` | `generation.ts`、`security.ts`、`diagnostics.ts`、`index.ts` | 新可选字段、租户开关、错误码 |
| `composer` | 新 `export/` 目录（`host-export.ts`、`export-layout.ts`、`page-react.ts`、`page-vue.ts`、`page-html.ts`、`page-behaviors.ts`、`export-manifest.ts`、`export-license.ts`、`export-gate.ts`） | 新增 |
| `composer` | `export-sanitizer.ts`、`plane-b/host-runtime.ts`、`plane-b/deterministic-synth.ts`、`plane-b/claude-host-mode.ts`、`plane-b/claude-synth.ts`（补丁分支）、`types.ts`、`index.ts` | 修改 |
| `server` | `generation-service.ts`、`config.ts` | 修改 |
| `core` / `sdk` / `ingest` / `studio` | 无 | 不改（取舍 3 选「补原文」时 `ingest` 要改，单列一步） |
| `tests` | 新 `host-export-contracts.test.ts`、`host-export.test.ts`；夹具加一个受限许可组件和一个编不过的组件 | |

依赖方向不变：规则在 `composer`，`server` 只调用；`sdk` 仍只依赖 `schema`。**不需要新依赖。**

---

## 5. 怎么测

1. 每步先写失败测试确认红，再最小实现到绿。
2. 每步跑 `pnpm typecheck && pnpm test`；15A、15C、15F 改了跨包导出，再跑 `pnpm build`。
3. 全部离线：确定性模式 + 脚本化 mock Claude client，不连公网、不产生 API 费用。
4. 每步按 `AGENTS.md` 第 5 节自查：Plane A 与 SDK 仍 0 母源码；母源码只出现在 Level-2 且开了新开关的租户的导出里；esbuild 虚拟 FS 没放宽；导出走真实 AST 清洗和残留复扫；错误码带模块前缀。
5. 收尾回归：现有全部测试保持通过，不带 `hostStack` 的 Level-2 和所有 `hosted-bundle` 结果不变。

---

## 6. 风险

1. **这是一次安全边界的放宽**：以前 Level-2 只给页面级代码，这次会把母组件的源码闭包交给租户。缓解：单独的租户开关（默认关）、许可证白名单、整包清洗和复扫、水印和审计。但源码一旦交出就收不回来，这一点没有技术手段能解决。
2. **HTML→JSX 转换的边角**：模型写的页面可能有少见属性或内联 SVG。转换器只处理解析树，不用正则；转不了的属性 fail closed 走编译检查报错，测试覆盖 SVG、`style`、布尔属性。
3. **交互代码搬家**：`mountApp` 里的代码原本假设自己先设了 innerHTML。搬进 effect 后 DOM 已由框架渲染，查询选择器照样能用；但如果模型的代码依赖「重新设 innerHTML」，导出里会失效。G 规则已禁止动态拼节点外壳，风险较低，测试覆盖常见写法。
4. **用户项目的环境差异**：编译检查只证明包内自洽、依赖都在清单里，不证明在用户的 Next / Vite 配置下一定跑得通（例如 Tailwind 大版本不同、路径别名、SSR 下的 `window`）。清单里写明要求；真实项目验证建议做完后拿一个空 Vite 项目手工试一次。
5. **署名不完整**：库里没有许可证原文和版权行，MIT / Apache 要求随源码附上版权声明，只写许可证名称和链接在法律上不够完整（见取舍 3）。

---

## 7. 需要你确认的取舍

1. **母组件源码随导出交付，并加单独租户开关（建议）。** 开了 `allowHostSourceExport` 的企业租户拿到被挂载母组件的脱敏源码闭包；只有 `allowSpecializedExport` 的租户维持现在的单文件页面导出。另一种是不加开关、所有 Level-2 租户都拿源码，简单但把现有 Level-2 租户的权限默默放大了。
2. **只导出许可证允许再分发的组件（建议）。** 白名单是 MIT、Apache-2.0、BSD-2/3、ISC、Unlicense、CC0 和内部组件；Snippet License、Commons Clause、只允许成品使用之类的组件在导出模式下不挂载，预览里也由模型或模板实现。另一种是全部照导，由租户自己负责合规，风险在我们这边。
3. **许可证原文怎么办（需要你定）。** 选项 A：本步署名文件只写许可证名称和上游地址，清单标出「缺原文」，入库保存原文另排一步。选项 B：本步先改离线入库，把样式库里已保存的许可证原文和版权行存进 vault，再导出，需要重新入库一次。我倾向 B，因为 MIT 要求附版权声明，A 交出去的包在合规上有缺口；但 B 多一步 `ingest` 改动和一次重新入库。
4. **宿主没装的依赖不拦，列进清单（建议）。** 比如母组件用 `motion` 而宿主没装：导出照常，清单里列「需要安装 motion@^12」，Tailwind 同理。另一种是像 09 原计划那样拦下、该节点不挂载，导出更「即插即用」，但很多动效组件会因此挂不上。
5. **跨框架组件在导出模式下不挂载（建议）。** React 宿主里的 Vue 组件（或反过来）预览能跑，但导出没法原生 import。建议导出模式下这类节点由模型或模板实现，保证预览等于导出。另一种是导出里带一段跨框架适配代码，能保留组件，但不再是「原生挂载」。
6. **Vue 和 HTML 宿主本步一起做（建议）。** 09 当时定的是「一期只做 React 导出」，但现在预览已经能挂 Vue 和 HTML，Vue 模板本身就是 HTML，额外工作主要是 `page-vue.ts` 和 SFC 清洗，不加依赖。另一种是本步只做 React，Vue / HTML 宿主请求 Level-2 返回 `ERR_DISC_HOST_UNSUPPORTED`，工作量少约三分之一。

---

## 8. 实施结果（2026-11-25，未提交）

六个取舍按建议定下，取舍 3 选 B。15A–15G 全部做完。

### 8.1 落地的文件

| 包 | 文件 |
| :--- | :--- |
| `schema` | `generation.ts`（`HostExportFile` / `HostExportManifest`、`isSafeExportPath`）、`security.ts`（`allowHostSourceExport`，默认 `false`）、`vault.ts`（`provenance.licenseText`）、`diagnostics.ts`（`ERR_GATE_EXPORT_COMPILE`） |
| `ingest` | 新 `license-text.ts`；`style-library-ingest.ts`、`pipeline.ts` 把许可证原文存进 vault，并计入内容哈希（所以重新入库不需要 `--force`） |
| `composer` | 新 `export/`：`export-types.ts`、`export-license.ts`、`page-tree.ts`、`page-behaviors.ts`、`page-react.ts`、`page-vue.ts`、`page-html.ts`、`export-layout.ts`、`export-manifest.ts`、`host-export.ts`、`synth-export.ts`、`export-sanitize-files.ts`、`export-gate.ts`；改 `host-runtime.ts`、`deterministic-synth.ts`、`claude-host-mode.ts`、`claude-synth.ts`、`claude-composer.ts`、`export-sanitizer.ts`、`bundler.ts`、`types.ts`、`errors.ts`、`index.ts` |
| `server` | `config.ts`（新开关）、`generation-service.ts`（传开关、选导出路径、审计）、新 `host-export-delivery.ts`（清洗 → 编译检查 → 记 trace） |
| `fixtures` | `fixtures/components/LICENSE`（MIT 原文） |
| `tests` | `host-export-contracts.test.ts`（17）、`ingest-license-text.test.ts`（3）、`host-export.test.ts`（12）、`host-export-blocking.test.ts`（3）、`host-export-claude.test.ts`（1） |

### 8.2 和方案的出入

1. **水印在编译检查之前加**：2.7 写的是「清洗 → 编译检查 → 加水印」。实际是 `sanitizeHostExport()` 一次完成清洗、复扫、加水印和算哈希，编译检查再跑在**最终交付的文件**上。水印只是注释和一个 `data-` 属性，不影响编译；这样编译检查证明的就是用户拿到的那一份，哈希也不用算两次。
2. **私有名不过路由层**：复扫要用闭包里的私有路径和 `sourceRepo` 名，但 server 不能直连 Store。composer 把这份名单放进导出包的内部字段 `privateNames`，只供清洗用，不进响应。导出布局本身会复用文件名（`components/<id>/<原文件名>`），复扫前先把导出路径本身抠掉，避免误报。
3. **「每个挂载节点恰好 import 一次」改成「每个组件都从入口可达」**：编译检查用 esbuild 的 metafile 确认清单里每个组件的文件都被页面引到；锚点和预览一一对应由测试断言，不在网关里重算。
4. **依赖版本以宿主为准**：清单里的版本范围先取宿主 `hostStack.dependencies` 里的，宿主没列才用母组件入库时声明的，都没有就写 `*`。宿主没装的包进 `missingDependencies`，不拦（取舍 4）。
5. **显式跨框架请求早就被拒**：`componentIds` 同时点名 React 和 Vue 组件的 Level-2 请求，现有兼容求解就返回 `ERR_SYNTH_COMPAT_CONFLICT`。取舍 5 实际管的是自动规划留下的跨框架节点（例如 Vue 宿主里没有 Vue 定价组件时留下的 React 定价矩阵）：导出模式下它不挂载，`hosted-bundle` 照旧挂。
6. **没做的**：React 全量类型检查（缺 `@types/react`）；编译检查只证明包内自洽，没有在真实 Vite / Next 项目里跑过（风险 4）。

### 8.3 验证

- `pnpm typecheck`、`pnpm build` 通过；`pnpm test` 31 个文件 312 项全部通过（本步前基线 26 个文件 276 项，新增 36 项）。
- 重新入库：`pnpm ingest:demo` 和 `pnpm ingest:style-library`，写入 `data/registry.sqlite`。
