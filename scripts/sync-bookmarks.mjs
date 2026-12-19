import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(here, "..");
const docsDir = path.join(rootDir, "docs");

function decodeHtml(s) {
  return s
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .trim();
}

function extractFolderBookmarks(htmlPath, folderName) {
  const lines = fs.readFileSync(htmlPath, "utf8").split(/\r?\n/);
  const startIdx = lines.findIndex((line) =>
    new RegExp(`<H3[^>]*>${folderName}<\\/H3>`, "i").test(line),
  );
  if (startIdx === -1) {
    throw new Error(`Bookmark folder "${folderName}" not found in ${htmlPath}`);
  }

  // Track <DL> nesting depth after the target folder <H3>
  let depth = 0;
  let entered = false;
  const results = [];

  for (let i = startIdx + 1; i < lines.length; i++) {
    const line = lines[i];
    if (/<DL>/i.test(line)) {
      depth += 1;
      entered = true;
    }
    if (/<\/DL>/i.test(line)) {
      depth -= 1;
      if (entered && depth <= 0) break;
    }
    const m = line.match(/<A\s+[^>]*HREF="([^"]+)"[^>]*>(.*?)<\/A>/i);
    if (m) {
      results.push({
        line: i + 1,
        url: decodeHtml(m[1]),
        title: decodeHtml(m[2]),
      });
    }
  }

  return results;
}

const CATEGORIES = [
  {
    id: "core-design-systems",
    title: "一、通用设计系统与基础 React / Tailwind / shadcn 组件库",
    subtitle: "适合作为 UIUX-Agent 的底座原语、表单导航与完整应用级页面区块（Blocks）",
    defaultNamespace: "core-primitives",
  },
  {
    id: "motion-micro-interactions",
    title: "二、高质感动效与微交互 React 组件库",
    subtitle: "消除“AI 廉价模板味”的核心弹药库，适合二次加工为云端私密金库的“千变万化”差异化母组件",
    defaultNamespace: "motion-blocks",
  },
  {
    id: "ai-native-agent-ui",
    title: "三、AI 原生 / Agent 专属 UI 组件库",
    subtitle: "覆盖对话输入、思考球指示器、工具调用轨迹、人工审批、Agent 状态与知识图谱等 AI 场景",
    defaultNamespace: "ai-native",
  },
  {
    id: "motion-engines-shaders-3d",
    title: "四、动效引擎、Shader 着色器与 3D / 代码视觉特效",
    subtitle: "决定界面高级质感与差异化视觉上限的底层动效框架、物理弹簧与 Shader 特效库",
    defaultNamespace: "effects-shaders",
  },
  {
    id: "registries-search-engines",
    title: "五、组件聚合搜索引擎与生态索引",
    subtitle: "用于横向比选、持续发现上游高质量开源 Registry 与组件块",
    defaultNamespace: "upstream-index",
  },
  {
    id: "ai-design-tools-skills",
    title: "六、AI 前端设计工具、Agent Skills 与审美提示词工程",
    subtitle: "直接对标 UIUX-Agent 的审美注入（DESIGN.md）、视觉点选改码、Critic 审计与动效调校方法论",
    defaultNamespace: "agent-skills",
  },
  {
    id: "icons-3d-brand-assets",
    title: "七、图标、3D 视觉资产、UI Kit 与品牌设计规范",
    subtitle: "矢量图标体系、3D 视觉素材、商业 UI Kit 与品牌书参考",
    defaultNamespace: "assets-tokens",
  },
  {
    id: "design-inspiration-x-threads",
    title: "八、UI/UX 设计灵感画廊、杂志与 X/Twitter 干货收藏贴",
    subtitle: "持续积累视觉审美参考、真实产品界面截图与精选组件雷达贴",
    defaultNamespace: "inspiration",
  },
  {
    id: "interactive-demos-and-cleanup",
    title: "九、Web 创意互动体验 Demo & 疑似误放 / 已失效链接",
    subtitle: "含 3 个 Web 互动体验 Demo 以及 3 条建议移出或清理的非前端/404 链接",
    defaultNamespace: "cleanup",
  },
];

