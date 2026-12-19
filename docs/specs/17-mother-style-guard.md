# 17 · 防止页面样式覆盖母组件（Mother Style Guard）

状态：方案，待确认（2026-11-25）。只出方案，未改代码。第 10 节是同日的业界做法调研和对比，推荐不变。

## 0. 结论

现有 G-MOTHER 门禁（`gates/g-mother.ts`）挡住了最常见的写法（`.uiux-host-root button`、裸 `button`、`.node h2`、包裹元素上的 `color`），但它是"猜测哪些元素是自己的"的静态检查，实测有十几种写法能绕过去（第 2 节）。其中几类（标记里的 `<style>`、Tailwind 工具类、脚本改样式、改设计变量）根本不经过它。

建议改成三层：

1. **结构隔离（兜底）：** 服务端在出页前把模型 CSS 的每条选择器改写成"只在页面根以内、且不在任何 mount 以内"才生效。不管模型写成什么样，选择器都碰不到组件内部。这一层不依赖门禁猜得准。
2. **门禁补漏（管继承和标记）：** 结构隔离挡不住"继承"：包裹元素上的文字样式、CSS 变量、`opacity`/`filter` 这类作用于整棵子树的属性，以及标记上的 Tailwind 类和 `<style>`、脚本改样式。这些继续由 G-MOTHER 拦，并把规则补全。
3. **拦截后的处理：** Claude 模式先把具体违规还给模型自修；超过次数后按第 6 节的取舍处理。

## 1. 模型 CSS 走到哪里

| 环节 | 位置 | 现状 |
|---|---|---|
| 提交检查 | `plane-b/claude-submit-tools.ts` → `SubmitPipeline.checkMother()` | 整页提交和会话修补都会跑 G-MOTHER，失败返回 `mother_integrity_error` 给模型自修 |
| 预览拼装 | `bundler.ts` `compileHostedPreviewBundle()` | 顺序：令牌 `:root` → 沙箱重置 → **模型 CSS（`output.css`，不分层）** → 组件 CSS（`host.css`）。Tailwind 由浏览器运行时 `@tailwindcss/browser` 现场编译，输出在 `@layer theme/base/components/utilities` 里，并且会扫描**整个页面 DOM 的类名**，包括模型自己写的标记 |
| 导出 | `export/host-export.ts` | `page.css` = 令牌 + `.uiux-export-root` 基础样式 + 基础令牌 + **模型 CSS 原样**。导出说明让宿主用 `@source "./uiux-export"` 扫描，所以模型标记里的 Tailwind 类在宿主项目里也会生效 |
| 组件挂载 | `plane-b/host-mount-source.ts` | React `createRoot` / Vue `createApp` 直接挂在 light DOM 的 `div.uiux-host-root[data-uiux-mount]` 上，没有 Shadow DOM；弹层类组件（Radix 等）会 portal 到 `document.body`，在 mount 外面 |

两个直接后果：

- 模型 CSS 不在任何 layer 里，而 Tailwind 工具类在 layer 里。**不分层的规则永远压过分层规则，和权重无关**。只要模型的选择器碰到组件里的元素，组件自己的工具类就输。
- 导出包的 `page.css` 是全局样式表。模型写的 `html button {}` 不只改组件，还会改宿主项目里的所有按钮。

## 2. 实测：现在能绕过 G-MOTHER 的写法

用 `packages/composer/dist` 里当前构建的门禁，对 spec 16 测试同款页面（`main.shell > section.node#pricing > h2 + p.lede + mount`）逐条跑：

