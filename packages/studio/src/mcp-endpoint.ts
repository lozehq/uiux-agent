/**
 * Stateless Streamable HTTP MCP (Model Context Protocol) Endpoint (`/mcp`) for OCULI Studio.
 *
 * Implements MCP 2025-03-26 / 2024-11-05 JSON-RPC 2.0 over plain HTTP POST with:
 * - Zero persistent SSE connections & zero server-side session state (ideal for 2C2G servers).
 * - Four focused read-only tools for AI coding agents (Cursor, Claude Code, Windsurf, Cline, etc.):
 *   1. `oculi_list_taxonomy`        — 18 categories (+ code prefixes), 85 libraries, top tags
 *   2. `oculi_search_components`    — Bilingual keyword / category / tag / framework / code-prefix search
 *   3. `oculi_get_component_code`   — Complete runnable source bundle, closure deps & install command
 *   4. `oculi_get_components_batch` — Batch fetch up to 10 components (yielding event loop + flood cap)
 */

import type { Context, Hono } from "hono";
import { z } from "zod";
import { extractClientIp } from "./analytics-middleware.js";
import type { StyleCatalogStore } from "./catalog.js";
import type { CompleteComponentCodeBundle } from "./component-codes.js";

const SUPPORTED_PROTOCOL_VERSIONS = new Set(["2025-06-18", "2025-03-26", "2024-11-05"]);
const DEFAULT_PROTOCOL_VERSION = "2025-03-26";
const MAX_MCP_BODY_BYTES = 64 * 1024;
const MAX_JSONRPC_BATCH = 10;

export interface McpRouteOptions {
  /** Trust reverse-proxy headers for generous batch rate protection. */
  trustProxy?: boolean;
  /** Fired on read/search tool invocations for `/admin/analytics` telemetry. */
  onSearchCall?: (toolName: string, c: Context) => void;
  /** Fired whenever complete component source code is returned via MCP. */
  onCodeServed?: (codes: string[], c: Context) => void;
}

interface JsonRpcRequest {
  jsonrpc?: unknown;
  id?: string | number | null;
  method?: unknown;
  params?: unknown;
}

interface JsonRpcResponse {
  jsonrpc: "2.0";
  id: string | number | null;
  result?: unknown;
  error?: { code: number; message: string; data?: unknown };
}

const ListTaxonomyArgsSchema = z.object({
  includeTags: z.boolean().optional(),
  tagLimit: z.number().int().min(1).max(200).optional(),
});

const SearchComponentsArgsSchema = z.object({
  query: z.string().trim().max(120).optional(),
  category: z.string().trim().max(64).optional(),
  source: z.string().trim().max(64).optional(),
  tag: z.string().trim().max(120).optional(),
  codePrefix: z.string().trim().max(40).optional(),
  framework: z.enum(["react", "vue", "html-css", "svelte", "go"]).optional(),
  hasDemo: z.boolean().optional(),
  limit: z.number().int().min(1).max(25).optional(),
  offset: z.number().int().min(0).max(50_000).optional(),
});

const GetCodeArgsSchema = z.object({
  codeOrId: z.string().trim().min(1).max(160),
  includeDemo: z.boolean().optional(),
  includeDeps: z.boolean().optional(),
});

const GetBatchArgsSchema = z.object({
  codes: z.array(z.string().trim().min(1).max(160)).min(1).max(10),
  includeDemo: z.boolean().optional(),
  includeDeps: z.boolean().optional(),
});