const SOURCE_RULES = [
  // Category 1
  { key: "ui.shadcn.com", name: "shadcn/ui", category: "core-design-systems", priority: "P0", namespace: "core-primitives", stack: ["react", "tailwind", "shadcn", "radix"], note: "事实标准源码级 React + Tailwind 组件底座，最适合作为基础原语层" },
  { key: "coss.com", name: "coss UI", category: "core-design-systems", priority: "P0", namespace: "core-primitives", stack: ["react", "tailwind", "base-ui"], note: "基于 Base UI 构建的新一代现代高质感组件库" },
  { key: "untitledui.com", name: "Untitled UI", category: "core-design-systems", priority: "P0", namespace: "core-primitives", stack: ["react", "tailwind", "figma"], note: "高精致度商业风页面模板（Login Pages）与文件类型图标" },
  { key: "heroui.com", name: "HeroUI", category: "core-design-systems", priority: "P1", namespace: "core-primitives", stack: ["react", "tailwind"], note: "视觉精致的现代 React 组件体系（Popover、Link 等）" },
  { key: "hextaui.com", name: "HextaUI", category: "core-design-systems", priority: "P1", namespace: "core-primitives", stack: ["react", "tailwind", "shadcn"], note: "面向 shadcn/ui 生态的高品质组件与区块" },
  { key: "shadcnblocks.com", name: "Shadcnblocks", category: "core-design-systems", priority: "P1", namespace: "core-primitives", stack: ["react", "tailwind", "shadcn"], note: "大规模 shadcn/ui 页面 Blocks 与交互组件（如 Autocomplete）" },
  { key: "design.intentui.com", name: "Intent UI Design", category: "core-design-systems", priority: "P1", namespace: "core-primitives", stack: ["react", "tailwind"], note: "完整应用级 App Shell 与后台布局区块" },
  { key: "obsidianui.dev", name: "ObsidianUI", category: "core-design-systems", priority: "P1", namespace: "core-primitives", stack: ["react", "tailwind"], note: "暗黑精致风 Landing Page 模板与 Analytics Dashboard" },
  { key: "kokonutui.com", name: "KokonutUI", category: "core-design-systems", priority: "P1", namespace: "core-primitives", stack: ["react", "tailwind", "shadcn"], note: "免费开源 React + Tailwind 现代组件集" },
  { key: "great-ui.com", name: "Great UI", category: "core-design-systems", priority: "P1", namespace: "core-primitives", stack: ["react", "tailwind", "a11y"], note: "注重无障碍（Accessible）的 React + Tailwind 交互组件" },
  { key: "sonaui.com", name: "Sona UI", category: "core-design-systems", priority: "P1", namespace: "core-primitives", stack: ["react", "tailwind", "motion"], note: "现代 React 动效组件库" },
  { key: "ui.spectrumhq.in", name: "Spectrum UI", category: "core-design-systems", priority: "P1", namespace: "core-primitives", stack: ["react", "tailwind", "dataviz"], note: "React 组件集，含 Animated SVG Chart 动态数据可视化" },
  { key: "sakaniui.com", name: "SakaniUI", category: "core-design-systems", priority: "P2", namespace: "core-primitives", stack: ["react", "design-system"], note: "React Design System（Button、Textarea 等基础件）" },
  { key: "merakiui.com", name: "Meraki UI", category: "core-design-systems", priority: "P2", namespace: "core-primitives", stack: ["tailwind", "html"], note: "免费 Tailwind CSS 常用页面组件" },
  { key: "ingotui.com", name: "Ingot UI", category: "core-design-systems", priority: "P2", namespace: "core-primitives", stack: ["react", "tailwind"], note: "轻量现代组件集合" },
  { key: "mygo.lobehub.com", name: "Lobe MyGo", category: "core-design-systems", priority: "P1", namespace: "core-primitives", stack: ["go", "lobehub"], note: "LobeHub 的 Go 原生 UI 组件（CopyButton、Select）" },
  { key: "astryx.atmeta.com", name: "Astryx", category: "core-design-systems", priority: "P2", namespace: "core-primitives", stack: ["react", "design-system"], note: "设计系统组件文档参考" },
  { key: "appica.dev", name: "Appica UI", category: "core-design-systems", priority: "P2", namespace: "core-primitives", stack: ["react", "motion"], note: "React UI 组件与动效文档" },
  { key: "panelui.dev", name: "PanelUI", category: "core-design-systems", priority: "P2", namespace: "mobile-rn", stack: ["react-native", "expo"], note: "面向 Expo / React Native 的原生感移动端 UI 组件库" },

  // Category 2
  { key: "reactbits.dev", name: "React Bits / Pro", category: "motion-micro-interactions", priority: "P0", namespace: "motion-blocks", stack: ["react", "tailwind", "motion", "3d"], note: "高人气动效与微交互弹药库（文字动效、Micro、App UI、Center Stage、Pro 3D Letter Swap）", matchHosts: ["reactbits.dev", "pro.reactbits.dev"] },
  { key: "magicui.design", name: "Magic UI", category: "motion-micro-interactions", priority: "P0", namespace: "motion-blocks", stack: ["react", "tailwind", "shadcn", "motion"], note: "标志性光影与落地页高转化动效组件（如 Backlight）" },
  { key: "ui.aceternity.com", name: "Aceternity UI", category: "motion-micro-interactions", priority: "P0", namespace: "motion-blocks", stack: ["react", "tailwind", "motion"], note: "经典炫酷视觉与交互动效 React 组件（如 Encrypted Text）" },
  { key: "uiarc.dev", name: "Arc UI", category: "motion-micro-interactions", priority: "P0", namespace: "motion-blocks", stack: ["react", "shadcn", "motion", "mcp"], note: "自带 MCP Server 与 llms.txt 的免费 shadcn 动效组件（Dot Grid、Button、Range Histogram Slider）" },
  { key: "beui.dev", name: "beUI", category: "motion-micro-interactions", priority: "P0", namespace: "motion-blocks", stack: ["react", "nextjs", "react-native", "motion", "ai-ui"], note: "跨 Web/RN 动效组件库，兼有 Cylinder Carousel 与 AI Tool Approval" },
  { key: "rareui.com", name: "Rare UI", category: "motion-micro-interactions", priority: "P0", namespace: "motion-blocks", stack: ["react", "tailwind", "motion"], note: "稀缺感强、辨识度高的精选动效 React 组件" },
  { key: "animate-ui.com", name: "Animate UI", category: "motion-micro-interactions", priority: "P0", namespace: "motion-blocks", stack: ["react", "shadcn", "motion"], note: "React 动画原语组件库，适合标准化复用扩展" },
  { key: "crucibleui.com", name: "Crucible UI", category: "motion-micro-interactions", priority: "P1", namespace: "motion-blocks", stack: ["react", "motion"], note: "高质感动画 React 组件集" },
  { key: "ui.watermelon.sh", name: "Watermelon UI", category: "motion-micro-interactions", priority: "P1", namespace: "motion-blocks", stack: ["react", "motion"], note: "基于 Motion 的精致动效卡片与交互组件" },
  { key: "prestigeui.com", name: "Prestige UI", category: "motion-micro-interactions", priority: "P1", namespace: "motion-blocks", stack: ["react", "tailwind", "motion"], note: "高精致度 React + Tailwind 动效按钮与微组件" },
  { key: "uselayouts.com", name: "useLayouts", category: "motion-micro-interactions", priority: "P1", namespace: "motion-blocks", stack: ["react", "motion", "layout"], note: "专注布局过渡与状态切换动画的 React 组件库" },
  { key: "bencho.dev", name: "Bencho", category: "motion-micro-interactions", priority: "P1", namespace: "motion-blocks", stack: ["react", "interactive"], note: "可直接复用的高交互 UI Blocks" },
  { key: "amicro.vercel.app", name: "Amicro", category: "motion-micro-interactions", priority: "P1", namespace: "motion-blocks", stack: ["react", "micro-interaction", "dataviz"], note: "Premium 微转场交互组件与极简 Mono Charts" },
  { key: "rewampui.com", name: "RewampUI", category: "motion-micro-interactions", priority: "P1", namespace: "motion-blocks", stack: ["react", "canvas", "motion"], note: "视觉展示型组件仪表盘（如 Particle Dot Orb 粒子球）" },
  { key: "pinui.xyz", name: "Pin UI", category: "motion-micro-interactions", priority: "P2", namespace: "motion-blocks", stack: ["react", "motion"], note: "Swap Card 等趣味卡片交互微组件" },
  { key: "23rd.dev", name: "23rd", category: "motion-micro-interactions", priority: "P2", namespace: "motion-blocks", stack: ["react", "creative"], note: "ASCII Logo 等极客创意风格组件" },
  { key: "uiverse.io", name: "Uiverse", category: "motion-micro-interactions", priority: "P2", namespace: "motion-blocks", stack: ["css", "tailwind"], note: "海量社区开源 CSS & Tailwind 开关/微组件（452+ Toggle）" },

  // Category 3
  { key: "affectui.com", name: "affectUI", category: "ai-native-agent-ui", priority: "P0", namespace: "ai-native", stack: ["react", "shadcn", "ai-ui", "mcp"], note: "开源 AI Agent 专属组件套件（代理树、工具调用、跟踪、审批、Chat Composer），支持 shadcn & MCP", matchUrls: ["affectui.com", "github.com/flohoeller/affectui"] },
  { key: "tuffui.com", name: "TUFFUI", category: "ai-native-agent-ui", priority: "P0", namespace: "ai-native", stack: ["react", "ai-ui"], note: "专为 AI Agents 打造的 React 组件库（Agent Composer、Agent Status 等）" },
  { key: "assistant-ui.com", name: "assistant-ui", category: "ai-native-agent-ui", priority: "P0", namespace: "ai-native", stack: ["react", "ai-ui", "runtime"], note: "成熟生产级 AI 对话与多 Runtime UI 框架（含 Elements 与 ADK Hooks）" },
  { key: "ant-design-x.antgroup.com", name: "Ant Design X", category: "ai-native-agent-ui", priority: "P0", namespace: "ai-native", stack: ["react", "ai-ui", "rich-paradigm"], note: "蚂蚁开源 RICH 范式 AI 界面组件库（Actions、FileCard 等中文场景友好）" },
  { key: "prompt-kit.com", name: "prompt-kit", category: "ai-native-agent-ui", priority: "P0", namespace: "ai-native", stack: ["react", "shadcn", "ai-ui"], note: "轻量 shadcn 风格 AI 聊天与 Tool Call 展示原语" },
  { key: "beautifului.dev", name: "Beautiful UI", category: "ai-native-agent-ui", priority: "P0", namespace: "ai-native", stack: ["react", "ai-ui"], note: "专为 AI 原生界面精雕细琢的高级交互原语" },
  { key: "aicss.dev", name: "AICSS", category: "ai-native-agent-ui", priority: "P1", namespace: "ai-native", stack: ["css", "ai-ui"], note: "面向 AI 代理界面的轻量 UI 组件集" },
  { key: "ui.halaska.com", name: "UI by Halaska", category: "ai-native-agent-ui", priority: "P1", namespace: "ai-native", stack: ["react", "ai-ui"], note: "AI 产品定制化高品味 UI Kit" },
  { key: "blocks.so", name: "blocks.so/ai", category: "ai-native-agent-ui", priority: "P1", namespace: "ai-native", stack: ["react", "shadcn", "ai-ui"], note: "Shadcn AI 场景免费示例区块" },
  { key: "aicanvas.me", name: "AI Canvas", category: "ai-native-agent-ui", priority: "P1", namespace: "ai-native", stack: ["react", "ai-ui", "canvas"], note: "AI Knowledge Map 等动态可视化 Widget 组件" },
  { key: "libraries.dev", name: "Libraries.dev (AI FX Suite)", category: "ai-native-agent-ui", priority: "P0", namespace: "ai-native", stack: ["react", "shader", "ai-ui"], note: "高质感 AI 交互特效套件：AI 思维球（Orbs）、生图加载器（Image FX）、液态金属（Metal）" },
  { key: "adminlte.io", name: "AdminLTE · AI Chat 模板盘点", category: "ai-native-agent-ui", priority: "reference", namespace: "ai-native", stack: ["shadcn", "ai-ui", "article"], note: "2026 年 12 个最佳 shadcn/ui AI 聊天与 LLM 仪表盘模板汇总" },

  // Category 4
  { key: "motion.dev", name: "Motion & Motion AI Kit", category: "motion-engines-shaders-3d", priority: "P0", namespace: "effects-shaders", stack: ["motion", "react", "css-spring", "ai-kit"], note: "核心动效底层库 + 官方 Motion AI Kit（上下文、代理 MotionScore 与 CSS 弹簧）" },
  { key: "transitions.dev", name: "Transitions.dev", category: "motion-engines-shaders-3d", priority: "P0", namespace: "effects-shaders", stack: ["motion", "ai-agent", "transitions"], note: "专为 AI Agents 设计的 UI 转场动画库" },
  { key: "jakubantalik.com", name: "Jakub Antalik 特效四件套", category: "motion-engines-shaders-3d", priority: "P0", namespace: "effects-shaders", stack: ["react", "shader", "webgl", "motion"], note: "液态黏性（Liquid Gooey）、边框光束（Beam）、液态金属着色器（Metal）、思维球（Orbs）", matchHosts: ["gooey.jakubantalik.com", "beam.jakubantalik.com", "metal.jakubantalik.com", "orbs.jakubantalik.com"] },
  { key: "auto-animate.formkit.com", name: "AutoAnimate", category: "motion-engines-shaders-3d", priority: "P1", namespace: "effects-shaders", stack: ["js", "react", "vue", "motion"], note: "一行代码为任意 DOM 增删排序自动注入平滑动效" },
  { key: "kinetics.colorion.co", name: "Kinetics", category: "motion-engines-shaders-3d", priority: "P1", namespace: "effects-shaders", stack: ["css", "react", "spring"], note: "CSS 与 React Spring 物理动画参考范例" },
  { key: "open-design.ai", name: "OpenDesign Motion", category: "motion-engines-shaders-3d", priority: "P1", namespace: "effects-shaders", stack: ["open-source", "motion", "ai"], note: "开源动画设计/生成替代方案" },
  { key: "threeui.com", name: "ThreeUI", category: "motion-engines-shaders-3d", priority: "P1", namespace: "effects-shaders", stack: ["css", "dataviz", "gauge"], note: "CSS 性能仪表盘与视觉动效组件（Speedometer）" },
  { key: "codedvisuals.com", name: "CodedVisuals", category: "motion-engines-shaders-3d", priority: "P1", namespace: "effects-shaders", stack: ["svg", "code-art", "react"], note: "纯代码生成的视觉插画与动态图形资产" },
  { key: "meshgradient.in", name: "MeshGradient", category: "motion-engines-shaders-3d", priority: "P2", namespace: "effects-shaders", stack: ["css", "gradient", "tool"], note: "弥散网格渐变在线定制与导出工具" },
  { key: "spline.design", name: "Spline 3D", category: "motion-engines-shaders-3d", priority: "P2", namespace: "effects-shaders", stack: ["3d", "webgl", "tool"], note: "浏览器端实时协作交互式 3D 场景设计工具" },
  { key: "metalforge.xyz", name: "MetalForge", category: "motion-engines-shaders-3d", priority: "reference", namespace: "effects-shaders", stack: ["swiftui", "metal", "shader"], note: "SwiftUI 金属着色器视觉效果参考" },
  { key: "github.com/0reki/line-animation", name: "0reki/line-animation", category: "motion-engines-shaders-3d", priority: "P2", namespace: "effects-shaders", stack: ["github", "svg", "motion"], note: "开源线条动效实验仓库", matchUrls: ["github.com/0reki/line-animation"] },

  // Category 5
  { key: "21st.dev", name: "21st.dev", category: "registries-search-engines", priority: "P0", namespace: "upstream-index", stack: ["registry", "react", "shadcn"], note: "12,000+ 社区精选 React 组件、模板与主题 Registry，核心上游雷达" },
  { key: "shoogle.dev", name: "Shoogle", category: "registries-search-engines", priority: "P0", namespace: "upstream-index", stack: ["search-engine", "shadcn", "registry"], note: "跨仓库 shadcn/ui 组件与 Blocks 聚合搜索引擎" },
  { key: "devl.dev", name: "devl", category: "registries-search-engines", priority: "P1", namespace: "upstream-index", stack: ["registry", "react"], note: "社区共享组件聚合目录" },
  { key: "component.gallery", name: "The Component Gallery", category: "registries-search-engines", priority: "P1", namespace: "upstream-index", stack: ["design-system", "taxonomy"], note: "全球主流设计系统组件分类与命名规范对照库（极佳 Taxonomy 参考）" },
  { key: "fable-5-2-uiux-serein-az.vercel.app", name: "Fable 5.2 UI/UX 资源导航", category: "registries-search-engines", priority: "P1", namespace: "upstream-index", stack: ["directory", "uiux"], note: "汇总的 UI/UX 组件与设计工具资源合集页" },

  // Category 6
  { key: "github.com/onlook-dev/onlook", name: "Onlook", category: "ai-design-tools-skills", priority: "P0", namespace: "agent-skills", stack: ["github", "ai-editor", "react"], note: "开源“设计师版 Cursor”，AI 视觉化直接构建和编辑 React 应用", matchUrls: ["github.com/onlook-dev/onlook"] },
  { key: "tencil.dev", name: "Tencil", category: "ai-design-tools-skills", priority: "P0", namespace: "agent-skills", stack: ["ai-editor", "coding-agent"], note: "在页面上点选任意 UI 元素，让 Coding Agent 直接修改源码" },
  { key: "github.com/pbakaus/impeccable", name: "pbakaus/impeccable", category: "ai-design-tools-skills", priority: "P0", namespace: "agent-skills", stack: ["github", "skill", "audit"], note: "面向 Coding Agent 的审美引导语言、Critic 评审与上线前 UI 漏洞审计 Skill", matchUrls: ["github.com/pbakaus/impeccable"] },
  { key: "aiforui.dev", name: "aiforui.dev Skills", category: "ai-design-tools-skills", priority: "P0", namespace: "agent-skills", stack: ["skill", "motion", "apple-design"], note: "专项 UI Agent Skills（Improve Animations、Apple Design）" },
  { key: "frontend-craft.pages.dev", name: "Frontend Craft", category: "ai-design-tools-skills", priority: "P0", namespace: "agent-skills", stack: ["skill", "claude-code", "codex"], note: "面向 Claude Code 与 Codex 的前端工艺设计技能套件" },
  { key: "marked.dev", name: "marked.dev", category: "ai-design-tools-skills", priority: "P0", namespace: "agent-skills", stack: ["design-md", "taste", "coding-agent"], note: "通过标准化设计品味规范（DESIGN.md）指导 Coding Agent 输出" },
  { key: "github.com/boyang-hu/website-rebuild-skill", name: "website-rebuild-skill", category: "ai-design-tools-skills", priority: "P1", namespace: "agent-skills", stack: ["github", "skill"], note: "网站复刻与重构自动化 Agent Skill", matchUrls: ["github.com/boyang-hu/website-rebuild-skill"] },
  { key: "github.com/enesozturk/dimensional-drawing", name: "dimensional-drawing", category: "ai-design-tools-skills", priority: "P2", namespace: "agent-skills", stack: ["github", "spec", "apple-style"], note: "生成苹果风格 UI 组件尺寸规范标注图", matchUrls: ["github.com/enesozturk/dimensional-drawing"] },
  { key: "wegic.ai", name: "Wegic", category: "ai-design-tools-skills", priority: "reference", namespace: "agent-skills", stack: ["ai-builder", "saas"], note: "对话式 AI 网站构建器竞品参考" },
  { key: "wxad.design", name: "使用 AI 制作交互动画的建议", category: "ai-design-tools-skills", priority: "P1", namespace: "agent-skills", stack: ["article", "motion", "ai"], note: "AI 驱动交互动效设计的实用方法论与技巧" },
  { key: "linux.do", name: "LINUX DO · Vibe Coding 美化方案", category: "ai-design-tools-skills", priority: "reference", namespace: "agent-skills", stack: ["community", "vibe-coding"], note: "中文社区 Vibe Coding 前端美化方案经验汇总贴" },

  // Category 7
  { key: "lucide.dev", name: "Lucide Icons", category: "icons-3d-brand-assets", priority: "P0", namespace: "assets-tokens", stack: ["icons", "svg", "shadcn"], note: "shadcn/React 生态标准开源矢量图标体系" },
  { key: "ui8.net", name: "UI8 UI Kits", category: "icons-3d-brand-assets", priority: "reference", namespace: "assets-tokens", stack: ["ui-kits", "figma"], note: "高商业质感 UI Kits 设计市场参考" },
  { key: "iconscout.com", name: "IconScout 3D Icon Pack", category: "icons-3d-brand-assets", priority: "reference", namespace: "assets-tokens", stack: ["3d", "icons"], note: "卡通人物 3D 图标素材包" },
  { key: "getquod.ai", name: "Quod 品牌书", category: "icons-3d-brand-assets", priority: "reference", namespace: "assets-tokens", stack: ["brand-book", "tokens"], note: "高水准 AI 产品品牌书与视觉系统参考案例" },

  // Category 8
  { key: "recent.design", name: "Recent.design", category: "design-inspiration-x-threads", priority: "reference", namespace: "inspiration", stack: ["gallery", "websites"], note: "持续更新的现代网站与界面设计灵感站" },
  { key: "refero.design", name: "Refero", category: "design-inspiration-x-threads", priority: "reference", namespace: "inspiration", stack: ["gallery", "uiux"], note: "真实产品 UI/UX 流程与界面参考库" },
  { key: "mobbin.com", name: "Mobbin (Higgsfield Web)", category: "design-inspiration-x-threads", priority: "reference", namespace: "inspiration", stack: ["gallery", "app-flows"], note: "顶级真实产品交互流与页面截图参考（收藏了 Higgsfield Web）" },
  { key: "detail.design", name: "Detail.design", category: "design-inspiration-x-threads", priority: "reference", namespace: "inspiration", stack: ["gallery", "craft"], note: "专注微交互与界面细节打磨的设计画廊" },
  { key: "inspora.design", name: "Inspora", category: "design-inspiration-x-threads", priority: "reference", namespace: "inspiration", stack: ["gallery", "uiux"], note: "视觉与界面设计灵感聚合站" },
  { key: "collectui.com", name: "CollectUI", category: "design-inspiration-x-threads", priority: "reference", namespace: "inspiration", stack: ["gallery", "daily-ui"], note: "按页面类型归类的每日 UI 设计灵感库" },
  { key: "designeer.xyz", name: "Designeer", category: "design-inspiration-x-threads", priority: "reference", namespace: "inspiration", stack: ["directory", "tools"], note: "精选设计工具、组件与灵感目录" },
  { key: "designbookmark.com", name: "DesignBookmark", category: "design-inspiration-x-threads", priority: "reference", namespace: "inspiration", stack: ["directory", "motion", "ai-tools"], note: "精选设计/动效/AI 工具导航（Motion、Marblism、Wispr Flow）" },
  { key: "bluma.design", name: "Bluma", category: "design-inspiration-x-threads", priority: "reference", namespace: "inspiration", stack: ["gallery", "design"], note: "设计美学参考站" },
  { key: "interfaces.dev", name: "Interfaces.dev（设计工程杂志）", category: "design-inspiration-x-threads", priority: "P1", namespace: "inspiration", stack: ["magazine", "design-engineering"], note: "高质量 Design Engineering 深度文章与交互工艺杂志" },
  { key: "chanhdai.com", name: "Chánh Đại Bookmarks", category: "design-inspiration-x-threads", priority: "reference", namespace: "inspiration", stack: ["bookmarks", "design-engineering"], note: "设计工程师精选前端资源书签集" },
  { key: "x.com", name: "X / Twitter 精选设计资源贴", category: "design-inspiration-x-threads", priority: "reference", namespace: "inspiration", stack: ["twitter", "curated-list", "design-md"], note: "7 条高质量推文收藏：含 getdesign.md、DESIGN.md 合集、乐高式防 AI 味工作流、5 个显贵组件库、RicoUI 等" },

  // Category 9
  { key: "doodleshooter.vercel.app", name: "Doodle District", category: "interactive-demos-and-cleanup", priority: "reference", namespace: "inspiration", stack: ["demo", "interactive-web"], note: "Web 创意互动体验 Demo（可参考动效与画布交互）" },
  { key: "uffv.de", name: "风铃小城 · 千米攀登", category: "interactive-demos-and-cleanup", priority: "reference", namespace: "inspiration", stack: ["demo", "interactive-web"], note: "Web 创意互动体验 Demo" },
  { key: "saltline-harbor-shooter.app.workbuddy.host", name: "SALTLINE · 盐线港", category: "interactive-demos-and-cleanup", priority: "reference", namespace: "inspiration", stack: ["demo", "interactive-web"], note: "Web 互动射击/场景体验 Demo" },
  { key: "github.com/eatmoreduck/boss-zhipin-scraper", name: "eatmoreduck/boss-zhipin-scraper（建议移出）", category: "interactive-demos-and-cleanup", priority: "cleanup", namespace: "cleanup", stack: ["cleanup", "scraper"], note: "Boss直聘 Chrome-CDP 爬虫工具，与前端设计无关，建议移出收藏夹", matchUrls: ["github.com/eatmoreduck/boss-zhipin-scraper"] },
  { key: "github.com/Shouzhuo03/Shouzhuo-Video-Projects", name: "Shouzhuo-Video-Projects（建议移出）", category: "interactive-demos-and-cleanup", priority: "cleanup", namespace: "cleanup", stack: ["cleanup", "video"], note: "视频制作工程文件仓库，与前端设计无关，建议移出", matchUrls: ["github.com/Shouzhuo03/Shouzhuo-Video-Projects"] },
  { key: "github.com/YuJunZhiXue/dsh-purge", name: "YuJunZhiXue/dsh-purge（404 失效）", category: "interactive-demos-and-cleanup", priority: "cleanup", namespace: "cleanup", stack: ["cleanup", "broken-404"], note: "收藏标题已显示 Page not found，仓库已删除或私有化，建议清理", matchUrls: ["github.com/YuJunZhiXue/dsh-purge"] },
];