| 写法 | 例子 | 现在 | 原因 |
|---|---|---|---|
| 祖先是页面外的元素 | `html button`、`body *`、`.uiux-export-root h3`、`.app .card` | 放行 | 祖先匹配不到标记里的任何包裹元素，就被当成"不包裹 mount"。只有 `:root p` 被拦（`:root` 被剥掉后变成通配） |
| 兄弟选择器落到 mount 根 | `.lede ~ div`、`h2 + p + [data-uiux-mount]` | 放行 | 兄弟关系只看左边是不是"自己的"，没看右边会不会是 mount |
| 子选择器落到 mount 根 | `#pricing > div`、`.node > *` | 放行（只拦继承属性） | "自己元素的直接子元素算自己的"，但 mount 本身就是包裹元素的直接子元素。`transform`、`width:100vw`、`display:none`、`background` 都能加到组件根上 |
| 同名类 | 模型标记里用了 `flex`，CSS 写 `.flex { display:block !important }` | 放行 | `flex` 进了"自己的类名"集合，但组件内部也用 `flex`。HTML 组件里的 `.card`、`.title` 同理 |
| 没识别的 at-rule | `@scope (.node) { button {} }`、`@starting-style { .node button {} }` | 放行 | 解析器只递归 `@media/@supports/@container/@layer/@document`，其他 at-rule 整块跳过 |
| 改 CSS 变量 | `.node { --primary: …; --radius: 0 }`、`:root { --accent-primary: red; --spacing: 2px }` | 放行 | 变量会继承。组件经 `.uiux-host-root { --primary: var(--accent-primary) }` 和 Tailwind 的 `--spacing`、`--radius-*`、`--font-*` 读这些值 |
| 继承属性没列全 | `.node { fill: red; cursor: wait; visibility: hidden }` | 放行 | 继承属性表里没有 `fill/stroke/visibility/cursor/word-break/hyphens/text-wrap/caret-color/accent-color/color-scheme/writing-mode` 等，也没有 `all` |
| 作用于整棵子树的属性 | `.node { opacity:.5; filter:grayscale(1); zoom:.8 }` | 放行 | 不是继承属性，但包裹元素上一加，组件整体变样 |
| `!important` | 自己元素上随意用 | 放行 | 只在判断令牌值时剥掉，没有单独规则 |
| 标记里的 `<style>` | markup 里写 `<style>.uiux-host-root button{color:red}</style>` | 放行 | 门禁只检查 `css` 字段；`export/page-tree.ts` 还会把 `<style>` 带进 React/HTML 导出 |
| 标记上的 Tailwind 类 | 包裹元素 `class="text-white/70 leading-loose [&_p]:!text-red-500 *:rounded-none"` | 放行 | 门禁只看 CSS 和 `style` 属性，不看类名；Tailwind 运行时会把这些类编译出来，`[&_p]`、`*:` 直接伸进组件 |
| 脚本改样式 | `root.querySelectorAll('.uiux-host-root button')…style.color=…`、`document.createElement('style')` | 放行 | G2 脚本规则只拦 `script` 元素、`document.write` 等，不管样式注入和查询组件内部；`stray-mount` 只认字面 `data-uiux-mount` |

被正确拦下的：`.uiux-host-root .x`、`[data-uiux-mount] button`、裸元素/通配、`.node h2`、`.node .unknown`、包裹元素上的 `color/font-*`、CSS 嵌套里的后代、`:where(.node) :where(button)`、`@layer` 里的工具类同名规则。

## 3. 第一层：结构隔离（编译期改写选择器）

### 3.1 做法

在**出页时**（预览 `bundler.ts`、导出 `host-export.ts`）对模型 CSS 做一次改写，存储的 `output.css` 保持模型原文，这样会话修补、`verifyScopedCssDiff` 和追踪都不受影响。

每条选择器 `S` 改写为：

```css
:where(.uiux-page-root) S:not(.uiux-host-root, .uiux-host-root *)
```

- `:where(.uiux-page-root)`：限定在页面根以内，权重为 0。预览里页面根是 `#uiux-app` 内的根元素，导出里是 `.uiux-export-root`。导出的 `page.css` 从此不会碰宿主项目的其他元素，portal 到 `body` 的弹层也碰不到。
- `:not(.uiux-host-root, .uiux-host-root *)`：目标既不是 mount 根，也不在任何 mount 内。加在最后一个复合选择器上，伪元素之前（`.a::before` → `.a:not(…)::before`）。
- `html`、`body`、`:root` 开头的选择器换成页面根本身（和 `library-theme.ts` 的 `scopeSelector` 同一思路）。
- `@media/@supports/@container/@layer` 递归改写；`@keyframes/@font-face/@property` 原样保留；其他 at-rule（`@scope`、`@starting-style`、`@page`、未知）直接拒绝（门禁里报 `unsupported-at-rule`），不猜。
- CSS 嵌套先展开再改写。

改写后，第 2 节表里"选择器类"的绕过方式（页面外祖先、兄弟、子选择器落到 mount 根、同名类、`@scope`）全部失效：规则在浏览器里根本匹配不到组件元素。同名类也不再需要强制前缀。

### 3.2 不用的另两种隔离

- **`@scope (页面根) to (.uiux-host-root)` 整块包裹：** 写法最短，效果和改写一样（上界含、下界不含，权重为 0）。但它 2026 年才进 Baseline（Chrome 118、Firefox 146，Safari 见第 10 节），不支持的浏览器会**整块丢弃**，页面自己的样式全没了。导出包要进用户项目，目标浏览器不由我们定，风险在导出侧。
- **每个 mount 用 Shadow DOM：** 隔离最彻底，还能用 `:host { all: initial }` 切断继承。代价大：Tailwind 运行时和组件 CSS 要注入每个 shadow root；portal 出去的弹层失去样式；React/Vue 的焦点和事件有差异；导出包结构要变，宿主项目接入更复杂。暂不做。

### 3.3 代价

- **兼容：** `:not()` 里放选择器列表和后代选择器是 Selectors Level 4，Chrome 88、Firefox 84、Safari 9 起支持。`:where()` 是 Chrome 88、Firefox 78、Safari 14。
- **权重：** 每条规则统一 +(0,1,0)（`:not` 取参数里最高的权重）。模型自己的规则之间相对顺序不变；和组件规则已经不会作用在同一元素上，不存在比较。
- **性能：** 改写在服务端做一次，页面 CSS 通常几百条以内，毫秒级。浏览器侧 `:not(.x *)` 的匹配成本和一个后代选择器相当，可以忽略。
- **解析器：** 现在的 `parseStyleRules` 是手写的，嵌套、转义、未知 at-rule 这些边角处理得很粗。改写要求可靠，建议改用 `postcss` + `postcss-selector-parser`（取舍 6）。
- **不改的部分：** 令牌 `:root`（`serializeDesignTokenCss`）、沙箱重置（含 `prefers-reduced-motion` 的 `*` 规则）、`HOST_BASE_TOKENS_CSS`、组件 CSS、库主题都是服务端自己的，不改写。确定性模式的 `buildHostCss()` 也走改写，结果不变，只多一道保险。

