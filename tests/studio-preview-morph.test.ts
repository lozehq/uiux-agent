import path from "node:path";
import { fileURLToPath } from "node:url";
import { createStudioApp, NPM_PROXY_PREFIX } from "@uiux-agent/studio";
import { beforeAll, describe, expect, it } from "vitest";

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const styleLibDir = path.join(rootDir, "style-library");

describe("OCULI Style Library Studio", () => {
  const studio = createStudioApp({
    styleLibDir,
    resolveDir: path.join(rootDir, "packages/studio"),
  });

  beforeAll(async () => {
    await studio.ready();
  }, 30_000);

  it("1. Serves Studio Web UI with valid client-side JavaScript & local ESM vendor singletons", async () => {
    const res = await studio.app.request("/");
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain("OCULI");
    expect(html).toContain("/studio-assets/oculi-logo.png");
    expect(html).toContain("/favicon.png");
    expect(html).toContain("id=\"oculi-opening-hero\"");
    expect(html).toContain("id=\"wh-colosseum\"");
    expect(html).toContain("id=\"wh-colo-diorama\"");
    expect(html).toContain("id=\"wh-portal-card\"");
    expect(html).toContain("colo-hitbox");
    expect(html).toContain("colo-pedestal");
    expect(html).not.toContain("id=\"wh-colo-nodes\"");
    expect(html).not.toContain("id=\"wh-pause\"");
    expect(html).not.toContain("id=\"wh-center\"");
    expect(html).toContain("/studio-assets/hero/colosseum-facade-mask.png");
    expect(html).toContain("/studio-assets/hero/pedestal-column.png");
    expect(html).toContain("class=\"wh-world\"");
    expect(html).toContain("class=\"wh-book\"");
    expect(html).toContain("wh-mouse-wheel");
    expect(html).toContain("向下滚动探索");
    expect(html).toContain("class=\"wh-hint\"");
    expect(html).toContain("class=\"wh-cases\"");
    expect(html).toContain("/studio-assets/opening-hero.mjs");
    expect(html).toContain("id=\"top-category-rail\"");
    expect(html).toContain("id=\"btn-all-categories\"");
    expect(html).toContain("id=\"category-atlas\"");
    expect(html).toContain("全部分类");
    expect(html).toContain("id=\"gallery-view-mode\"");
    expect(html).toContain("瀑布流网格");
    expect(html).toContain("3D 弧形画廊");
    expect(html).toContain("id=\"btn-filter-toggle\"");
    expect(html).toContain('id="gallery-sidebar" data-expanded="false"');
    expect(html).toContain("gallery-masonry");
    expect(html).not.toContain("千变万化");
    expect(html).not.toContain("融合篮");
    expect(html).not.toContain("id=\"view-morph\"");
    expect(html).not.toContain("id=\"tab-morph\"");
    expect(html).not.toContain("id=\"btn-surprise-morph\"");
    expect(html).not.toContain("id=\"floating-tray-dock\"");
    expect(html).toContain("id=\"insp-code-badge\"");
    expect(html).toContain("id=\"insp-api-btn\"");
    expect(html).toContain("复制取码 API");
    expect(html).toContain("specimen-tag-chip");
    expect(html).toContain("查看 ");
    expect(html).toContain("specimen-kind");
    expect(html).toContain("发布版本");
    expect(html).toContain("重试预览");
    expect(html).not.toContain("insp-mode-wrap");
    expect(html).not.toContain("setInspectorPreviewMode");
    expect(html).not.toContain("切换到原始组件");
    expect(html).not.toContain("state.inspMode");
    expect(html).not.toContain("detail.demoComponent");
    expect(html).not.toContain("官方 Demo");
    expect(html).not.toContain("chk-has-demo");

    // Extract inline <script> block and verify strict JS syntax
    const scriptMatches = Array.from(
      html.matchAll(/<script>([\s\S]*?)<\/script>/g),
    );
    expect(scriptMatches.length).toBeGreaterThan(0);
    const mainScript = scriptMatches[scriptMatches.length - 1]![1]!;
    expect(() => new Function(mainScript)).not.toThrow();
    expect(mainScript).not.toContain("list.slice(0, 10)");

    // Verify local vendor ESM bundles compile & serve cleanly with zero CJS require shims or self-imports
    const referencedChunks = new Set<string>();
    for (const file of [
      "react.mjs",
      "react-dom.mjs",
      "react-dom-client.mjs",
      "react-jsx-runtime.mjs",
      "lucide-react.mjs",
      "motion-react.mjs",
      "clsx.mjs",
      "tailwind-merge.mjs",
      "cva.mjs",
      "vue.mjs",
    ]) {
      const vRes = await studio.app.request(`/vendor/${file}`);
      expect(vRes.status, `vendor ${file}`).toBe(200);
      const body = await vRes.text();
      expect(body.length, `vendor ${file} non-empty`).toBeGreaterThan(100);
      expect(body, `vendor ${file} has no dynamic require`).not.toContain(
        "Dynamic require of",
      );
      expect(body, `vendor ${file} has no self-import of react-dom/client`).not.toContain(
        'from"react-dom/client"',
      );
      expect(body, `vendor ${file} has no self-import of react/jsx-runtime`).not.toContain(
        'from"react/jsx-runtime"',
      );
      for (const m of body.matchAll(/from"\.\/(chunk-[^"]+\.mjs)"/g)) {
        if (m[1]) referencedChunks.add(m[1]);
      }
    }

    // Verify all code-split shared chunks are served cleanly & React DOM client is genuinely bundled
    expect(referencedChunks.size).toBeGreaterThan(0);
    for (const chunk of referencedChunks) {
      const cRes = await studio.app.request(`/vendor/${chunk}`);
      expect(cRes.status, `shared chunk ${chunk}`).toBe(200);
      const cBody = await cRes.text();
      expect(cBody.length, `chunk ${chunk} non-empty`).toBeGreaterThan(50);
    }

    const rdcRes = await studio.app.request("/vendor/react-dom-client.mjs");
    const rdcBody = await rdcRes.text();
    // The client can be hoisted into a shared chunk when another runtime imports it.
    const visited = new Set<string>();
    const graphSize = async (file: string, code: string): Promise<number> => {
      if (visited.has(file)) return 0;
      visited.add(file);
      let size = code.length;
      for (const [, name] of code.matchAll(/from"\.\/(chunk-[^\"]+\.mjs)"/g)) {
        if (!name || visited.has(name)) continue;
        const chunk = await studio.app.request(`/vendor/${name}`);
        expect(chunk.status, name).toBe(200);
        size += await graphSize(name, await chunk.text());
      }
      return size;
    };
    expect(await graphSize("react-dom-client.mjs", rdcBody)).toBeGreaterThan(50_000);
    expect(rdcBody).toContain("createRoot");

    const rdmRes = await studio.app.request("/vendor/react-dom.mjs");
    const rdmBody = await rdmRes.text();
    expect(rdmBody).toContain("createPortal");
  });

  it("isolates Studio preview frames while allowing them to load the vendor bundle", async () => {
    const index = await studio.app.request("/");
    expect(index.headers.get("content-security-policy")).toBe("frame-src 'self'");
    const html = await index.text();
    for (const frame of ["insp-iframe", "sandbox-iframe"]) {
      expect(html).toMatch(new RegExp(`<iframe id="${frame}"[^>]*sandbox="allow-scripts"`));
    }
    expect(html).toContain('iframe.setAttribute("sandbox", "allow-scripts")');
    expect(html).not.toContain("allow-same-origin");

    const preview = await studio.app.request("/preview/shadcn/accordion");
    expect(preview.status).toBe(200);
    expect(preview.headers.get("content-security-policy")).toContain("sandbox allow-scripts");
    const vendor = await studio.app.request("/vendor/react.mjs", { headers: { Origin: "null" } });
    expect(vendor.headers.get("access-control-allow-origin")).toBe("*");
    const missingVendor = await studio.app.request("/vendor/missing-test-module.mjs", { headers: { Origin: "null" } });
    expect(missingVendor.status).toBe(404);
    expect(missingVendor.headers.get("access-control-allow-origin")).toBe("*");
    const source = await studio.app.request("/api/components/shadcn/accordion", { headers: { Origin: "null" } });
    expect(source.headers.get("access-control-allow-origin")).toBeNull();
  });

  it("shares the chart registry's Recharts instance between a dashboard and its chart primitive", async () => {
    const chart = studio.catalog.getComponentRecord("shadcn/chart")!;
    const declared = chart.dependencies.find((dependency) => dependency.startsWith("recharts@"));
    expect(declared).toBeTruthy();
    const detail = studio.catalog.getComponentDetail("shadcn/dashboard-01")!;
    const result = await studio.compiler.compileComponentPreview(detail, { mode: "auto" });
    expect(result.compileError).toBeNull();
    expect(declared).toBe("recharts@3.8.0");
    expect(result.html).toContain("/vendor/recharts-3-8-0.mjs?v=");
    expect(result.html).not.toContain("/vendor/recharts-3-11-0.mjs");
    expect(result.html).not.toContain(`${NPM_PROXY_PREFIX}${declared}/+esm`);
    expect(result.html).not.toContain(`${NPM_PROXY_PREFIX}recharts/+esm`);
  });

  it("preserves Prestige Command Palette's native shortcut flag and initial groups", async () => {
    const detail = studio.catalog.getComponentDetail("prestigeui/command-palette")!;
    const result = await studio.compiler.compileComponentPreview(detail, { mode: "raw" });
    expect(result.compileError).toBeNull();
    expect(result.html).toContain("FIXTURE_PROPS = {}");
  });

  it("serves only a compiled same-origin index enhancement with its upstream notice", async () => {
    const url = "/studio-assets/index-feature.mjs";
    const home = await (await studio.app.request("/")).text();
    expect(home).toContain('id="index-spotlight"');
    expect(home).toContain('prefers-reduced-motion:no-preference');
    expect(home).toContain("组件索引");
    const res = await studio.app.request(url, { headers: { "Sec-Fetch-Site": "same-origin" } });
    expect(res.status).toBe(200);
    expect(res.headers.get("cross-origin-resource-policy")).toBe("same-origin");
    expect(res.headers.get("cache-control")).toContain("no-store");
    const bundle = await res.text();
    expect(bundle).toContain("MIT + Commons Clause");
    expect(bundle).toContain('"/vendor/react.mjs?v=');
    expect(bundle).not.toMatch(/sourceMappingURL|\/vault\/|import SpotlightCard|export type SpotlightShape/);
    expect((await studio.app.request(url, { headers: { "Sec-Fetch-Site": "cross-site" } })).status).toBe(404);
  });

  it("serves OCULI logo and favicon PNG assets with expected headers and PNG magic bytes", async () => {
    const logoRes = await studio.app.request("/studio-assets/oculi-logo.png", {
      headers: { "Sec-Fetch-Site": "same-origin" },
    });
    expect(logoRes.status).toBe(200);
    expect(logoRes.headers.get("content-type")).toContain("image/png");
    expect(logoRes.headers.get("cross-origin-resource-policy")).toBe("same-origin");
    expect(logoRes.headers.get("x-content-type-options")).toBe("nosniff");
    const logoBytes = new Uint8Array(await logoRes.arrayBuffer());
    expect(Array.from(logoBytes.slice(0, 4))).toEqual([0x89, 0x50, 0x4e, 0x47]);

    expect(
      (
        await studio.app.request("/studio-assets/oculi-logo.png", {
          headers: { "Sec-Fetch-Site": "cross-site" },
        })
      ).status,
    ).toBe(404);

    for (const faviconPath of ["/favicon.png", "/favicon.ico"]) {
      const favRes = await studio.app.request(faviconPath);
      expect(favRes.status, faviconPath).toBe(200);
      expect(favRes.headers.get("content-type"), faviconPath).toContain("image/png");
      const favBytes = new Uint8Array(await favRes.arrayBuffer());
      expect(Array.from(favBytes.slice(0, 4)), faviconPath).toEqual([0x89, 0x50, 0x4e, 0x47]);
    }

    // Opening hero client engine + strict hero image allowlist
    const heroScriptRes = await studio.app.request("/studio-assets/opening-hero.mjs", {
      headers: { "Sec-Fetch-Site": "same-origin" },
    });
    expect(heroScriptRes.status).toBe(200);
    expect(heroScriptRes.headers.get("content-type")).toContain("text/javascript");
    expect(heroScriptRes.headers.get("cross-origin-resource-policy")).toBe("same-origin");
    expect(heroScriptRes.headers.get("x-content-type-options")).toBe("nosniff");
    const heroScript = await heroScriptRes.text();
    expect(() => new Function(heroScript)).not.toThrow();
    expect(heroScript).toContain("TITULUS ");
    expect(heroScript).toContain("wh-case-num");
    expect(
      (
        await studio.app.request("/studio-assets/opening-hero.mjs", {
          headers: { "Sec-Fetch-Site": "cross-site" },
        })
      ).status,
    ).toBe(404);

    for (const heroImg of [
      "/studio-assets/hero/poster-roman-monolith.png",
      "/studio-assets/hero/cut-roman-column.png",
      "/studio-assets/hero/colosseum-facade-mask.png",
      "/studio-assets/hero/pedestal-column.png",
    ]) {
      const imgRes = await studio.app.request(heroImg, {
        headers: { "Sec-Fetch-Site": "same-origin" },
      });
      expect(imgRes.status, heroImg).toBe(200);
      expect(imgRes.headers.get("content-type"), heroImg).toContain("image/png");
      expect(imgRes.headers.get("cross-origin-resource-policy"), heroImg).toBe("same-origin");
      expect(imgRes.headers.get("x-content-type-options"), heroImg).toBe("nosniff");
      const bytes = new Uint8Array(await imgRes.arrayBuffer());
      expect(Array.from(bytes.slice(0, 4)), heroImg).toEqual([0x89, 0x50, 0x4e, 0x47]);
      expect(
        (await studio.app.request(heroImg, { headers: { "Sec-Fetch-Site": "cross-site" } })).status,
      ).toBe(404);
    }

    for (const badPath of [
      "/studio-assets/hero/unknown.png",
      "/studio-assets/hero/..%2foculi-logo.png",
    ]) {
      expect((await studio.app.request(badPath, { headers: { "Sec-Fetch-Site": "same-origin" } })).status, badPath).toBe(404);
    }
  });

  it("2. Indexes synchronized libraries and supports bilingual Chinese/English FTS5 search", async () => {
    const ovRes = await studio.app.request("/api/overview");
    expect(ovRes.status).toBe(200);
    const ov = (await ovRes.json()) as {
      catalog: {
        ready: boolean;
        totalComponents: number;
        activeSources: number;
        sources: Array<{ id: string }>;
      };
      themes: Array<{ id: string }>;
    };

    expect(ov.catalog.ready).toBe(true);
    expect(ov.catalog.activeSources).toBeGreaterThanOrEqual(25);
    expect(ov.catalog.totalComponents).toBeGreaterThan(5000);
    expect(ov.themes.length).toBe(8);

    const galleryOvRes = await studio.app.request("/api/overview?view=gallery");
    expect(galleryOvRes.status).toBe(200);
    const galleryOv = (await galleryOvRes.json()) as {
      galleryFacets?: {
        total: number;
        categories: Record<string, number>;
        categoryDetails?: Record<
          string,
          {
            id: string;
            label: string;
            groupLabel: string;
            description: string;
            topSources: Array<{ id: string; name: string; count: number }>;
            sampleTitles: string[];
          }
        >;
      };
    };
    expect(Object.keys(galleryOv.galleryFacets?.categories ?? {}).length).toBeGreaterThanOrEqual(12);
    const btnCatDetail = galleryOv.galleryFacets?.categoryDetails?.["buttons-controls"];
    expect(btnCatDetail?.label).toBe("按钮与开关控制");
    expect(btnCatDetail?.description.length).toBeGreaterThan(10);
    expect(btnCatDetail?.topSources.length).toBeGreaterThan(0);
    expect(btnCatDetail?.sampleTitles.length).toBeGreaterThan(0);

    // Chinese query
    const zhRes = await studio.app.request(
      "/api/components?q=" + encodeURIComponent("按钮"),
    );
    const zhData = (await zhRes.json()) as { total: number; items: unknown[] };
    expect(zhData.total).toBeGreaterThan(50);
    expect(zhData.items.length).toBeGreaterThan(0);

    // Chinese AI query
    const aiRes = await studio.app.request(
      "/api/components?q=" + encodeURIComponent("AI 智能体"),
    );
    const aiData = (await aiRes.json()) as { total: number };
    expect(aiData.total).toBeGreaterThan(100);

    // English query
    const enRes = await studio.app.request("/api/components?q=marquee");
    const enData = (await enRes.json()) as {
      total: number;
      items: Array<{ id: string }>;
    };
    expect(enData.total).toBeGreaterThan(5);
    expect(enData.items.some((x) => x.id.includes("marquee"))).toBe(true);
  });

  it("keeps Expo source inspectable and excludes it from browser preview and sandbox", async () => {
    const id = "panelui-native/button";
    const res = await studio.app.request(`/api/components/${id}`);
    expect(res.status).toBe(200);
    const detail = await res.json();
    expect(detail).toMatchObject({ framework: "react-native", sourceOnly: true, previewControls: null });
    expect(detail.sourceFiles.length).toBeGreaterThan(0);
    expect(studio.catalog.searchComponents({ source: "panelui-native" }).total).toBeGreaterThan(0);
    expect(studio.catalog.searchComponents({ source: "panelui-native", webOnly: true }).total).toBe(0);
    expect((await studio.app.request(`/preview/${id}`)).status).toBe(422);

    const headers = { "content-type": "application/json" };
    const sandbox = await studio.app.request("/api/preview/custom", {
      method: "POST", headers, body: JSON.stringify({ componentId: id, code: detail.sourceFiles[0].content }),
    });
    expect(sandbox.status).toBe(422);
    expect(await sandbox.json()).toMatchObject({ error: "source_only_component", componentId: id });
  });

  it("3. Live-compiles real components across React, Vue SFC, and Pure HTML/CSS libraries with zero compile errors", async () => {
    const targets = [
      "shadcn/button",
      "magicui/shimmer-button",
      "magicui/marquee",
      "reactbits/aurora-ts-tw",
      "aceternity/encrypted-text",
      "tuffui/agent-composer",
      "promptkit/chain-of-thought",
      "cossui/button",
      "uiverse-css/buttons-0x3ther_heavy-dragon-56",
      "uiux-native/spotlight-bento",
      "uiux-native/elastic-kanban-board",
      "uiux-native/aurora-hero-stage",
    ];

    for (const id of targets) {
      const detail = studio.catalog.getComponentDetail(id, true);
      expect(detail, `detail exists for ${id}`).not.toBeNull();

      const compiled = await studio.compiler.compileComponentPreview(detail!);
      expect(compiled.compileError, `compileError for ${id}`).toBeNull();
      expect(compiled.html).toContain('data-uiux-theme="original"');

      const httpRes = await studio.app.request(`/preview/${id}?theme=liquid-glass&radius=31&embed=1`);
      expect(httpRes.status, `HTTP preview for ${id}`).toBe(200);
      const html = await httpRes.text();
      expect(html).toContain('data-uiux-theme="original"');
      expect(html).not.toContain("--radius: 31px;");
    }
  });

  it("always supplies native connector refs, including legacy demo requests", async () => {
    const id = "magicui/animated-beam";
    const beam = studio.catalog.getComponentDetail(id, true)!;
    const fixture = '"data-preview-fixture": "dom-connector"';
    const raw = await studio.compiler.compileComponentPreview(beam, { mode: "raw" });
    expect(raw.compileError).toBeNull();
    expect(raw.usedDemo).toBe(false);
    expect(raw.html).toContain(fixture);
    for (const name of ["containerRef", "fromRef", "toRef"]) {
      expect(raw.html).toContain(`ref: ${name}`);
    }

    expect(beam.demoComponent).not.toBeNull();
    for (const mode of [undefined, "auto", "demo"] as const) {
      const preview = await studio.compiler.compileComponentPreview(beam, mode ? { mode } : {});
      expect(preview.compileError).toBeNull();
      expect(preview.usedDemo).toBe(false);
      expect(preview.usedComponentId).toBe(id);
      expect(preview.html).toContain(fixture);
    }
    for (const query of ["", "?embed=1", "?mode=demo", "?mode=auto", "?mode=raw"]) {
      const response = await studio.app.request(`/preview/${id}${query}`);
      expect(response.status).toBe(200);
      expect(await response.text()).toContain(fixture);
    }

    const conduit = studio.catalog.getComponentDetail("crucibleui/conduit", true)!;
    const similar = await studio.compiler.compileComponentPreview(conduit, { mode: "raw" });
    expect(similar.compileError).toBeNull();
    expect(similar.html).toContain(fixture);

    const res = await studio.app.request("/api/preview/custom", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ code: beam.sourceFiles[0]!.content, framework: "react", componentId: id, mode: "raw" }),
    });
    expect(res.status).toBe(200);
    const sandbox = await res.json() as { compileError: string | null; html: string };
    expect(sandbox.compileError).toBeNull();
    expect(sandbox.html).toContain(fixture);
  });

  it("supplies the real Access Pass request shape in both the raw preview and bound sandbox", async () => {
    const id = "devl/access-pass";
    const detail = studio.catalog.getComponentDetail(id, true)!;
    const file = detail.sourceFiles.find(({ fileName }) => fileName === "access-pass.tsx")!;
    const raw = await studio.compiler.compileComponentPreview(detail, { mode: "raw" });
    expect(raw.compileError).toBeNull();
    expect(raw.usedDemo).toBe(false);
    const res = await studio.app.request("/api/preview/custom", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ componentId: id, mode: "raw", fileName: file.fileName, code: file.content }),
    });
    expect(res.status).toBe(200);
    const sandbox = await res.json() as { compileError: string | null; html: string };
    expect(sandbox.compileError).toBeNull();
    for (const { html } of [raw, sandbox]) {
      const propsJson = /\bFIXTURE_PROPS = (\{[^\n]+\});/.exec(html)?.[1];
      expect(JSON.parse(propsJson ?? "null")).toMatchObject({
        request: {
          agent: { name: "Build Agent", role: "Automation" },
          resource: { name: "Build Logs" },
          scope: "Read build logs",
        },
      });
    }
  });

  it("applies an edited support file in the original virtual graph and keeps the component entry", async () => {
    const id = "beui/agent-activity";
    const detail = studio.catalog.getComponentDetail(id, true)!;
    const file = detail.sourceFiles.find(({ fileName }) => fileName === "messages.ts")!;
    const code = file.content.replace("Working through the run", "Sandbox-only activity label");
    expect(code).not.toBe(file.content);
    const res = await studio.app.request("/api/preview/custom", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ componentId: id, mode: "raw", fileName: file.fileName, code }),
    });
    expect(res.status).toBe(200);
    const sandbox = await res.json() as { compileError: string | null; html: string };
    expect(sandbox.compileError).toBeNull();
    expect(sandbox.html).toContain("function AgentActivity(");
    expect(sandbox.html).toContain("Sandbox-only activity label");
    expect(sandbox.html).not.toContain("Working through the run");
  });

  it("keeps CallChip's authored surface and corrects its foreground across every published variant", async () => {
    for (const variant of ["ts-tw", "ts-css", "js-tw", "js-css"]) {
      const detail = studio.catalog.getComponentDetail(`reactbits/callchip-${variant}`, true)!;
      for (const mode of ["raw", "auto"] as const) {
        const preview = await studio.compiler.compileComponentPreview(detail, { mode });
        expect(preview.compileError, detail.id).toBeNull();
        expect(preview.usedComponentId).toBe(detail.id);
        const rawProps = /\bFIXTURE_PROPS = (\{[^\n]*\});/.exec(preview.html)?.[1];
        expect(JSON.parse(rawProps ?? "null")).toEqual({ color: "#fafafa" });
        expect(preview.html).toContain('surfaceColor = "#27272a"');
      }
    }
  });

  it("provides the required collection props in the original loading, timeline and diff previews", async () => {
    for (const [id, prop] of [
      ["aceternity/multi-step-loader", "loadingStates"],
      ["beui/bump-chart", "series"],
      ["devl/deploy-pipeline", "stages"],
      ["devl/versus-table", "groups"],
      ["tuffui/checkpoint-timeline", "data"],
      ["tuffui/file-changes", "data"],
    ] as const) {
      const detail = studio.catalog.getComponentDetail(id, true)!;
      const preview = await studio.compiler.compileComponentPreview(detail, { mode: "raw" });
      expect(preview.compileError, id).toBeNull();
      const rawProps = /\bFIXTURE_PROPS = (\{[^\n]*\});/.exec(preview.html)?.[1];
      const items = JSON.parse(rawProps ?? "null")?.[prop];
      expect(Array.isArray(items), id).toBe(true);
      expect(items.length, id).toBeGreaterThan(0);
      if (id === "devl/versus-table") expect(items[0].rows.length).toBeGreaterThan(1);
    }
  });

  it("starts Thread Search with searchable threads and a valid active option", async () => {
    const id = "assistant-ui/elements-thread-search";
    const detail = studio.catalog.getComponentDetail(id, true)!;
    for (const mode of ["raw", "auto"] as const) {
      const preview = await studio.compiler.compileComponentPreview(detail, { mode });
      expect(preview.compileError).toBeNull();
      expect(preview.usedComponentId).toBe(id);
      const sample = JSON.parse(/\bFIXTURE_PROPS = (\{[^\n]*\});/.exec(preview.html)?.[1] ?? "null");
      expect(sample).toMatchObject({ query: "", activeId: expect.any(String), threads: expect.any(Array) });
      expect(sample.threads.length).toBeGreaterThan(1);
      expect(sample.threads).toContainEqual(expect.objectContaining({ id: sample.activeId, pinned: true }));
      for (const thread of sample.threads) {
        expect(thread).toMatchObject({ id: expect.any(String), title: expect.any(String), group: expect.any(String), preview: expect.any(String) });
      }
    }
  });

  it("provides Background Agents with valid progress and status for each row", async () => {
    const id = "tuffui/background-agents";
    const detail = studio.catalog.getComponentDetail(id, true)!;
    for (const mode of ["raw", "auto"] as const) {
      const preview = await studio.compiler.compileComponentPreview(detail, { mode });
      expect(preview.compileError).toBeNull();
      expect(preview.usedComponentId).toBe(id);
      const sample = JSON.parse(/\bFIXTURE_PROPS = (\{[^\n]*\});/.exec(preview.html)?.[1] ?? "null");
      expect(sample).toMatchObject({ data: expect.any(Array) });
      expect(sample.data).toContainEqual(expect.objectContaining({ status: "running" }));
      for (const agent of sample.data) {
        expect(agent).toMatchObject({ id: expect.any(String), name: expect.any(String), task: expect.any(String), elapsedMs: expect.any(Number) });
        expect(["queued", "running", "waiting", "paused", "done", "failed", "cancelled"]).toContain(agent.status);
        expect(agent.progress).toBeGreaterThanOrEqual(0);
        expect(agent.progress).toBeLessThanOrEqual(1);
      }
    }
  });

  it.each([
    ["spectrumui/web-search", {
      query: expect.any(String),
      results: expect.arrayContaining([expect.objectContaining({ domain: expect.any(String) })]),
    }],
    ["tuffui/blast-radius", {
      center: expect.objectContaining({ label: expect.any(String) }),
      nodes: expect.arrayContaining([expect.objectContaining({ kind: expect.any(String), label: expect.any(String) })]),
    }],
    ["ai-elements/transcription", {
      segments: expect.arrayContaining([
        expect.objectContaining({ text: expect.any(String), startSecond: 0, endSecond: expect.any(Number) }),
      ]),
    }],
    ["beui/composition-chart", {
      periods: expect.arrayContaining([expect.any(String)]),
      series: expect.arrayContaining([expect.objectContaining({ color: expect.any(String), values: expect.any(Array) })]),
    }],
    ["beui/donut-chart", {
      segments: expect.arrayContaining([expect.objectContaining({ name: expect.any(String), color: expect.any(String), value: expect.any(Number) })]),
    }],
    ["devl/tag-input", {
      defaultValue: expect.arrayContaining([expect.objectContaining({ value: expect.any(String) })]),
      groups: expect.arrayContaining([expect.objectContaining({ options: expect.arrayContaining([expect.any(String)]) })]),
    }],
  ] as const)("supplies a native preview sample for %s", async (id, expectedProps) => {
    const detail = studio.catalog.getComponentDetail(id, true)!;
    for (const mode of ["raw", "auto"] as const) {
      const preview = await studio.compiler.compileComponentPreview(detail, { mode });
      expect(preview.compileError).toBeNull();
      expect(preview.usedComponentId).toBe(id);
      const sample = JSON.parse(/\bFIXTURE_PROPS = (\{[^\n]*\});/.exec(preview.html)?.[1] ?? "null");
      expect(sample).toMatchObject(expectedProps);
    }
  });

  it("uses local pinned modules for chart, QNot, and Three previews rather than the npm proxy", async () => {
    for (const [id, entries] of [
      ["panelui-web/pie-chart", ["tanstack-charts-react-core", "base-ui-use-render", "tailwind-variants"]],
      ["devl/alert-rules", ["qnot-core", "qnot-react", "base-ui-input"]],
      ["devl/flag-playground", ["qnot-core", "qnot-core-formats-text", "base-ui-field"]],
      ["aceternity/3d-globe", ["react-three-fiber", "react-three-drei", "three"]],
    ] as const) {
      const detail = studio.catalog.getComponentDetail(id, true)!;
      const preview = await studio.compiler.compileComponentPreview(detail, { mode: "raw" });
      expect(preview.compileError, id).toBeNull();
      expect(preview.html).not.toContain("/vendor/npm-");
      expect(preview.html).toContain('src="/vendor/tailwindcss-browser.js"');
      for (const entry of entries) {
        const asset = `/vendor/${entry}.mjs`;
        expect(preview.html, id).toContain(asset);
        const res = await studio.app.request(asset);
        expect(res.status, asset).toBe(200);
        expect(res.headers.get("content-type")).toContain("javascript");
      }
    }
  });

  it("compiles an extensionless install target using its authored TSX identity", async () => {
    const id = "spectrumui/event-calendar";
    const detail = studio.catalog.getComponentDetail(id, true)!;
    expect(detail.sourceFiles[0]).toMatchObject({ fileName: "event-calendar", sourcePath: expect.stringMatching(/\.tsx$/) });
    const preview = await studio.compiler.compileComponentPreview(detail, { mode: "raw" });
    expect(preview.compileError).toBeNull();
    expect(preview.html).toContain("function EventCalendar(");
  });

  it("resolves registry aliases without choosing an unrelated file with the same basename", async () => {
    for (const id of [
      "beui/agent-activity", // @/lib/text-shimmer must resolve to the helper, not text-shimmer.tsx
      "beui/bar-chart", // flattened registry files include two different tooltip components
      "beui/table", // two different utils.ts paths
      "assistant-ui/mermaid-diagram", // relative import must not resolve back to the .aui wrapper
      "intentui/calendar", // twJoin compatibility
      "devl/code-block", // Base UI TooltipPopup
      "watermelon/pagination-1",
      "watermelon/form-2",
      "watermelon/navigation-6",
      "watermelon/navigation-7",
      "watermelon/workflow-management-dashboard",
      "uselayouts/expandable-gallery",
      "spectrumui/autosize-textarea-ref",
    ]) {
      const detail = studio.catalog.getComponentDetail(id, true);
      expect(detail, `detail for ${id}`).not.toBeNull();
      for (const mode of ["auto", "raw"] as const) {
        const compiled = await studio.compiler.compileComponentPreview(detail!, { mode });
        expect(compiled.compileError, `${id} (${mode})`).toBeNull();
      }
    }
    const results = studio.catalog.searchComponents({ source: "arcui", kind: "component", limit: 120 });
    expect(results.items.some((record) => record.slug === "arc-skill")).toBe(false);
  });

  it("derives preview themes only from the selected component, including legacy mode aliases", async () => {
    const choices = async (id: string) => {
      const res = await studio.app.request(`/api/components/${id}`);
      expect(res.status).toBe(200);
      const body = await res.json() as { previewThemes: Record<"raw" | "demo", Array<{ id: string }>> };
      return {
        raw: body.previewThemes.raw.map(({ id }) => id),
        demo: body.previewThemes.demo.map(({ id }) => id),
      };
    };
    const original = ["original"];
    const switchable = ["original", "light", "dark"];
    expect(await choices("uiverse-css/cards-05akalan57_thin-sloth-31")).toEqual({ raw: original, demo: original });
    expect(await choices("spectrumui/tilt-card")).toEqual({ raw: original, demo: original });
    expect(await choices("23rd/shader-anime-fire")).toEqual({ raw: switchable, demo: switchable });
    expect((await choices("arcui/avatar")).raw).toEqual(switchable);
    const arc = await studio.app.request("/preview/arcui/avatar?mode=raw&theme=dark");
    expect(await arc.text()).toContain('--surface-raised: oklch(24% 0 0);');

    const demo = await studio.app.request("/preview/spectrumui/tilt-card?mode=demo&theme=dark");
    expect(await demo.text()).toContain('data-uiux-theme="original"');
    const raw = await studio.app.request("/preview/spectrumui/tilt-card?mode=raw&theme=dark");
    expect(await raw.text()).toContain('data-uiux-theme="original"');

    const author = await studio.app.request("/preview/cossui/alert?mode=raw&theme=dark");
    const html = await author.text();
    expect(html).toContain('data-uiux-theme="dark"');
    expect(html).toContain('@custom-variant dark (&:where(.dark, .dark *));');
    expect(html).toContain("--info-foreground: var(--color-blue-400);");
    expect(html).not.toContain('data.type !== "uiux-set-theme"');
  });

  it("preserves the authored theme attributes of a complete HTML component", async () => {
    const detail = studio.catalog.getComponentDetail("uiverse-css/cards-05akalan57_thin-sloth-31", true)!;
    const original = '<html lang="en" class="dark source-class" data-theme="midnight"><head><style>html{--background:#122334}</style></head><body class="source-layout"><main>Original</main></body></html>';
    const compiled = await studio.compiler.compileComponentPreview({
      ...detail,
      sourceFiles: [{ fileName: "index.html", originalPath: "index.html", type: "registry:component", bytes: original.length, content: original }],
    }, { themeId: "light" });
    expect(compiled.html).toContain('<html lang="en" class="dark source-class" data-theme="midnight" data-uiux-theme="original">');
    expect(compiled.html).toContain('<body class="source-layout">');
    expect(compiled.html).toContain("html{--background:#122334}");
  });

  it("compiles the Vue Kanban in both gallery and live-code modes and uses slim native scrolling", async () => {
    const id = "uiux-native/elastic-kanban-board";
    const detail = studio.catalog.getComponentDetail(id, true)!;
    expect(detail.framework).toBe("vue");
    const embedded = await studio.compiler.compileComponentPreview(detail, { embed: true });
    expect(embedded.compileError).toBeNull();
    expect(embedded.html).toContain('id="vue-root"');
    expect(embedded.html).toContain('"id": "doing"');
    expect(embedded.html).toContain("scrollbar-width: none");
    const full = await studio.compiler.compileComponentPreview(detail);
    expect(full.html).toContain("scrollbar-width: thin");
    expect(full.html).toContain("/vendor/vue.mjs");

    const sandbox = async (code: string) => {
      const res = await studio.app.request("/api/preview/custom", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ code, framework: "vue", componentId: id, mode: "raw", themeId: "dark" }),
      });
      expect(res.status).toBe(200);
      return await res.json() as { framework: string; compileError: string | null; html: string };
    };
    const compiled = await sandbox(detail.sourceFiles[0]!.content);
    expect(compiled.framework).toBe("vue");
    expect(compiled.compileError).toBeNull();
    expect(compiled.html).toContain('data-uiux-theme="original"');
    expect(compiled.html).toContain('.mount("#vue-root")');
    const malformed = await sandbox("<template><article></template>");
    expect(malformed.compileError).toBeTruthy();
    expect(malformed.html).toContain('data-preview-status="compile-error"');
  });

  it("exposes Shader Anime Fire controls and embeds a live-update bridge in the raw preview", async () => {
    const res = await studio.app.request("/api/components/23rd/shader-anime-fire");
    expect(res.status).toBe(200);
    const detail = await res.json() as { previewControls: { componentName: string; fields: Array<{ name: string; defaultValue?: unknown }> } };
    expect(detail.previewControls.componentName).toBe("ShaderAnimeFire");
    expect(detail.previewControls.fields.find(({ name }) => name === "speed")?.defaultValue).toBe(0.6);
    expect(detail.previewControls.fields.find(({ name }) => name === "dither")?.defaultValue).toBe(false);
    const preview = await studio.app.request("/preview/23rd/shader-anime-fire?mode=raw&theme=porcelain");
    const html = await preview.text();
    expect(html).not.toContain('data-preview-status="compile-error"');
    expect(html).toContain("uiux-set-preview-props");
    expect(html).toContain("uiux-preview-props-ready");
    expect(html).toContain("relative w-full h-dvh overflow-hidden");
  });

  it("4. Supports live custom code sandbox compilation via POST /api/preview/custom", async () => {
    const res = await studio.app.request("/api/preview/custom", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        code: `
          import React, { useState } from "react";
          import { Sparkles } from "lucide-react";
          export default function CustomDemo() {
            const [n, setN] = useState(1);
            return <button onClick={() => setN(n + 1)}><Sparkles /> Count {n}</button>;
          }
        `,
        themeId: "neo-brutal",
        radiusPx: 4,
      }),
    });
    expect(res.status).toBe(200);
    const data = (await res.json()) as {
      compileError: string | null;
      html: string;
    };
    expect(data.compileError).toBeNull();
    expect(data.html).toContain('data-uiux-theme="neo-brutal"');
  });

  it("5. Does not expose removed Morph Studio routes", async () => {
    expect((await studio.app.request("/api/recipes")).status).toBe(404);
    expect((await studio.app.request("/api/recipes/surprise")).status).toBe(404);
    expect(
      (
        await studio.app.request("/api/morph", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ componentIds: ["shadcn/button"] }),
        })
      ).status,
    ).toBe(404);
    expect((await studio.app.request("/morph-preview/removed")).status).toBe(404);
  });

  it("6. Filters non-visual Arc UI entries, compiles CSS Modules + typed props, and fixes Tailwind v4 border colors", async () => {
    // Non-visual entries (arc-motion-tokens, arc-skill, arc-foundation) excluded from default gallery browse
    const arcListRes = await studio.app.request(
      "/api/components?source=arcui&limit=200",
    );
    expect(arcListRes.status).toBe(200);
    const arcList = (await arcListRes.json()) as {
      total: number;
      items: Array<{ id: string }>;
    };
    expect(arcList.total).toBeGreaterThan(100);
    const arcIds = new Set(arcList.items.map((x) => x.id));
    expect(arcIds.has("arcui/arc-motion-tokens")).toBe(false);
    expect(arcIds.has("arcui/arc-skill")).toBe(false);
    expect(arcIds.has("arcui/arc-foundation")).toBe(false);

    // Real CSS Module scoping + typed prop defaults for Arc UI components
    for (const id of [
      "arcui/avatar",
      "arcui/action-swap",
      "arcui/split-button",
      "arcui/floating-button-group",
      "arcui/expanding-button-group",
      "arcui/action-button",
      "arcui/accordion",
      "arcui/combobox",
      "arcui/icon-morph",
      "arcui/line-chart",
      "arcui/file-dropzone",
      "arcui/toast-stack",
      "arcui/tree-table",
    ]) {
      const detail = studio.catalog.getComponentDetail(id, true);
      expect(detail, `detail exists for ${id}`).not.toBeNull();
      const compiled = await studio.compiler.compileComponentPreview(detail!, {
        themeId: "porcelain",
      });
      expect(compiled.compileError, `compileError for ${id}`).toBeNull();
      expect(compiled.html, `CSS module scoped class in ${id}`).toMatch(
        /\.cm_[a-f0-9]{6}_/,
      );
      expect(compiled.html, `Tailwind v4 border-color base in ${id}`).toContain(
        "border-color: var(--border);",
      );
    }

    // Lucide icon compatibility aliases exist in bundled vendor module
    const lucideRes = await studio.app.request("/vendor/lucide-react.mjs");
    expect(lucideRes.status).toBe(200);
    const lucideJs = await lucideRes.text();
    expect(lucideJs).toContain("FilePlay");
    expect(lucideJs).toContain("FingerprintPattern");

    const gridRes = await studio.app.request("/preview/magicui/animated-grid-pattern");
    expect(gridRes.status).toBe(200);
    const gridHtml = await gridRes.text();
    expect(gridHtml).toContain("border-color: var(--border);");
    expect(gridHtml).toContain('data-uiux-theme="original"');
  });
});
