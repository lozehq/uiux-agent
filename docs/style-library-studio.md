# UIUX-Agent 内部样式库 &「千变万化」工作台指南

`@uiux-agent/studio` 面向设计研发与 Agent 资产运营。它把可核验、许可允许的注册表和固定上游源码整理为可检索目录，提供交互预览、内部多文件检视与改码，以及跨库组件合成。

---

## 一、已同步样式库总览

截至 2026-11-23，已核验 **85 个有内容的来源、20,749 条资产、38,438 个索引文件、2,141 对官方 Demo 关联**。资产包括实现、官方 Demo、变体、支持模块和仅源码记录。[组件资产覆盖与核验范围](./style-library-coverage.md)

`style-library/` 只用于私密 Vault 的内网工作台与开发验证（已加入 `.gitignore`），不随客户端安装，也不作为公开 API 的目录：

- `style-library/sources/<sourceId>/<slug>/`：已收录的原始文件与 `meta.json`，分别记录上游路径和注册表安装目标
- `style-library/catalog.sqlite`：Node 24 原生 SQLite + 中英双语 CJK Bigram FTS5 索引
- `style-library/sync-report.json`：逐库统计、条目选择、缺项原因和已获取的正文回执

### 覆盖组件库矩阵

| 分组 | 已同步组件库 |
| :--- | :--- |
| **原生精选** | `UIUX-Agent 原生精选`（React TSX + Vue SFC + 原生 HTML/CSS） |
| **基础原语与设计系统** | `shadcn/ui`（New York v4、24 套 Base UI／Radix UI／React Aria 风格、旧版 Default 与 New York） · `Origin UI` · `coss UI` · `HextaUI` · `Intent UI` · `Spectrum UI` · `KokonutUI` · `ObsidianUI` · `Great UI` · `Sona UI` · `PlopUI` |
| **高质感动效与微交互** | `Watermelon UI` · `React Bits`（四种发布变体） · `Magic UI` · `Motion Primitives` · `beUI` · `Arc UI` · `Aceternity UI` · `Crucible UI` · `useLayouts` · `Animate UI` · `Bencho` · `Prestige UI`（MIT 免费源码） · `23rd` · `goopUI`（React、Vue） · `Cult UI` · `Transitions.dev`（免费配方，仅源码） |
| **AI 原生与 Agent 组件** | `assistant-ui` · `affectUI` · `TUFFUI` · `blocks.so` · `Beautiful UI` · `prompt-kit` |
| **聚合区块与纯 CSS 特效** | `devl` · `Uiverse Galaxy` · `Meraki UI` · `AICSS` · `AI Canvas` 免费实现 · `Kibo UI` · `BoardUI` |
| **固定源码与多平台** | `Chánh Đại` · `Pin UI` · `ThreeUI Community`（限定范围） · `PanelUI Web/Expo` · `Lobe MyGo` · `HeroUI` · `Astryx` · `ObsidianUI Project One` 等，详见覆盖说明 |

---

## 二、快速启动与同步命令

```bash
# 1. 在内部开发环境按配置同步注册表（本地已有条目可复用）
pnpm sync:styles

# 刷新指定库；固定上游包另通过 --snapshot 导入：
node scripts/sync-style-library.mjs --sources shadcn,magicui,reactbits --force
# React Bits 等来源的全部变体：
node scripts/sync-style-library.mjs --sources reactbits --all-variants

# 如需拉取 Animate UI 全部动效图标（默认保留 40 个精选图标以保持轻量）：
node scripts/sync-style-library.mjs --all-icons

# 2. 启动样式库预览 & 千变万化工作台（默认监听 http://127.0.0.1:3100）
pnpm dev:studio

# 3. 编译检查当前画廊，或按库筛查（不验证浏览器运行或交互）
pnpm audit:studio-previews
pnpm audit:studio-previews --source beui --json beui-preview-audit.json

# 自定义端口或启用 Claude Opus 5.5 深度 AI 融合：
STUDIO_PORT=3200 ANTHROPIC_API_KEY=sk-ant-... pnpm dev:studio
```

---

## 三、核心技术架构