## 4. 第二层：门禁补漏

结构隔离管"选得到谁"，管不了"传下去什么"。G-MOTHER 保留并补齐下面几条，每条都返回具体选择器或属性给模型。

### 4.1 包裹元素只管位置（新规则 `wrapper-non-layout`）

"包裹元素"= mount 的祖先（含页面根）以及 mount 根本身。按 spec 16 第 3 节"外层布局只管位置"：

- **mount 根本身：** 任何声明都拒绝（新规则 `styles-mount-root`）。位置写在它的包裹元素上。识别方式不再靠猜：改写后选择器到不了 mount 根，门禁只需在报错里告诉模型；现有 `> div`、`~ div` 这类写法在门禁里也按"可能落到 mount 根"报出来。
- **包裹元素：** 建议用白名单（取舍 2）。允许：`display`、`position`、`inset/top/right/bottom/left`、`z-index`、`order`、`grid-*`、`flex-*`、`gap/row-gap/column-gap`、`place-*/align-*/justify-*`、`margin*`、`padding*`、`width/min-width/max-width`、`height/min-height/max-height`、`box-sizing`、`container-*`、`isolation`、`scroll-margin*`、`scroll-snap-*`，以及 `background*` 和 `border*`（只在页面根和不直接包着 mount 的区块容器上，避免给组件套卡片壳）。其他一律拒绝，包括 `opacity`、`filter`、`transform`、`zoom`、`mix-blend-mode`、`overflow`（会裁掉组件阴影和弹层）、`all`、所有继承属性。
- **页面根：** 额外允许基础文字样式，但只能取 `var(--token)`，和现在一样。

### 4.2 CSS 变量（新规则 `redefines-token`）

- 模型只能定义 `--pg-` 开头的自有变量（取舍 3）。
- 定义任何其他变量都拒绝：命名空间令牌（`--accent-primary`、`--text-primary`…）、shadcn 约定名（`--primary`、`--background`、`--radius`…）、Tailwind 主题变量（`--spacing`、`--radius-*`、`--color-*`、`--font-*`、`--text-*`）。
- 脚本里 `style.setProperty('--x', …)` 同样只能写 `--pg-*`（G2 已经能识别脚本里的变量名，复用它的正则）。
- 品牌色仍由服务端按 `customizations.brandColors` 写，不经过模型。

### 4.3 `!important`（新规则 `important`）

模型 CSS 里一律拒绝。服务端自己的规则（`.uiux-sr-only` 等）不受限。

### 4.4 标记（新规则 `style-element`、`utility-on-wrapper`）

- 宿主模式下标记里不许出现 `<style>`。页面样式只走 `css` 字段，这样改写和门禁只有一个入口。（Vue 导出本来就不收 `<style>`。）
- 模型标记里的 Tailwind 工具类见取舍 4。推荐不用：模型的类名只作为自己 CSS 的钩子。Tailwind 浏览器运行时会扫描整页 DOM，没法只编译组件的类，所以靠门禁：模型标记里出现的类名如果没在模型 CSS 里定义、又像工具类（含 `:`、`[`、`/`、`!`，或命中 Tailwind 工具类名），门禁报 `utility-class` 让模型改成自己的类。
- 如果选择允许工具类：包裹元素上禁文字类（`text-*`、`font-*`、`leading-*`、`tracking-*`…）和能伸进子元素的变体（`[&_…]:`、`*:`、`**:`、`[&>…]:`），其他元素随意。

### 4.5 脚本（G2 新增规则，宿主模式启用）

- 禁止创建样式：`createElement('style'|'link')`、`new CSSStyleSheet`、`adoptedStyleSheets`、`insertRule`、`document.styleSheets`、`.cssText`、`insertAdjacentHTML`/`innerHTML` 里出现 `<style` 或 `<link`。
- 禁止从页面根以外或用不带自有钩子的选择器查元素：`querySelector*`、`closest`、`getElementsBy*` 的参数必须是字面量，且最后一段含模型自己的类或 id；不许出现 `uiux-host-root`。
- 禁止对查询结果写 `className`、`classList`、`style`、`setAttribute('class'|'style')`，除非对象是模型自己用 `createElement` 建出来的元素。

这一条是静态近似，挡不住刻意绕开的代码，但模型写页面行为不需要这些操作，误伤很小。

### 4.6 修正现有误判

