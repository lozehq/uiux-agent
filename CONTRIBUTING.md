# Contributing to UIUX-Agent / OCULI

Thank you for your interest in contributing! This repository contains both:

- **UIUX-Agent Cloud Platform** (`@uiux-agent/schema`, `core`, `ingest`, `composer`, `server`, `sdk`) — dual-plane anti-leak component hub and synthesis engine.
- **OCULI Studio** (`@uiux-agent/studio`) — visual component gallery, live sandboxed previewer, open catalog API (`/api/v1/*`), MCP endpoint (`/mcp`), and first-party analytics dashboard.

## Prerequisites

- Node.js `>= 24.0.0`
- `pnpm@10.18.0` (`corepack enable && corepack prepare pnpm@10.18.0 --activate`)

## Local Setup

```bash
pnpm install
pnpm typecheck
pnpm build
pnpm test
```

Seed the local demo registry (zero API key required):

```bash
pnpm ingest:demo
UIUX_COMPOSER_MODE=deterministic pnpm dev:server
```

Run OCULI Studio locally (with optional synced `style-library/`):

```bash
# Option A: download the license-cleared permissive archive from GitHub Releases and extract to ./style-library
# Option B: sync upstream registries locally
pnpm sync:styles

pnpm dev:studio
```

## Architecture & Module Boundaries

Cross-package communication must go through `@uiux-agent/schema` contracts. Do not create circular dependencies or cross-layer shortcuts:

| Package | Responsibility | Allowed Internal Deps |
| :--- | :--- | :--- |
| `packages/schema` | Shared Zod contracts and semantic error codes | None |
| `packages/sdk` | Zero-source client SDK and agent tool adapters | `schema` |
| `packages/core` | SQLite storage, Plane A retrieval, sessions/UI IR, anti-leak guards | `schema` |
| `packages/ingest` | Offline AST ingestion, dependency closure, license checks | `schema`, `core` |
| `packages/composer` | Plane A planning, Plane B synthesis, quality gates (G1/G2) | `schema`, `core` |
| `packages/server` | Multi-tenant HTTP API (`/v1/*`), hosted preview, export, admin | `schema`, `core`, `composer` |
| `packages/studio` | OCULI Studio gallery, sandboxed previewer, `/api/v1/*`, `/mcp` | `schema`, `core`, `composer` |

See [`AGENTS.md`](./AGENTS.md) for detailed module error prefixes (`ERR_GW_*`, `ERR_IR_*`, `ERR_DISC_*`, `ERR_PLAN_*`, `ERR_SYNTH_*`, `ERR_GATE_*`, `ERR_PREV_*`, `ERR_EXP_*`, `ERR_DATA_*`, `ERR_INGEST_*`) and security rules.

## Security & Licensing Rules for Pull Requests

1. **Zero secrets or production endpoints**: Never commit `.env` files, API keys, SSH configs, server IPs, or `*.sqlite` databases.
2. **Respect third-party licenses**: Do **not** commit third-party component source code into Git. If adding a new registry to `scripts/sync-style-library.mjs`, record its exact license and upstream repository/revision in `THIRD_PARTY_NOTICES.md`.
3. **Preview isolation**: Preview `<iframe>` elements must keep `sandbox="allow-scripts"` only — never add `allow-same-origin` or `allow-forms`.
4. **Tests first**: Add or update Vitest tests under `tests/` for bug fixes and new features. Do not write tests that depend on live external internet access.
5. **Checks before PR**: Ensure `pnpm typecheck`, `pnpm build`, and `pnpm test` all pass.

## License

By contributing, you agree that your contributions will be licensed under the [MIT License](./LICENSE).
