# Step 12 执行单：GATE G2 生成代码静态安全扫描 + G1 错误归位

- **对应架构**：`docs/final-product-architecture-v4.md` Layer 3 `GATE`：「`G1` 虚拟 FS + 白名单编译、`G2` 静态安全/Token/泄露扫描」。
- **与 Step 8 的关系**：`docs/specs/08-quality-gates.md` 写过完整的 G1/G2 方案，但没有实施（仓库里没有 `gates/` 目录）。本执行单是它的收窄版：只做 V4 点名的「静态安全 / Token / 泄露」三类，A11y 规则、成功响应质量报告、单独的尝试次数计数器都不在本步（见第 2 节非目标和第 6 节可选项）。Step 8 文档不改。
- **状态**：已实施（2026-11-25），未提交 git。入口 `packages/composer/src/gates/run-tier1.ts`，规则在 `g2-script-rules.ts`、`g2-css-token.ts`；`tests/gate-g2-static-scan.test.ts` 覆盖。实施中的两处细化：`javascript:` 只在字符串本身以它开头或出现在 HTML 属性值里时才算（普通文案不误报）；JSX 子节点里的字符串按文本处理，不跑字符串规则。宿主栈运行时里内嵌的纯 HTML 母组件标记也会被扫，含内联 `on*=` 时整次生成失败（不回退）。
- **开发方式**：确认本执行单 → Test-First → 最小实现 → `pnpm build && pnpm typecheck && pnpm test` → 按 AGENTS.md 安全红线逐项复核。按用户要求不提交 git。

---

## 1. 现状与缺口

1. **没有 G2**：生成代码只做了「是否抄袭母源码」的泄露比对（`plane-b/leak-gate.ts`）和母源码打包产物的金库标记检查（`plane-b/bundle-gate.ts`），没有任何危险脚本、外联、CSS 注入或 Token 引用检查。运行期靠预览 CSP（`connect-src 'none'`、`sandbox allow-scripts`）兜底，但 Level-2 导出的源码会离开沙箱，到了租户那边就没有 CSP 了。
2. **G1 失败归错模块**：`bundler.ts` 编译失败抛普通 `Error`，确定性合成路径最后落成 `500 ERR_SYNTH_FAILED`，排障时指不到 `GATE`。
3. **Claude 自修复只认编译错误**：`vault_submit_synthesized_ui` / `vault_submit_node_patch` 能把 `compile_error` 回给模型修，但没有安全类反馈；循环结束仍没有合格产物时抛的是一句普通 Error。

---

## 2. 目标与非目标

### 本步必做

1. **G2 扫描什么（只扫我们生成的代码）**
   - `output.appModuleTs`、`output.specializedPageTsx`（有时）、`output.css`；
   - 宿主栈模式下 composer 自己生成的挂载运行时模块 `uiux-host:runtime`。
   - **不扫**：`node_modules` 里白名单 npm 运行时（React/Vue 等本身含 `Function`、事件等，会误报）和 `uiux-vault:/` 母组件源码（它们在入库时准入，不是本次生成物）。
   - 选择扫源码而不是扫压缩后的最终 JS：AST 能准确区分代码、字符串和注释；压缩产物里混着第三方库，规则无法区分谁写的。
2. **G2 规则（全部阻断，TypeScript AST 实现，`typescript` 已是 composer 依赖）**

   | 规则组 | 命中内容 | 错误码 |
   | :--- | :--- | :--- |
   | 危险执行 | `eval`、`Function(...)` / `new Function`、`setTimeout`/`setInterval` 传字符串、动态 `import()`、`document.write/writeln`、创建 `<script>` 元素 | `ERR_GATE_G2_UNSAFE_SCRIPT` |
   | 网络外联 | `fetch`、`XMLHttpRequest`、`WebSocket`、`EventSource`、`navigator.sendBeacon`、`Worker` / `SharedWorker`、`importScripts` | `ERR_GATE_G2_UNSAFE_SCRIPT` |
   | 存储与越界 | `document.cookie`、`localStorage`、`sessionStorage`、`indexedDB`、访问 `window.parent` / `window.top` | `ERR_GATE_G2_UNSAFE_SCRIPT` |
   | 字符串里的脚本 | 字符串/模板里的 `javascript:` URL、HTML 字符串里的内联 `on*=` 事件属性 | `ERR_GATE_G2_UNSAFE_SCRIPT` |
   | CSS 注入 | `@import`、`expression(`、`behavior:`、`javascript:`（复用 `scoped-css.ts` 已有的危险值正则，规则只维护一处） | `ERR_GATE_G2_UNSAFE_SCRIPT` |
   | 金库与路径泄露 | 字符串和注释里的 vault 标记（复用 `leak-gate.ts` 的 `findVaultMarkers`）、Windows 用户目录、`/home/`、`/Users/` 等私有绝对路径 | `ERR_GATE_G2_VAULT_LEAK` |
   | Token 引用 | `output.css` 里没有 fallback 的 `var(--x)`，且 `--x` 既不在 `DesignTokens`、也不在输出 CSS 或沙箱基础 CSS 里定义 | `ERR_GATE_G2_TOKEN_VIOLATION` |

   不把所有 hex/rgba 硬编码颜色视为违规（会和现有主题实现冲突）。
