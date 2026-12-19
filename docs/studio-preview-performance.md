# Studio 预览加载性能：调研与实施建议

2026-11-23 · 本文记录基准与待实施方案，不把建议当成已测得的提速。目标是缩短**画廊首个真实预览可见**和**点击检视到组件可操作**的时间，保留上游样式、原有交互及私库隔离。

## 实测瓶颈

- 每个预览 iframe 当前请求同一份 **287,414 字节（约 281 KiB，未压缩）** 的 Tailwind 浏览器编译器。缓存可以去掉重复传输，不能省掉每个文档里的初始化、类名扫描和 CSS 构建。
- 本机 Chromium 的直达预览各跑 3 次，未统一清除浏览器或服务端缓存。该小样本只用于定位开销分布，不代表远程用户的实际加载速度：

  | 预览 | HTML 响应读完中位数 | 首次内容绘制中位数（FCP） |
  | :--- | ---: | ---: |
  | shadcn Base Vega Accordion | 约 5 ms | 220 ms |
  | coss UI Composer 13 | 约 5 ms | 308 ms |
  | Vue Elastic Kanban | 约 14 ms | 176 ms |

- FCP 是浏览器首次绘制内容，不是组件可操作指标；上表也不能把 HTML 响应之后的时间全部归因于 Tailwind。ESM 网络依赖、模块执行、布局、组件初始化同样影响结果。goopUI 的固定 `@goopui/core` 运行时此前请求失败；已从私库原始实现编译，React 和 Vue 按钮均可渲染并执行动画，不再请求该 CDN 包。
- 画廊已有 `IntersectionObserver` 和 `loading="lazy"`，缺的是同时启动数的约束和高低优先次序。React 现有内存缓存保留成功的编译结果，但相同的首次请求可能同时编译；Vue 与 HTML 还没有同类结果缓存。

## 推荐方案（按顺序）

1. **稳定原版预览直接使用预编译 CSS。** 用锁定版本的 Tailwind v4 编译器扫描实际模块闭包、预览 fixture 与画布 HTML，生成该资产所需 CSS。缓存键包括解析后的源码闭包、主题、预览模式和编译器版本。先给静态类名可验证的预览启用；依赖运行时拼接类名或改码沙盒的预览继续使用浏览器编译器。不能让未审计的 CSS `@import`、`@plugin` 或配置触发宿主文件读取、网络或 Node 执行；服务端只能使用显式白名单的样式资源和虚拟输入。
2. **按意图调度实时 iframe，点击优先。** 保留首屏和附近滚动项自动预览，以可见性和与视口的距离排序，限制低优先级 iframe 同时加载数。点击「加载预览」或打开检视器不排自动预览队列。只允许匹配该 iframe 来源的挂载／失败消息结算，并用超时释放队列名额。尺寸预留，不把空白截图当成预览成功。
3. **按编译产物指纹复用依赖。** 同一构建键共享在途 Promise，结果按总字节和条目数淘汰，目录重载使旧产物失效。为实测存在加载瀑布的共享公共模块分包并按内容指纹缓存；仅在目标 iframe 内少量 `modulepreload` 经测试能提速的模块，不全量预载，不把私有预览 HTML 或组件源码放进公共缓存。

不用 Speculation Rules 为整页画廊预渲染 iframe。Chrome 的预取／预渲染优化主要面向下一次页面导航，子 frame 的规则不会自动生效；`prerender_until_script` 是针对页面导航的实验方向。也不以 Web Worker 运行整个预览，React/Vue 组件仍需要真实 DOM 和隔离边界。

## 第一阶段改动范围与验收

- 内部 HTML 预览路径 `GET /preview/:sourceId/:slug` 不改入参，不改 Plane A、SDK 或鉴权。仅对命中的静态候选输出等效 CSS，可选在内部响应暴露 `Server-Timing` 的 `lookup`、`compile` 和 `css` 阶段时长，不带路径、组件源码或用户标识。沿用 CSP、`sandbox` 和私有缓存策略。
- 文件范围：`packages/studio/src/preview-compiler.ts`、`packages/studio/src/app.ts`、独立的预览样式编译模块及对应 `tests/`；若需扫描器，只加入 Studio 的锁定依赖。画廊调度是后续独立改动，位于 `packages/studio/src/studio-ui.ts`。
- 测试优先：静态含暗色／任意值的 fixture 输出正确 CSS，动态类名保留回退；锁定编译器不能解析宿主文件、插件或未允许样式；并发同键只编译一次，目录重载失效；现有 CSP、iframe 标志与公开检索零源码回归用例继续通过。
- 浏览器验收：同机、同浏览器与固定样本对照冷／热缓存各次运行；记录点开到内容可见、真实交互就绪的 p50/p95，以及 FCP、长任务、请求数和字节数。覆盖 React、Vue、HTML/CSS，以及浅色／深色、弹窗 Portal、输入和动效。只有实际测得改善才扩大启用范围。

## 参考资料

- [Tailwind CSS · Play CDN 仅用于开发](https://tailwindcss.com/docs/installation/play-cdn) · [静态检测和动态类名限制](https://tailwindcss.com/docs/detecting-classes-in-source-files) · [4.3.5 浏览器编译器实现](https://github.com/tailwindlabs/tailwindcss/blob/v4.3.5/packages/%40tailwindcss-browser/src/index.ts)
- [web.dev · iframe 懒加载](https://web.dev/articles/iframe-lazy-loading) · [MDN · modulepreload](https://developer.mozilla.org/en-US/docs/Web/HTML/Reference/Attributes/rel/modulepreload)
- [Chrome · Speculation Rules 的预取／预渲染范围](https://developer.chrome.com/docs/web-platform/prerender-pages/) · [Chrome · prerender_until_script](https://developer.chrome.com/blog/prerender-until-script-origin-trial)
- [MDN · Server-Timing](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Server-Timing) · [Chrome · Web 性能指南](https://developer.chrome.com/docs/modern-web-guidance/guides/performance/performance)