- 祖先匹配不到标记里任何元素时，按"可能包裹 mount"处理（`html button`、`.uiux-export-root h3` 这类）。有了第一层后，这条主要用于给模型准确反馈。
- 继承属性表补全：`fill`、`stroke*`、`visibility`、`cursor`、`word-break`、`overflow-wrap`、`hyphens`、`text-wrap*`、`text-decoration*`（会传播）、`caret-color`、`accent-color`、`color-scheme`、`writing-mode`、`quotes`、`tab-size`、`font-size-adjust`、`image-rendering`、`pointer-events`、`-webkit-text-*`、`-webkit-font-smoothing`、`all`。若取舍 2 选白名单，这张表只用于生成提示文字。

## 5. 对导出的影响

- `page.css` 写入的是改写后的 CSS（以 `.uiux-export-root` 为根），可读，宿主项目里其他元素不再受影响。
- 导出的 React/Vue/HTML 页面必须保留 `uiux-export-root` 根类和每个 mount 根上的 `uiux-host-root` 类（`componentScope()` 已依赖后者，需确认三种导出都带上，补测试）。
- 取舍 4 选"不用工具类"时，导出说明里的 `@source` 只为组件服务，页面本身不依赖 Tailwind。
- 预览和导出调用同一个改写函数，避免两边看起来不一样。

## 6. 拦截后怎么处理

- **Claude 模式：** 和现在一样，提交工具返回 `mother_integrity_error`，列出选择器/属性/规则编号和改法，模型在原有自修次数内重交。
- **自修用完仍不过：** 见取舍 5。推荐自动删掉违规的声明（不是整条规则），照常出页，在追踪里记"G-MOTHER 移除了 N 条声明"并列出；第一层改写照常生效。现状是整单失败（`ERR_GATE_MOTHER_INTEGRITY`，422）。
- **确定性模式：** CSS 是服务端写的，门禁失败说明我们自己有 bug，保持抛错。

## 7. 需要你拍板的取舍

1. **结构隔离方式：** A 编译期改写选择器（推荐，兼容老浏览器，导出同样生效）；B `@scope` 整块包裹（更短，不支持的浏览器会丢掉全部页面样式）；C 每个 mount 用 Shadow DOM（最彻底，弹层、Tailwind 注入、导出结构都要大改）。
2. **包裹元素能写什么：** A 白名单，只许布局属性（推荐，和 spec 16"只管位置"一致，新属性默认拒绝）；B 黑名单，扩充继承属性和整树属性列表（更宽松，新属性默认放行）。
3. **CSS 变量：** A 模型只能定义 `--pg-*` 自有变量（推荐）；B 允许模型给设计令牌换值（等于让模型改组件配色）。
4. **模型标记里的 Tailwind 类：** A 不用，页面样式只写在 CSS 字段（推荐，规则简单，导出页面不依赖宿主扫描）；B 允许，但包裹元素上禁文字类和伸进子元素的变体。
5. **自修用完仍违规：** A 删掉违规声明照常出页，并在追踪里标出（推荐）；B 整单失败（现状）。
6. **CSS 解析：** A 给 `@uiux-agent/composer` 加 `postcss` 和 `postcss-selector-parser` 两个依赖（推荐，改写必须可靠；`postcss` 8.5 已在依赖树里，选择器解析器需要新装，装之前要你同意）；B 继续扩写手写解析器（不加依赖，边角情况要自己补）。

## 8. 实施顺序（确认后）

1. **CSS 改写函数**（新文件 `plane-b/page-css-scope.ts`）：解析、展开嵌套、改写选择器、拒绝未知 at-rule。接到 `bundler.ts`（宿主模式下只改写 `output.css`）和 `host-export.ts`。
2. **G-MOTHER 补规则**：`styles-mount-root`、`wrapper-non-layout`、`redefines-token`、`important`、`style-element`、`utility-class`（或 `utility-on-wrapper`）、`unsupported-at-rule`，修正祖先误判和继承属性表；更新 `MOTHER_GATE_HINT` 和 Claude 提示词里的宿主规则。
3. **G2 脚本规则**：宿主模式下的样式注入和查询组件内部。
4. **拦截后处理**：按取舍 5 实现，追踪记录。
5. **导出**：确认三种导出的根类和 mount 根类，`page.css` 用改写结果。

## 9. 验收

- 第 2 节表里每一行各有一个测试：要么被门禁报出对应规则，要么改写后的 CSS 在浏览器里匹配不到 mount 内任何元素（用 jsdom 或 happy-dom 对改写结果跑 `matches()` 验证）。
- 第 2 节"被正确拦下"的写法仍被拦下；spec 16 测试里允许的写法（`.shell`、`.node > h2`、`#pricing .lede`、`.uiux-host-trigger:hover`、`@media`、`@keyframes`）改写后仍然生效。
- 导出包放进一个带全局 `button { … }` 的空白 React 项目，页面 CSS 不影响项目里其他按钮，组件外观和预览一致。
- 确定性模式现有样例重新生成后外观不变。
- `pnpm build`、`pnpm typecheck`、`pnpm test` 全过。

## 10. 业界做法对比（2026-11-25 调研）

### 10.1 结论

