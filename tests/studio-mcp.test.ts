import { describe, expect, it } from "vitest";
import { createStudioApp } from "../packages/studio/src/index.js";

const PUBLIC_ORIGIN = "https://oculi.example.com";

async function mcpPost(
  app: { request: (input: RequestInfo | URL, init?: RequestInit) => Response | Promise<Response> },
  payload: unknown,
  extraHeaders: Record<string, string> = {},
) {
  return app.request(`${PUBLIC_ORIGIN}/mcp`, {
    method: "POST",
    headers: {
      host: "oculi.example.com",
      origin: "https://cursor.sh",
      "sec-fetch-site": "cross-site",
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
      "user-agent": "claude-code-mcp/1.0",
      ...extraHeaders,
    },
    body: JSON.stringify(payload),
  });
}

describe("OCULI Stateless Streamable HTTP MCP Endpoint (/mcp)", () => {
  it("supports MCP initialize, notifications/initialized (202), ping, tools/list, and CORS preflight", async () => {
    const studio = createStudioApp({
      publicMode: true,
      adminKey: "mcp-test-admin-secret-2026",
      analyticsDbPath: ":memory:",
      analyticsFlushIntervalMs: 0,
    });
    try {
      // CORS preflight
      const optRes = await studio.app.request(`${PUBLIC_ORIGIN}/mcp`, {
        method: "OPTIONS",
        headers: { host: "oculi.example.com", origin: "https://cursor.sh" },
      });
      expect(optRes.status).toBe(204);
      expect(optRes.headers.get("access-control-allow-origin")).toBe("*");
      expect(optRes.headers.get("access-control-allow-headers")).toContain("Mcp-Protocol-Version");

      // GET /mcp with SSE-only Accept -> 405 per stateless Streamable HTTP spec
      const sseGet = await studio.app.request(`${PUBLIC_ORIGIN}/mcp`, {
        method: "GET",
        headers: { host: "oculi.example.com", accept: "text/event-stream" },
      });
      expect(sseGet.status).toBe(405);

      // GET /mcp from browser/curl -> 200 discovery card
      const infoGet = await studio.app.request(`${PUBLIC_ORIGIN}/mcp`, {
        method: "GET",
        headers: { host: "oculi.example.com", accept: "application/json" },
      });
      expect(infoGet.status).toBe(200);
      const info = (await infoGet.json()) as { endpoint: string; tools: unknown[] };
      expect(info.endpoint).toBe("https://oculi.example.com/mcp");
      expect(info.tools).toHaveLength(4);

      // initialize
      const initRes = await mcpPost(studio.app, {
        jsonrpc: "2.0",
        id: 1,
        method: "initialize",
        params: {
          protocolVersion: "2025-03-26",
          capabilities: {},
          clientInfo: { name: "test-client", version: "1.0.0" },
        },
      });
      expect(initRes.status).toBe(200);
      expect(initRes.headers.get("access-control-allow-origin")).toBe("*");
      expect(initRes.headers.get("mcp-protocol-version")).toBe("2025-03-26");
      const initJson = (await initRes.json()) as {
        jsonrpc: string;
        id: number;
        result: { protocolVersion: string; serverInfo: { name: string }; capabilities: { tools: unknown } };
      };
      expect(initJson.id).toBe(1);
      expect(initJson.result.protocolVersion).toBe("2025-03-26");
      expect(initJson.result.serverInfo.name).toBe("oculi-ui-components");
      expect(initJson.result.capabilities.tools).toBeDefined();

      // notifications/initialized -> 202 Accepted (empty body)
      const notifRes = await mcpPost(studio.app, {
        jsonrpc: "2.0",
        method: "notifications/initialized",
      });
      expect(notifRes.status).toBe(202);

      // ping -> {}
      const pingRes = await mcpPost(studio.app, { jsonrpc: "2.0", id: "p1", method: "ping" });
      expect(pingRes.status).toBe(200);
      expect(await pingRes.json()).toEqual({ jsonrpc: "2.0", id: "p1", result: {} });

      // tools/list -> 4 OCULI tools
      const listRes = await mcpPost(studio.app, { jsonrpc: "2.0", id: 2, method: "tools/list" });
      expect(listRes.status).toBe(200);
      const listJson = (await listRes.json()) as { result: { tools: Array<{ name: string }> } };
      expect(listJson.result.tools.map((t) => t.name)).toEqual([
        "oculi_list_taxonomy",
        "oculi_search_components",
        "oculi_get_component_code",
        "oculi_get_components_batch",
      ]);

      // DELETE /mcp -> 204
      const delRes = await studio.app.request(`${PUBLIC_ORIGIN}/mcp`, {
        method: "DELETE",
        headers: { host: "oculi.example.com" },
      });
      expect(delRes.status).toBe(204);
    } finally {
      studio.analytics.close();
    }
  });

  it("executes all 4 tools cleanly, handles errors/batches, and records MCP metrics in analytics", async () => {
    const studio = createStudioApp({
      publicMode: true,
      adminKey: "mcp-test-admin-secret-2026",
      analyticsDbPath: ":memory:",
      analyticsFlushIntervalMs: 0,
    });
    try {
      // 1. oculi_list_taxonomy
      const taxRes = await mcpPost(studio.app, {
        jsonrpc: "2.0",
        id: 10,
        method: "tools/call",
        params: { name: "oculi_list_taxonomy", arguments: { tagLimit: 10 } },
      });
      expect(taxRes.status).toBe(200);
      const taxBody = (await taxRes.json()) as {
        result: { isError: boolean; structuredContent: { totalComponents: number; categories: unknown[]; topTags: unknown[] } };
      };
      expect(taxBody.result.isError).toBe(false);
      expect(taxBody.result.structuredContent.totalComponents).toBeGreaterThan(1000);
      expect(taxBody.result.structuredContent.categories).toHaveLength(18);
      expect(taxBody.result.structuredContent.topTags).toHaveLength(10);

      // 2. oculi_search_components
      const searchRes = await mcpPost(studio.app, {
        jsonrpc: "2.0",
        id: 11,
        method: "tools/call",
        params: {
          name: "oculi_search_components",
          arguments: { query: "MOT-CULTUI-0020", limit: 5 },
        },
      });
      expect(searchRes.status).toBe(200);
      const searchBody = (await searchRes.json()) as {
        result: { isError: boolean; structuredContent: { total: number; items: Array<{ code: string; id: string }> } };
      };
      expect(searchBody.result.isError).toBe(false);
      expect(searchBody.result.structuredContent.total).toBe(1);
      expect(searchBody.result.structuredContent.items[0]?.id).toBe("cult-ui/collab-avatar");

      // 3. oculi_get_component_code
      const codeRes = await mcpPost(studio.app, {
        jsonrpc: "2.0",
        id: 12,
        method: "tools/call",
        params: {
          name: "oculi_get_component_code",
          arguments: { codeOrId: "UI-SHADCN-0001", includeDemo: true, includeDeps: true },
        },
      });
      expect(codeRes.status).toBe(200);
      const codeBody = (await codeRes.json()) as {
        result: {
          isError: boolean;
          content: Array<{ type: string; text: string }>;
          structuredContent: { code: string; sourceFiles: unknown[] };
        };
      };
      expect(codeBody.result.isError).toBe(false);
      expect(codeBody.result.structuredContent.code).toBe("UI-SHADCN-0001");
      expect(codeBody.result.structuredContent.sourceFiles.length).toBeGreaterThanOrEqual(1);
      expect(codeBody.result.content[0]?.text).toContain("UI-SHADCN-0001");

      // Missing component -> isError: true
      const missingRes = await mcpPost(studio.app, {
        jsonrpc: "2.0",
        id: 13,
        method: "tools/call",
        params: { name: "oculi_get_component_code", arguments: { codeOrId: "UI-NOPE-9999" } },
      });
      const missingBody = (await missingRes.json()) as { result: { isError: boolean } };
      expect(missingBody.result.isError).toBe(true);

      // 4. oculi_get_components_batch (valid + >10 rejected)
      const batchRes = await mcpPost(studio.app, {
        jsonrpc: "2.0",
        id: 14,
        method: "tools/call",
        params: {
          name: "oculi_get_components_batch",
          arguments: { codes: ["UI-SHADCN-0001", "MOT-CULTUI-0020"] },
        },
      });
      const batchBody = (await batchRes.json()) as {
        result: { isError: boolean; structuredContent: { found: number } };
      };
      expect(batchBody.result.isError).toBe(false);
      expect(batchBody.result.structuredContent.found).toBe(2);

      const overBatchRes = await mcpPost(studio.app, {
        jsonrpc: "2.0",
        id: 15,
        method: "tools/call",
        params: {
          name: "oculi_get_components_batch",
          arguments: { codes: Array.from({ length: 11 }, (_, i) => `UI-SHADCN-${String(i + 1).padStart(4, "0")}`) },
        },
      });
      expect(((await overBatchRes.json()) as { result: { isError: boolean } }).result.isError).toBe(true);

      // JSON-RPC batch request array
      const rpcBatch = await mcpPost(studio.app, [
        { jsonrpc: "2.0", id: "b1", method: "ping" },
        { jsonrpc: "2.0", method: "notifications/initialized" },
        { jsonrpc: "2.0", id: "b2", method: "tools/list" },
      ]);
      expect(rpcBatch.status).toBe(200);
      const rpcBatchJson = (await rpcBatch.json()) as Array<{ id: string }>;
      expect(rpcBatchJson.map((r) => r.id)).toEqual(["b1", "b2"]);

      // Verify analytics captured MCP calls as non-bot API/MCP traffic
      const summary = studio.analytics.getSummary("today");
      expect(summary.totals.botHits).toBe(0);
      // 2 search/taxonomy calls + 1 single code + 2 batch codes = 5 API calls
      expect(summary.totals.apiCalls).toBe(5);
      expect(summary.topComponents.some((c) => c.code === "UI-SHADCN-0001" && c.apiCalls === 2)).toBe(true);
      expect(summary.topComponents.some((c) => c.code === "MOT-CULTUI-0020" && c.apiCalls === 1)).toBe(true);
    } finally {
      studio.analytics.close();
    }
  });
});
