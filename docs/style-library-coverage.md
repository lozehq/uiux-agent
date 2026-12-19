# 组件资产覆盖与核验范围

截至 **2026-11-23**，内部 Studio 目录有 **85 个有内容的来源、20,749 条资产、38,438 个索引文件、2,141 对官方 Demo 关联**。资产包含代码变体、原始组件、区块、独立 Demo、支持模块和安装声明，不等于同等数量的独立视觉组件。其中 SQLite 的 **924 条**标为仅源码，画廊另外过滤字体、主题、Hook 等非独立可渲染记录。

> Original component source code, internal helper dependencies, and extension guides must stay exclusively in the cloud Private Component Vault—never installed on end-user machines and never leaked through public retrieval APIs.

`style-library/` 是内部开发与验证目录，包含私密文件、同步回执与审计结果，不打包到客户端，不作为公开接口挂载。上游有字节可读不代表可以对外再分发；按来源保存并遵守上游版权声明。

## 最新一轮补录：从入口到正文

本轮在临时内库核验后合并到主 `style-library/`。与 14,195 条资产的基线相比，**新增 34 个来源、6,554 条资产、10,377 个索引文件**，原有资产 ID 全部保留。SQLite 完整性检查通过；46 个有回执的注册表核对了 14,576 个声明路径和 15,961 个正文或安装声明的哈希；8 份固定源码快照共核对 1,483 个文件及其许可。唯一的注册表逐项差异是下表的 24 个空 `form` 声明：审计命令据此仍返回非零，不存在文件校验差异。

