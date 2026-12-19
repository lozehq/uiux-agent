# Step 9 实施方案：按宿主技术栈合成（HostStackProfile）

- **对应架构**：V4 Layer 3 `DISC`（宿主栈摘要解析，0 母源码）+ `SYNTH`（按栈基线生成代码）；协议参考 V3 的 `POST /v1/contexts/analyze`、`HostStackProfile`、SDK「宿主上下文采集器」。
- **排期依据**：`docs/specs/07-plan-synth-engine.md` 把「宿主项目栈自动采集（HostContext）」排在 Step 9。本方案只做宿主栈这一半，SSE 阶段推送单独成步，不在这里。
- **状态**：只是方案，没有改任何代码。第 6 节的两个取舍已于 2026-11-25 定下（预览不跑宿主框架；一期只做 React）。开工前仍按 `AGENTS.md` 第 6 条逐步确认，按下面的小步 Test-First 实施、每步单独提交。
- **2026-11-25 更新（已部分实施，未提交）**：按用户「按宿主栈合成」的要求，取舍一改为**预览按宿主栈原生挂载母组件**：请求带 `hostStack` 时，确定性合成把选中组件的母源码、样式和动效经虚拟 FS 编进预览，React / Vue SFC / HTML 三种挂载（`plane-b/host-runtime.ts`、`host-page.ts`、`host-mount-source.ts`，打包沙箱在 `host-bundle.ts`），编译后的预览再过一道 `bundle-gate.ts`（不得含 vault 标记和私有路径，否则 `ERR_GATE_BUNDLE_LEAK`），决策记录用 `rendering = host-stack native mount` 标出。已做：9A 契约、宿主栈解析（`resolveHostStackProfile`）、9D 规划与兼容求解接入宿主栈、Claude 模式的原生挂载（同日，见 `docs/specs/13-claude-host-mount.md`）。9E 的 Level-2 按栈导出已于同日做完，React / Vue / HTML 三种宿主都支持，带母组件源码、编译检查和水印（见 `docs/specs/15-host-export.md`，测试在 `tests/host-export*.test.ts`）。未做：`/v1/contexts/analyze` 路由与 SDK 采集器。测试在 `tests/host-stack-synthesis.test.ts`、`tests/host-slots.test.ts`、`tests/claude-host-mount.test.ts`。
- **写法依据**：2026-11-25 只读核对的工作区代码（含未提交改动）。

---

## 0. 现状核对（读代码得出的事实）

1. **全仓没有宿主栈概念**：`HostStackProfile`、`HostContext`、`/v1/contexts/analyze` 在 `packages/` 里都不存在。唯一沾边的是 `packages/schema/src/retrieval.ts` 的 `PreferredStackSchema`（framework / styleSystem / allowedExternalPackages），只在 `packages/core/src/retriever.ts:232-250` 用来给检索结果加权，生成链路完全不用它。
2. **目标框架来自被选中的组件，不来自宿主**：`DeterministicPlanner`（`plane-a/planner.ts:132`）取「第一个非 HTML 资产的框架，否则 react-tsx」；`compat-solver.ts:107 targetFramework()` 同理，显式 `componentIds` 优先。宿主项目是 Vue 还是 React，系统不知道。
3. **托管预览永远是原生运行时**：`SynthesizedUiOutputSchema.appModuleTs` 要求无依赖的原生 TS `mountApp`；`claude-synth.ts` 的提示词明确禁止 import、React、JSX；`bundler.ts` 的虚拟 FS 只放行 `virtual:/entry.ts`。这套设计同时支撑了 patch-guard（静态 innerHTML 锚点）和 G1 沙箱，不应轻易推翻。
4. **Level-2 导出只有 React 一种形态，且不校验能否编译**：`specializedPageTsx` 是可选 React/TSX；确定性模式下 `specializedPage()` 只产出一个带标题和段落的占位组件；`export-sanitizer.ts` 只做 TS AST 解析与注释清洗，没有对导出代码做编译或 import 白名单检查。
5. **SDK 没有采集器**：`packages/sdk/src/claude-tools.ts` 的 8 个工具里没有宿主分析工具，`generate` / `session` 工具也不带任何栈信息。
6. **会话不绑定栈**：`design_sessions` 表（`core/src/session-store.ts:152`）没有栈相关列，`CreateDesignSessionRequestSchema` 只有 `namespace`。
7. **SSE 也确实没有**：全仓搜不到 `streamSSE` / `text/event-stream`，与晨报说法一致（本方案不处理）。

