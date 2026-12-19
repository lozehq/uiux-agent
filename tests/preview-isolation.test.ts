import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  DeterministicTemplateComposer,
  HOSTED_PREVIEW_CSP,
} from "@uiux-agent/composer";
import { HybridRetriever, SqliteRegistryStore } from "@uiux-agent/core";
import {
  HeuristicComponentEnricher,
  ingestComponentDirectory,
} from "@uiux-agent/ingest";
import type { GenerateUiResponse, TenantPolicy } from "@uiux-agent/schema";
import { createUiuxApp } from "@uiux-agent/server";
import {
  createStudioApp,
  STUDIO_PREVIEW_CSP,
} from "@uiux-agent/studio";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const here = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(here, "..");
const fixturesComponentsDir = path.join(rootDir, "fixtures", "components");
const fixturesTokensFile = path.join(rootDir, "fixtures", "tokens", "design-tokens.json");
const ADMIN_KEY = "{{SECRET_oogfk64j}}";
const SIGNING_SECRET = "{{SECRET_nps4wt2o}}";
const TENANT_KEY = "{{SECRET_cew7stzd}}";

const tenant: TenantPolicy = {
  tenantId: "preview-isolation-tenant",
  apiKey: TENANT_KEY,
  namespaces: ["default"],
  allowSpecializedExport: false,
  maxRequestsPerMinute: 120,
  maxUniqueComponentsPerHour: 30,
};

describe("Step 4: hosted preview CSP and sandbox", () => {
  let store: SqliteRegistryStore;
  let app: ReturnType<typeof createUiuxApp>;

  beforeAll(async () => {
    store = new SqliteRegistryStore(":memory:");
    const retriever = new HybridRetriever(store);
    await ingestComponentDirectory({
      sourceDir: fixturesComponentsDir,
      tokensFile: fixturesTokensFile,
      namespace: "default",
      store,
      enricher: new HeuristicComponentEnricher(),
    });
    app = createUiuxApp({
      store,
      retriever,
      composer: new DeterministicTemplateComposer(),
      tenants: [tenant],
      adminKey: ADMIN_KEY,
      signingSecret: SIGNING_SECRET,
      publicBaseUrl: "http://uiux.preview",
    });
  });

  afterAll(() => {
    store.close();
  });

  it("returns the same strict CSP in HTTP headers and HTML meta without same-origin access", async () => {
    const generatedResponse = await app.request("/v1/generate", {
      method: "POST",
      headers: {
        authorization: `Bearer ${TENANT_KEY}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        namespace: "default",
        prompt: "Build a safe interactive preview",
        componentIds: ["aurora-hero-stage"],
        deliveryMode: "hosted-bundle",
      }),
    });
    expect(generatedResponse.status).toBe(201);
    const generated = (await generatedResponse.json()) as GenerateUiResponse;
    const previewUrl = new URL(generated.previewUrl);
    const response = await app.request(`${previewUrl.pathname}${previewUrl.search}`);

    expect(response.status).toBe(200);
    const csp = response.headers.get("content-security-policy");
    expect(csp).toBe(HOSTED_PREVIEW_CSP);
    for (const directive of [
      "default-src 'none'",
      "connect-src 'none'",
      "object-src 'none'",
      "base-uri 'none'",
      "form-action 'none'",
      "frame-ancestors 'self'",
      "sandbox allow-scripts",
    ]) {
      expect(csp).toContain(directive);
    }
    expect(csp).not.toContain("allow-same-origin");
    expect(response.headers.get("cache-control")).toContain("no-store");
    expect(response.headers.get("x-content-type-options")).toBe("nosniff");
    expect(response.headers.get("x-frame-options")).toBe("SAMEORIGIN");
    expect(response.headers.get("referrer-policy")).toBe("no-referrer");

    const html = await response.text();
    const meta = html.match(
      /<meta http-equiv="Content-Security-Policy" content="([^"]+)" \/>/,
    );
    expect(meta?.[1]).toBe(csp);
  });
});

describe("Step 4: Studio preview isolation", () => {
  it("uses a constrained Studio CSP without forms or same-origin access", async () => {
    expect(STUDIO_PREVIEW_CSP).toContain("default-src 'self'");
    expect(STUDIO_PREVIEW_CSP).toContain("img-src 'self' data: blob: https:");
    expect(STUDIO_PREVIEW_CSP).toContain("script-src 'self' 'unsafe-inline' https:");
    expect(STUDIO_PREVIEW_CSP).toContain("connect-src 'self'");
    expect(STUDIO_PREVIEW_CSP).toContain("object-src 'none'");
    expect(STUDIO_PREVIEW_CSP).toContain("base-uri 'none'");
    expect(STUDIO_PREVIEW_CSP).toContain("form-action 'none'");
    expect(STUDIO_PREVIEW_CSP).toContain("frame-ancestors 'self'");
    expect(STUDIO_PREVIEW_CSP).toContain("sandbox allow-scripts");
    expect(STUDIO_PREVIEW_CSP).not.toContain("allow-forms");
    expect(STUDIO_PREVIEW_CSP).not.toContain("allow-same-origin");

    const appSource = await readFile(
      path.join(rootDir, "packages/studio/src/app.ts"),
      "utf8",
    );
    expect(appSource).toContain('"content-security-policy": STUDIO_PREVIEW_CSP');
  });

  it("applies allow-scripts-only sandbox to every static and dynamic preview iframe", async () => {
    const studioUiSource = await readFile(
      path.join(rootDir, "packages/studio/src/studio-ui.ts"),
      "utf8",
    );
    expect(studioUiSource).not.toContain("allow-same-origin");
    expect(studioUiSource).not.toContain("allow-forms");
    for (const match of studioUiSource.matchAll(/<iframe\b[^>]*>/g)) {
      expect(match[0]).toContain('sandbox="allow-scripts"');
    }
    expect(studioUiSource).toContain('iframe.setAttribute("sandbox", "allow-scripts")');
  });

  it("does not reflect malicious unknown paths as executable HTML", async () => {
    const studio = createStudioApp({
      styleLibDir: path.join(rootDir, "style-library"),
      resolveDir: path.join(rootDir, "packages/studio"),
    });
    const response = await studio.app.request(
      "/not-a-route/%3Cscript%3Ealert(1)%3C/script%3E?value=%22onerror%3Dalert(1)%26x%3D1",
    );
    expect(response.status).toBe(404);
    const text = await response.text();
    expect(text).not.toContain("<script>");
    expect(text).not.toContain("onerror=alert(1)");
    expect(text).not.toContain("<img");
  });
});
