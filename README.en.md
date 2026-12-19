# UIUX-Agent · OCULI

[简体中文](./README.md) | **English**

[![License: MIT](https://img.shields.io/badge/License-MIT-black.svg)](./LICENSE)
[![Node.js >= 24](https://img.shields.io/badge/Node.js-%3E%3D24-339933.svg)](https://nodejs.org/)
[![pnpm 10](https://img.shields.io/badge/pnpm-10.18.0-F69220.svg)](https://pnpm.io/)
[![CI](https://github.com/lozehq/uiux-agent/actions/workflows/ci.yml/badge.svg)](https://github.com/lozehq/uiux-agent/actions/workflows/ci.yml)

An open-source **UI component hub, sandboxed live preview workbench (OCULI Studio), stateless MCP server, and dual-plane anti-leak UI synthesis platform** built for AI agents and frontend engineers.

![OCULI Studio Opening Showcase Wall](./docs/images/hero-opening.png)

> The full local catalog indexes **85 open-source registries / 20,749 entries** (**13,719** renderable gallery items after filtering helpers/hooks/fonts). The [v0.1.0 permissive Release archive](https://github.com/lozehq/uiux-agent/releases/tag/v0.1.0) ships **77 libraries / 17,946 entries**.

---

## Screenshots

| Infinite Masonry · Swiss Porcelain | Split View · Dark Mode |
| :---: | :---: |
| ![Infinite Masonry Gallery with Sticky Rail](./docs/images/gallery-porcelain.png) | ![Split View Continuous Browser](./docs/images/gallery-split-dark.png) |
| **18 Semantic Categories & 85 Libraries Atlas** | **3D Concave Arc Gallery** |
| ![Category and Library Atlas](./docs/images/category-atlas.png) | ![3D Concave Arc Gallery](./docs/images/gallery-arc3d.png) |

### Component Inspector (Live Preview / Source / Sandbox / `← →` Stepping)

![OCULI Component Inspector Modal](./docs/images/inspector-modal.png)

---

This MIT-licensed monorepo ships two complementary systems:

1. **OCULI Studio (`@uiux-agent/studio`)**: Self-hostable multi-framework (React / Vue / HTML+CSS) component gallery, isolated live preview compiler, open catalog & complete source code API (`/api/v1/*`), stateless Streamable HTTP MCP endpoint (`/mcp`), and cookie-free first-party analytics (`/admin/analytics`).
2. **UIUX-Agent Cloud Platform (`@uiux-agent/schema`, `core`, `ingest`, `composer`, `server`, `sdk`)**: A strictly layered, dual-plane service separating zero-source Plane A discovery from private Plane B synthesis, compilation, quality gates (G1/G2), HMAC-signed previews, and AST-sanitized exports.

---

## Highlights

### OCULI Studio (Gallery + Open API + MCP)
- **Continuous browsing without pagination jumps**:
  - **Infinite Scroll Masonry** with offscreen `iframe` eviction so hundreds of cards stay responsive.
  - **Split View**: Zero-`iframe` scrollable catalog list on the left paired with a persistent live interactive stage on the right — step through components with `↑ / ↓` (`J / K`), toggle between live preview and source code, switch responsive viewports (full / tablet / mobile), and copy codes or full source in one click.
  - **3D Arc Gallery**, **sticky filter rail**, and **`← / →` stepping** inside the Inspector modal.
- **Fast & strictly isolated previews**:
  - Every preview `<iframe>` enforces `sandbox="allow-scripts"` only (never `allow-same-origin` or `allow-forms`).
  - **Build-time `lucide-react` tree-shaking** inlines only the icons each component imports instead of pulling the 620 KB full icon vendor bundle.
  - **Parent-cached Tailwind v4 browser runtime** (`?v=v5`, `immutable`) injected via `srcdoc` with an origin-scoped CSP `<meta>` tag, bypassing Chromium opaque-origin HTTP cache partitioning.
  - Bounded 3-way viewport-centered loading queue + server-side `esbuild` compile deduplication.
- **Open Catalog API (`/api/v1/*`) & Stateless MCP (`/mcp`)**:
  - Deterministic unique codes (`<CAT>-<SOURCE>-<NNNN>`, e.g. `UI-SHADCN-0001`).
  - Search by keyword, code, tag, category, library, or framework; fetch complete runnable source packages with dependency closure diagnostics.
  - Built-in stateless Streamable HTTP MCP server exposing 4 read-only tools for Claude Code, Cursor, Antigravity, and other MCP clients.
- **Cookie-free Analytics (`/admin/analytics`)**: Built-in SQLite traffic and component usage dashboard gated behind `STUDIO_ADMIN_KEY`.

### UIUX-Agent Cloud Platform
- **Plane A (Zero Mother Source)**: `GET /v1/taxonomy`, `POST /v1/capabilities/search` (bilingual SQLite FTS5 + BM25 / optional vector RRF), `GET /v1/tokens`, persistent rate limits, and unique-component exposure caps.
- **Plane B (Private Synthesis & Gates)**: Virtual-filesystem `esbuild` bundling, output-side leak gate, G1 compile + G2 static scan gates, native host-stack mounting verification (`hostStack`), HMAC-signed Level-1 hosted previews (`/v1/previews/:id`), and AST-cleaned license-checked Level-2 exports.
- **Zero-source Client SDK (`@uiux-agent/sdk`)** & self-describing OpenAPI (`/openapi.json`, `/v1/bootstrap`).

---

## Architecture Overview

![UIUX-Agent 4-Layer Dual-Plane Architecture](./docs/final-product-architecture-v4.png)

## Monorepo Layout

| Package / Dir | Responsibility |
| :--- | :--- |
| `packages/schema` | Shared Zod contracts and semantic error prefixes (`ERR_GW_*` .. `ERR_INGEST_*`) |
| `packages/sdk` | Zero-source client SDK & agent tool adapters |
| `packages/core` | SQLite storage, Plane A hybrid retrieval, sessions / UI IR, anti-leak guards |
| `packages/ingest` | Offline multi-framework AST ingestion, dependency closure & license checks |
| `packages/composer` | Plane A planning, Plane B synthesis, G1/G2 quality gates & sanitized export |
| `packages/server` | Multi-tenant Hono API gateway (`/v1/*`), previews, OpenAPI & admin routes |
| `packages/studio` | OCULI Studio gallery, preview compiler, `/api/v1/*`, `/mcp`, `/admin/analytics` |
| `fixtures/` | 5 MIT-licensed demo components & design tokens |
| `scripts/` | Registry sync, permissive archive export, coding, vendor prebuild & audit scripts |
| `docs/` | Architecture notes, API onboarding, Studio guide & `docs/specs/` (01–19) |
| `tests/` | Unit, isolation, security & integration Vitest suites |

---

## Quick Start

### Prerequisites
- Node.js **`>= 24.0.0`** (uses built-in `node:sqlite`)
- `pnpm@10.18.0`

### 1. Install & Build

```bash
git clone https://github.com/lozehq/uiux-agent.git
cd uiux-agent
pnpm install
pnpm build && pnpm typecheck
```

### 2. Run UIUX-Agent Cloud API (Offline Deterministic Demo)

```bash
cp .env.example .env
pnpm ingest:demo
UIUX_COMPOSER_MODE=deterministic pnpm dev:server
```

Default URL: `http://127.0.0.1:8787`. See [`docs/api-connect.md`](./docs/api-connect.md) for the HTTP & OpenAPI protocol.

> For LLM-powered synthesis, configure `ANTHROPIC_API_KEY` (and optional `ANTHROPIC_BASE_URL` / `UIUX_MODEL`). Outside loopback or with `NODE_ENV=production`, explicit `UIUX_SIGNING_SECRET`, `UIUX_ADMIN_KEY`, and `UIUX_TENANT_KEYS_JSON` are mandatory — default development keys are rejected at startup.

### 3. Run OCULI Studio (Gallery + `/api/v1/*` + `/mcp`)

Third-party component sources (`style-library/`) are **not committed to Git**. Populate them using either option:

```bash
# Option A: Download the license-cleared permissive archive from GitHub Releases (77 libs / 17,946 entries) and extract `./style-library` into the repo root
# Option B: Sync upstream registries directly
pnpm sync:styles

# Start Studio (default http://127.0.0.1:3100)
pnpm dev:studio
```

When exposing Studio publicly, set `STUDIO_PUBLIC_MODE=1` and a strong `STUDIO_ADMIN_KEY` to protect `/admin/*`, `/api/admin/*`, `/traces*`, and `/api/sync/reload`.

---

## Open API & MCP Integration

### REST API (`/api/v1/*`)
- `GET /api/v1/tags` — Taxonomy, category prefixes, library & framework counts
- `GET /api/v1/components` — Search/paginate index (`q`, `code`, `tag`, `category`, `source`, `framework`, `limit`, `offset`, `all=1`)
- `GET /api/v1/components/:codeOrId/code` — Complete source bundle with dependency closure diagnostics
- `POST /api/v1/components/code/batch` — Batch fetch up to 50 components (12 MB cap per response)

### MCP Client Config (`/mcp`)
Stateless Streamable HTTP MCP server exposing `oculi_list_taxonomy`, `oculi_search_components`, `oculi_get_component_code`, and `oculi_get_components_batch`:

```json
{
  "mcpServers": {
    "oculi": {
      "url": "https://your-studio-domain.example.com/mcp"
    }
  }
}
```

```bash
claude mcp add --transport http oculi https://your-studio-domain.example.com/mcp
```

---

## Third-Party Component Licensing

Repository source code is licensed under the **[MIT License](./LICENSE)**. For the **85 external component registries (20,749 entries)** indexed by `style-library/`:

- Zero third-party component source files are stored in Git.
- `pnpm export:permissive-styles` builds a self-contained offline archive restricted strictly to **77 permissive libraries (17,946 entries)** (`MIT`, `Apache-2.0`, MIT-scoped source sets, and MIT `uiux-native` fixtures), preserving upstream `LICENSE.upstream.txt` files.
- **8 non-OSI / restricted / unverified registries (2,803 entries)** (including Commons Clause libraries `reactbits` and `animate-ui`, `transitions-dev`, `aceternity`, and unverified Open Registry sources) are excluded from the release archive. See [`THIRD_PARTY_NOTICES.md`](./THIRD_PARTY_NOTICES.md) for the full audit table.

---

## Security & Contributing

- Security policy & vulnerability reporting: [`SECURITY.md`](./SECURITY.md)
- Contributing & architecture rules: [`CONTRIBUTING.md`](./CONTRIBUTING.md) · [`AGENTS.md`](./AGENTS.md)
- Code of Conduct: [`CODE_OF_CONDUCT.md`](./CODE_OF_CONDUCT.md)
- Third-party notices: [`THIRD_PARTY_NOTICES.md`](./THIRD_PARTY_NOTICES.md)

## License

[MIT](./LICENSE) © 2026 lozehq and UIUX-Agent / OCULI contributors.