| 来源 | 新纳入记录 | 核对范围 |
| :--- | ---: | :--- |
| shadcn/ui · Base UI、Radix UI、React Aria | 5,216 | 三种底座各八套：Vega、Nova、Maia、Lyra、Mira、Luma、Rhea、Sera。5,240 个清单项中，每套的 `form` 都只返回名称、类型和 schema，没有实现或安装依赖；保留缺项回执，不生成占位代码。每套风格有独立来源 ID 和组件文件。 |
| shadcn/ui · Default 与 New York（旧版） | 726 | 两份清单各 363 项，全部有记录。兼容清单和 item 正文中不同的路径前缀，保留声明的安装目标。 |
| shadcn/ui · 宿主辅助模块 | 4 条净增 | New York v4 仍用原来源 ID。固定修订 `055aa6b7837b1808456a24beb4c97a677864aa82` 共 5 条支持记录／261 文件，含 AI SDK 友好 API、底层实现、字体定义、站点样式数据与预览卡片。Studio 只为站点路由状态提供预览适配，不改原始文件。 |
| [goopUI Vue](https://goop.timmcmasters.work/r/vue/registry.json) / [React](https://goop.timmcmasters.work/r/react/registry.json) | 58 / 56 | 两份清单各 56 项全部收录。Vue 来源另存 MIT 固定修订 `4859a8b5e8272b479ac2c22899234065ff626fe4` 的 `@goopui/core` 0.1.0-alpha.2 动画引擎，以及 Vue 站点示例与指南（2 条／180 文件）。部分站点示例依赖 Nuxt，保留原始源码，不作为独立预览承诺。 |
| [Cult UI](https://www.cult-ui.com/r/registry.json) / [Kibo UI](https://www.kibo-ui.com/r/registry.json) | 308 / 42 | 分别覆盖 307、41 个发布项；Cult 的 17 个旧名称为官方安装别名。各加 1 条固定上游宿主依赖，解决同名 Popover 和 Table 的实现冲突。 |
| [PlopUI](https://github.com/Snorlark/plop-ui/tree/f3fdec2bf03c1590833b0b20aee7eca72d6d43f2) / [BoardUI](https://github.com/BoardUI/boardui/tree/ec5c5eb3e29c2441be63b9422cd54f411ef23466) | 21 / 72 | 分别保存 236、670 个文件，含实际组件、示例、指南和宿主辅助文件。BoardUI 覆盖 69 个免费清单项、2 个附带示例和 1 套 Starter。需构建的包、服务端项目及部分未纳入的第三方媒体不能等同于原站运行结果。 |
| [ObsidianUI · Project One](https://github.com/Atharvsinh-codez/Project-1/tree/7f0d2406cf7af012386ebbea0ee47e0383251cb8) | 3 | 95 个文件，包括模板及单列的 Activity Feed、Features Header。全站需数据库、邮件与 reCAPTCHA 配置，标为仅源码。原仓库早期 README 写有保留权利，同一所有者随后补了完整 MIT LICENSE；两份原文均保存。 |
| [Transitions.dev](https://github.com/Jakubantalik/transitions.dev/blob/add5b467b13be16664d10fd888330ce2f3288b07/cli/free-manifest.json) | 34 | 固定修订的 33 个免费 CSS/HTML 配方和 1 个清单，全部仅私库源码。按 Snippet License 使用，不重新分发配方合集。 |
| coss UI、Magic UI、assistant-ui、TUFFUI、Sona UI、Beautiful UI | 14 | coss 现 608/608，包括 Composer 13 与 7 个样式／字体／安装项。其余补入 `index`、`shimmer-style`、`generative-ui-style`、`theme`、`sona-theme` 和 `foundation.css`，不把安装条目算作独立画廊组件。 |

整库预览编译审计覆盖 17,867 条 Web 候选，含配对原始模式共 **20,006 次，0 次编译失败**；`aceternity/globe` 仍有 1 项地图数据告警。主 Studio 的 Chromium 抽检验证了 Base、Radix、React Aria、Default、New York 五种 shadcn 实现可展开手风琴；goopUI Vue / React Button 可见、可点击并启用真实动画引擎，不再请求该 CDN 包。coss Composer 13 在导入前的隔离 Studio 验证了输入、发送按钮启用与提交清空。静态路径扫描另报告站点别名、工作区依赖与外部资源，其中有些由内部虚拟编译器解析，有些需要上游宿主。文件哈希、通过编译和在浏览器完成操作是独立结果。

## 上一轮核验结果与证据

| 核验范围 | 结果 | 不能据此推断的事项 |
| :--- | :--- | :--- |
| 整库 SQLite 与索引文件 | `quick_check` 通过，14,195 条资产和 28,061 个文件通过校验，入库前 12,999 个 ID 全部保留 | 老记录如无文件级哈希，按索引元数据与字节数校验 |
| 10 个已取得回执的注册表 | React Bits、Spectrum UI、HextaUI、Intent UI、Watermelon UI、Animate UI、PanelUI Web/Expo、AICSS、shadcn New York v4，共核对 5,799 个清单条目、5,793 个声明路径和 6,943 个正文或安装声明的哈希 | 回执反映各自抓取时的发布范围 |
| 上一轮固定修订快照 | Origin UI 647 条、Motion Primitives 130 条、Prestige UI 49 条、shadcn 宿主支持 1 条，共 1,096 个文件记录匹配固定源码和许可证。早期另核过 Intent、Chánh Đại 和 ThreeUI 的 152 个文件 | 每个快照的明确范围见下表 |
| 独立画廊编译 | 12,855 条 Web 画廊候选，含配对原始模式共编译 13,290 次，0 次失败；`aceternity/globe` 仍有 1 项未解析地图数据警告 | 浏览器中的外部依赖、图片、GPU 和交互需单独验证 |
| 浏览器抽样 | Access Pass 原始预览、批准撤销和沙盒，及 Hexta、QNot、Assistant UI、Chánh Đại 菜单和 Spectrum Event Calendar 的定向用例；另外曾复跑 25 个超时 Web 路径，24 个挂载成功；当时的 `aceternity/3d-globe` R3F 上下文错误已在随后定向复测修复 | 不是全部画廊的浏览器验收；静态引用告警也不等于浏览器失败 |
| 上一轮扩容的浏览器复测 | shadcn Accordion 展开；Dashboard 01 渲染图表及表格并能翻页；原始表单校验显示字段错误；Origin 输入框可编辑；Motion Primitives 弹窗打开；Prestige 命令面板搜索和键盘选择。主图库也验证了 Dashboard 检视器与改码运行，以及 Shader Anime Fire 的 Props 实时更新 | 浏览器结论只覆盖所列路径与操作 |
| 此前定向浏览器复测 | 阻断浏览器访问 jsDelivr 和 esm.sh 后，65 条定向预览全部挂载；PanelUI 四个图表、QNot 两个表单和 3D Globe 无 npm 代理脚本请求。CallChip 四个版本的前景对比、DriftWall 的可见图片及 TUFFUI 的恢复／差异交互分别确认 | 结论对应此前修复的路径 |

上一轮比对使用当时扩容前的 SQLite 快照，净增 **1,196 条资产、1,534 个索引文件**。Prestige UI 的 40 条既有组件更新为同一固定修订的实现，更新前的 SQLite、同步回执与两个既有来源目录已备份。静态引用扫描另外报告工作区别名、外部资源和宿主构建依赖。

## 上一轮扩容的逐库对账

| 来源 | 当时资产 / 文件 | 当时净增 | 对账范围 |
| :--- | ---: | ---: | :--- |
| shadcn/ui New York v4 | 472 / 553 | 411 | [官方清单](https://ui.shadcn.com/r/styles/new-york-v4/registry.json) 471 项全部收录，覆盖 61 个原语、97 个区块、239 个示例、13 个内部侧栏示例、52 个字体声明、5 个主题、2 个样式和 2 个库／Hook。488 个声明路径全部匹配，另核对 59 个安装声明。固定修订 `055aa6b7837b1808456a24beb4c97a677864aa82` 补了 6 个文件，包括剪贴板、媒体查询及两套表单验证与动作。 |
| Origin UI | 647 / 737 | 647 | [固定注册表](https://github.com/origin-space/originui/blob/66b96c8463c8e50ca65e543babae5607cf21c92f/apps/origin/registry.json) 646 项全部收录，含 599 个编号示例和 41 个原语及组件，另存原始浅色／深色样式。使用 `apps/origin` 中的原始正文与 MIT 通知，保留上游安装标识，并将 `coss.com/origin/r` 声明匹配到本地资产。 |
| Motion Primitives | 130 / 279 | 130 | [固定修订](https://github.com/ibelick/motion-primitives/tree/120f64f6ca60348e251f929e9c81f11ccbe45eda) 的 33 个发布组件、94 个官方示例、2 个 Hook、1 条支持记录。校对原始文件与安装路径，保留组件文档、原始共享辅助代码和 MIT 许可。7 个示例依赖站点图片或标志文件，保留原始代码并标为仅源码。 |
| Prestige UI | 49 / 74 | 8 | [MIT 固定仓库的免费清单](https://github.com/vora-aryan/Prestige-UI/tree/42953e9d0ebed159f20700b78827cdd29925d0dd) 中 48 个组件与区块及 `utils` 全部收录。随项核对共享子组件、数据与动画 CSS。新增 `footer-wordmark`、`auth-otp`、`cta-bloom`、`command-palette`、`settings-profile`、`dashboard-overview`、`background-ink`、`model-picker`。 |

上一轮 New York v4 对账发现：`data-table-demo` 发布了实际表格实现，同时声明了缺少独立发布项的 `data-table`。该依赖名称按上游保留。其它风格已在最新一轮独立对账。

## 固定上游入口与边界

| 来源 | 固定修订与实际存储范围 |
| :--- | :--- |
| Uiverse Galaxy、Meraki UI、Libraries.dev | `adbd2adde0a299a3956ea288fb444ec01891ca41`：3,802 个仓库原始 HTML 实现；`fe0472efe93f6cd275424ecbdfa7f6cb8da6f908`：228 个原始 HTML 实现；`14ae9d2dad18fcee251f4b06333b492a2a41d2ed`：5 个包、84 个文件。不是网站上所有用户作品或链接目标。 |
| AI Elements | `ca8be600bfd01b3131f9bf6134b51602a71f4374`：49 个同仓 Web 元件、1 条实际工作区支持记录，共 111 个文件。 |
| Amicro、Spectrum、useLayouts、Intent | 从 `fa5f8ffbe39537a8db191806066b8773c47c82e9`、`acdc998c64829f8ae037be48e3c273ccc8d71f60`、`b33d88bb787867d1c2d2db89ca175855c6daf01e`、`26d5afa53b9a8b5f2c1f7028977a65b47b888143` 追溯补齐注册表之外的 10 / 2 / 5 / 7 个原始辅助文件。 |
| Untitled UI、HeroUI v3、SakaniUI | `bff7606f3ce705f0ba5984f383f11f865024e1f7`：公共 React 包 39 条 / 279 文件；`4d13b2bef0ade086e17bc699cf36f39f73d99520`：88 条 / 509 文件；`f4dbc477760b1ef7a2f2b14f541c30ae1b48e63b`：146 条 / 8,504 文件，含区块、模板和声明。保留为源码包，不宣称其原生构建可在画廊直接运行。 |
| Appica UI、Astryx、Ant Design X | `7b910295abaeab8c4e23f8fcff8a7e13f490ec2e`：77 条 / 115 文件；`0a54ff5674a4fa748a12122fdf1cfd3aa06303ce`：116 条 / 1,225 文件，含 StyleX、主题和语言文件；`da08db16714b608d7f5db248c2b2fcc30a756660`：19 条 / 169 文件。均为固定源码包范围。 |
| Pin UI、AI Canvas | `8392f4e7e9c5a22ac8c49696d971bd06d369a1fa`：31 条 / 65 文件；4 条依赖未纳入的资源。`948e3b9847296ced486ef26c84dbcbee5782aaa7`：78 条免费实现及 1 条样式；31 条引用另有许可的图标、1 条依赖 Next 字体构建。AI Knowledge Map 为 Premium，未导入。 |
| UI by Halaska、Lobe MyGo | `e5bc59420da30f11d5db35b075f5d91e82129902`：1 个 JSX kit 和 1 条索引/支持记录，24 文件；90 个组件、40 个模式、2 个页面是上游索引内的枚举，不是 132 个独立存储项。`d88b4ad7f238950ed04a3be6a82501540330dbd6`：16 条 Go 记录、104 个文件，含平台与模块辅助文件。 |
| Chánh Đại | [固定注册表](https://github.com/ncdai/chanhdai.com/blob/e812f32f1212e8f5d8d2e1e00a1f005894e8edab/public/r/registry.json) 中 77 条逐条核对，另从同一修订补了 4 个实际宿主菜单模块，合计 78 条 / 141 个文件记录。11 项仅有注册表声明。未收录 iPod 的 `src/registry/components/ipod-classic/lib/assets.ts`（原固件美术资产）。 |
| ThreeUI Community | `68802d5428071ada5c20db8094b1649e6bb770ed` 的 Performance Gauges（四种仪表）与 Uplink Loader，保留上游 HTML、React 渲染器与许可。其渲染器分别有额外场景和 Vite `?raw` 依赖，当前为仅源码；不代表 ThreeUI 全站覆盖。 |

脚本入口分别为 `scripts/prepare-style-snapshot.py`、`scripts/prepare-package-snapshot.py`、`scripts/prepare-bookmarked-snapshot.py`、`scripts/prepare-pinned-ui-snapshot.py`。这些脚本从公开的固定修订准备输入，`sync-style-library.mjs --sources … --snapshot …` 合并到私密目录。报告分别记录上游 `sourcePath` 和安装 `originalPath`，不把注册表落盘文件名当作上游路径。

## 尚未入库的入口

2026-11-23 对照原始「前端设计」收藏夹、项目书签清单和 SQLite 目录。138 条收藏均有对应记录，归于 98 个资源。前三组包含 47 个组件库资源和后台模板 AdminLTE。47 个组件库资源中有 43 个在目录里有对应来源。**Shadcnblocks、Ingot UI、Rare UI、RewampUI** 尚无资产记录。[收藏分组](./component-sources.md)

### 已收录来源仍缺的条目

- **affectUI Chat Composer** 的安装端点在清单之外，匿名请求返回 401。[源码端点](https://www.affectui.com/r/chat-composer.json)
- **Untitled UI 登录模板** 的详情有购买入口，已收录的公开 React 包里没有该模板。[模板页](https://www.untitledui.com/react/components/log-in-pages/login-simple)
- **Intent UI App Shell** 的收藏域名本次不可访问，现域同路径返回 404。[原路径](https://intentui.com/blocks/applications/app-shell)
- **shadcn 的空发布声明**。24 套风格的 `form` 缺少源码和安装内容。New York v4 已收录 Form。[Base Vega 的空声明](https://ui.shadcn.com/r/styles/base-vega/form.json)

### 有实现且入库授权仍受限的来源

| 来源 | 已核实的源码范围与授权 |
| :--- | :--- |
| RewampUI | Particle Dot Orb 的固定注册表指向 7,531 字节 TSX，包含粒子着色器，并声明 `three` 依赖。README 允许复制到项目，已查到的 MIT 声明属于 CLI 包，组件源码授权仍待确认。[注册表](https://raw.githubusercontent.com/palakonweb/Rewamp-UI/45b5ad162fe5b8e2abc546595b599e8064b65db0/registry/particle-dot-orb.json) · [原始 TSX](https://github.com/palakonweb/Rewamp-UI/blob/45b5ad162fe5b8e2abc546595b599e8064b65db0/src/components/ui/ParticleDotOrb.tsx) |
| Ingot UI | 官方 Button 和它的 `cx` 助手都返回完整源码。免费组件许可允许商用成品，限制以组件库、UI Kit、模板或主题重分发。免费区完整清单仍待对账。[Button](https://ingotui.com/r/button.json) · [cx](https://ingotui.com/r/cx.json) · [许可](https://ingotui.com/license) |
| Rare UI | 固定仓库有 32 个 UI 实现与 `utils`。MIT 附加 Commons Clause 与署名条款限制组件源码的独立分发。[固定源码与许可](https://github.com/swamimalode07/rare-ui/blob/0e9f0ef86bd690b16175fb81950ce38a5e689cd4/LICENSE) |
| Shadcnblocks | 固定公开树有 54 个实际区块源码，站点免费页宣传 115+。Autocomplete Basic 的预览页可打开，公开实现及免费区的完整清单仍待核实。仓库许可按成品使用授权。[Autocomplete Basic](https://www.shadcnblocks.com/component/autocomplete/autocomplete-basic) · [免费页](https://www.shadcnblocks.com/blocks/free) · [许可](https://github.com/shadcnblocks/shadcn-ui-blocks/blob/30a7540bf9fd9dd55a8b55fd53a4df1d2c098697/LICENSE.md) |
| CodedVisuals | 官方免费样本许可列出 5 个 TSX 文件，已查到 Sparkline 的实现。许可允许在成品里使用，限制重打包为组件库，站点商业集合有独立访问要求。[样本与许可](https://github.com/pixelcave/codedvisuals-free/tree/4b7c0ebc19ee6a116e7b8338d0266c735137b9a3) |

### 仍待核实的范围

- **21st.dev Animated AI Chat** 的页面可以打开，匿名请求对应注册表返回 403。shadcn 社区索引曾返回 593 个命名注册表，实际发布内容和授权按各来源核验。[21st.dev 示例](https://21st.dev/@jatin-yadav05/components/animated-ai-chat) · [shadcn 社区目录](https://ui.shadcn.com/r/registries.json)
- Aceternity 现有 120 条资产。历史 321 项清单中有 200 次 401/403，免费集合仍待完整核验。`aceternity/globe` 的独立地图数据缺少已核实的来源或许可。`aceternity/3d-globe` 已在浏览器渲染出地球。[Globe 官方说明](https://ui.aceternity.com/components/github-globe) · [GeoJSON 文件](https://assets.aceternity.com/globe.json)
- Prestige UI 按 MIT 仓库的免费范围计数。历史 224 项站点清单还包含其它条目，商业区块与模板按其单独授权处理。[Prestige UI 条款](https://prestigeui.com/terms)
- Kinetics 和 `0reki/line-animation` 的已核验代码树缺少明确许可。

## 如何复查

```bash
pnpm audit:style-library --registry-report style-library/sync-report.json
# 有独立输入时，追加 --baseline <old.sqlite> 和可重复的 --snapshot <snapshot.json>
pnpm audit:studio-previews
```

`pnpm sync:styles` 默认按各站的安全范围/精选规则同步；要复核 React Bits、HextaUI、Intent UI、Watermelon UI 的全部已发布变体使用 `--all-variants`，Animate UI 全部图标使用 `--all-icons`，需要重新核对上游发布正文时使用 `--force`，而不是把缓存命中当作当前正文证据。