没查到比"编译期改写选择器 + 了解页面结构的门禁"更强的现成做法。浏览器原生能力（`@scope`、`@layer`、Shadow DOM）各管一段，都挡不住继承下去的样式和 CSS 变量；AI 生成工具（v0、Lovable、Bolt）只靠提示词和上下文约束模型，没有出页前的检查。第 7 节六条推荐都不变，只修正了 `@scope` 的兼容数据（第 3.2 节）。

### 10.2 逐项对比

| 做法 | 能挡住什么 | 挡不住什么 | 兼容 | 对导出的影响 | 代价 | 和本方案的关系 |
|---|---|---|---|---|---|---|
| `@scope (根) to (.uiux-host-root)` | 选择器伸进 mount（上界含、下界不含）；自身不加权重，按"作用域距离"在权重之后、源码顺序之前决胜 | 继承属性照样传进被排除的子树（MDN 原话：color、font-family "still be inherited, beyond any set scope limit"）；CSS 变量同理 | Chrome/Edge 118、Firefox 146；Chrome 文档的支持表写 Safari 26.4；MDN 标为 2026 年新进 Baseline | 宿主项目的目标浏览器不由我们定，不支持时整块样式丢失 | 最低，一层包裹 | 效果等同取舍 1-A，留作以后导出目标都支持时的简化写法 |
| 选择器改写（Vue `scoped` 同类做法） | 同上，Vue 在每条选择器上加 `[data-v-xxx]`，CSS Modules 改类名 | 继承、CSS 变量 | 只用 `:where()`、`:not()` 选择器列表，Chrome 88 / Firefox 84 / Safari 14 起都行 | 导出 CSS 可读，`page.css` 不再污染宿主 | 要可靠的 CSS 解析器 | 就是取舍 1-A。Vue 有意让父组件的样式作用到子组件根元素上（为了布局），本方案对 mount 根更严，布局写在包裹元素上 |
| 层叠层 `@layer`（如 Clerk 的 `cssLayerName`，顺序 `theme, base, clerk, components, utilities`） | 只决定优先级：层的优先级高于权重，不分层的样式压过所有分层样式 | 不限定选择器能命中谁，Chrome 文档原话 "Cascade layers do not solve scoping"；`!important` 在层里优先级反转 | Chrome 99、Firefox 97、Safari 15.4 起 | 页面 CSS 放进层后，宿主项目里不分层的全局样式会压过它，导出后页面会走样 | 低 | 不采用。它解释了现在为什么同名类能赢（模型 CSS 不分层，Tailwind 在层里），但改写后规则已命中不了组件，再分层没收益，导出还吃亏 |
| 每个 mount 一个 Shadow DOM | 选择器完全隔离 | 继承属性、CSS 变量、`rem` 照样穿透，要 `:host { all: initial; display: block }`（`all: initial` 会把 display 也重置）；外层 `overflow:hidden`、`transform` 仍影响它 | 全支持 | 导出结构要变，宿主接入变复杂 | 高：Radix 的 Dialog、Dropdown、Popover、Tooltip 会 portal 到 `document.body`，丢样式；Tailwind v4 的 `@property --tw-*`（`inherits: false`）在 shadow root 里要额外改写；`@font-face` 写在 shadow 样式里不生效要改用 FontFace API；事件 target 被重定向 | 不采用，结论同第 3.2 节 |
| Tailwind `prefix(tw)` / `!` 后缀 | 让一套 Tailwind 的类名带前缀（`tw:flex`），避免和另一套撞名 | 组件源码里的类名不能改，所以保护不了母组件 | v4 | 无 | 低 | 不适用。若取舍 4 选 B（允许模型用工具类），可以考虑给模型单独一套带前缀的类，但仍要门禁管包裹元素 |
| `tailwindcss-scoped-preflight` | 把 Tailwind 的 preflight 重置限定在某个根内，或排除某些子树 | 只管 preflight，不管页面 CSS | v4 | 可用于导出侧，防宿主的 preflight 改到页面 | 一个插件 | 和本题无关，记下供导出兼容时参考 |
| stylelint 规则式门禁 | 通用规则都有现成实现：`selector-max-type`、`selector-max-universal`、`selector-max-combinators`、`declaration-no-important`、`at-rule-allowed-list`、`custom-property-pattern`、`selector-class-pattern`、`property-allowed-list` | 不知道页面结构，判断不了"哪个元素包着 mount"，所以第 4.1 节的包裹元素规则、mount 根规则它做不了 | 服务端 | 无 | 依赖较重 | 不整套引入。第 4 节的通用规则按这些规则名的语义实现，便于以后对照；它底层也用 postcss，和取舍 6-A 一致 |
| v0 / Lovable / Bolt | v0 用 shadcn registry 把组件、区块和令牌作为上下文交给模型，令牌放在 `tokens.css` 并要求变量名不变；Lovable、Bolt 用项目级 Knowledge 文件写风格规则 | 只有提示词和上下文，没有出页前的检查；v0 文档自己提醒模型只熟悉默认的 shadcn 实现，"may struggle with any customizations" | — | — | — | 本方案比它们多一道强制检查。可借鉴的是提示词侧：继续在 `hostMounts` 里把组件的 props、变体和令牌交给模型，让它少写覆盖样式 |

### 10.3 来源

