# 前端设计收藏资产分类与组件入库规划（138 条全量归档）

> 来源：`favorites_2026_11_23.html` → 「前端设计」收藏夹  
> 统计：共 **138 条收藏**，去重归并为 **98 个独立组件源/资源项**，划分为 **9 大类**；同步提供机读清单 [`docs/component-sources.json`](./component-sources.json)。

收藏分组不等于已经入库。实际核验的注册表、固定源码范围与未收录项见 [组件资产覆盖与核验范围](./style-library-coverage.md)。

## 总览与 UIUX-Agent 入库映射

| 分类 | 独立站点/项目 | 原始收藏条数 | 建议云端 Namespace |
| :--- | :---: | :---: | :--- |
| 一、通用设计系统与基础 React / Tailwind / shadcn 组件库 | 19 | 27 | `core-primitives` |
| 二、高质感动效与微交互 React 组件库 | 17 | 26 | `motion-blocks` |
| 三、AI 原生 / Agent 专属 UI 组件库 | 12 | 20 | `ai-native` |
| 四、动效引擎、Shader 着色器与 3D / 代码视觉特效 | 12 | 16 | `effects-shaders` |
| 五、组件聚合搜索引擎与生态索引 | 5 | 6 | `upstream-index` |
| 六、AI 前端设计工具、Agent Skills 与审美提示词工程 | 11 | 12 | `agent-skills` |
| 七、图标、3D 视觉资产、UI Kit 与品牌设计规范 | 4 | 4 | `assets-tokens` |
| 八、UI/UX 设计灵感画廊、杂志与 X/Twitter 干货收藏贴 | 12 | 21 | `inspiration` |
| 九、Web 创意互动体验 Demo & 疑似误放 / 已失效链接 | 6 | 6 | `cleanup` |
| **合计** | **98** | **138** | — |

### 优先级定义
- **`P0`（首批核心入库）**：高质感、架构清晰、最能拉开 UI 生成差距的组件源与动效/AI 原语，建议第一时间二次改造并导入 `@uiux-agent/ingest`。
- **`P1`（二批扩展补充）**：细分场景区块、动效变体、数据可视化与方法论技能。
- **`P2`（按需摘取）**：特定交互样式或跨端补充组件。
- **`reference`（审美与灵感参考）**：设计画廊、品牌书、X 干货贴与互动体验 Demo，不直接入源码金库，用于提炼 Design Tokens 与 Critic 评测标准。
- **`cleanup`（建议清理）**：误放入收藏夹的非前端项目或 404 失效链接。

---

## 一、通用设计系统与基础 React / Tailwind / shadcn 组件库（19 项 / 27 条）

> 适合作为 UIUX-Agent 的底座原语、表单导航与完整应用级页面区块（Blocks）