### 1. 本地单例 ESM Vendor 引擎 (`packages/studio/src/vendor-bundler.ts`)
- 启动时通过 `esbuild` 将 React、React DOM、Motion、Lucide 等编译为一个共享 ESM 模块图，通过 `/vendor/*.mjs` 提供。Intent 的 React Aria、Hexta 的 UI SDK 和 Assistant UI 的运行时也使用同一图中的入口，避免同一画布内 Provider 和消费者读到不同的上下文；
- Tailwind 浏览器运行时由 Studio 的锁定依赖提供，冷启动不访问 CDN。PanelUI Web 的 TanStack Charts 子路径、QNot 表单和 React Three Fiber / Drei / Three 也由同源 ESM 图提供，减少跨 CDN 加载失败及重复上下文。只应用于内部预览和改码沙盒，仍尊重未适配的版本声明；其它依赖可能需要 ESM 代理或上游图片、模型等资源。
- 模块依赖请求失败时，预览尽可能显示出错的同源模块路径和 HTTP 状态；没有可确认的请求状态时，不将模块导出或环境错误一律归因为 CDN。
- 预览加载的本地基准、静态 CSS 编译和画廊调度方案见调研文档。[预览加载性能](./studio-preview-performance.md)

### 2. 跨库实时虚拟编译器 (`packages/studio/src/preview-compiler.ts`)
- **自动关联官方 Demo**：将 `foo` 与 `foo-demo` / `p-foo-1` / `foo-01` 等示例配对。Origin UI 和 Motion Primitives 也按上游依赖和示例关系关联。检视器可切换「官方 Demo / 原始组件」，仅源码记录可在内部检视；
- **预览隔离**：画廊、检视器、改码和 Morph 预览使用独立的浏览器来源。预览从 `/vendor/` 加载第三方运行依赖，组件源码由内部接口提供。检视器通过限制消息类型的 `postMessage` 更新 Props 和转发快捷键；
- **跨库传递依赖解析**：先按上游路径和注册表安装目标解析，再选择兼容的库内依赖或浏览器辅助模块。`next/image`、`next/link`、`@/lib/utils` 等提供浏览器兼容层。修改某个辅助文件时，沙盒在原模块图内替换该文件，而不是把它误当入口。
- **多框架全兼容**：同时原生支持 **React TSX/JSX**、**Vue 3 SFC (`.vue`)**、以及 **纯 HTML + CSS** 组件实时预览；
- **原始组件预览上下文**：为 `Card`、`Tabs` 等复合组件补充必要结构；为 Animated Beam、Conduit 等声明了容器、起点、终点 DOM 引用的连接组件挂载真实示例节点，使原组件能按视口计算路径。仅作用于预览和改码沙盒，不替换官方 Demo、不改写组件源码；
- **工作台外观与组件主题分离**：顶栏「瑞士瓷白 / 深色」控制 Studio 界面并记住选择，不改组件画布。画廊从原始主题渲染，检视器按「官方 Demo / 原始组件」展示该模式支持的主题。未确认其它主题时保留原样；着色器等组件的真实参数可单独编辑。
- **React Bits 用于 Studio 自身**：组件索引的入口卡使用上游 `SpotlightCard` 的 TS-CSS 实现，限原生指针交互，不在静止时播放。移动触屏、减弱动态效果偏好、组件缺失时退回静态卡片，检索仍可用。Studio 为该卡片从 Vault 编译固定、带上游版权声明的内部产物，不复制原始实现到应用包或公开检索接口。

### 3. 画廊叠卡与发布版本 (`packages/studio/src/gallery-variants.ts`)

同一上游组件的多个已核验发布版本使用一张叠卡。卡片只加载代表版本的预览。点击「查看 N 个版本」打开检视器，使用「发布版本」切换到具体实现。官方 Demo、原始组件、组件主题各有独立选项。预览、完整源码、依赖、新窗链接和融合篮使用所选版本的原始 ID。若预览加载失败，可在预览设置中点「重试预览」。

发布关系按来源核验。shadcn 使用官方注册表路径、完整条目名及条目类型，组件和示例各自成组。goopUI 使用官方 React/Vue 注册表与对应的源码目录。React Bits 沿用四种视觉格式与仅源码的声音格式。筛选先确定可用的代表版本，再按系列计数和分页。精确搜索完整 ID 会优先显示该版本，检视器仍可选择整个系列。

| 来源 | 多版本系列 | 已收录版本 |
| :--- | ---: | :--- |
| shadcn | 443 | 65 组组件共 1,673 条，132 组区块共 1,065 条，246 组示例共 2,123 条。Alert 有 27 个版本。 |
| goopUI | 54 | React 与 Vue 共 108 条。 |
| React Bits | 420 | 219 组视觉版本、201 组仅源码声音版本，共 1,278 条。 |

