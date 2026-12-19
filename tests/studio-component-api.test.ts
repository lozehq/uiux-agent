import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  createStudioApp,
  isComponentCode,
  type CompleteComponentCodeBundle,
  type ComponentIndexResult,
  type TagCatalogResult,
} from "@uiux-agent/studio";
import { describe, expect, it } from "vitest";

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const styleLibDir = path.join(rootDir, "style-library");

describe("OCULI Open Component Catalog & Complete Source Code API (/api/v1/*)", () => {
  const studio = createStudioApp({
    styleLibDir,
    resolveDir: path.join(rootDir, "packages/studio"),
  });

  it("1. Serves complete tag catalog with category code prefixes and source codes via GET /api/v1/tags", async () => {
    const res = await studio.app.request("/api/v1/tags");
    expect(res.status).toBe(200);
    const data = (await res.json()) as TagCatalogResult;

    expect(data.totalComponents).toBeGreaterThan(20_000);
    expect(data.totalTags).toBeGreaterThan(50);
    expect(data.tags.length).toBe(data.totalTags);
    expect(data.categories.length).toBeGreaterThanOrEqual(18);
    expect(data.sources.length).toBeGreaterThanOrEqual(80);

    // Every category prefix must be unique and non-empty
    const prefixes = data.categories.map((c) => c.codePrefix);
    expect(new Set(prefixes).size).toBe(prefixes.length);
    expect(data.categories.find((c) => c.id === "buttons-controls")?.codePrefix).toBe("BTN");
    expect(data.categories.find((c) => c.id === "ai-agent")?.codePrefix).toBe("AI");
    expect(data.sources.find((s) => s.id === "shadcn")?.codePrefix).toBe("SHADCN");
  });

  it("2. Returns ALL components with unique <CAT>-<SOURCE>-<NNNN> codes and tags via GET /api/v1/components?all=1", async () => {
    const res = await studio.app.request("/api/v1/components?all=1");
    expect(res.status).toBe(200);
    const data = (await res.json()) as ComponentIndexResult;

    expect(data.total).toBeGreaterThan(20_000);
    expect(data.returned).toBe(data.total);
    expect(data.items.length).toBe(data.total);
    expect(data.hasMore).toBe(false);
    expect(data.nextCursor).toBeNull();

    const codeSet = new Set<string>();
    for (const item of data.items) {
      expect(isComponentCode(item.code), `valid code ${item.code}`).toBe(true);
      codeSet.add(item.code);
      expect(Array.isArray(item.tags)).toBe(true);
      expect(item.tags.length).toBeGreaterThan(0);
      expect(item.codeUrl).toBe(`/api/v1/components/${encodeURIComponent(item.code)}/code`);
    }
    // 100% unique codes across the entire catalog
    expect(codeSet.size).toBe(data.total);
  });

  it("3. Supports cursor pagination, code prefix filtering, multi-tag filtering (all/any), and exact code search", async () => {
    // Cursor pagination
    const p1Res = await studio.app.request("/api/v1/components?limit=25");
    expect(p1Res.status).toBe(200);
    const p1 = (await p1Res.json()) as ComponentIndexResult;
    expect(p1.returned).toBe(25);
    expect(p1.hasMore).toBe(true);
    expect(p1.nextCursor).toBe("25");

    const p2Res = await studio.app.request(`/api/v1/components?limit=25&cursor=${p1.nextCursor}`);
    expect(p2Res.status).toBe(200);
    const p2 = (await p2Res.json()) as ComponentIndexResult;
    expect(p2.returned).toBe(25);
    expect(p2.offset).toBe(25);
    expect(p2.items[0]!.code).not.toBe(p1.items[0]!.code);

    // Code prefix filtering
    const btnShadcnRes = await studio.app.request("/api/v1/components?code=BTN-SHADCN-&limit=100");
    expect(btnShadcnRes.status).toBe(200);
    const btnShadcn = (await btnShadcnRes.json()) as ComponentIndexResult;
    expect(btnShadcn.total).toBeGreaterThan(0);
    for (const item of btnShadcn.items) {
      expect(item.code.startsWith("BTN-SHADCN-")).toBe(true);
      expect(item.category).toBe("buttons-controls");
      expect(item.sourceId).toBe("shadcn");
    }

    // Exact code search via `q` (works in both /api/v1/components and Studio UI /api/components)
    const sampleCode = btnShadcn.items[0]!.code;
    const byQRes = await studio.app.request(`/api/components?q=${encodeURIComponent(sampleCode)}`);
    expect(byQRes.status).toBe(200);
    const byQ = (await byQRes.json()) as { total: number; items: Array<{ code: string; id: string }> };
    expect(byQ.total).toBe(1);
    expect(byQ.items[0]!.code).toBe(sampleCode);

    // Multi-tag AND vs OR filtering
    const andRes = await studio.app.request(
      `/api/v1/components?tag=${encodeURIComponent("按钮,开关控制")}&tagMode=all&limit=20`,
    );
    expect(andRes.status).toBe(200);
    const andData = (await andRes.json()) as ComponentIndexResult;
    expect(andData.total).toBeGreaterThan(0);
    for (const item of andData.items) {
      expect(item.tags).toContain("按钮");
      expect(item.tags).toContain("开关控制");
    }

    const orRes = await studio.app.request(
      `/api/v1/components?tag=${encodeURIComponent("按钮,图标")}&tagMode=any&limit=20`,
    );
    expect(orRes.status).toBe(200);
    const orData = (await orRes.json()) as ComponentIndexResult;
    expect(orData.total).toBeGreaterThan(andData.total);
    for (const item of orData.items) {
      expect(item.tags.includes("按钮") || item.tags.includes("图标")).toBe(true);
    }
  });

  it("4. Returns complete runnable component code package (source + internal deps + demo + installCommand) by code or ID", async () => {
    const rec = studio.catalog.getComponentRecord("shadcn/accordion");
    expect(rec).not.toBeNull();
    expect(rec!.code).toMatch(/^UI-SHADCN-\d{4}$/);

    // Metadata lookup by code (case-insensitive)
    const metaRes = await studio.app.request(`/api/v1/components/${rec!.code.toLowerCase()}`);
    expect(metaRes.status).toBe(200);
    const meta = (await metaRes.json()) as { code: string; id: string; codeUrl: string };
    expect(meta.code).toBe(rec!.code);
    expect(meta.id).toBe("shadcn/accordion");

    // Full runnable code package by code
    const codeRes = await studio.app.request(`/api/v1/components/${rec!.code}/code`);
    expect(codeRes.status).toBe(200);
    const bundle = (await codeRes.json()) as CompleteComponentCodeBundle;
    expect(bundle.code).toBe(rec!.code);
    expect(bundle.id).toBe("shadcn/accordion");
    expect(bundle.entryFile).toBeTruthy();
    expect(bundle.sourceFiles.length).toBeGreaterThan(0);
    expect(bundle.sourceFiles[0]!.content.length).toBeGreaterThan(50);
    expect(bundle.dependencies.length).toBeGreaterThan(0);
    expect(bundle.installCommand).toMatch(/^pnpm add /);
    // Standard `cn` helper automatically bundled when imported
    expect(bundle.dependencyFiles.some((f) => f.originalPath === "lib/cn.ts")).toBe(true);
    expect(bundle.dependencies).toContain("clsx");
    expect(bundle.dependencies).toContain("tailwind-merge");
    expect(bundle.totalFiles).toBe(
      bundle.sourceFiles.length + bundle.dependencyFiles.length + bundle.demoFiles.length,
    );
    expect(bundle.totalBytes).toBeGreaterThan(0);

    // Multi-component block resolves nested same-source sibling UI primitives recursively
    const dashRes = await studio.app.request("/api/v1/components/shadcn/dashboard-01/code");
    expect(dashRes.status).toBe(200);
    const dash = (await dashRes.json()) as CompleteComponentCodeBundle;
    expect(dash.dependencyFiles.length).toBeGreaterThanOrEqual(5);
    expect(dash.dependencyFiles.some((f) => f.originalPath.includes("sidebar.tsx"))).toBe(true);

    // Same bundle accessible by sourceId/slug + includeDeps=0 / includeDemo=0 toggles
    const slimRes = await studio.app.request(
      "/api/v1/components/shadcn/accordion/code?includeDeps=0&includeDemo=0",
    );
    expect(slimRes.status).toBe(200);
    const slim = (await slimRes.json()) as CompleteComponentCodeBundle;
    expect(slim.code).toBe(rec!.code);
    expect(slim.dependencyFiles).toEqual([]);
    expect(slim.demoFiles).toEqual([]);
    expect(slim.sourceFiles.length).toBe(bundle.sourceFiles.length);

    // Missing code returns 404
    const missingRes = await studio.app.request("/api/v1/components/BTN-NONEXISTENT-9999/code");
    expect(missingRes.status).toBe(404);
  });

  it("5. Supports batch code retrieval via POST /api/v1/components/code/batch and validates input", async () => {
    const c1 = studio.catalog.getComponentRecord("shadcn/button")!;
    const c2 = studio.catalog.getComponentRecord("magicui/shimmer-button")!;

    const batchRes = await studio.app.request("/api/v1/components/code/batch", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        codes: [c1.code, c2.id, "BTN-MISSING-9999", c1.code],
      }),
    });
    expect(batchRes.status).toBe(200);
    const batch = (await batchRes.json()) as {
      requested: number;
      found: number;
      missing: string[];
      items: CompleteComponentCodeBundle[];
    };

    expect(batch.requested).toBe(3); // deduplicated
    expect(batch.found).toBe(2);
    expect(batch.missing).toEqual(["BTN-MISSING-9999"]);
    expect(batch.items.map((x) => x.id)).toEqual(["shadcn/button", "magicui/shimmer-button"]);
    expect(batch.items[0]!.sourceFiles.length).toBeGreaterThan(0);
    expect(batch.items[1]!.sourceFiles.length).toBeGreaterThan(0);

    // Empty or oversized batch returns 400
    const badRes = await studio.app.request("/api/v1/components/code/batch", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ codes: [] }),
    });
    expect(badRes.status).toBe(400);
  });

  it("6. Protects /api/v1/* with STUDIO_ACCESS_TOKEN (Bearer) when configured", async () => {
    const protectedStudio = createStudioApp({
      styleLibDir,
      resolveDir: path.join(rootDir, "packages/studio"),
      accessToken: "test-studio-secret-token",
    });

    const unauth = await protectedStudio.app.request("/api/v1/components?limit=5");
    expect(unauth.status).toBe(401);

    const auth = await protectedStudio.app.request("/api/v1/components?limit=5", {
      headers: { Authorization: "Bearer test-studio-secret-token" },
    });
    expect(auth.status).toBe(200);
    const body = (await auth.json()) as ComponentIndexResult;
    expect(body.items.length).toBe(5);
  });
});