需要你注意的前置情况：

- 工作区有大量**未提交改动**（`git status` 显示 26 个已修改文件、十几个未跟踪文件，包括 `docs/specs/08-quality-gates.md`、`leak-gate.ts`、`trace/`、5 个新测试文件）。本方案的改动会碰到其中多个文件（`generation.ts`、`diagnostics.ts`、`claude-synth.ts`、`deterministic-synth.ts`、`planner.ts`、`generation-service.ts`），**建议先把这批改动收尾提交，再开 Step 9**，否则两批改动会搅在一起没法小步提交。
- `docs/specs/08-quality-gates.md` 规划的 `packages/composer/src/gates/`（`run-tier1.ts`、`static-g2.ts` 等）目前**不存在**，已落地的是 `plane-b/leak-gate.ts`。下面凡是说「过 G2」的地方，指的是届时已有的门禁入口；如果 Step 8 还没做完，9E 里的导出编译检查先挂在 `bundler.ts` 旁边，等 G2 落地再并入。
- 晨报里「一个旧测试文件有 3 条没过」我**没有核实**：这次只读，没跑 `pnpm test`。开工前请先跑一次确认基线。

---

## 1. 目标与非目标

### 要做

- 调用方（外部 Agent 通过 SDK）可以提交**脱敏的宿主清单**，云端解析成标准化 `HostStackProfile`。
- `HostStackProfile` 进入生成与会话链路：影响**检索选型**、**规划的目标框架**、**兼容求解**，以及 **Level-2 导出代码的形态**（框架、样式体系、可用依赖）。
- 导出代码只 import 宿主已经装了的、且在服务端白名单里的包；不满足时在门禁里拦下，而不是交给用户一份跑不起来的代码。

### 一期不做（YAGNI）

- **托管预览不改成真框架运行时**。预览继续用原生 `mountApp`，宿主栈只决定选型与 Level-2 代码。理由见第 6 节取舍一。
- 不上传、不读取宿主业务源码；不解析 Figma；不做 lockfile 级别的依赖解析。
- Vue SFC 导出放到 9G（可选），一期先做 React（TSX）+ Tailwind / CSS 两种样式。
- 不做 SSE、不做多模型路由、不做自研 Design Agent。

---

## 2. 契约草案（`packages/schema`）

新文件 `packages/schema/src/host-stack.ts`，全部字段带长度与数量上限，`.strict()`：

```ts
// 客户端上传的脱敏清单：只有名字和版本，没有源码
export const HostContextInputSchema = z.object({
  dependencies: z.record(PackageNameSchema, VersionRangeSchema).max(400),   // 合并 deps + devDeps
  tailwind: z.object({
    detected: z.boolean(),
    majorVersion: z.number().int().min(2).max(9).optional(),
    prefix: z.string().max(20).optional(),
    darkMode: z.enum(["class", "media", "selector"]).optional(),
  }).optional(),
  cssVariableNames: z.array(CssVarNameSchema).max(200).optional(),           // 只要名字
  typescript: z.boolean().optional(),
  preferredFramework: ComponentFrameworkSchema.optional(),                   // 调用方显式覆盖
}).strict();

export const HostStackProfileSchema = z.object({
  profileVersion: z.literal("1.0"),
  framework: ComponentFrameworkSchema,                // react-tsx | vue-sfc | html-css-js | web-component
  frameworkVersion: z.string().max(40).optional(),
  metaFramework: z.enum(["next", "nuxt", "vite", "remix", "astro", "none"]),
  styleSystem: StyleSystemSchema,                     // 复用现有枚举
  tailwindMajor: z.number().int().optional(),
  typescript: z.boolean(),
  iconLibrary: z.enum(["lucide", "heroicons", "tabler", "none"]),
  motionLibrary: MotionProfileSchema.shape.library,  // 复用现有枚举
  allowedExternalPackages: z.array(PackageNameSchema).max(40), // 宿主已装 ∩ 服务端白名单
  hostCssVariables: z.array(CssVarNameSchema).max(200),
  warnings: z.array(z.string().max(200)).max(20),
}).strict();
```