3. **统一门禁入口 `runTier1Gates(output, tokens, options)`（`packages/composer/src/gates/`）**
   - 顺序：G2 扫描 → G1 现有虚拟 FS esbuild 编译（不另起编译器，CSP、HTML 转义、白名单不变）。
   - 成功返回 bundle；失败抛 `ComposerError`（`ownerModule: "GATE"`、`httpStatus: 422`），`issues` 里只有 `gateId`、`ruleId`、字段名、安全说明和修改建议，**不含源码片段、命中的路径或金库文本**。
   - 替换现有 4 处 `compileHostedPreviewBundle` 调用：Claude 全量提交、Claude 节点 patch 提交、确定性合成、确定性宿主栈回退。
4. **G1 错误归位**：被虚拟沙箱拦下的 import → `ERR_GATE_G1_DISALLOWED_IMPORT`；TS/CSS 编译失败或空产物 → `ERR_GATE_G1_COMPILE_FAIL`。宿主栈编译失败回退到模板的现有行为保留。
5. **Claude 自修复接入**：两个提交工具在 G2 失败时返回 `status: "gate_error"` + 脱敏 issues + 修改提示，模型在同一个 tool runner 里修正重交；次数仍由现有 `maxIterations` 限制，不另加计数器。循环结束仍无合格产物时，抛最后一次的具体 `ERR_GATE_*`，而不是普通 Error。
6. **确定性合成同门禁**：模板输出必须通过同一套 G2；宿主运行时模块 G2 失败时直接失败（这是生成器缺陷，不悄悄回退掩盖）。
7. **失败不交付**：门禁在 Artifact 保存、预览票据签发、Level-2 导出、Session `commitRevision` 之前执行；失败时这些都不发生（沿用现有错误路径，`generation-service` 的 `ComposerError` 映射已覆盖）。
8. **追踪**：trace 记一步 `compile` 阶段的 `g2_static_scan`，新增 status `gate_error`；只记规则 ID 和计数，不记命中文本。

### 本步不做（YAGNI）

- 不做 A11y 规则（V4 G2 没点名，Step 8 里有，列为可选项）。
- 成功响应不加 `quality` 质量报告字段（可选项）。
- 不扫入库的母组件源码（属于 `INGEST` 准入，另开一步）。
- 不做 G3~G5、无头浏览器、视觉自审，不引入新依赖。

---

## 3. 契约变化（`packages/schema`）

- `DiagnosticCodeSchema` 新增 5 个码：`ERR_GATE_G1_DISALLOWED_IMPORT`、`ERR_GATE_G1_COMPILE_FAIL`、`ERR_GATE_G2_UNSAFE_SCRIPT`、`ERR_GATE_G2_VAULT_LEAK`、`ERR_GATE_G2_TOKEN_VIOLATION`。
- `FaultDomainSchema` 新增 `quality_gate`。
- `DiagnosticTargetRefSchema` 新增可选 `gateId`、`ruleId`。
- trace 的 step status 枚举新增 `gate_error`。
- 全部只增不减；HTTP 422 失败响应仍是标准 `DiagnosticEnvelope`，SDK 的 `UiuxApiError` 无需改动即可解析。

| 场景 | HTTP | code | ownerModule | faultDomain |
| :--- | :-: | :--- | :--- | :--- |
| 沙箱拒绝 import | 422 | `ERR_GATE_G1_DISALLOWED_IMPORT` | GATE | `quality_gate` |
| 编译失败 / 空产物 | 422 | `ERR_GATE_G1_COMPILE_FAIL` | GATE | `quality_gate` |
| 危险脚本、外联、CSS 注入 | 422 | `ERR_GATE_G2_UNSAFE_SCRIPT` | GATE | `quality_gate` |
| 金库标记或私有路径 | 422 | `ERR_GATE_G2_VAULT_LEAK` | GATE | `quality_gate` |
| 未定义 Token 引用 | 422 | `ERR_GATE_G2_TOKEN_VIOLATION` | GATE | `quality_gate` |

