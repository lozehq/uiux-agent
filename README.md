# UIUX-Agent · OCULI

**简体中文** | [English](./README.en.md)

[![License: MIT](https://img.shields.io/badge/License-MIT-black.svg)](./LICENSE)
[![Node.js >= 24](https://img.shields.io/badge/Node.js-%3E%3D24-339933.svg)](https://nodejs.org/)
[![pnpm 10](https://img.shields.io/badge/pnpm-10.18.0-F69220.svg)](https://pnpm.io/)
[![CI](https://github.com/lozehq/uiux-agent/actions/workflows/ci.yml/badge.svg)](https://github.com/lozehq/uiux-agent/actions/workflows/ci.yml)

面向任意 AI Agent 与开发者的**开源 UI 组件中枢、实时沙箱预览工作台（OCULI Studio）、无状态 MCP 服务与双平面防泄露 UI 合成平台**。

![OCULI Studio 开屏交互画廊](./docs/images/hero-opening.png)

> 完整目录收录 **85 个开源组件库 / 20,749 条资产**（画廊过滤字体/Hook/支持模块后展示 **13,719 项**）；[v0.1.0 Release 宽松许可离线包](https://github.com/lozehq/uiux-agent/releases/tag/v0.1.0)提供 **77 个库 / 17,946 条目**。

---

## 界面预览

| 瀑布流无限滚动 · 瑞士瓷白 | 双栏速览（Split View）· 深色 |
| :---: | :---: |
| ![瀑布流无限滚动与吸顶筛选栏](./docs/images/gallery-porcelain.png) | ![双栏速览模式](./docs/images/gallery-split-dark.png) |
| **18 大语义分类与 85 库总览（Atlas）** | **3D 弧形画廊** |
| ![全部分类与开源组件库总览](./docs/images/category-atlas.png) | ![3D 弧形画廊](./docs/images/gallery-arc3d.png) |

### 组件检视器（实时预览 / 完整源码 / 改码沙盒 / `← →` 连续浏览）

![OCULI 组件检视器弹窗](./docs/images/inspector-modal.png)

---

本仓库完整开源以下两大子系统（MIT 协议）：

1. **OCULI Studio (`@uiux-agent/studio`)**：可自托管的多框架（React / Vue / HTML+CSS）可视化组件画廊、隔离实时编译预览器、开放目录与完整取码 API（`/api/v1/*`）、无状态 Streamable HTTP MCP 服务端（`/mcp`），以及免 Cookie 第一方流量统计后台（`/admin/analytics`）。
2. **UIUX-Agent Cloud Platform (`@uiux-agent/schema`, `core`, `ingest`, `composer`, `server`, `sdk`)**：严格四层解耦、双平面物理隔离（Plane A 零母源码检索 + Plane B 私密合成与质量门禁 G1/G2）的云端 UI 合成引擎、Hono 网关与零源码客户端 SDK。

---

## 核心特性

### OCULI Studio（可视化组件库 + API + MCP）
- **无翻页连续浏览体验**：
  - **瀑布流无限滚动**：滚动到底部自动加载下一批，配合视口外 `iframe` 自动卸载回收，连续浏览不卡顿。
  - **双栏速览（Split View）**：左栏 0 `iframe` 极轻目录，右栏常驻交互大舞台，支持 `↑ / ↓`（或 `J / K`）连续切换、「实时舞台 / 快速看码」切换、视口宽度预览（填满 / 平板 / 手机）与一键复制源码/编号。
  - **3D 弧形画廊 & 吸顶筛选条 & 检视器连看**：搜索、标签、分类、来源库筛选条常驻顶部；检视器弹窗支持 `← / →` 连续浏览上/下一个组件。
- **沙箱隔离与极速渲染**：
  - 预览 `<iframe>` 强制仅启用 `sandbox="allow-scripts"`（严禁 `allow-same-origin` / `allow-forms`）。
  - 编译时自动对静态 `lucide-react` 命名导入做 **Tree-Shaking 按需内联**，跳过 620 KB 全量图标包。
  - 父页面单次强缓存 `tailwindcss-browser.js?v=v5` 并通过带源限定 CSP `<meta>` 的 `srcdoc` 注入，避免 Chrome 不透明源缓存分区导致同屏重复下载。
  - 前端最多 3 路视口中心优先并发队列 + 服务端 `esbuild` 并发闸门与请求去重。
- **开放组件 API（`/api/v1/*`）与无状态 MCP（`/mcp`）**：
  - 每个组件分配唯一确定性编号（`<CAT>-<SOURCE>-<NNNN>`，如 `UI-SHADCN-0001`）。
  - 支持分类/标签总览、关键词/编号检索、单组件完整源码与依赖闭包拉取，以及带字节上限和事件循环让出的批量取码接口。
  - 内置无状态 Streamable HTTP MCP 服务端，可直接接入 Claude Code、Cursor、Antigravity 等 MCP 客户端。
- **第一方隐私友好流量后台（`/admin/analytics`）**：内置 SQLite 统计，无 Cookie，仅管理面鉴权可见。

### UIUX-Agent Cloud Platform（双平面防泄露合成引擎）
- **Plane A（零母源码发现平面）**：`GET /v1/taxonomy`、`POST /v1/capabilities/search`（中英双语 SQLite FTS5 + BM25 / 可选向量 RRF 融合）、`GET /v1/tokens`、防枚举与每小时唯一组件暴露上限（持久化于 SQLite）。
- **Plane B（私密合成与质量门禁）**：`esbuild` 虚拟文件系统打包、输出侧防泄露闸门、G1 编译校验 + G2 静态扫描、宿主技术栈原生挂载验证（`hostStack`）、HMAC 短期签名 Level-1 托管预览（`/v1/previews/:id`）以及经 AST 清洗与许可证校验的 Level-2 受控导出。
- **零源码客户端 SDK（`@uiux-agent/sdk`）** 与自描述 OpenAPI（`/openapi.json`、`/v1/bootstrap`）。

---

## 架构总览

![UIUX-Agent 四层双平面架构图](./docs/final-product-architecture-v4.png)

## Monorepo 结构

| 包 / 目录 | 职责 |
| :--- | :--- |
| `packages/schema` | 全局共享 Zod 契约与语义错误码前缀（`ERR_GW_*` / `ERR_IR_*` / `ERR_DISC_*` / `ERR_PLAN_*` / `ERR_SYNTH_*` / `ERR_GATE_*` / `ERR_PREV_*` / `ERR_EXP_*` / `ERR_DATA_*` / `ERR_INGEST_*`） |
| `packages/sdk` | 零母源码客户端 SDK 与 Agent 工具适配器 |
| `packages/core` | SQLite 持久化、Plane A 双语混合检索、会话与 UI IR 状态机、防拖库守卫 |
| `packages/ingest` | 离线多框架（React TSX / Vue SFC / HTML+CSS）AST 入库、依赖闭包解析与许可核查 |
| `packages/composer` | Plane A 规划与 Plane B 兼容求解、合成引擎、G1/G2 质量门禁与脱敏导出 |
| `packages/server` | 多租户 Hono API 网关（`/v1/*`）、托管预览交付、OpenAPI 与管理面 |
| `packages/studio` | OCULI Studio 可视化组件库、沙箱预览编译器、`/api/v1/*`、`/mcp` 与 `/admin/analytics` |
| `fixtures/` | MIT 协议的 5 个跨框架示例组件与设计令牌 |
| `scripts/` | 组件库同步、许可筛选导出、编码分配、预构建与审计脚本 |
| `docs/` | 架构说明、API 接入文档、Studio 指南与 `docs/specs/` 设计规范 |
| `tests/` | 单元测试、安全防泄露测试、隔离测试与集成测试 |

---

## 快速开始

### 环境要求
- Node.js **`>= 24.0.0`**（使用内置 `node:sqlite`）
- `pnpm@10.18.0`

### 1. 安装与校验

```bash
git clone https://github.com/lozehq/uiux-agent.git
cd uiux-agent
pnpm install
pnpm build && pnpm typecheck
```

### 2. 启动 UIUX-Agent 云端 API（离线演示模式，无需 API Key）

```bash
cp .env.example .env
pnpm ingest:demo
UIUX_COMPOSER_MODE=deterministic pnpm dev:server
```

默认监听 `http://127.0.0.1:8787`；访问 `GET /` 查看协议发现入口，或阅读 [`docs/api-connect.md`](./docs/api-connect.md)。

> 启用模型合成时，配置 `ANTHROPIC_API_KEY`（及可选的 `ANTHROPIC_BASE_URL` / `UIUX_MODEL`）。监听非回环地址或 `NODE_ENV=production` 时，必须显式提供 `UIUX_SIGNING_SECRET`、`UIUX_ADMIN_KEY`、`UIUX_TENANT_KEYS_JSON`，严禁使用开发默认密钥。

### 3. 启动 OCULI Studio（组件画廊 + `/api/v1/*` + `/mcp`）

第三方组件源码 `style-library/` **不随 Git 仓库分发**（见下方许可说明），你可以通过两种方式准备本地组件库：

```bash
# 方式 A：从 GitHub Releases 下载已剔除非 OSI 许可的纯净离线包（77 个库 / 17,946 条目），解压到仓库根目录得到 ./style-library
# 方式 B：自行从各上游公开注册表与固定修订同步
pnpm sync:styles

# 启动 Studio（默认 http://127.0.0.1:3100）
pnpm dev:studio
```

公网托管部署时，请配置 `STUDIO_PUBLIC_MODE=1` 与强随机 `STUDIO_ADMIN_KEY`（保护 `/admin/*`、`/api/admin/*`、`/traces*`、`/api/sync/reload`）。

---

## 开放 API 与 MCP 接入

假设你的 OCULI Studio 部署在 `http://127.0.0.1:3100`（或你自己的 HTTPS 域名）：

### REST API (`/api/v1/*`)
- `GET /api/v1/tags` — 获取全部标签、分类前缀、组件库与框架统计
- `GET /api/v1/components` — 检索组件索引（支持 `q`、`code`、`tag`、`category`、`source`、`framework`、`limit`、`offset`、`all=1`）
- `GET /api/v1/components/:codeOrId/code` — 按唯一编号（如 `UI-SHADCN-0001`）获取完整源码与依赖闭包诊断
- `POST /api/v1/components/code/batch` — 批量获取组件完整源码（单次上限 50 项 / 12 MB）

### MCP 客户端配置 (`/mcp`)
无状态 Streamable HTTP MCP 服务端暴露 4 个只读工具：`oculi_list_taxonomy`、`oculi_search_components`、`oculi_get_component_code`、`oculi_get_components_batch`。

```json
{
  "mcpServers": {
    "oculi": {
      "url": "https://your-studio-domain.example.com/mcp"
    }
  }
}
```

Claude Code 一键添加：
```bash
claude mcp add --transport http oculi https://your-studio-domain.example.com/mcp
```

---

## 第三方组件库与许可合规说明

本仓库源码采用 **[MIT License](./LICENSE)**。关于 `style-library/` 中索引的 **85 个外部组件库（20,749 条目）**：

- Git 仓库本身**不包含**任何第三方组件源码。
- 使用 `pnpm export:permissive-styles` 可从本地 `style-library/` 自动筛出严格符合 **`MIT` / `Apache-2.0`** 等宽松许可的 **77 个库（17,946 条目）** 生成独立离线发布包（保留上游 `LICENSE.upstream.txt` 与校验文件）。
- 含 **Commons Clause**、定制 Snippet License、混合 Free Tier 或尚未核实再分发许可的 **8 个库（2,803 条目）**（如 `reactbits`、`animate-ui`、`transitions-dev`、`aceternity` 等）均已明确排除在发布包之外。完整逐库清单请查阅 [`THIRD_PARTY_NOTICES.md`](./THIRD_PARTY_NOTICES.md)。

---

## 文档导航

- [`docs/api-connect.md`](./docs/api-connect.md) — 仅凭 API 地址与租户 Key 接入指南
- [`docs/architecture.md`](./docs/architecture.md) — 双平面物理隔离架构说明
- [`docs/style-library-studio.md`](./docs/style-library-studio.md) — OCULI Studio 使用与架构指南
- [`docs/style-library-coverage.md`](./docs/style-library-coverage.md) — 85 个来源资产覆盖与核验范围
- [`docs/component-sources.md`](./docs/component-sources.md) — 组件来源清单说明
- [`docs/specs/`](./docs/specs/) — 分模块设计规范（01–19）
- [`AGENTS.md`](./AGENTS.md) — 分层边界、开发规范与安全红线

---

## 安全与贡献

- 漏洞报告与安全不变量：[`SECURITY.md`](./SECURITY.md)
- 贡献指南与 PR 检查清单：[`CONTRIBUTING.md`](./CONTRIBUTING.md)
- 行为准则：[`CODE_OF_CONDUCT.md`](./CODE_OF_CONDUCT.md)
- 第三方许可声明：[`THIRD_PARTY_NOTICES.md`](./THIRD_PARTY_NOTICES.md)

## License

[MIT](./LICENSE) © 2026 lozehq and UIUX-Agent / OCULI contributors.