const MCP_TOOLS = [
  {
    name: "oculi_list_taxonomy",
    description:
      "List OCULI's 18 semantic UI component categories (with permanent code prefixes like UI, BTN, MOT, CRD, AI), 85 open-source component libraries, frameworks, and top tags.",
    inputSchema: {
      type: "object",
      properties: {
        includeTags: { type: "boolean", description: "Include popular tags list (default true)." },
        tagLimit: { type: "integer", minimum: 1, maximum: 200, description: "Max tags to return (default 60)." },
      },
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
  },
  {
    name: "oculi_search_components",
    description:
      "Search OCULI's 20,749+ open-source UI components (shadcn/ui, Magic UI, Aceternity, Cult UI, Origin UI, React Bits, Prompt Kit, etc.) by English/Chinese keyword, category, library source, tag, framework, or component code prefix. Returns compact metadata and permanent component codes for fetching full source.",
    inputSchema: {
      type: "object",
      properties: {
        query: { type: "string", description: "English or Chinese search query, component slug, or exact code (e.g. 'pricing', '按钮', 'accordion', 'UI-SHADCN-0001')." },
        category: { type: "string", description: "Category ID from oculi_list_taxonomy (e.g. 'buttons-controls', 'cards-showcase', 'ai-agent', 'motion-micro')." },
        source: { type: "string", description: "Source library ID (e.g. 'shadcn', 'magicui', 'cult-ui', 'aceternity', 'originui', 'reactbits')." },
        tag: { type: "string", description: "Tag filter; comma-separated for multiple tags." },
        codePrefix: { type: "string", description: "Component code prefix (e.g. 'UI-SHADCN-', 'MOT-CULTUI-')." },
        framework: { type: "string", enum: ["react", "vue", "html-css", "svelte", "go"], description: "Target UI framework." },
        hasDemo: { type: "boolean", description: "Only return components that include an example/demo." },
        limit: { type: "integer", minimum: 1, maximum: 25, description: "Number of items per page (default 12, max 25)." },
        offset: { type: "integer", minimum: 0, description: "Pagination offset (default 0)." },
      },
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
  },
  {
    name: "oculi_get_component_code",
    description:
      "Fetch the complete runnable source code package for a single OCULI component by permanent code (e.g. 'UI-SHADCN-0001', 'MOT-CULTUI-0020') or ID (e.g. 'shadcn/accordion'), including all source files, internal dependency closure files, npm install command, and optional official demo.",
    inputSchema: {
      type: "object",
      properties: {
        codeOrId: { type: "string", description: "Permanent component code (e.g. 'UI-SHADCN-0001') or 'sourceId/slug' (e.g. 'cult-ui/collab-avatar')." },
        includeDemo: { type: "boolean", description: "Include official demo source files if available (default true)." },
        includeDeps: { type: "boolean", description: "Include resolved local dependency closure files such as lib/cn.ts (default true)." },
      },
      required: ["codeOrId"],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
  },
  {
    name: "oculi_get_components_batch",
    description:
      "Batch fetch complete runnable source code packages for 1 to 10 OCULI components in one call. Prefer oculi_search_components first to pick exact codes.",
    inputSchema: {
      type: "object",
      properties: {
        codes: {
          type: "array",
          items: { type: "string" },
          minItems: 1,
          maxItems: 10,
          description: "List of 1 to 10 component codes or IDs.",
        },
        includeDemo: { type: "boolean", description: "Include official demo files (default false for compact batch output)." },
        includeDeps: { type: "boolean", description: "Include local dependency closure files (default true)." },
      },
      required: ["codes"],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
  },
] as const;

const SERVER_INSTRUCTIONS = [
  "OCULI provides 20,749+ real open-source UI components across 85 libraries (React, Vue, HTML/CSS).",
  "Workflow: 1) Call oculi_search_components (or oculi_list_taxonomy) to find matching components and their permanent codes.",
  "2) Call oculi_get_component_code (or oculi_get_components_batch for up to 10 items) to fetch complete runnable source files, local dependency closure, and install command.",
].join(" ");

function okResult(id: string | number | null, result: unknown): JsonRpcResponse {
  return { jsonrpc: "2.0", id, result };
}

function errResult(id: string | number | null, code: number, message: string, data?: unknown): JsonRpcResponse {
  return {
    jsonrpc: "2.0",
    id,
    error: { code, message, ...(data !== undefined ? { data } : {}) },
  };
}

function toolSuccess(structured: Record<string, unknown>, textSummary?: string) {
  return {
    content: [
      {
        type: "text",
        text: textSummary ?? JSON.stringify(structured, null, 2),
      },
    ],
    structuredContent: structured,
    isError: false,
  };
}

function toolError(message: string) {
  return {
    content: [{ type: "text", text: message }],
    isError: true,
  };
}

function formatCodeBundleMarkdown(bundle: CompleteComponentCodeBundle, origin: string): string {
  const lines: string[] = [
    `# ${bundle.title} (${bundle.code})`,
    `- ID: ${bundle.id}`,
    `- Library: ${bundle.sourceName} | Framework: ${bundle.framework} | License: ${bundle.license}`,
    `- Category: ${bundle.categoryLabel} (${bundle.category})`,
    ...(bundle.tags.length ? [`- Tags: ${bundle.tags.join(", ")}`] : []),
    ...(bundle.installCommand ? [`- Install: \`${bundle.installCommand}\``] : []),
    ...(bundle.previewUrl ? [`- Live Preview: ${origin}${bundle.previewUrl}`] : []),
    "",
  ];

  for (const file of bundle.sourceFiles) {
    lines.push(`## Source: ${file.originalPath || file.fileName}`);
    lines.push("```tsx");
    lines.push(file.content);
    lines.push("```", "");
  }
  for (const dep of bundle.dependencyFiles) {
    lines.push(`## Dependency: ${dep.originalPath || dep.fileName} (from ${dep.fromId})`);
    lines.push("```tsx");
    lines.push(dep.content);
    lines.push("```", "");
  }
  for (const demo of bundle.demoFiles) {
    lines.push(`## Demo: ${demo.originalPath || demo.fileName}`);
    lines.push("```tsx");
    lines.push(demo.content);
    lines.push("```", "");
  }
  return lines.join("\n");
}

function publicOriginOf(c: Context): string {
  const proto = c.req.header("x-forwarded-proto")?.split(",")[0]?.trim() || new URL(c.req.url).protocol.replace(":", "");
  const host = c.req.header("x-forwarded-host")?.split(",")[0]?.trim() || c.req.header("host") || new URL(c.req.url).host;
  return `${proto}://${host}`;
}

export function registerMcpRoutes(
  app: Hono,
  catalog: StyleCatalogStore,
  options: McpRouteOptions = {},
): void {
  const trustProxy = Boolean(options.trustProxy);
  let cachedTaxonomy: { total: number; data: ReturnType<StyleCatalogStore["getTagCatalog"]> } | null = null;
  const mcpBatchRateWindow = new Map<string, { count: number; resetAt: number }>();

  const getTaxonomy = () => {
    const total = catalog.getOverview().totalComponents;
    if (!cachedTaxonomy || cachedTaxonomy.total !== total) {
      cachedTaxonomy = { total, data: catalog.getTagCatalog() };
    }
    return cachedTaxonomy.data;
  };

  async function handleToolCall(
    name: string,
    rawArgs: unknown,
    c: Context,
  ): Promise<ReturnType<typeof toolSuccess> | ReturnType<typeof toolError>> {
    const argsObj = rawArgs && typeof rawArgs === "object" && !Array.isArray(rawArgs) ? rawArgs : {};
    const origin = publicOriginOf(c);

    if (name === "oculi_list_taxonomy") {
      const parsed = ListTaxonomyArgsSchema.safeParse(argsObj);
      if (!parsed.success) return toolError(`Invalid arguments: ${parsed.error.message}`);
      const tax = getTaxonomy();
      const includeTags = parsed.data.includeTags ?? true;
      const tagLimit = parsed.data.tagLimit ?? 60;
      options.onSearchCall?.(name, c);
      return toolSuccess({
        totalComponents: tax.totalComponents,
        totalTags: tax.totalTags,
        categories: tax.categories,
        frameworks: tax.frameworks,
        kinds: tax.kinds,
        sourcesCount: tax.sources.length,
        topSources: tax.sources.slice(0, 40),
        ...(includeTags ? { topTags: tax.tags.slice(0, tagLimit) } : {}),
      });
    }

    if (name === "oculi_search_components") {
      const parsed = SearchComponentsArgsSchema.safeParse(argsObj);
      if (!parsed.success) return toolError(`Invalid arguments: ${parsed.error.message}`);
      const { query, category, source, tag, codePrefix, framework, hasDemo, limit = 12, offset = 0 } = parsed.data;
      const tags = tag
        ? tag
            .split(",")
            .map((t) => t.trim())
            .filter(Boolean)
        : undefined;
      const result = catalog.listComponentIndex({
        q: query || undefined,
        category: category || undefined,
        source: source || undefined,
        tag: tags && tags.length > 0 ? tags : undefined,
        code: codePrefix || undefined,
        framework,
        hasDemo,
        limit,
        offset,
      });
      options.onSearchCall?.(name, c);
      return toolSuccess({
        total: result.total,
        returned: result.returned,
        offset: result.offset,
        hasMore: result.hasMore,
        nextOffset: result.nextCursor ? Number(result.nextCursor) : null,
        items: result.items.map((it) => ({
          code: it.code,
          id: it.id,
          title: it.title,
          description: it.description,
          category: it.category,
          categoryLabel: it.categoryLabel,
          sourceId: it.sourceId,
          sourceName: it.sourceName,
          framework: it.framework,
          tags: it.tags,
          hasDemo: it.hasDemo,
          sourceOnly: it.sourceOnly,
          license: it.license,
          previewUrl: it.previewUrl ? `${origin}${it.previewUrl}` : null,
        })),
      });
    }

    if (name === "oculi_get_component_code") {
      const parsed = GetCodeArgsSchema.safeParse(argsObj);
      if (!parsed.success) return toolError(`Invalid arguments: ${parsed.error.message}`);
      const { codeOrId, includeDemo = true, includeDeps = true } = parsed.data;
      const bundle = catalog.getCompleteComponentCode(codeOrId, { includeDemo, includeDeps });
      if (!bundle) {
        return toolError(`Component not found: "${codeOrId}". Call oculi_search_components first to find valid codes.`);
      }
      options.onCodeServed?.([bundle.code], c);
      const structured = {
        ...bundle,
        previewUrl: bundle.previewUrl ? `${origin}${bundle.previewUrl}` : null,
      };
      return toolSuccess(structured, formatCodeBundleMarkdown(bundle, origin));
    }

    if (name === "oculi_get_components_batch") {
      const parsed = GetBatchArgsSchema.safeParse(argsObj);
      if (!parsed.success) return toolError(`Invalid arguments: ${parsed.error.message}`);

      const ip = extractClientIp(c, trustProxy);
      const now = Date.now();
      const bucket = mcpBatchRateWindow.get(ip);
      if (!bucket || now >= bucket.resetAt) {
        if (mcpBatchRateWindow.size >= 4096) mcpBatchRateWindow.clear();
        mcpBatchRateWindow.set(ip, { count: 1, resetAt: now + 60_000 });
      } else if (bucket.count >= 30) {
        return toolError("Rate limit exceeded: oculi_get_components_batch allows up to 30 batch calls/min per IP (300 components/min).");
      } else {
        bucket.count++;
      }

      const { codes, includeDemo = false, includeDeps = true } = parsed.data;
      const uniqueRefs = [...new Set(codes)];
      const items: CompleteComponentCodeBundle[] = [];
      const missing: string[] = [];

      for (let i = 0; i < uniqueRefs.length; i++) {
        const ref = uniqueRefs[i]!;
        const bundle = catalog.getCompleteComponentCode(ref, { includeDemo, includeDeps });
        if (bundle) items.push(bundle);
        else missing.push(ref);
        if ((i + 1) % 3 === 0 && i + 1 < uniqueRefs.length) {
          await new Promise<void>((resolve) => setImmediate(resolve));
        }
      }

      if (items.length > 0) {
        options.onCodeServed?.(
          items.map((it) => it.code),
          c,
        );
      }

      const md = items.map((it) => formatCodeBundleMarkdown(it, origin)).join("\n---\n\n");
      const summaryHeader = missing.length > 0 ? `Missing codes: ${missing.join(", ")}\n\n` : "";
      return toolSuccess(
        {
          requested: uniqueRefs.length,
          found: items.length,
          missing,
          items,
        },
        summaryHeader + (md || "No matching components found."),
      );
    }

    return toolError(`Unknown tool "${name}". Call tools/list to see available OCULI tools.`);
  }

  async function processRpcMessage(msg: JsonRpcRequest, c: Context): Promise<JsonRpcResponse | null> {
    if (!msg || typeof msg !== "object" || msg.jsonrpc !== "2.0" || typeof msg.method !== "string") {
      return errResult(null, -32600, "Invalid JSON-RPC 2.0 request");
    }
    const isNotification = msg.id === undefined;
    const id = (typeof msg.id === "string" || typeof msg.id === "number" || msg.id === null ? msg.id : null);
    const method = msg.method;
    const params = msg.params && typeof msg.params === "object" ? (msg.params as Record<string, unknown>) : {};

    // Notifications require no response body (Streamable HTTP returns 202 Accepted)
    if (isNotification || method.startsWith("notifications/")) {
      return null;
    }

    if (method === "initialize") {
      const requested = typeof params.protocolVersion === "string" ? params.protocolVersion : DEFAULT_PROTOCOL_VERSION;
      const negotiated = SUPPORTED_PROTOCOL_VERSIONS.has(requested) ? requested : DEFAULT_PROTOCOL_VERSION;
      return okResult(id, {
        protocolVersion: negotiated,
        capabilities: {
          tools: { listChanged: false },
        },
        serverInfo: {
          name: "oculi-ui-components",
          version: "1.0.0",
        },
        instructions: SERVER_INSTRUCTIONS,
      });
    }

    if (method === "ping") {
      return okResult(id, {});
    }

    if (method === "tools/list") {
      return okResult(id, { tools: MCP_TOOLS });
    }

    if (method === "tools/call") {
      const toolName = typeof params.name === "string" ? params.name : "";
      if (!toolName) {
        return errResult(id, -32602, "Missing required parameter: name");
      }
      const result = await handleToolCall(toolName, params.arguments, c);
      return okResult(id, result);
    }

    return errResult(id, -32601, `Method not found: ${method}`);
  }

  // Stateless Streamable HTTP MCP endpoint
  app.post("/mcp", async (c) => {
    const contentLength = Number(c.req.header("content-length") ?? 0);
    if (Number.isFinite(contentLength) && contentLength > MAX_MCP_BODY_BYTES) {
      return c.json(errResult(null, -32600, "Request body exceeds 64KB MCP limit"), 413);
    }

    const raw = await c.req.text().catch(() => "");
    if (!raw || raw.length > MAX_MCP_BODY_BYTES) {
      return c.json(errResult(null, -32700, "Empty or oversized JSON-RPC payload"), raw.length > MAX_MCP_BODY_BYTES ? 413 : 400);
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      return c.json(errResult(null, -32700, "Parse error: invalid JSON"), 400);
    }

    const negotiatedHeader = SUPPORTED_PROTOCOL_VERSIONS.has(c.req.header("mcp-protocol-version") ?? "")
      ? c.req.header("mcp-protocol-version")!
      : DEFAULT_PROTOCOL_VERSION;

    const responseHeaders = {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      "Mcp-Protocol-Version": negotiatedHeader,
    };

    if (Array.isArray(parsed)) {
      if (parsed.length === 0 || parsed.length > MAX_JSONRPC_BATCH) {
        return c.json(errResult(null, -32600, `JSON-RPC batch must contain 1 to ${MAX_JSONRPC_BATCH} items`), 400);
      }
      const replies: JsonRpcResponse[] = [];
      for (const item of parsed) {
        const res = await processRpcMessage(item as JsonRpcRequest, c);
        if (res) replies.push(res);
      }
      if (replies.length === 0) {
        return new Response(null, { status: 202, headers: { "Mcp-Protocol-Version": negotiatedHeader } });
      }
      return new Response(JSON.stringify(replies), { status: 200, headers: responseHeaders });
    }

    const reply = await processRpcMessage(parsed as JsonRpcRequest, c);
    if (!reply) {
      return new Response(null, { status: 202, headers: { "Mcp-Protocol-Version": negotiatedHeader } });
    }
    return new Response(JSON.stringify(reply), { status: 200, headers: responseHeaders });
  });

  // Streamable HTTP spec: stateless server without unsolicited SSE stream returns 405 for SSE GET,
  // while returning a clean discovery/setup card for browser/curl GET requests.
  app.get("/mcp", (c) => {
    const accept = (c.req.header("accept") ?? "").toLowerCase();
    if (accept.includes("text/event-stream") && !accept.includes("text/html")) {
      return new Response("Stateless MCP server: use POST /mcp with JSON-RPC 2.0.", {
        status: 405,
        headers: { Allow: "POST, DELETE, OPTIONS" },
      });
    }
    const origin = publicOriginOf(c);
    const overview = catalog.getOverview();
    return c.json(
      {
        name: "OCULI UI Component Library MCP Server",
        protocol: "MCP Streamable HTTP (stateless JSON-RPC 2.0)",
        protocolVersion: DEFAULT_PROTOCOL_VERSION,
        endpoint: `${origin}/mcp`,
        catalog: {
          totalComponents: overview.totalComponents,
          activeSources: overview.activeSources,
        },
        tools: MCP_TOOLS.map((t) => ({ name: t.name, description: t.description })),
        clientConfigExample: {
          mcpServers: {
            oculi: {
              url: `${origin}/mcp`,
            },
          },
        },
      },
      200,
      { "Cache-Control": "public, max-age=120" },
    );
  });

  app.delete("/mcp", () => new Response(null, { status: 204 }));
}