向后兼容扩展（全部可选）：

| 文件 | 变化 |
| :--- | :--- |
| `generation.ts` | `GenerateUiRequestBaseSchema` 加 `hostStack?: HostStackProfile`；`specializedExport` 加可选 `targetStack`（framework / styleSystem / imports 列表） |
| `generation.ts` | `SynthesizedUiOutputSchema` 加可选 `specializedPageFramework`（一期只允许 `react-tsx`），`specializedPageTsx` 保持原名不动，避免牵动 patch-guard 与 sanitizer |
| `session.ts` | `CreateDesignSessionRequestSchema` 加 `hostStack?`；`DesignSessionSchema` 加可选 `hostStack` 摘要 |
| `blueprint.ts` | `CompatibilityIssueCodeSchema` 加 `HOST_STACK_MISMATCH`、`HOST_PACKAGE_MISSING` |
| `diagnostics.ts` | 新错误码见下表 |

| 错误码 | ownerModule | HTTP | 场景 |
| :--- | :--- | :---: | :--- |
| `ERR_DISC_HOST_PARSE` | DISC | 422 | 清单字段非法、超限、包名不合规 |
| `ERR_DISC_HOST_UNSUPPORTED` | DISC | 422 | 识别出的框架当前不支持导出（如一期的 Vue 导出） |
| `ERR_SYNTH_HOST_STACK_CONFLICT` | SYNTH | 422 | 显式 `componentIds` 无法适配宿主框架，且调用方要求严格复用 |
| `ERR_IR_HOST_STACK_LOCKED` | IR | 409 | 会话已绑定栈，后续 generate/patch 传入不同的栈 |
| `ERR_GATE_HOST_IMPORT_DISALLOWED` | GATE | 422 | 导出代码 import 了宿主没装或白名单外的包 |

> 安全不变量：`HostStackProfile` 和 `HostContextInput` 都不含任何源码、路径或金库字段；它们是**调用方输入**，所以服务端必须把它们当不可信数据处理（白名单求交、长度截断、不拼进 shell 或文件路径）。

---

## 3. 分步实施（每步一个提交，先写失败测试）

### 9A · 共享契约（`packages/schema`）

- 改动：新增 `host-stack.ts`；改 `generation.ts`、`session.ts`、`blueprint.ts`、`diagnostics.ts`、`index.ts`（如上表）。
- 测试 `tests/host-stack-contracts.test.ts`：
  - 合法清单、超 400 个依赖、包名含路径或 `..`、版本串超长、多余字段（strict）各一例。
  - 旧的 `GenerateUiRequest` / `CreateDesignSessionRequest` 不带 `hostStack` 照常通过（向后兼容）。
  - 新错误码能构造出完整 `DiagnosticEnvelope`（`ownerModule` / `faultDomain` 正确）。

### 9B · 宿主栈解析器（`DISC`，`packages/core` + `packages/server`）

- 新增 `packages/core/src/host-analyzer.ts`：纯函数 `analyzeHostContext(input, serverAllowlist) → HostStackProfile`，规则式、无 I/O：
  - 框架：`next`/`react` → react-tsx；`nuxt`/`vue` → vue-sfc；都没有 → html-css-js；`preferredFramework` 可覆盖但会记 warning。同时装了 react 和 vue 时按 meta 框架判定，判不出记 warning 并取 react。
  - 样式：tailwind（并记大版本，v3/v4 类名写法不同）> css-modules > scss > vanilla-css。
  - 图标 / 动效：lucide-react、@heroicons、@tabler；motion / framer-motion / gsap。
  - `allowedExternalPackages` = 宿主依赖 ∩ 服务端白名单（白名单放 `core`，初版只含 react、react-dom、lucide-react、motion、framer-motion、clsx、tailwind-merge、class-variance-authority，和 studio vendor 列表对齐）。