- [Chrome：Limit the reach of your selectors with the CSS @scope at-rule](https://developer.chrome.com/docs/css-ui/at-scope)
- [MDN：@scope](https://developer.mozilla.org/docs/Web/CSS/@scope)
- [Frontend Masters：How to @scope CSS Now That It's Baseline](https://frontendmasters.com/blog/how-to-scope-css-now-that-its-baseline/)
- [Chrome：Cascade layers are coming to your browser](https://developer.chrome.com/blog/cascade-layers)
- [MDN：@layer](https://developer.mozilla.org/docs/Web/CSS/@layer)
- [Clerk：CSS layer name 更新说明](https://clerk.com/changelog/2025-06-17-css-layer-name)
- [Tailwind CSS 升级指南（prefix、`!` 后缀）](https://tailwindcss.com/docs/upgrade-guide)
- [tailwindcss-scoped-preflight README](https://cdn.jsdelivr.net/npm/tailwindcss-scoped-preflight@4.0.1/README.md)
- [Viget：Embeddable Widgets with Vite, React, Tailwind 4 & Web Components](https://viget.com/articles/embeddable-widgets-with-vite-react-tailwind-4-web-components)
- [Things Shadow DOM does not isolate](https://dev.to/michael-yousrie/things-shadow-dom-does-not-isolate-3jj3)
- [Tailwind + shadcn/ui + Shadow DOM pain](https://dev.to/ujja/i-know-this-will-upset-some-devs-but-tailwind-shadcnui-shadow-dom-pain-44l7)
- [Vue：SFC CSS Features（scoped、:deep）](https://vuejs.org/api/sfc-css-features)
- [stylelint 规则列表](https://stylelint.io/user-guide/rules)
- [v0：Design systems](https://v0.app/docs/design-systems-legacy)
- [Anna Arteeva：Design systems in Lovable, Bolt, v0 and Replit](https://annaarteeva.substack.com/p/design-systems-lovable-bolt-v0-and)（2025 年 6 月的个人测试，可能已过时）

## 11. 实施记录（2026-11-25）

六条取舍都按推荐项落地（1-A、2-A、3-A、4-A、5-A、6-A）。

### 11.1 改了什么

| 部分 | 文件 | 说明 |
|---|---|---|
| 选择器改写 | `plane-b/page-css-scope.ts`（新） | `scopePageCss(css, { root })`：postcss 解析，按门禁同一语义展开嵌套，每条选择器改成 `:where(根) S:not(.uiux-host-root, .uiux-host-root *)`，伪元素放在 `:not()` 之后。`html.dark .a` 这类带限定的开头保留在根前面，裸 `html/body/:root` 换成根本身。`html/body/:root` 上的自定义属性留在原选择器上（服务端 `html { 令牌默认值 }` 仍对 portal 生效），其他声明移到根上。最后一段带 `.uiux-host-trigger` 的只排除 mount 根本身（触发按钮是运行时建在 mount 里面的）。`@media/@supports/@container/@layer` 递归，`@keyframes/@font-face/@property/@charset/@import` 原样，其他 at-rule 丢弃。解析失败抛 `PageCssScopeError` |
| 接入 | `bundler.ts`、`export/host-export.ts` | 预览只在宿主模式下改写 `output.css`（根 `#uiux-app`，服务端确定性 CSS 也走改写）；导出 `page.css` 以 `.uiux-export-root` 为根。存储的 `output.css` 仍是模型原文 |
| 门禁 | `gates/g-mother.ts` | 新规则 `styles-mount-root`、`wrapper-non-layout`、`redefines-token`、`important`、`unsupported-at-rule`、`style-element`、`utility-class`、`script-style-injection`、`script-query`、`script-restyle`；页面外祖先按"可能包着 mount"处理；继承属性表补全；服务端 CSS 用 `{ source: "server" }` 走原来的宽松规则 |
| 脚本规则 | `gates/g-mother.ts` | 第 4.5 节原计划放进 G2，实际放在 G-MOTHER：它要用页面结构（自己的类和 id、`createElement` 建出的元素），G2 没有这份信息；只在宿主模式跑 |
| 自修用完后 | `plane-b/claude-submit.ts`、`claude-submit-tools.ts`、`claude-synth.ts` | 最后一次失败是 G-MOTHER 且问题全在 CSS 里时，`SubmitPipeline.salvage()` 用 `stripMotherViolations` 删掉报出的选择器、声明和 at-rule，复查干净后接着跑泄漏门禁、G2、G1，照常出页；追踪里记 `g_mother_salvage` 一步，列出删了什么，`qualityNotes` 也记一条。问题涉及标记、内联样式或脚本时不删，照旧 422。确定性模式照旧抛错 |
| 提示词 | `plane-b/claude-prompts.ts` | 宿主规则补上新限制，并说明服务端会把页面 CSS 限定在页面根内、避开 mount |
| 依赖 | `packages/composer/package.json` | `postcss ^8.5.33`、`postcss-selector-parser ^7.2.1` |

### 11.2 复测（Chrome 无头，真实计算样式）

第 2 节每一行加上"原来就拦下"的几种，共 29 种写法。每种在页面结构 `main.shell > section.node#pricing > h2 + p.lede + mount` 上跑三遍：原样 CSS、只改写、实际交付（门禁删除后再改写），对比 mount 根和里面每个元素的计算样式（颜色、背景、display、transform、宽度、opacity、filter、zoom、visibility、cursor、fill、边框、圆角、字号、内边距、gap 和 `--primary/--radius/--accent-primary/--spacing`）。

- **选择器类（19 种）改写后就碰不到组件**：页面外祖先 4 种、兄弟 2 种、子选择器 2 种、同名类 2 种（含不带 `!important` 的 `.flex{display:block}`，门禁放行，改写后无效）、`@scope`、`@starting-style`，以及原来就拦下的 7 种（`[data-uiux-mount] button`、`.uiux-host-root .btn`、裸元素和通配、`.node .unknown`、嵌套、`:where()`、`@layer utilities` 同名）。唯一例外是 `body *`：改写后仍会给页面自己的包裹元素加边框，使 mount 变窄，组件内部样式不变；门禁报出后删掉。
- **原样就不影响组件的（2 种）**：包裹元素上的 `--primary/--radius`（组件根上自己重设了）和自己元素上的 `!important`，门禁仍报出。
- **靠继承传下去的（4 种）改写挡不住，靠门禁**：`:root` 改令牌、包裹元素上的 fill/cursor/visibility、opacity/filter/zoom、color/font-size。门禁全部报出，交付版本里已删掉，组件无变化。
- **标记和脚本（4 种）只靠门禁**：`<style>`、Tailwind 类、脚本改样式、脚本建样式表都被报出；这几种不能自动删，自修用完仍违规时整单失败。
- **交付结果**：能自动删干净并交付的 24 种全部"组件无变化"。另外 5 种不自动交付：上面 4 种标记和脚本，以及标记里用了 `flex` 类的同名 `!important`（标记里的工具类报 `utility-class`，属于标记问题；这一种的 CSS 改写后已碰不到组件）。允许的写法（`.shell`、`.node > h2`、`#pricing .lede`、`.uiux-host-trigger:hover`、`@media`、`@keyframes`）改写后仍然生效，门禁无报错。

### 11.3 补测（2026-11-25）

脚本和产物在 `data/verify-17-20261125/`（`harness/`、`test1/`、`test2/`），样例目录没动。4 个现有样例：`react-20261125T082934`、`react-20261125T093213`、`react-lib-20261125T120838`、`react-lib-20261125T131141`。Chrome 无头经 CDP 打开，`Math.random` 固定种子，动画暂停在起点，量 53 项计算样式和元素框，整页截图逐像素比（单通道差 > 24 计一个像素）。同一页面跑两遍作噪声基线。

**补测一：导出包放进 React 项目。** 用 esbuild 把导出包和一个宿主应用打成一页（react 19、Tailwind 4.3.5 浏览器运行时、`tailwind-theme.css`），宿主有全局 `button { 品红底、绿字、直角、20px、蓝框 }`，页头页脚放自己的按钮、标题、链接，还特意给几个宿主元素加上 `uiux-container`、`uiux-card`、`uiux-card-text` 这些页面 CSS 用到的类名。对照组：只有宿主、只加令牌、改写后 page.css、原 page.css、往页面 CSS 里加 `button{outline}`、`p{uppercase}`、`.uiux-card-text{color}`、`body{background}` 的恶意版（改写/不改写）、无宿主全局样式的干净版。

- **页面 CSS 碰不到宿主**：4 个样例里，改写后的 page.css 和恶意版改写后，宿主元素除页面变长外和"只加令牌"完全一样。对照：原 page.css 会把 `.uiux-container`、`.uiux-card`、`.uiux-card-text` 的样式套到宿主同名类元素上（内边距、max-width、边框、背景、颜色），恶意版不改写时宿主按钮全被加红框黄底，段落变大写，body 变绿。
- **改写不改变组件**：干净版改写前后组件计算样式差异 0、0、0、18 个元素，最后一个和噪声基线一样（18，都是 JS 驱动的旋转动画），像素差 0、0、0、3238 px（0.065%，噪声 792 px，位置都在同一动画区）。唯一实质差异见补测二的 `082934`。恶意页面 CSS 对组件也是零影响（131141 的差异全在随时间打字的终端组件里）。
- **宿主自己的全局 `button {}` 会改组件**：这不是页面 CSS 造成的，是宿主样式直接作用到组件里的按钮（30、37、55、415 个元素变化，组件没写的背景、边框、字号被宿主规则补上）。我们的改写管不到宿主样式进组件，导出说明里可以提醒一句。
- **发现：令牌和 Tailwind 主题变量撞名**。导出 page.css 开头的 `:root { --font-sans; --font-mono … }` 和页面段的 `html { --font-sans … }` 是全局的（按 3.1 设计保留），而 Tailwind v4 的默认字体也叫 `--font-sans`/`--font-mono`。宿主项目里所有 Tailwind 默认字体的元素都被换成 `Inter, ui-sans-serif…`（4 个样例都这样，改写前就有）。改写只管选择器，管不到这个；修法是导出时把令牌放到 `.uiux-export-root` 上而不是 `:root`/`html`，或者给令牌加前缀。
- **导出和预览本身的差异（改写前后相同，与本方案无关）**：`093213`、`120838` 组件和预览一致（前者只有一个按钮因空白文本节点左移 4.8px）。`082934` 是旧格式导出，page.css 没有 `.uiux-export-root` 的基础颜色，导出后文字成了黑色。`131141` 的 arcui 首屏大按钮在导出里 40px 高、圆角 14px，预览里 44px、16px。预览里这个按钮同时命中 `hero-content` 模块的 `.button { min-height: md }` 和按钮模块的 `.lg`，两者优先级相同，推测是打包后 CSS 先后顺序不同导致 `md` 赢了（导出这边类名已压缩，未逐条确认）；终端打字组件内容随时间变，属于噪声。

**补测二：确定性模式样例改写前后对比。** 每个样例拿 `preview.html` 原文作"前"，只把第一个 style 标签里的页面 CSS 段（从 `page.css` 的 `html {` 段压缩后原文匹配，4 个样例都精确找到 1 处）换成 `scopePageCss(段, { root: "#uiux-app" })` 压缩结果作"后"，其余字节不变。

| 样例 | 元素 | 计算样式差异（前/后） | 噪声基线 | 像素差 |
|---|---|---|---|---|
| 082934 | 66 | 3（3 个 mount 根 `position: relative → static`） | 0 | 0 |
| 093213 | 88 | 0 | 0 | 0 |
| 120838 | 729 | 0 | 0 | 0 |
| 131141 | 1139 | 44，全是动画的 transform/阴影 | 44 | 2538 px（噪声 3557 px） |

`082934` 的页面 CSS 里有 `.uiux-host-root { position:relative }` 和 `.uiux-host-root .aurora-hero { border-radius }` 两条指向 mount 的规则（来源不在现在的服务端代码里，按现在的门禁会报 `styles-mount-root`、`reaches-inside-mount`）。改写后它们不再生效，mount 根从 relative 变成 static，这个样例截图零像素差。

### 11.4 导出令牌挪到导出根上（2026-11-25）

针对 11.3 的撞名问题，只改导出包，预览不动。

- `serializeDesignTokenCss(tokens, selector)` 多一个选择器参数，导出传 `.uiux-export-root`，预览仍是 `:root`。
- `scopePageCss` 多一个选项 `globalCustomProperties`（默认 true，预览不变）。导出传 false：页面里 `:root { --x }` 改到 `.uiux-export-root`（保持 (0,1,0)，仍排在令牌块后面），`html/body { --x }` 改到 `:where(.uiux-export-root)`（(0,0,0)），和原来对令牌块的先后关系一致。
- 导出根的基础样式多两条：`--default-font-family: var(--font-sans); --default-mono-font-family: var(--font-mono)`。原因：宿主的 Tailwind v4 在 `:root` 上用自己的字体算好这两个变量，preflight 再拿它给 `html` 和 `kbd/code/pre`；令牌不在 `:root` 上之后，组件里的 `kbd` 会变回 Tailwind 默认等宽字体，所以在导出根上按页面字体重新算一次。
- 测试：`page-css-scope.test.ts` 加一条（选项为 false 时没有 `html {`/`:root {`），`host-export.test.ts` 断言 page.css 里没有裸 `:root/html/body` 规则并带上述两个变量。全量 41 个文件 390 项通过，类型检查、构建通过。

复测（补测一的 React 项目，`fixed` 变体按现在导出器的写法拼：令牌块换到导出根、基础样式用现在的版本、页面段用 `globalCustomProperties: false` 改写）：

| 样例 | 宿主元素（只有宿主 → 加导出包） | 组件：改前 → 改后 | 组件：预览 → 改后（改前） | 像素差 改前 → 改后 |
|---|---|---|---|---|
| 082934 | 只有 html/body 变高 | 39 个元素变化（文字从黑变成 `--text-primary`） | 3（39） | 3.4%，页面高度不变 |
| 093213 | 只有 html/body 变高 | 0 | 1（1） | 0 |
| 120838 | 只有 html/body 变高 | 0 | 2（2） | 0 |
| 131141 | 只有 html/body 变高 | 18，和噪声基线一样（动画） | 593（593） | 468 px（0.009%） |

- 宿主上原来被换成 Inter 的字体全部恢复成宿主自己的，宿主元素除页面变长外没有任何变化。
- 组件字体不变（Inter、JetBrains Mono 都还在）。`082934` 的变化是旧样例没有基础样式，按现在导出器补上后文字颜色和预览一致，所以它和预览的差异从 39 降到 3（剩下的是 11.3 里 mount 根的 position）。`131141` 的 593 是 11.3 里已知的 arcui 按钮和动画差异，改前改后一样。
- 代价：渲染到 `.uiux-export-root` 外面的 portal（弹窗、下拉、提示）拿不到页面令牌，会用宿主自己的值或组件的兜底值。预览不受影响。