2026-11-23 的目录中，画廊全局计数为 13,719 张卡，覆盖可出现在画廊中的记录。私库的 20,749 条资产也包括支持文件等目录记录。跨来源的系列会分别计入自己的来源筛选，画廊全局只计一次。

另登记了 Watermelon 的 136 组候选、HextaUI 的 89 组示例、Intent UI 的 78 组示例和 2 组 Sidebar、Motion Primitives 的 30 组示例、Origin UI 的 20 组示例，以及 Arc UI Theme Switch 和 beUI Table 各 1 组候选。这些条目仍按各自的发布记录显示，归并前需逐组确认使用场景和发布关系。

### 4. 「千变万化」跨库融合引擎 (`packages/studio/src/morph-engine.ts`)
支持将任意 1～6 个跨库组件（甚至 React + 纯 CSS 混搭）实时组合成全新定制页面：
- **8 套合成页面风格**：`曜石深邃 (Obsidian)`、`瑞士瓷白 (Porcelain)`、`赛博霓虹 (Cyber Neon)`、`液态极光玻璃 (Liquid Glass)`、`新粗野波普 (Neo-Brutalist)`、`高定杂志暖纸 (Editorial Serif)`、`矩阵极客终端 (Emerald Matrix)`、`落日暖陶 (Sunset Clay)`。这些令牌只作用于合成页，不修改 Studio 外观或画廊中的原组件预览。
- **5 种布局骨架**：`Hero 产品发布页`、`Bento 展示墙`、`AI 智能体工作台`、`数据驾驶舱`、`高定杂志双栏`；
- **3 档物理动效张力**：`calm（克制静谧）` / `fluid（丝滑流畅）` / `kinetic（高能张力）`；
- **双引擎协同**：
  - **极速真实组件拼装（Instant Morph · 默认零 Key 即用）**：将所选库的真实组件源码通过虚拟插件联合编译挂载到统一设计令牌壳中；
  - **Claude Opus 5.5 深度 AI 融合（配置 `ANTHROPIC_API_KEY` 可选）**：读取所选母组件源码与用户定制 Prompt，调用 Claude Opus 5.5 自适应思考 + 实时 `esbuild` 编译自愈循环深度改写生成全新一体化 React TSX 页面；
- **一键导出**：支持复制完整 React TSX + CSS，或点击「导出单文件 HTML」下载自动转换为 CDN 独立运行版的单文件 `.html`（任意电脑双击浏览器直接打开交互）。

---

## 四、Studio 本地 HTTP API 一览

仅用于内部 Studio；不要将含源码的检视、沙盒或合成端点作为公有检索 API 暴露。

| 方法与路径 | 说明 |
| :--- | :--- |
| `GET /` | 样式库画廊 & 千变万化工作台 Web UI |
| `GET /api/overview` | 当前来源库与资产统计、分类计数、8 大风格宇宙与 Claude 引擎状态 |
| `GET /api/components?q=&source=&category=&kind=&framework=&hasDemo=&webOnly=&view=&limit=&offset=` | 中英双语 FTS5 全文检索与多维筛选。`webOnly=1` 排除仅源码记录。`view=gallery` 按已核验的发布系列分页，使用 `variantCount` 标识多版本卡。 |
| `GET /api/components/:sourceId/:slug?variants=1` | 获取组件详情、按模式区分的 `previewThemes` 和可用参数；`variants=1` 另返回同组已发布版本 |
| `GET /preview/:sourceId/:slug?theme=&mode=auto\|demo\|raw&embed=1` | 实时编译并返回可交互 HTML；`theme` 可省略，或从对应模式列出的选项中选择。未支持的值会回到原始主题。 |
| `POST /api/preview/custom` | 实时编译 React、Vue 或 HTML/CSS；指定 `componentId` 时沿用该组件在当前模式可用的主题。 |
| `GET /api/recipes` / `GET /api/recipes/surprise` | 获取 6 套精选千变万化配方 / 随机跨库灵感组合 |
| `POST /api/morph` | 执行千变万化多组件融合合成 |
| `GET /morph-preview/:morphId[?download=1]` | 在线预览或下载独立单文件 HTML |
| `POST /api/sync/reload` | 重新加载 SQLite 索引并清空编译缓存 |