- `packages/server` 新路由 `POST /v1/contexts/analyze`：租户鉴权 + 频控；只读；**不计入**组件暴露配额（不碰任何组件）；错误走 `ERR_DISC_*` 信封。路由层只做解析和调用，不放规则。
- 测试 `tests/host-analyzer.test.ts`，新增 fixtures `fixtures/host-projects/`（每个只放 `package.json` 和可选 tailwind 配置摘要的 JSON，不放代码）：
  - react + tailwind v4、next + css-modules、vue + scss、纯 HTML、react 与 vue 混装、白名单外的包被丢弃。
  - 路由：未鉴权 401、超限清单 422 `ERR_DISC_HOST_PARSE`、频控生效、响应不含任何组件字段。

### 9C · SDK 采集器与工具（`packages/sdk`）

- 新增 `packages/sdk/src/host-context.ts`：`collectHostContext(projectRoot)`，只读 `package.json`、判断 tailwind 配置文件是否存在及大版本（读 `package.json` 里的 tailwindcss 版本，不执行配置文件）、可选读一个调用方指定的 CSS 文件**只取变量名**。不上传任何文件内容。
  - 用 `node:fs`，所以放在子路径导出 `@uiux-agent/sdk/host`，主入口保持浏览器可用、仍然只依赖 `schema`。
- `claude-tools.ts`：新增 `uiux_analyze_host_context`（入参是清单 JSON，不是磁盘路径，避免把文件系统访问交给模型）；`uiux_generate_custom_ui`、`uiux_create_session` 加可选 `hostStack`。`client.ts` 加 `analyzeHostContext()`。
- 测试 `tests/sdk-host-context.test.ts`：
  - 对 9B 的 fixtures 目录采集，结果只含白名单字段，`dependencies` 里不出现 scripts、私有 registry 地址、workspace 路径。
  - 项目里放一个带假密钥的 `.env` 和业务源码文件，断言采集结果里没有它们的任何内容。
  - 工具 schema 与服务端 schema 一致（直接复用 `@uiux-agent/schema`）。

### 9D · 选型、规划与兼容求解（`PLAN` + `SYNTH`，`packages/composer`）

- `claude-composer.ts` 的 `createPlaneACatalog()`：有 `hostStack` 时把它映射成 `preferredStack` 传给 `retriever.search()`（现成能力，只是接上）。
- `plane-a/planner.ts`：
  - `DeterministicPlanner`：有 `hostStack` 时 `targetFramework = hostStack.framework`，没有时保持现在的推断。
  - `ClaudePlanner`：用户载荷加 `hostStack`，提示词加一句「优先选与宿主框架、样式体系一致的能力」。
- `plane-b/compat-solver.ts`（规则只维护这一处）：
  - 有 `hostStack` 时目标框架以宿主为准。
  - 资产框架与宿主不同：Claude 模式记 `HOST_STACK_MISMATCH` warning，resolution 为 `translate-to-host`（母组件只作参考，代码重写为宿主框架）；确定性模式同样记 warning（它本来就不复用源码）。
  - 资产的 `externalPackageNames` 不在 `allowedExternalPackages` 里：自动选型时找同类别替代，找不到降级 `create`；显式传入时记 `HOST_PACKAGE_MISSING` warning，合成层必须改写成不依赖该包的实现。
  - 显式 `componentIds` + 宿主栈 + `specialized-export` 仍有两个非 HTML 框架时，沿用现有 `ERR_SYNTH_COMPAT_CONFLICT`。
- 测试并入 `tests/host-stack-synthesis.test.ts`（第一部分）：
  - vue 宿主时自动选型优先 vue 资产；没有 vue 资产时选 react 资产并出 `HOST_STACK_MISMATCH`。
  - 依赖缺失时替换 / 降级 / warning 三种路径各一例。
  - 不带 `hostStack` 的请求，blueprint 与 compatibility 输出和现在逐字段一致（回归）。

### 9E · 按宿主栈生成 Level-2 代码（`SYNTH` + `GATE` + `EXP`）

