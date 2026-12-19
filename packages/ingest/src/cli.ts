import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  OpenAICompatEmbeddingProvider,
  SqliteRegistryStore,
} from "@uiux-agent/core";
import {
  ClaudeComponentEnricher,
  HeuristicComponentEnricher,
} from "./enricher.js";
import { ingestComponentDirectory } from "./pipeline.js";
import { ingestStyleLibrary } from "./style-library-ingest.js";

const VALUE_FLAGS = new Set([
  "style-library",
  "source",
  "tokens",
  "db",
  "namespace",
  "sources",
  "kinds",
  "limit",
  "remove-ids",
  "exclude-sources",
]);

const BOOLEAN_FLAGS = new Set(["no-llm", "force", "dry-run"]);

export interface ParsedIngestCliArgs {
  mode: "style-library" | "directory" | "remove";
  styleLibraryDir?: string;
  /** `--remove-ids a,b`: delete these components from the namespace and do nothing else. */
  removeIds?: string[];
  sourceDir: string;
  tokensFile?: string;
  dbPath: string;
  namespace: string;
  noLlm: boolean;
  force: boolean;
  dryRun: boolean;
  sources?: string[];
  excludeSources?: string[];
  kinds?: string[];
  limit?: number;
}

function parseCsvArg(flag: string, value: string): string[] {
  const items = value
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
  if (items.length === 0) {
    throw new Error(`Flag --${flag} requires at least one non-empty value`);
  }
  return items;
}

export function parseIngestCliArgs(argv: string[]): ParsedIngestCliArgs {
  const values = new Map<string, string>();
  const flags = new Set<string>();

  for (let i = 0; i < argv.length; i++) {
    const token = argv[i]!;
    if (!token.startsWith("--")) {
      throw new Error(`Unexpected positional argument "${token}"`);
    }
    const key = token.slice(2);
    if (BOOLEAN_FLAGS.has(key)) {
      flags.add(key);
      continue;
    }
    if (VALUE_FLAGS.has(key)) {
      const next = argv[i + 1];
      if (!next || next.startsWith("--") || !next.trim()) {
        throw new Error(`Flag --${key} requires a value`);
      }
      values.set(key, next);
      i += 1;
      continue;
    }
    throw new Error(`Unknown flag "--${key}"`);
  }

  const styleLibraryRaw = values.get("style-library");
  const removeRaw = values.get("remove-ids");
  if (removeRaw !== undefined && (styleLibraryRaw !== undefined || values.has("source") || values.has("tokens"))) {
    throw new Error("--remove-ids cannot be combined with an ingestion source");
  }
  const mode: ParsedIngestCliArgs["mode"] =
    removeRaw !== undefined ? "remove" : styleLibraryRaw !== undefined ? "style-library" : "directory";

  const dryRun = flags.has("dry-run");
  const sourcesRaw = values.get("sources");
  const excludeRaw = values.get("exclude-sources");
  const kindsRaw = values.get("kinds");
  const limitRaw = values.get("limit");

  if (mode !== "style-library") {
    if (dryRun) {
      throw new Error("--dry-run is only supported with --style-library <dir>");
    }
    if (sourcesRaw !== undefined || excludeRaw !== undefined || kindsRaw !== undefined || limitRaw !== undefined) {
      throw new Error(
        "--sources, --exclude-sources, --kinds, and --limit are only supported with --style-library <dir>",
      );
    }
  }

  let limit: number | undefined;
  if (limitRaw !== undefined) {
    if (!/^[1-9]\d*$/.test(limitRaw.trim())) {
      throw new Error(`Flag --limit must be a positive integer, received "${limitRaw}"`);
    }
    limit = Number.parseInt(limitRaw.trim(), 10);
  }

  const namespace = (values.get("namespace") ?? "default").trim();
  if (!namespace) {
    throw new Error("Flag --namespace must not be empty");
  }

  return {
    mode,
    styleLibraryDir:
      styleLibraryRaw !== undefined ? path.resolve(styleLibraryRaw) : undefined,
    sourceDir: path.resolve(values.get("source") ?? "./fixtures/components"),
    tokensFile: values.has("tokens")
      ? path.resolve(values.get("tokens")!)
      : undefined,
    dbPath: path.resolve(values.get("db") ?? "./data/registry.sqlite"),
    namespace,
    noLlm: flags.has("no-llm"),
    force: flags.has("force"),
    dryRun,
    sources:
      sourcesRaw !== undefined ? parseCsvArg("sources", sourcesRaw) : undefined,
    kinds: kindsRaw !== undefined ? parseCsvArg("kinds", kindsRaw) : undefined,
    limit,
    ...(excludeRaw !== undefined ? { excludeSources: parseCsvArg("exclude-sources", excludeRaw) } : {}),
    ...(removeRaw !== undefined ? { removeIds: parseCsvArg("remove-ids", removeRaw) } : {}),
  };
}

export async function runIngestCli(argv: string[]): Promise<void> {
  const parsed = parseIngestCliArgs(argv);
  if (parsed.mode === "remove") {
    const store = new SqliteRegistryStore(parsed.dbPath);
    try {
      const removed = store.removeComponents(parsed.namespace, parsed.removeIds ?? []);
      console.log(JSON.stringify({ ok: true, mode: parsed.mode, dbPath: parsed.dbPath, namespace: parsed.namespace, requested: parsed.removeIds?.length ?? 0, removed }, null, 2));
    } finally {
      store.close();
    }
    return;
  }

  const store = new SqliteRegistryStore(
    parsed.dryRun && !existsSync(parsed.dbPath) ? ":memory:" : parsed.dbPath,
  );
  const enricher = parsed.noLlm
    ? new HeuristicComponentEnricher()
    : new ClaudeComponentEnricher();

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

  try {
    const summary =
      parsed.mode === "style-library"
        ? await ingestStyleLibrary({
            styleLibraryDir: parsed.styleLibraryDir!,
            tokensFile: parsed.tokensFile,
            namespace: parsed.namespace,
            store,
            enricher,
            embeddings,
            sources: parsed.sources,
            excludeSources: parsed.excludeSources,
            kinds: parsed.kinds,
            limit: parsed.limit,
            dryRun: parsed.dryRun,
            force: parsed.force,
          })
        : await ingestComponentDirectory({
            sourceDir: parsed.sourceDir,
            tokensFile: parsed.tokensFile,
            namespace: parsed.namespace,
            store,
            enricher,
            embeddings,
            force: parsed.force,
          });

    console.log(
      JSON.stringify(
        {
          ok: true,
          mode: parsed.mode,
          dbPath: parsed.dbPath,
          enricherMode: enricher.mode,
          ...summary,
        },
        null,
        2,
      ),
    );
  } finally {
    store.close();
  }
}

function isDirectExecution(): boolean {
  const entryArg = process.argv[1];
  if (!entryArg) return false;
  const selfPath = path.resolve(fileURLToPath(import.meta.url));
  const invokedPath = path.resolve(entryArg);
  return process.platform === "win32"
    ? selfPath.toLowerCase() === invokedPath.toLowerCase()
    : selfPath === invokedPath;
}

if (isDirectExecution()) {
  runIngestCli(process.argv.slice(2)).catch((err) => {
    console.error("Ingestion failed:", err instanceof Error ? err.message : err);
    process.exitCode = 1;
  });
}