| 名称 | 优先级 | 建议 Namespace | 技术标签 | 说明与收藏链接 |
| :--- | :---: | :--- | :--- | :--- |
| **shadcn/ui** | `P0` | `core-primitives` | `react` `tailwind` `shadcn` `radix` | 事实标准源码级 React + Tailwind 组件底座，最适合作为基础原语层<br>[Components - shadcn/ui](https://ui.shadcn.com/docs/components) |
| **coss UI** | `P0` | `core-primitives` | `react` `tailwind` `base-ui` | 基于 Base UI 构建的新一代现代高质感组件库<br>[一个基于基础UI构建的全新现代UI组件库——coss UI](https://coss.com/ui) |
| **Untitled UI** | `P0` | `core-primitives` | `react` `tailwind` `figma` | 高精致度商业风页面模板（Login Pages）与文件类型图标<br>1. [Log in pages ／ Untitled UI](https://www.untitledui.com/react/components/log-in-pages)<br>2. [Figma文件类型图标 ／无题用户界面](https://www.untitledui.com/components/file-icons) |
| **HeroUI** | `P1` | `core-primitives` | `react` `tailwind` | 视觉精致的现代 React 组件体系（Popover、Link 等）<br>1. [Popover ／ HeroUI](https://heroui.com/en/docs/react/components/popover)<br>2. [Link ／ HeroUI](https://heroui.com/en/docs/react/components/link) |
| **HextaUI** | `P1` | `core-primitives` | `react` `tailwind` `shadcn` | 面向 shadcn/ui 生态的高品质组件与区块<br>[HextaUI — 用于 shadcn/ui 的 React 组件和块](https://hextaui.com/) |
| **Shadcnblocks** | `P1` | `core-primitives` | `react` `tailwind` `shadcn` | 大规模 shadcn/ui 页面 Blocks 与交互组件（如 Autocomplete）<br>[Shadcn 自动补全组件 - Shadcnblocks.com](https://www.shadcnblocks.com/components/autocomplete) |
| **Intent UI Design** | `P1` | `core-primitives` | `react` `tailwind` | 完整应用级 App Shell 与后台布局区块<br>[App shell Blocks / Intent UI Design](https://design.intentui.com/blocks/applications/app-shell) |
| **ObsidianUI** | `P1` | `core-primitives` | `react` `tailwind` | 暗黑精致风 Landing Page 模板与 Analytics Dashboard<br>1. [Landing Page Templates ／ ObsidianUI](https://www.obsidianui.dev/templates)<br>2. [React 组件 ／黑曜石界面](https://www.obsidianui.dev/docs/analytics-dashboard) |
| **KokonutUI** | `P1` | `core-primitives` | `react` `tailwind` `shadcn` | 免费开源 React + Tailwind 现代组件集<br>[KokonutUI - Free Open Source UI Components for React and…](https://kokonutui.com/) |
| **Great UI** | `P1` | `core-primitives` | `react` `tailwind` `a11y` | 注重无障碍（Accessible）的 React + Tailwind 交互组件<br>1. [Great UI - Accessible React & Tailwind Components](https://www.great-ui.com/)<br>2. [Animated Link Component](https://www.great-ui.com/components/animated-link) |
| **Sona UI** | `P1` | `core-primitives` | `react` `tailwind` `motion` | 现代 React 动效组件库<br>1. [Sona UI - Modern React Component Library](https://www.sonaui.com/)<br>2. [Animated React Components ／ Sona UI](https://www.sonaui.com/components) |
| **Spectrum UI** | `P1` | `core-primitives` | `react` `tailwind` `dataviz` | React 组件集，含 Animated SVG Chart 动态数据可视化<br>1. [Animated SVG Chart — React Data Component ／ Spectrum UI](https://ui.spectrumhq.in/docs/animatedchart)<br>2. [Components ／ Spectrum UI](https://ui.spectrumhq.in/docs) |
| **Lobe MyGo** | `P1` | `core-primitives` | `go` `lobehub` | LobeHub 的 Go 原生 UI 组件（CopyButton、Select）<br>1. [CopyButton - Lobe MyGo](https://mygo.lobehub.com/components/copy-button)<br>2. [Select - Lobe MyGo](https://mygo.lobehub.com/components/select) |
| **SakaniUI** | `P2` | `core-primitives` | `react` `design-system` | React Design System（Button、Textarea 等基础件）<br>1. [Textarea · SakaniUI React Design System](https://www.sakaniui.com/docs/components/textarea)<br>2. [Button · SakaniUI React Design System](https://www.sakaniui.com/docs/components/button) |
| **Meraki UI** | `P2` | `core-primitives` | `tailwind` `html` | 免费 Tailwind CSS 常用页面组件<br>[Meraki UI Components ／ Free Tailwind CSS Components](https://merakiui.com/components) |
| **Ingot UI** | `P2` | `core-primitives` | `react` `tailwind` | 轻量现代组件集合<br>[Components ／ Ingot UI](http://ingotui.com/components) |
| **Astryx** | `P2` | `core-primitives` | `react` `design-system` | 设计系统组件文档参考<br>[Icon · Astryx](https://astryx.atmeta.com/components/Icon) |
| **Appica UI** | `P2` | `core-primitives` | `react` `motion` | React UI 组件与动效文档<br>[Animation — Appica UI](https://appica.dev/ui/docs/react/animation) |
| **PanelUI** | `P2` | `mobile-rn` | `react-native` `expo` | 面向 Expo / React Native 的原生感移动端 UI 组件库<br>[PanelUI — Expo 的 React 原生 UI 组件](https://panelui.dev/) |

## 二、高质感动效与微交互 React 组件库（17 项 / 26 条）

> 消除“AI 廉价模板味”的核心弹药库，适合二次加工为云端私密金库的“千变万化”差异化母组件

| 名称 | 优先级 | 建议 Namespace | 技术标签 | 说明与收藏链接 |
| :--- | :---: | :--- | :--- | :--- |
| **React Bits / Pro** | `P0` | `motion-blocks` | `react` `tailwind` `motion` `3d` | 高人气动效与微交互弹药库（文字动效、Micro、App UI、Center Stage、Pro 3D Letter Swap）<br>1. [React Bits - Gradient Text](https://reactbits.dev/text-animations/gradient-text)<br>2. [3D Letter Swap ／ React Bits Pro](https://pro.reactbits.dev/docs/components/3d-letter-swap)<br>3. [React Bits - Micro](https://reactbits.dev/c/micro)<br>4. [React Bits Pro - React App UI, Dashboards & AI Interfaces](https://reactbits.dev/pro/app-ui)<br>5. [Center Stage ／ Free Creative Tool by React Bits](https://reactbits.dev/tools/center-stage) |
| **Magic UI** | `P0` | `motion-blocks` | `react` `tailwind` `shadcn` `motion` | 标志性光影与落地页高转化动效组件（如 Backlight）<br>[Backlight ／ React Components & Templates](https://magicui.design/docs/components/backlight) |
| **Aceternity UI** | `P0` | `motion-blocks` | `react` `tailwind` `motion` | 经典炫酷视觉与交互动效 React 组件（如 Encrypted Text）<br>[Encrypted Text ／ Aceternity UI Components](https://ui.aceternity.com/components/encrypted-text) |
| **Arc UI** | `P0` | `motion-blocks` | `react` `shadcn` `motion` `mcp` | 自带 MCP Server 与 llms.txt 的免费 shadcn 动效组件（Dot Grid、Button、Range Histogram Slider）<br>1. [MCP server and llms.txt for AI coding tools ／ Arc UI](https://uiarc.dev/components/dot-grid)<br>2. [Animated button for React and shadcn (free) ／ Arc UI](https://uiarc.dev/components/button)<br>3. [Animated button for React and shadcn (free) ／ Arc UI](https://uiarc.dev/components/range-histogram-slider) |
| **beUI** | `P0` | `motion-blocks` | `react` `nextjs` `react-native` `motion` `ai-ui` | 跨 Web/RN 动效组件库，兼有 Cylinder Carousel 与 AI Tool Approval<br>1. [Cylinder Carousel · React motion component · beUI](https://beui.dev/components/motion/cylinder-carousel)<br>2. [AI Tool Approval · React Component · beUI](https://beui.dev/components/agents/tool-approval)<br>3. [React、Next.js 和 React Native 的动画组件 ·beUI](https://beui.dev/) |
| **Rare UI** | `P0` | `motion-blocks` | `react` `tailwind` `motion` | 稀缺感强、辨识度高的精选动效 React 组件<br>1. [Components ／ Rare UI](https://www.rareui.com/components)<br>2. [Rare UI — 罕见的动画 React 组件](https://www.rareui.com/) |
| **Animate UI** | `P0` | `motion-blocks` | `react` `shadcn` `motion` | React 动画原语组件库，适合标准化复用扩展<br>[Animate UI - React 的动画原语](https://animate-ui.com/) |
| **Crucible UI** | `P1` | `motion-blocks` | `react` `motion` | 高质感动画 React 组件集<br>[Crucible — Animated React Components](https://crucibleui.com/) |
| **Watermelon UI** | `P1` | `motion-blocks` | `react` `motion` | 基于 Motion 的精致动效卡片与交互组件<br>[Animated React Card Components (Motion) ／ Watermelon UI](https://ui.watermelon.sh/animated-components/category/cards) |
| **Prestige UI** | `P1` | `motion-blocks` | `react` `tailwind` `motion` | 高精致度 React + Tailwind 动效按钮与微组件<br>[8 Animated Buttons for React & Tailwind · Prestige UI](https://prestigeui.com/components/buttons) |
| **useLayouts** | `P1` | `motion-blocks` | `react` `motion` `layout` | 专注布局过渡与状态切换动画的 React 组件库<br>[Browse animated React components - useLayouts](https://uselayouts.com/browse) |
| **Bencho** | `P1` | `motion-blocks` | `react` `interactive` | 可直接复用的高交互 UI Blocks<br>[Bencho - UI interactive blocks](https://bencho.dev/) |
| **Amicro** | `P1` | `motion-blocks` | `react` `micro-interaction` `dataviz` | Premium 微转场交互组件与极简 Mono Charts<br>[Amicro — Premium React 微转移与交互组件](https://amicro.vercel.app/mono-charts) |
| **RewampUI** | `P1` | `motion-blocks` | `react` `canvas` `motion` | 视觉展示型组件仪表盘（如 Particle Dot Orb 粒子球）<br>[RewampUI — Component Showcase Dashboard](https://www.rewampui.com/components/particle-dot-orb) |
| **Pin UI** | `P2` | `motion-blocks` | `react` `motion` | Swap Card 等趣味卡片交互微组件<br>[Swap Card — Pin UI](https://www.pinui.xyz/components/swap-card) |
| **23rd** | `P2` | `motion-blocks` | `react` `creative` | ASCII Logo 等极客创意风格组件<br>[ASCII Logo · 23rd](https://23rd.dev/docs/components/ascii-logo) |
| **Uiverse** | `P2` | `motion-blocks` | `css` `tailwind` | 海量社区开源 CSS & Tailwind 开关/微组件（452+ Toggle）<br>[452 Toggle switches: CSS & Tailwind](https://uiverse.io/switches) |

## 三、AI 原生 / Agent 专属 UI 组件库（12 项 / 20 条）

> 覆盖对话输入、思考球指示器、工具调用轨迹、人工审批、Agent 状态与知识图谱等 AI 场景

| 名称 | 优先级 | 建议 Namespace | 技术标签 | 说明与收藏链接 |
| :--- | :---: | :--- | :--- | :--- |
| **affectUI** | `P0` | `ai-native` | `react` `shadcn` `ai-ui` `mcp` | 开源 AI Agent 专属组件套件（代理树、工具调用、跟踪、审批、Chat Composer），支持 shadcn & MCP<br>1. [聊天作曲器 – React 组件 ·affectUI](https://www.affectui.com/components/chat-composer)<br>2. [flohoeller/affectui：用于AI代理的UI。React组件用于代理的功能——代理树、工具调用、跟踪、切换…](https://github.com/flohoeller/affectui) |
| **TUFFUI** | `P0` | `ai-native` | `react` `ai-ui` | 专为 AI Agents 打造的 React 组件库（Agent Composer、Agent Status 等）<br>1. [tuffui.com](https://tuffui.com/)<br>2. [Agent Composer — React component for AI agents — TUFFUI](https://tuffui.com/components/agent-composer)<br>3. [Agent Status — React component for AI agents — TUFFUI](https://tuffui.com/components/agent-status) |
| **assistant-ui** | `P0` | `ai-native` | `react` `ai-ui` `runtime` | 成熟生产级 AI 对话与多 Runtime UI 框架（含 Elements 与 ADK Hooks）<br>1. [Hooks — assistant-ui](https://www.assistant-ui.com/docs/runtimes/google-adk/hooks)<br>2. [Elements · assistant-ui](https://www.assistant-ui.com/elements) |
| **Ant Design X** | `P0` | `ai-native` | `react` `ai-ui` `rich-paradigm` | 蚂蚁开源 RICH 范式 AI 界面组件库（Actions、FileCard 等中文场景友好）<br>1. [操作列表Actions - Ant Design X](https://ant-design-x.antgroup.com/components/actions-cn)<br>2. [文件卡片FileCard - Ant Design X](https://ant-design-x.antgroup.com/components/file-card-cn) |
| **prompt-kit** | `P0` | `ai-native` | `react` `shadcn` `ai-ui` | 轻量 shadcn 风格 AI 聊天与 Tool Call 展示原语<br>[Tool - prompt-kit](https://www.prompt-kit.com/docs/tool) |
| **Beautiful UI** | `P0` | `ai-native` | `react` `ai-ui` | 专为 AI 原生界面精雕细琢的高级交互原语<br>[美丽的界面——为AI原生界面精心设计的原语](https://www.beautifului.dev/) |
| **Libraries.dev (AI FX Suite)** | `P0` | `ai-native` | `react` `shader` `ai-ui` | 高质感 AI 交互特效套件：AI 思维球（Orbs）、生图加载器（Image FX）、液态金属（Metal）<br>1. [Metal: metal-fx playground ／ Libraries.dev](https://libraries.dev/metal)<br>2. [Image FX: AI image generation loader for React ／ Libraries.d…](https://libraries.dev/image)<br>3. [思维球：React 的 AI 思维指示器 ／Libraries.dev](https://libraries.dev/orbs) |
| **AICSS** | `P1` | `ai-native` | `css` `ai-ui` | 面向 AI 代理界面的轻量 UI 组件集<br>1. [AICSS ·AI代理的UI组件](https://www.aicss.dev/)<br>2. [AICSS ·AI代理的UI组件](https://www.aicss.dev/#components) |
| **UI by Halaska** | `P1` | `ai-native` | `react` `ai-ui` | AI 产品定制化高品味 UI Kit<br>[UI by Halaska: a UI kit for AI products](https://ui.halaska.com/) |
| **blocks.so/ai** | `P1` | `ai-native` | `react` `shadcn` `ai-ui` | Shadcn AI 场景免费示例区块<br>[Shadcn AI Components Components - 5 Free Examples ／ bloc…](https://blocks.so/ai) |
| **AI Canvas** | `P1` | `ai-native` | `react` `ai-ui` `canvas` | AI Knowledge Map 等动态可视化 Widget 组件<br>[AI Knowledge Map - Animated Widget React Component ／ AI…](https://aicanvas.me/components/ai-knowledge-map) |
| **AdminLTE · AI Chat 模板盘点** | `reference` | `ai-native` | `shadcn` `ai-ui` `article` | 2026 年 12 个最佳 shadcn/ui AI 聊天与 LLM 仪表盘模板汇总<br>[2026年12个最佳shadcn/ui AI聊天，LLM仪表盘模板 - AdminLTE.IO](https://adminlte.io/blog/shadcn-ui-ai-chat-templates/#assistant-ui) |

## 四、动效引擎、Shader 着色器与 3D / 代码视觉特效（12 项 / 16 条）

> 决定界面高级质感与差异化视觉上限的底层动效框架、物理弹簧与 Shader 特效库

| 名称 | 优先级 | 建议 Namespace | 技术标签 | 说明与收藏链接 |
| :--- | :---: | :--- | :--- | :--- |
| **Motion & Motion AI Kit** | `P0` | `effects-shaders` | `motion` `react` `css-spring` `ai-kit` | 核心动效底层库 + 官方 Motion AI Kit（上下文、代理 MotionScore 与 CSS 弹簧）<br>1. [前端设计](https://motion.dev/)<br>2. [Motion AI 套件：上下文、代理 MotionScore 和 CSS 弹簧](https://motion.dev/ai-kit) |
| **Transitions.dev** | `P0` | `effects-shaders` | `motion` `ai-agent` `transitions` | 专为 AI Agents 设计的 UI 转场动画库<br>[Transitions.dev: UI transitions for AI agents](https://transitions.dev/) |
| **Jakub Antalik 特效四件套** | `P0` | `effects-shaders` | `react` `shader` `webgl` `motion` | 液态黏性（Liquid Gooey）、边框光束（Beam）、液态金属着色器（Metal）、思维球（Orbs）<br>1. [Liquid Gooey——React 的 liquid UI](https://gooey.jakubantalik.com/)<br>2. [边框光束——React 的动画边框光束组件](https://beam.jakubantalik.com/)<br>3. [液态金属——动画金属着色器效果](https://metal.jakubantalik.com/)<br>4. [思维球——动画思维球组件](https://orbs.jakubantalik.com/) |
| **AutoAnimate** | `P1` | `effects-shaders` | `js` `react` `vue` `motion` | 一行代码为任意 DOM 增删排序自动注入平滑动效<br>[AutoAnimate - Add motion to your apps with a single line…](https://auto-animate.formkit.com/#installation) |
| **Kinetics** | `P1` | `effects-shaders` | `css` `react` `spring` | CSS 与 React Spring 物理动画参考范例<br>[Kinetics — CSS 和 React Spring 动画示例](https://kinetics.colorion.co/) |
| **OpenDesign Motion** | `P1` | `effects-shaders` | `open-source` `motion` `ai` | 开源动画设计/生成替代方案<br>[The Open-Source Claude Motion Alternative ／ OpenDesign M…](https://open-design.ai/motion/) |
| **ThreeUI** | `P1` | `effects-shaders` | `css` `dataviz` `gauge` | CSS 性能仪表盘与视觉动效组件（Speedometer）<br>[Speedometer CSS Effect — Performance Gauges ／ ThreeUI](https://threeui.com/css/performance-gauges/speedometer) |
| **CodedVisuals** | `P1` | `effects-shaders` | `svg` `code-art` `react` | 纯代码生成的视觉插画与动态图形资产<br>[Explore all coded visuals and illustrations - CodedVisua…](https://codedvisuals.com/visuals) |
| **MeshGradient** | `P2` | `effects-shaders` | `css` `gradient` `tool` | 弥散网格渐变在线定制与导出工具<br>[Generate Mesh Gradients ／ Customize & Free Export PNG](https://meshgradient.in/) |
| **Spline 3D** | `P2` | `effects-shaders` | `3d` `webgl` `tool` | 浏览器端实时协作交互式 3D 场景设计工具<br>[Spline - 3D Design tool in the browser with real-time co…](https://spline.design/3d-design) |
| **0reki/line-animation** | `P2` | `effects-shaders` | `github` `svg` `motion` | 开源线条动效实验仓库<br>[0reki/line-animation](https://github.com/0reki/line-animation) |
| **MetalForge** | `reference` | `effects-shaders` | `swiftui` `metal` `shader` | SwiftUI 金属着色器视觉效果参考<br>[MetalForge — SwiftUI 的美丽金属着色器](https://metalforge.xyz/) |

## 五、组件聚合搜索引擎与生态索引（5 项 / 6 条）

> 用于横向比选、持续发现上游高质量开源 Registry 与组件块

| 名称 | 优先级 | 建议 Namespace | 技术标签 | 说明与收藏链接 |
| :--- | :---: | :--- | :--- | :--- |
| **21st.dev** | `P0` | `upstream-index` | `registry` `react` `shadcn` | 12,000+ 社区精选 React 组件、模板与主题 Registry，核心上游雷达<br>[React Components, Templates & Themes — 12,000+ Crafted U…](https://21st.dev/) |
| **Shoogle** | `P0` | `upstream-index` | `search-engine` `shadcn` `registry` | 跨仓库 shadcn/ui 组件与 Blocks 聚合搜索引擎<br>1. [Fresh ／ Search shadcn blocks ／ shoogle.dev](https://shoogle.dev/search?tab=registries&preview=https%3A%2F%2Fuiarc.dev)<br>2. [Shoogle - shadcn UI Components & Blocks Search Engine](https://shoogle.dev/) |
| **devl** | `P1` | `upstream-index` | `registry` `react` | 社区共享组件聚合目录<br>[devl — components, shared](https://devl.dev/) |
| **The Component Gallery** | `P1` | `upstream-index` | `design-system` `taxonomy` | 全球主流设计系统组件分类与命名规范对照库（极佳 Taxonomy 参考）<br>[🌲 树视图 ／组件画廊](https://component.gallery/components/tree-view/) |
| **Fable 5.2 UI/UX 资源导航** | `P1` | `upstream-index` | `directory` `uiux` | 汇总的 UI/UX 组件与设计工具资源合集页<br>[关于Fable 5.2的所有UI/UX资源](https://fable-5-2-uiux-serein-az.vercel.app/#components) |

## 六、AI 前端设计工具、Agent Skills 与审美提示词工程（11 项 / 12 条）

> 直接对标 UIUX-Agent 的审美注入（DESIGN.md）、视觉点选改码、Critic 审计与动效调校方法论

| 名称 | 优先级 | 建议 Namespace | 技术标签 | 说明与收藏链接 |
| :--- | :---: | :--- | :--- | :--- |
| **Onlook** | `P0` | `agent-skills` | `github` `ai-editor` `react` | 开源“设计师版 Cursor”，AI 视觉化直接构建和编辑 React 应用<br>[onlook-dev/onlook：设计师的光标 • 开源的AI优先设计工具 • 用AI视觉化构建、设计和编辑你…](https://github.com/onlook-dev/onlook) |
| **Tencil** | `P0` | `agent-skills` | `ai-editor` `coding-agent` | 在页面上点选任意 UI 元素，让 Coding Agent 直接修改源码<br>[Tencil: point at your UI, your coding agent edits the co…](https://tencil.dev/) |
| **pbakaus/impeccable** | `P0` | `agent-skills` | `github` `skill` `audit` | 面向 Coding Agent 的审美引导语言、Critic 评审与上线前 UI 漏洞审计 Skill<br>[pbakaus/impeccable：你为编码代理设计的语言。以更精致和大胆的态度引导，用批评和审计进行评测，在…](https://github.com/pbakaus/impeccable) |
| **aiforui.dev Skills** | `P0` | `agent-skills` | `skill` `motion` `apple-design` | 专项 UI Agent Skills（Improve Animations、Apple Design）<br>1. [Improve Animations](https://aiforui.dev/skills/improve-animations)<br>2. [Apple Design](https://aiforui.dev/skills/apple-design) |
| **Frontend Craft** | `P0` | `agent-skills` | `skill` `claude-code` `codex` | 面向 Claude Code 与 Codex 的前端工艺设计技能套件<br>[前端工艺：Claude Code 和 Codex 的前端设计技能](https://frontend-craft.pages.dev/#run) |
| **marked.dev** | `P0` | `agent-skills` | `design-md` `taste` `coding-agent` | 通过标准化设计品味规范（DESIGN.md）指导 Coding Agent 输出<br>[marked.dev · Give your coding agent your design taste](https://marked.dev/explore) |
| **website-rebuild-skill** | `P1` | `agent-skills` | `github` `skill` | 网站复刻与重构自动化 Agent Skill<br>[boyang-hu/website-rebuild-skill](https://github.com/boyang-hu/website-rebuild-skill) |
| **使用 AI 制作交互动画的建议** | `P1` | `agent-skills` | `article` `motion` `ai` | AI 驱动交互动效设计的实用方法论与技巧<br>[使用 AI 制作交互动画的建议](https://wxad.design/abc/interactive-design-in-ai) |
| **dimensional-drawing** | `P2` | `agent-skills` | `github` `spec` `apple-style` | 生成苹果风格 UI 组件尺寸规范标注图<br>[enesozturk/dimensional-drawing：创建苹果风格的UI组件尺寸图。](https://github.com/enesozturk/dimensional-drawing) |
| **Wegic** | `reference` | `agent-skills` | `ai-builder` `saas` | 对话式 AI 网站构建器竞品参考<br>[Wegic：几分钟搭建专属网站 ／ AI 网站构建器](https://wegic.ai/zh-cn) |
| **LINUX DO · Vibe Coding 美化方案** | `reference` | `agent-skills` | `community` `vibe-coding` | 中文社区 Vibe Coding 前端美化方案经验汇总贴<br>[Vibe Coding美化方案参考 - 资源荟萃 / 资源荟萃, Lv1 - LINUX DO](https://linux.do/t/topic/3202326) |

## 七、图标、3D 视觉资产、UI Kit 与品牌设计规范（4 项 / 4 条）

> 矢量图标体系、3D 视觉素材、商业 UI Kit 与品牌书参考

| 名称 | 优先级 | 建议 Namespace | 技术标签 | 说明与收藏链接 |
| :--- | :---: | :--- | :--- | :--- |
| **Lucide Icons** | `P0` | `assets-tokens` | `icons` `svg` `shadcn` | shadcn/React 生态标准开源矢量图标体系<br>[Lucide](https://lucide.dev/) |
| **UI8 UI Kits** | `reference` | `assets-tokens` | `ui-kits` `figma` | 高商业质感 UI Kits 设计市场参考<br>[UI Kits ／ UI8](https://ui8.net/category/ui-kits) |
| **IconScout 3D Icon Pack** | `reference` | `assets-tokens` | `3d` `icons` | 卡通人物 3D 图标素材包<br>[Cartoon Character 3D Icon Pack - 20 Free Download People…](https://iconscout.com/3d-icon-pack/cartoon-character-3d-icon-pack_124829) |
| **Quod 品牌书** | `reference` | `assets-tokens` | `brand-book` `tokens` | 高水准 AI 产品品牌书与视觉系统参考案例<br>[Quod品牌书](https://getquod.ai/brand#images) |

## 八、UI/UX 设计灵感画廊、杂志与 X/Twitter 干货收藏贴（12 项 / 21 条）

> 持续积累视觉审美参考、真实产品界面截图与精选组件雷达贴

| 名称 | 优先级 | 建议 Namespace | 技术标签 | 说明与收藏链接 |
| :--- | :---: | :--- | :--- | :--- |
| **Interfaces.dev（设计工程杂志）** | `P1` | `inspiration` | `magazine` `design-engineering` | 高质量 Design Engineering 深度文章与交互工艺杂志<br>[界面 › 设计工程杂志](https://interfaces.dev/) |
| **Recent.design** | `reference` | `inspiration` | `gallery` `websites` | 持续更新的现代网站与界面设计灵感站<br>1. [Web Design Inspiration — Recent](https://recent.design/websites)<br>2. [Recent — Design Inspiration](https://recent.design/) |
| **Refero** | `reference` | `inspiration` | `gallery` `uiux` | 真实产品 UI/UX 流程与界面参考库<br>[Refero — UI/UX Design Inspiration for Your Next Project](https://refero.design/) |
| **Mobbin (Higgsfield Web)** | `reference` | `inspiration` | `gallery` `app-flows` | 顶级真实产品交互流与页面截图参考（收藏了 Higgsfield Web）<br>[Higgsfield Web ／ Mobbin](https://mobbin.com/apps/higgsfield-web-b049aded-a252-4a24-adcb-5e18fa82465c/56cad2f3-16b1-472e-8058-e44151078cda/screens) |
| **Detail.design** | `reference` | `inspiration` | `gallery` `craft` | 专注微交互与界面细节打磨的设计画廊<br>[Detail · Where craft lives](https://detail.design/) |
| **Inspora** | `reference` | `inspiration` | `gallery` `uiux` | 视觉与界面设计灵感聚合站<br>[Inspora](https://www.inspora.design/) |
| **CollectUI** | `reference` | `inspiration` | `gallery` `daily-ui` | 按页面类型归类的每日 UI 设计灵感库<br>[CollectUI - Daily Design Inspiration](https://collectui.com/) |
| **Designeer** | `reference` | `inspiration` | `directory` `tools` | 精选设计工具、组件与灵感目录<br>[Designeer: Curated design tools, components & inspiratio…](https://designeer.xyz/) |
| **DesignBookmark** | `reference` | `inspiration` | `directory` `motion` `ai-tools` | 精选设计/动效/AI 工具导航（Motion、Marblism、Wispr Flow）<br>1. [Marblism, AI Agents ／ DesignBookmark](https://designbookmark.com/tool/marblism)<br>2. [349 Best AI Tools & Websites (2026) ／ DesignBookmark](https://designbookmark.com/tool/wispr-flow)<br>3. [Motion ／ DesignBookmark](https://designbookmark.com/motion) |
| **Bluma** | `reference` | `inspiration` | `gallery` `design` | 设计美学参考站<br>[Bluma](https://bluma.design/) |
| **Chánh Đại Bookmarks** | `reference` | `inspiration` | `bookmarks` `design-engineering` | 设计工程师精选前端资源书签集<br>[Bookmarks – Chánh Đại](https://chanhdai.com/bookmarks) |
| **X / Twitter 精选设计资源贴** | `reference` | `inspiration` | `twitter` `curated-list` `design-md` | 7 条高质量推文收藏：含 getdesign.md、DESIGN.md 合集、乐高式防 AI 味工作流、5 个显贵组件库、RicoUI 等<br>1. [Peng on X: "TOP WEBSITES TO GET DESIGN INSPIRATION save thes…](https://x.com/pengsonal/status/2095898411233071402)<br>2. [Machina on X: "i finally cracked frontend design with AI...…](https://x.com/EXM7777/status/2092250905655812121)<br>3. [Csaba Kissi on X: "https://t.co/2vNBUZ7Fdf - 60 components w…](https://x.com/csaba_kissi/status/2097206925264118197)<br>4. [Nero on X: "Best DESIGN.md Resources for AI Coding, save thi…](https://x.com/neropursue/status/2098373201210278090)<br>5. [lumxss on X: "程序员最容易卡住的，有时候不是代码，而是 UI 审美。 我的懒人玩法：找现成的漂亮组件，直接…](https://x.com/bkdgiffug/status/2101478951285879018)<br>6. [KASUN on X: "START shipping with these freshly cooked #UIs.…](https://x.com/kasuncfdo/status/2105153177658306745)<br>7. [RicoUI (@ricouii) / X](https://x.com/ricouii) |

## 九、Web 创意互动体验 Demo & 疑似误放 / 已失效链接（6 项 / 6 条）

> 含 3 个 Web 互动体验 Demo 以及 3 条建议移出或清理的非前端/404 链接

| 名称 | 优先级 | 建议 Namespace | 技术标签 | 说明与收藏链接 |
| :--- | :---: | :--- | :--- | :--- |
| **Doodle District** | `reference` | `inspiration` | `demo` `interactive-web` | Web 创意互动体验 Demo（可参考动效与画布交互）<br>[Doodle District](https://doodleshooter.vercel.app/) |
| **风铃小城 · 千米攀登** | `reference` | `inspiration` | `demo` `interactive-web` | Web 创意互动体验 Demo<br>[风铃小城 · 千米攀登](https://uffv.de/) |
| **SALTLINE · 盐线港** | `reference` | `inspiration` | `demo` `interactive-web` | Web 互动射击/场景体验 Demo<br>[SALTLINE · 盐线港](https://saltline-harbor-shooter.app.workbuddy.host/?sharecode=3KBNP7DTK3) |
| **eatmoreduck/boss-zhipin-scraper（建议移出）** | `cleanup` | `cleanup` | `cleanup` `scraper` | Boss直聘 Chrome-CDP 爬虫工具，与前端设计无关，建议移出收藏夹<br>[eatmoreduck/boss-zhipin-scraper： Boss直聘爬虫 / BOSS直聘职位数据抓取…](https://github.com/eatmoreduck/boss-zhipin-scraper) |
| **Shouzhuo-Video-Projects（建议移出）** | `cleanup` | `cleanup` | `cleanup` `video` | 视频制作工程文件仓库，与前端设计无关，建议移出<br>[Shouzhuo03/Shouzhuo-Video-Projects: Project files for th…](https://github.com/Shouzhuo03/Shouzhuo-Video-Projects) |
| **YuJunZhiXue/dsh-purge（404 失效）** | `cleanup` | `cleanup` | `cleanup` `broken-404` | 收藏标题已显示 Page not found，仓库已删除或私有化，建议清理<br>[Page not found · GitHub](https://github.com/YuJunZhiXue/dsh-purge) |

---

## 分阶段导入 UIUX-Agent 云端金库实操建议

1. **第一批（`namespace: core-primitives`）**：基于 `shadcn/ui` + `coss UI` + `Untitled UI` + `Lucide` 建立统一的 Design Tokens（CSS Variables）与无障碍底层原语。
2. **第二批（`namespace: motion-blocks`）**：从 `React Bits`、`Magic UI`、`Aceternity UI`、`Arc UI`、`Rare UI`、`beUI`、`Animate UI`、`Jakub Antalik 特效四件套` 精选高差异化交互块，统一改造成支持主题变量与变体 Props 的母组件，并补齐 `*.uiux.json` 扩展指南，锁入云端 `Private Component Vault`。
3. **第三批（`namespace: ai-native`）**：融合 `affectUI`、`TUFFUI`、`assistant-ui`、`Ant Design X`、`prompt-kit`、`Beautiful UI`、`Libraries.dev Orbs`，形成一套完整的 AI Agent 专属交互套件。
4. **审美与评测闭环**：参考 `pbakaus/impeccable`、`Frontend Craft`、`aiforui.dev`、`marked.dev` 的设计批评（Critic）与 `DESIGN.md` 思路，把高审美约束固化到 `packages/composer/src/claude-composer.ts` 的云端合成系统提示词中。

## 更新方式

后续重新导出浏览器收藏夹 HTML 后，可随时重新生成本目录与 JSON 清单：

```bash
node scripts/sync-bookmarks.mjs "C:/path/to/favorites.html" "前端设计"
```