- `plane-b/claude-synth.ts`：用户载荷加 `hostStack`；`deliveryMode === "specialized-export"` 时提示词要求 `specializedPageTsx`：
  - 只 import `allowedExternalPackages` 里的包；TS / JS 跟随 `hostStack.typescript`；
  - `styleSystem = tailwind` 时用对应大版本的工具类（v4 不写 `@apply` 依赖的旧配置），否则输出 `className` + 独立 CSS；
  - 图标、动效用宿主已有的库，没有就用纯 CSS；
  - 每个节点根元素保留 `data-uiux-node`（patch-guard 的 JSX 提取已经支持，`static-markup.ts` 的 `extractJsxNodeFragments`）。
  - `appModuleTs`（预览）规则不变。
- `plane-b/deterministic-synth.ts` 的 `specializedPage()`：改成按 `hostStack` 出 Tailwind 版或 CSS 版的 React 组件，每节点带锚点。注意：这一步只让导出代码「栈对」，**不解决**「确定性模板没还原组件本身视觉」的问题（`traceDeterministicDesign` 里已经写明这是确定性模式看起来通用的主因），那是另一项工作。
- 新的导出编译检查（`GATE`）：在 `bundler.ts` 旁新增 `checkHostExport(output, hostStack)`（Step 8 的 `gates/` 落地后移入）：
  - 用 esbuild 编译 `specializedPageTsx`（`jsx: "automatic"`），沿用虚拟 FS：`onResolve` 对 `allowedExternalPackages` 标记 `external: true`，**不解析到磁盘**；其他一律报 `ERR_GATE_HOST_IMPORT_DISALLOWED`；语法错误报 `ERR_GATE_G1_COMPILE_FAIL`。
  - Claude 模式在 `vault_submit_synthesized_ui` 里调用它，失败作为结构化错误返回给模型自修复，沿用现有 `maxIterations` 上限。
- `export-sanitizer.ts` 与 `generation-service.ts`：清洗流程不变；响应的 `specializedExport.targetStack` 填入 framework、styleSystem 和代码实际 import 的包名（从 AST 提取，不信模型自报）。
- 测试 `tests/host-stack-synthesis.test.ts`（第二部分）：
  - 确定性模式：react+tailwind 宿主导出代码只含 Tailwind 类、能被 esbuild 编译、只 import react；react+css-modules 宿主输出独立 CSS。
  - Claude 模式（mock client，照 `plan-synth-engine.test.ts` 的写法）：第一次提交 import 了未安装的 `framer-motion` → 收到 `ERR_GATE_HOST_IMPORT_DISALLOWED` 结构化提示 → 第二次修正后通过；一直违规则返回该错误且不保存 Artifact。
  - 导出代码里尝试 `import "fs"` 或相对路径 `../../secret` 被拦，且 esbuild 从未读宿主磁盘（断言 `onLoad` 只命中虚拟命名空间）。
  - 泄露门禁对导出 TSX 照常生效；`targetStack.imports` 与代码一致。
  - 现有 `specialized-export` 测试零回归。

### 9F · 会话绑定宿主栈（`IR`，`packages/core` + `packages/server`）

- `session-store.ts`：`design_sessions` 加 `host_stack_json` 列，迁移写法照 `last_output_json`（`PRAGMA table_info` 判断后 `ALTER TABLE`）。
- `session-service.ts`：`POST /v1/sessions` 可带 `hostStack`；session generate / patch 默认继承；传入不同栈返回 `ERR_IR_HOST_STACK_LOCKED`；`UiIr.targetFramework` 写宿主框架。`GET /v1/sessions/:id` 只返回栈摘要（框架、样式体系），不返回依赖清单。
- 测试并入 `tests/session-ir-loop.test.ts` 新 describe 或新文件 `tests/session-host-stack.test.ts`：
  - 旧库文件（无新列）能平滑迁移；创建带栈会话 → generate → patch，导出始终同栈；中途换栈 409；幂等重放结果一致；崩溃恢复路径不丢栈。

### 9G ·（已定：一期不做，等有租户需要再排）Vue SFC 导出

