# Phase A：原生组件闭包与交互基线

日期：2026-11-27

## 范围与状态

本阶段只覆盖 `tuffui/ai-chat`、`tuffui/model-picker`、`spectrumui/task-rows` 的原生依赖闭包、宿主适配、严格原生约定和既有交互。不是完整 Agent 工作台，也没有聊天消息追加、会话持久化、任务执行等业务状态引擎。

代码、全仓回归与真实无头浏览器四轮基线验证（`b1` → `b4`）已完成；`b4` 全部 **69/69** 项预览、React 导出、交互与多层合成对比度检查通过。历史基线记录全部保留，不抹除早期失败。

## 实现

- 离线准入支持精确 `componentIds` 输出过滤，保留完整依赖索引；TUFFUI 安装别名按来源解析，拒绝跨源、越界与不合许可依赖。依赖内容和元数据参与增量哈希。
- TUFFUI JSON theme 转换为受限 CSS；颜色变量限定在组件根内。Tailwind 语义颜色工具类同时用于预览和导出，暗色覆盖包含挂载根自身。
- TUFFUI registry 未提供 shadcn 基础背景/前景变量，适配层为该来源的主题补齐组件根作用域内的亮暗 `--background`、`--foreground`、`--muted-foreground`（库自身定义优先，其他库不受影响）；当 `tokens` 为 `null` 且宿主 `scheme` 为 `light` 时，预览沙箱画布与导出 `.uiux-export-root` 默认回退浅色画布/深色正文（`#f8fafc` / `#0f172a`），确保半透明胶囊控件与页面底色匹配。
- 锁定并加入受审查运行时包：`@phosphor-icons/react@2.1.10`、`radix-ui@1.8.1`。VFS 与宿主包白名单仍然生效，未开放任意文件访问。
- 可选受控值保留组件自身的非受控行为；格式化函数不再被空事件回调覆盖；动作事件保留参数。ModelPicker 不添加多余触发器。
- 用户确认的 AIChat 桌面适配通过公开 `sidebarOpen/onSidebarOpenChange` 提供宿主侧栏开关。根据挂载容器宽度显示，手机与窄容器不重复渲染开关，手机保留原生抽屉。外层控件不计入母组件可见性证据。
- 非空 `componentIds` 与 `hostStack` 同传时，规划前执行闭包及原生编译预检。不能原生装配则返回 `422 ERR_SYNTH_NATIVE_REQUIRED`，不静默用生成页面替代。
- 自动选型保留 best-effort；旧混合页面 patch 只强制保留已有原生节点。响应 `rendering` 提供节点模式、选型来源与安全的非原生原因，明确 `compiled` 不等于运行时通过。

## 上游侧栏问题

2026-11-27 通过原始 JSON 核验官方 `surface.json`、`ai-chat.json`，与本地源码一致。Surface 的内层 `@container`（`276px`）使 AIChat 原有 `hidden @4xl:inline-flex` 隐藏按钮按较窄侧栏宽度计算，桌面仍为 `0×0`（`display: none`）。

本次没有修改母组件源码或覆盖内部 CSS；通过公开 props 宿主适配解决平台中的桌面侧栏操作入口，并在证据中保留上游按钮诊断，不将其表述为上游按钮已修复。

## 验证证据

- 一致性备份中的精确三资产重新准入：`tuffui/ai-chat` 21 文件、`tuffui/model-picker` 8 文件、`spectrumui/task-rows` 2 文件，内部依赖缺失均为 0。重复运行 `skippedUnchanged`，非目标记录指纹保持一致。
- `b1`（`data/phase-a-native-baseline-20261127-b1/`）：22 项检查中 21 通过、1 失败（上述上游侧栏按钮 `0×0`）。
- `b2`（`data/phase-a-native-baseline-20261127-b2/`）：接入桌面宿主侧栏适配与真实 React 导出后，53 项中 51 通过、2 失败（浅色预览与导出中 `ModelPicker` 展开列表普通文本对比度为 `1.0635:1`）。
- `b3`（`data/phase-a-native-baseline-20261127-b3/`）：补齐局部前景变量后 `verify.mjs` 57/57 通过；独立截图可读性检查 `visual-readability.mjs` 进一步检出浅色模式下 `AIChat` 缺少局部 `--background`（`1.1109:1`）及 `tokens: null` 时画布回退深底导致 `ModelPicker` 收起态半透明胶囊呈深底深字（`1.1079:1`）。
- `b4`（`data/phase-a-native-baseline-20261127-b4/`）：补齐局部 `--background` 与无 token 浅色画布回退后，统一执行桌面 `1440×1000`、手机 `390×844`、窄容器 `600px`、亮/暗预览与真实 `buildHostExport` + `checkHostExport` React 导出验证，**69/69 全部通过**，零控制台错误、零运行时异常、零移动端横向溢出：
  - 浅色预览与导出：`ModelPicker` 列表主文本 `11.27:1`、次级表头 `7.73:1`、收起态胶囊按钮 `15.01:1`；`AIChat` 主标题 `17.72:1`；`TaskRows` 标题 `15.13:1`。
  - 暗色预览与导出：`ModelPicker` 列表主文本 `13.13:1`、次级表头 `7.42:1`、收起态胶囊按钮 `16.79:1`；`AIChat` 主标题 `19.06:1`；`TaskRows` 标题 `15.61:1`。
- 全仓 `pnpm build && pnpm typecheck && pnpm test` 退出码为 `0`；Vitest 为 **64 文件、644 通过、2 跳过（opt-in）**，日志保存于 `data/phase-a-regression-final.log`。

## 安全与交付边界

- 预检仍位于租户暴露配额检查之后；公开错误只包含组件标识、原因分类和缺失数量，不含私有路径或源码。
- 未改变 SDK/Plane A 零源码边界、许可导出门禁、AST 脱敏、编译解析白名单或预览隔离规则。
- 原生可见性由母组件内容决定，移除母组件 DOM 后徽标降为 `Native · 2`，不会因宿主侧栏开关包装层误判为原生成功；编译回执仍如实标注 `runtimeVerification: "not-performed"`。
- React 导出验证覆盖真实 `buildHostExport` 产物与 `checkHostExport` 编译门禁及浏览器交互，不等同于已鉴权 HTTP 导出接口交付或外部客户独立 `npm install` 工程验收。
- 本轮只读写隔离 SQLite 备份，未修改正式 `data/registry.sqlite`、`style-library` 母源码或 staging/index，未执行 git 暂存或提交，也未向本地 `8788` 服务重启部署或发起付费模型调用。
- 正式库切换严格策略前，须另行对正式 `data/registry.sqlite` 执行经批准的三组件精确准入更新。

## 尚未解决的生产数据限制（Phase B 范围）

浏览器交互样例使用明确标注的 fixture props（`default.html` 已单独验证生产默认 props 同样完成 3/3 原生挂载）。当前通用生产默认占位数据仍缺少可读消息正文、合法 ISO 日期、匹配的 context 总额及任务说明，也不包含会话发送后的状态引擎。

因此，Phase A 证明的是三组件原生依赖闭包、主题对比度、宿主侧栏适配、预览与 React 导出的组件级真实性基线已达标；完整“知行 · Agent 工作台”业务生成质量仍需进入 Phase B 完成数据适配与状态绑定后再通过原始公开请求路径验收。