**对现有调用方的影响**：以前确定性路径编译失败返回 `500 ERR_SYNTH_FAILED`，以后返回 `422 ERR_GATE_G1_*`。仓库里如有测试按旧码断言，会按新码更新并在实现说明里列出。

---

## 4. 受影响文件

| 文件 | 变更 | 说明 |
| :--- | :--- | :--- |
| `packages/schema/src/diagnostics.ts` | 修改 | 错误码、故障域、targetRef 字段 |
| `packages/schema/src/trace.ts` | 修改 | `gate_error` status |
| `packages/composer/src/gates/g2-script-rules.ts` | 新增 | TS AST 危险执行/外联/存储/字符串规则 |
| `packages/composer/src/gates/g2-css-token.ts` | 新增 | CSS 注入与 Token 引用规则 |
| `packages/composer/src/gates/run-tier1.ts` | 新增 | G2 → G1 编排、错误映射、脱敏 issue |
| `packages/composer/src/plane-b/scoped-css.ts` | 修改 | 导出已有危险 CSS 值正则供复用 |
| `packages/composer/src/plane-b/leak-gate.ts` | 不改逻辑 | 复用 `findVaultMarkers` |
| `packages/composer/src/errors.ts` | 修改 | 新错误码、`quality_gate` 故障域、422 |
| `packages/composer/src/plane-b/claude-synth.ts` | 修改 | 两个提交工具改走门禁、`gate_error` 反馈、最终错误 |
| `packages/composer/src/plane-b/deterministic-synth.ts` | 修改 | 改走门禁 |
| `packages/composer/src/index.ts` | 修改 | 导出 `runTier1Gates` |
| `packages/server/src/generation-service.ts` | 可能不改 | `ComposerError` 映射已通用；如 trace 失败码需要再调 |
| `tests/gate-g2-static-scan.test.ts` | 新增 | 见第 5 节 |

---

## 5. Test-First 验收清单（`tests/gate-g2-static-scan.test.ts`）

1. **危险执行与外联**：每条规则一个最小候选（`eval`、`new Function`、字符串定时器、动态 import、`document.write`、建 script、`fetch`、XHR、WebSocket、EventSource、sendBeacon、Worker、cookie、localStorage、`window.top`、`javascript:`、内联 `onclick=`）→ `ERR_GATE_G2_UNSAFE_SCRIPT`，`issues[].ruleId` 正确。
2. **不误报**：同名单词只出现在注释、普通字符串文案（如按钮文字「fetch more」）、对象属性名里时通过；现有确定性模板输出、宿主栈运行时全部通过，不放宽规则。
3. **CSS**：`@import`、`expression(`、`behavior:`、`url(javascript:...)` 被拦。
4. **泄露**：vault 标记、Windows/Unix 私有路径被拦，错误响应里不回显命中的文本或路径。
5. **Token**：未定义且无 fallback 的 `var(--missing)` 被拦；DesignTokens、本地 `:root` 定义、带 fallback 三种写法通过。
6. **G1 归位**：被拦 import → `ERR_GATE_G1_DISALLOWED_IMPORT`；TS/CSS 语法错误 → `ERR_GATE_G1_COMPILE_FAIL`；都是 422、`ownerModule: GATE`。
7. **Claude 自修复**：用假的 Anthropic client，第一次提交含 `fetch` 拿到 `gate_error`，第二次修正后成功；一直不修正则最终返回具体 `ERR_GATE_G2_*`，不是 500。反馈给模型的内容不含候选源码。
8. **不交付**：门禁失败时无 Artifact、无预览票据；Session generate/patch 不推进 revision，旧预览不被覆盖；异步 Job 走 `job.failed` 且带同一诊断。
9. **全量回归**：`pnpm build`、`pnpm typecheck`、`pnpm test` 全部通过。

---

## 6. 可选项（默认不做，你要的话加进本步）

1. 基础静态 A11y：`<img>` 无 `alt`、`<input>` 无可访问名称、`target="_blank"` 缺 `rel`。
2. 成功响应附带 `quality` 字段（通过了哪些门禁、warning 数）。
3. Claude 提交单独限 3 次门禁尝试（Step 8 的设计），而不是只靠 `maxIterations`。

---

## 7. 风险

- **误报**：规则只在 AST 的调用、构造和成员访问上判定，不对整段文本做正则；第 5 节第 2 条专门测不误报，且要求现有所有生成输出原样通过。
- **Claude 生成成功率**：新规则会让少数原本能交付的候选被打回重写，消耗更多迭代；超过 `maxIterations` 时用户会看到 422 门禁错误而不是产物。
- **错误码变化**：确定性路径编译失败从 500 变 422，依赖旧码的外部调用方需要调整。
- **新依赖**：无（`typescript` 已在 composer 依赖里）。