- 需要：composer 引入 `@vue/compiler-sfc` 做 G1 编译检查；sanitizer 增加 SFC 解析（`<script>` 走现有 TS 清洗，`<template>` / `<style>` 清注释）；patch-guard 增加 SFC template 的节点片段提取。工作量接近 9E 的两倍，所以单列。
- 在此之前，vue 宿主请求 `specialized-export` 返回 `ERR_DISC_HOST_UNSUPPORTED`，托管预览照常可用。

### 9H · 决策追踪与 Studio 展示（小步收尾）

- `trace/recorder.ts` 记录宿主栈来源与每个由宿主栈导致的替换 / 降级；`studio/src/trace-view.ts` 显示一行「宿主栈」。
- 测试：`tests/generation-trace.test.ts` 加一例，断言追踪里有宿主栈决策且不含依赖版本以外的信息。

---

## 4. 涉及的包一览

| 包 | 步骤 | 主要文件 |
| :--- | :--- | :--- |
| `schema` | 9A | 新 `host-stack.ts`；改 `generation.ts`、`session.ts`、`blueprint.ts`、`diagnostics.ts`、`index.ts` |
| `core` | 9B、9F | 新 `host-analyzer.ts`；改 `session-store.ts`、`index.ts` |
| `sdk` | 9C | 新 `host-context.ts`（子路径导出）；改 `client.ts`、`claude-tools.ts`、`package.json` exports |
| `composer` | 9D、9E、9H | 改 `claude-composer.ts`、`plane-a/planner.ts`、`plane-b/compat-solver.ts`、`plane-b/claude-synth.ts`、`plane-b/deterministic-synth.ts`、`bundler.ts`（或 `gates/`）、`trace/recorder.ts` |
| `server` | 9B、9E、9F | 新路由 `/v1/contexts/analyze`；改 `generation-service.ts`、`session-service.ts`、`app.ts` |
| `studio` | 9H | `trace-view.ts` |
| `ingest` | 无 | 不改 |

依赖方向检查：`sdk` 仍只依赖 `schema`；解析规则在 `core`，`server` 只调用；兼容规则只在 `compat-solver.ts` 一处。符合 `AGENTS.md` 第 2 节。

---

## 5. 怎么测（每一步都一样）

1. 先写该步的失败测试（上面列出的文件），确认红。
2. 最小实现到绿。
3. 跑 `pnpm typecheck && pnpm test`；9A、9C、9E 改了跨包导出，再跑 `pnpm build`。
4. 全部离线：确定性模式 + mock Anthropic client，不连公网（`AGENTS.md` 对 `tests/` 的要求）。
5. 每步按 `AGENTS.md` 第 5 节逐条自查：零母源码（新响应字段过 `.strict()` 投影）、暴露上限（analyze 不计数，生成路径计数不变）、esbuild 虚拟 FS（external 标记不等于磁盘解析）、导出 AST 清洗、预览 CSP 不变。
6. 收尾回归：不带 `hostStack` 的所有现有用例结果不变。

建议顺序与粗略规模：9A（小）→ 9B（中）→ 9C（中）→ 9D（中）→ 9E（大，核心）→ 9F（中）→ 9H（小）；9G 另议。9A 到 9D 做完就能看到「选型按宿主栈来」，9E 做完才是用户真正拿到能落进自己项目的代码。

---

## 6. 已定决策（2026-11-25 确认）

1. **托管预览不跑宿主框架（已定）。** 一期预览继续是原生 `mountApp`，宿主栈只影响选型与 Level-2 导出代码。改成真 React 运行时，需要把 React 打进预览 IIFE（虚拟 FS 白名单要放开 vendor 模块）、重写 patch-guard 的锚点提取、重新评估 CSP，风险和工作量都大，而用户看到的预览效果差别不大。代价是：预览和导出代码是两份实现，长得可能有细微差别。
2. **一期只做 React 导出，Vue 延后（已定）。** 9G 不进一期；Vue 宿主请求 `specialized-export` 返回 `ERR_DISC_HOST_UNSUPPORTED`，托管预览照常可用。以后 Vue 项目需求变多时，再把 9G 排到 9E 之后。
