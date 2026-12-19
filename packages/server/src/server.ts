import path from "node:path";
import { fileURLToPath } from "node:url";
import { serve } from "@hono/node-server";
import {
  ClaudeUiComposer,
  DeterministicTemplateComposer,
  GenerationTraceStore,
} from "@uiux-agent/composer";
import {
  AntiScrapingGuard,
  HybridRetriever,
  OpenAICompatEmbeddingProvider,
  SqliteDesignSessionStore,
  SqliteGuardStateStore,
  SqliteRegistryStore,
} from "@uiux-agent/core";
import { createUiuxApp } from "./app.js";
import { loadServerSecurityConfig } from "./config.js";
import { loadModelOptions } from "./model-config.js";

const port = Number(process.env["UIUX_PORT"] ?? "8787");
const host = process.env["UIUX_HOST"] ?? "127.0.0.1";
const publicBaseUrl =
  process.env["UIUX_PUBLIC_BASE_URL"] ??
  `http://${host === "0.0.0.0" ? "127.0.0.1" : host}:${port}`;
// Match the ingest scripts even when pnpm starts the gateway from packages/server.
const dbPath = path.resolve(
  process.env["UIUX_DB_PATH"] ?? fileURLToPath(new URL("../../../data/registry.sqlite", import.meta.url)),
);
const security = loadServerSecurityConfig();
const store = new SqliteRegistryStore(dbPath);
const sessionStore = new SqliteDesignSessionStore(dbPath);
// Rate-limit and exposure counters persist in the same database, so they
// survive restarts and are shared by every gateway process using this file.
const guard = new AntiScrapingGuard(store, new SqliteGuardStateStore(dbPath));

const embeddingUrl = process.env["UIUX_EMBEDDING_URL"];
const embeddingKey = process.env["UIUX_EMBEDDING_API_KEY"];
const embeddingModel = process.env["UIUX_EMBEDDING_MODEL"];
const embeddings =
  embeddingUrl && embeddingKey && embeddingModel
    ? new OpenAICompatEmbeddingProvider({
        endpointUrl: embeddingUrl,
        apiKey: embeddingKey,
        model: embeddingModel,
      })
    : undefined;

const retriever = new HybridRetriever(store, embeddings);

const useDeterministic = process.env["UIUX_COMPOSER_MODE"] === "deterministic";
const composer = useDeterministic
  ? new DeterministicTemplateComposer()
  : new ClaudeUiComposer(loadModelOptions());

// Generation decision traces (admin plane + internal Studio). Written as JSON
// under <repo>/data/generation-traces by default so the Studio can read them.
const defaultTraceDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../data/generation-traces");
const tracesOff = process.env["UIUX_TRACES"] === "off";
const traceDir = path.resolve(process.env["UIUX_TRACE_DIR"] ?? defaultTraceDir);
const traceStore = tracesOff ? false as const : new GenerationTraceStore({ directory: traceDir });

const app = createUiuxApp({
  store,
  retriever,
  composer,
  tenants: security.tenants,
  adminKey: security.adminKey,
  signingSecret: security.signingSecret,
  sessionStore,
  publicBaseUrl,
  guard,
  traceStore,
});

serve({ fetch: app.fetch, port, hostname: host }, (info) => {
  console.log(
    `[uiux-agent-cloud] listening on http://${info.address}:${info.port} (db=${dbPath}, composer=${composer.mode})`,
  );
  console.log(
    tracesOff
      ? "[uiux-agent-cloud] generation traces: off (UIUX_TRACES=off)"
      : `[uiux-agent-cloud] generation traces: ${traceDir} (GET /admin/traces with x-admin-key)`,
  );
});
