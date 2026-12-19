# Security Policy

## Supported Versions

Only the latest release / `main` branch currently receives security fixes.

## Reporting a Vulnerability

Please **do not** open a public GitHub issue for suspected security vulnerabilities (including preview sandbox escapes, Plane A source leaks, authentication bypasses, XSS, or path traversal).

Instead, report vulnerabilities privately via **GitHub Private Vulnerability Reporting**:

1. Open the repository **Security** tab at `https://github.com/lozehq/uiux-agent/security/advisories/new`.
2. Provide a concise description, reproduction steps, affected package/endpoint, and impact assessment.

## Core Security Invariants

If you are auditing or deploying UIUX-Agent / OCULI, keep these invariants intact:

1. **No default production secrets**: Always set explicit `UIUX_SIGNING_SECRET`, `UIUX_ADMIN_KEY`, `UIUX_TENANT_KEYS_JSON` (and `STUDIO_ADMIN_KEY` in Studio public mode) outside loopback development.
2. **Preview sandbox isolation**: Never combine `allow-scripts` and `allow-same-origin` on preview `<iframe>` elements or CSP `sandbox` directives.
3. **Zero mother-source leak in Plane A / SDK**: `@uiux-agent/sdk` and Plane A discovery routes must never return private vault source code or internal dependency trees.
4. **Bounded virtual bundling**: `esbuild` virtual builds must resolve only through explicit virtual maps / allowlists, never unrestricted `process.cwd()` disk access.
5. **Admin / public separation**: Keep `/admin/*`, `/api/admin/*`, `/traces*`, and `/api/sync/reload` strictly gated behind `STUDIO_ADMIN_KEY` when serving OCULI Studio publicly.
6. **Third-party component data**: Only redistribute license-cleared registries; `style-library/` is excluded from this MIT codebase.