function matchRule(bookmark) {
  const host = new URL(bookmark.url).hostname.replace(/^www\./, "");
  for (const rule of SOURCE_RULES) {
    if (rule.matchUrls && rule.matchUrls.some((frag) => bookmark.url.includes(frag))) {
      return rule;
    }
  }
  for (const rule of SOURCE_RULES) {
    if (rule.matchHosts) {
      if (rule.matchHosts.includes(host)) return rule;
    } else if (!rule.matchUrls && rule.key === host) {
      return rule;
    }
  }
  return {
    key: host,
    name: host,
    category: "design-inspiration-x-threads",
    priority: "reference",
    namespace: "inspiration",
    stack: ["uncategorized"],
    note: "新增收藏待补充分类说明",
  };
}

function main() {
  const inputHtml = process.argv[2];
  if (!inputHtml) {
    console.error("Usage: node scripts/sync-bookmarks.mjs <path-to-bookmarks.html> [folder-name]");
    process.exit(1);
  }
  const folderName = process.argv[3] ?? "前端设计";

  const rawBookmarks = extractFolderBookmarks(inputHtml, folderName);

  const priorityRank = { P0: 0, P1: 1, P2: 2, reference: 3, cleanup: 4 };
  const ruleOrder = new Map(SOURCE_RULES.map((r, idx) => [r.key, idx]));

  const sourceMap = new Map();
  for (const bm of rawBookmarks) {
    const rule = matchRule(bm);
    if (!sourceMap.has(rule.key)) {
      sourceMap.set(rule.key, {
        id: rule.key
          .replace(/[^a-z0-9]+/gi, "-")
          .replace(/^-|-$/g, "")
          .toLowerCase(),
        ruleKey: rule.key,
        name: rule.name,
        category: rule.category,
        priority: rule.priority,
        suggestedNamespace: rule.namespace,
        stackTags: rule.stack,
        note: rule.note,
        bookmarks: [],
      });
    }
    sourceMap.get(rule.key).bookmarks.push({
      title: bm.title,
      url: bm.url,
    });
  }

  const allSources = Array.from(sourceMap.values())
    .sort((a, b) => {
      const pDiff =
        (priorityRank[a.priority] ?? 9) - (priorityRank[b.priority] ?? 9);
      if (pDiff !== 0) return pDiff;
      return (
        (ruleOrder.get(a.ruleKey) ?? 9999) - (ruleOrder.get(b.ruleKey) ?? 9999)
      );
    })
    .map(({ ruleKey: _ignored, ...rest }) => rest);
  const totalAccounted = allSources.reduce(
    (sum, s) => sum + s.bookmarks.length,
    0,
  );

  const jsonDoc = {
    generatedAt: new Date().toISOString().slice(0, 10),
    sourceFile: `${path.basename(inputHtml)} (folder: ${folderName})`,
    summary: {
      totalBookmarks: totalAccounted,
      uniqueSources: allSources.length,
      categoriesCount: CATEGORIES.length,
      byPriority: {
        P0: allSources.filter((s) => s.priority === "P0").length,
        P1: allSources.filter((s) => s.priority === "P1").length,
        P2: allSources.filter((s) => s.priority === "P2").length,
        reference: allSources.filter((s) => s.priority === "reference").length,
        cleanup: allSources.filter((s) => s.priority === "cleanup").length,
      },
    },
    categories: CATEGORIES.map((cat) => {
      const sources = allSources.filter((s) => s.category === cat.id);
      return {
        ...cat,
        sourceCount: sources.length,
        bookmarkCount: sources.reduce((sum, s) => sum + s.bookmarks.length, 0),
        sources,
      };
    }),
  };

  fs.mkdirSync(docsDir, { recursive: true });
  fs.writeFileSync(
    path.join(docsDir, "component-sources.json"),
    `${JSON.stringify(jsonDoc, null, 2)}\n`,
    "utf8",
  );

  const md = [];
  md.push(
    `# 前端设计收藏资产分类与组件入库规划（${totalAccounted} 条全量归档）`,
  );
  md.push("");
  md.push(`> 来源：\`${path.basename(inputHtml)}\` → 「${folderName}」收藏夹  `);
  md.push(
    `> 统计：共 **${totalAccounted} 条收藏**，去重归并为 **${allSources.length} 个独立组件源/资源项**，划分为 **${CATEGORIES.length} 大类**；同步提供机读清单 [\`docs/component-sources.json\`](./component-sources.json)。`,
  );
  md.push("");
  md.push("## 总览与 UIUX-Agent 入库映射");
  md.push("");
  md.push("| 分类 | 独立站点/项目 | 原始收藏条数 | 建议云端 Namespace |");
  md.push("| :--- | :---: | :---: | :--- |");
  for (const cat of jsonDoc.categories) {
    md.push(
      `| ${cat.title} | ${cat.sourceCount} | ${cat.bookmarkCount} | \`${cat.defaultNamespace}\` |`,
    );
  }
  md.push(`| **合计** | **${allSources.length}** | **${totalAccounted}** | — |`);
  md.push("");
  md.push("### 优先级定义");
  md.push(
    "- **`P0`（首批核心入库）**：高质感、架构清晰、最能拉开 UI 生成差距的组件源与动效/AI 原语，建议第一时间二次改造并导入 `@uiux-agent/ingest`。",
  );
  md.push(
    "- **`P1`（二批扩展补充）**：细分场景区块、动效变体、数据可视化与方法论技能。",
  );
  md.push("- **`P2`（按需摘取）**：特定交互样式或跨端补充组件。");
  md.push(
    "- **`reference`（审美与灵感参考）**：设计画廊、品牌书、X 干货贴与互动体验 Demo，不直接入源码金库，用于提炼 Design Tokens 与 Critic 评测标准。",
  );
  md.push(
    "- **`cleanup`（建议清理）**：误放入收藏夹的非前端项目或 404 失效链接。",
  );
  md.push("");
  md.push("---");
  md.push("");

  const formatBookmarkLabel = (rawTitle, maxLen = 60) => {
    const cleaned = rawTitle
      .replace(/^\(\d+\)\s*/, "")
      .replace(/\|/g, "／")
      .replace(/[\[\]]/g, "")
      .replace(/\s+/g, " ")
      .trim();
    if (cleaned.length <= maxLen) return cleaned;
    return `${cleaned.slice(0, maxLen).trimEnd()}…`;
  };

  for (const cat of jsonDoc.categories) {
    md.push(
      `## ${cat.title}（${cat.sourceCount} 项 / ${cat.bookmarkCount} 条）`,
    );
    md.push("");
    md.push(`> ${cat.subtitle}`);
    md.push("");
    md.push("| 名称 | 优先级 | 建议 Namespace | 技术标签 | 说明与收藏链接 |");
    md.push("| :--- | :---: | :--- | :--- | :--- |");

    for (const s of cat.sources) {
      const tags = s.stackTags.map((t) => `\`${t}\``).join(" ");
      const linkList =
        s.bookmarks.length === 1
          ? `[${formatBookmarkLabel(s.bookmarks[0].title, 56)}](${s.bookmarks[0].url})`
          : s.bookmarks
              .map(
                (b, idx) =>
                  `${idx + 1}. [${formatBookmarkLabel(b.title, 60)}](${b.url})`,
              )
              .join("<br>");
      const safeNote = s.note.replace(/\|/g, "／");
      md.push(
        `| **${s.name}** | \`${s.priority}\` | \`${s.suggestedNamespace}\` | ${tags} | ${safeNote}<br>${linkList} |`,
      );
    }
    md.push("");
  }

  md.push("---");
  md.push("");
  md.push("## 分阶段导入 UIUX-Agent 云端金库实操建议");
  md.push("");
  md.push(
    "1. **第一批（`namespace: core-primitives`）**：基于 `shadcn/ui` + `coss UI` + `Untitled UI` + `Lucide` 建立统一的 Design Tokens（CSS Variables）与无障碍底层原语。",
  );
  md.push(
    "2. **第二批（`namespace: motion-blocks`）**：从 `React Bits`、`Magic UI`、`Aceternity UI`、`Arc UI`、`Rare UI`、`beUI`、`Animate UI`、`Jakub Antalik 特效四件套` 精选高差异化交互块，统一改造成支持主题变量与变体 Props 的母组件，并补齐 `*.uiux.json` 扩展指南，锁入云端 `Private Component Vault`。",
  );
  md.push(
    "3. **第三批（`namespace: ai-native`）**：融合 `affectUI`、`TUFFUI`、`assistant-ui`、`Ant Design X`、`prompt-kit`、`Beautiful UI`、`Libraries.dev Orbs`，形成一套完整的 AI Agent 专属交互套件。",
  );
  md.push(
    "4. **审美与评测闭环**：参考 `pbakaus/impeccable`、`Frontend Craft`、`aiforui.dev`、`marked.dev` 的设计批评（Critic）与 `DESIGN.md` 思路，把高审美约束固化到 `packages/composer/src/claude-composer.ts` 的云端合成系统提示词中。",
  );
  md.push("");
  md.push("## 更新方式");
  md.push("");
  md.push("后续重新导出浏览器收藏夹 HTML 后，可随时重新生成本目录与 JSON 清单：");
  md.push("");
  md.push("```bash");
  md.push('node scripts/sync-bookmarks.mjs "C:/path/to/favorites.html" "前端设计"');
  md.push("```");
  md.push("");

  fs.writeFileSync(
    path.join(docsDir, "component-sources.md"),
    md.join("\n"),
    "utf8",
  );

  console.log(JSON.stringify(jsonDoc.summary, null, 2));
}

main();
