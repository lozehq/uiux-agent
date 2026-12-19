/**
 * Offline by default. Run with Node >=24 (native TypeScript stripping).
 * --generate requires --brief <file>, ANTHROPIC_BASE_URL and ANTHROPIC_AUTH_TOKEN.
 * Optional --reingest refreshes only the isolated full-registry backup.
 * --generate --diagnose stops on the first rejected tool and keeps guarded replay inputs privately.
 * This harness never authors a page, bypasses gates, or records model transcripts.
 */
import { createHash, randomBytes } from "node:crypto";
import { DatabaseSync, backup } from "node:sqlite";
import { mkdirSync, mkdtempSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
import { spawn } from "node:child_process";
import { isDeepStrictEqual } from "node:util";
import { loopbackRequest } from "./workbench-http.mts";
import { DiagnosticCapture } from "./workbench-diagnostics.mts";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const ids = ["message-pair", "agent-plan", "tool-group", "artifact-card"].map(x => `assistant-ui/elements-${x}`);
const budgetMs = 12 * 60 * 1000;
const privateKeys = new Set(["sourceFiles", "privateVault", "licenseText", "sourceRoot", "repositoryPath", "extensionGuide"]);
const allowedTools = new Set(["vault_read_design_tokens", "vault_write_css", "vault_write_app_module", "vault_write_mount_copy", "vault_submit_synthesized_ui"]);
export const hash = (value: string | Uint8Array) => createHash("sha256").update(value).digest("hex");
export const deadlineSignal = (ms = budgetMs) => AbortSignal.timeout(ms);
function fail(code: string): never { throw new Error(`HARNESS:${code}`); }

export function assertPublicPayload(body: string, secrets: string[] = [], mother: string[] = []): void {
  const visit = (value: unknown, depth = 0): void => {
    if (depth > 40) fail("payload_depth");
    if (typeof value === "string") {
      // Tool content often contains nested JSON. Ordinary prose mentioning a key is safe.
      if (/^\s*[\[{]/.test(value)) {
        let decoded: unknown;
        try { decoded = JSON.parse(value); } catch { /* Not JSON: inspect as text below. */ }
        if (decoded !== undefined) { visit(decoded, depth + 1); return; }
      }
      if (/\b[A-Za-z]:[\\/]|\/(?:Users|home|tmp|private|etc)\/|\\\\[^\\\s]+\\|AIGC-dm|UIUX-agent/i.test(value)) fail("private_path");
      if (secrets.some(s => s.length > 0 && value.includes(s))) fail("secret_boundary");
      if (mother.some(s => s.length > 0 && value.includes(s))) fail("mother_source_boundary");
    } else if (Array.isArray(value)) {
      value.forEach(v => visit(v, depth + 1));
    } else if (value && typeof value === "object") {
      for (const [key, entry] of Object.entries(value)) {
        if (privateKeys.has(key)) fail("private_field");
        visit(entry, depth + 1);
      }
    }
  };
  visit(body);
}

export function assertLocalGateway(value: string): URL {
  const url = new URL(value);
  if (url.protocol !== "http:" || !["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)
    || url.username || url.password || url.search || url.hash) fail("local_gateway_required");
  return url;
}

export async function backupRegistry(source: string, destination: string): Promise<void> {
  const db = new DatabaseSync(source, { readOnly: true });
  try { await backup(db, destination); } finally { db.close(); }
}

export function designPrompt(brief: string): string {
  const headings = ["视觉方向", "结构和内容", "交互要求"];
  const sections = headings.map(heading => {
    const section = brief.split(`## ${heading}\n`)[1]?.split("\n## ")[0]?.trim();
    if (!section) fail("brief_section_missing");
    return `${heading}\n${section}`;
  });
  return "制作中文 AI Agent 工作台「循迹」。所有运行明确标记为交互演示，不发送真实业务请求。保留母组件原生样式，禁止改写内部 DOM。\n" + sections.join("\n\n");
}

export function makeRequest(prompt: string) {
  return { namespace: "default", prompt, componentIds: ids, deliveryMode: "specialized-export",
    targetTitle: "循迹 · Agent 工作台",
    hostStack: { dependencies: { react: "^19.0.0", "react-dom": "^19.0.0", typescript: "^5.0.0", tailwindcss: "^4.0.0" } },
    customizations: { copyLanguage: "简体中文", brandColors: { primary: "#234a78", surface: "#faf9f6" }, tone: "温暖纸面、墨黑正文、克制深蓝" } };
}

type ExportFile = { path: string; contents: string; sha256: string };
export function exportFiles(files: ExportFile[], manifest: { entry: string; files: { path: string; sha256: string }[] }): ExportFile[] {
  const names = new Set<string>();
  for (const file of files) {
    if (!/^[A-Za-z0-9_.@/-]+$/.test(file.path) || file.path.startsWith("/")
      || file.path.split("/").some(x => !x || x === "." || x === "..")
      || /^(receipt\.json|preview\.html|sources\.json|search\.json)$/i.test(file.path)
      || names.has(file.path.toLowerCase()) || hash(file.contents) !== file.sha256) fail("export_file_invalid");
    names.add(file.path.toLowerCase());
  }
  const self = files.find(f => f.path === "uiux-export/uiux-export.json");
  if (self) {
    let embedded: unknown;
    try { embedded = JSON.parse(self.contents); } catch { fail("export_manifest_invalid"); }
    if (!isDeepStrictEqual(embedded, manifest)) fail("export_manifest_invalid");
  }
  const listedFiles = files.filter(f => f !== self);
  if (!listedFiles.length || !listedFiles.some(f => f.path === manifest.entry) || manifest.files.length !== listedFiles.length
    || new Set(manifest.files.map(f => f.path)).size !== listedFiles.length
    || manifest.files.some(f => f.path === self?.path)
    || manifest.files.some(m => !files.some(f => f.path === m.path && f.sha256 === m.sha256))) fail("export_manifest_invalid");
  return files;
}

export function safeFailure(error: unknown) {
  const message = error instanceof Error ? error.message : "";
  const cause = error instanceof Error ? error.cause as { code?: unknown } | undefined : undefined;
  return {
    reason: /^HARNESS:[a-z_]+$/.test(message) ? message.slice(8) : "platform_or_runtime_error",
    ...(error instanceof Error && /^(?:Error|TypeError|AbortError|TimeoutError)$/.test(error.name) ? { errorType: error.name } : {}),
    ...(typeof cause?.code === "string" && /^(?:UND_ERR_[A-Z_]+|E[A-Z_]+)$/.test(cause.code) ? { causeCode: cause.code } : {}),
  };
}
const safeCode = (x: unknown) => typeof x === "string" && /^(ERR_[A-Z0-9_]+|GW|IR|DISC|PLAN|SYNTH|GATE|PREV|EXP|DATA|INGEST)$/.test(x) ? x : undefined;

async function run(out: string) {
  // Dynamic imports keep unit tests independent of package builds.
  const cr = createRequire(join(root, "packages/composer/package.json"));
  const sr = createRequire(join(root, "packages/server/package.json"));
  const C = await import("../packages/composer/dist/index.js");
  const Core = await import("../packages/core/dist/index.js");
  const S = await import("../packages/schema/dist/index.js");
  const { createUiuxApp } = await import("../packages/server/dist/index.js");
  const { prepareClaudeHostMode } = await import("../packages/composer/dist/plane-b/claude-host-mode.js");
  const generate = process.argv.includes("--generate");
  const diagnose = process.argv.includes("--diagnose");
  if (diagnose && !generate) fail("diagnose_requires_generate");
  const started = Date.now();
  const cancellation = new AbortController();
  const signal = AbortSignal.any([deadlineSignal(), cancellation.signal]);
  const receipt: any = { status: "running", mode: diagnose ? "first-rejection-diagnostic" : generate ? "generate" : "offline-preflight",
    planningMode: "selected-components", totalBudgetMs: budgetMs, model: "auto/kimi-k3.1-pro",
    networkRequests: 0, requests: [], tools: [], gates: "unchanged", browserAcceptance: "pending-main-thread" };
  let store: any, sessions: any, listener: any, stage = "backup";
  let diagnostic: DiagnosticCapture | undefined;
  const save = () => writeFileSync(join(out, "receipt.json"), JSON.stringify(receipt, null, 2));
  const artifact = (name: string, value: unknown) => writeFileSync(join(out, name), JSON.stringify(value, null, 2), { flag: "wx" });
  const persistStage = (value: string) => { stage = value; receipt.stage = value; save(); };
  // No platform logging: raw exceptions may include source paths or model text.
  for (const method of ["log", "info", "warn", "debug", "error"] as const) console[method] = () => {};
  try {
    save();
    const scratch = mkdtempSync(join(tmpdir(), "uiux-workbench-private-"));
    await backupRegistry(join(root, "data/registry.sqlite"), join(scratch, "registry.sqlite"));
    receipt.backup = { method: "node:sqlite.backup", sourceReadOnly: true, fullRegistry: true };
    store = new Core.SqliteRegistryStore(join(scratch, "registry.sqlite"));
    if (process.argv.includes("--reingest")) {
      persistStage("offline_reingest");
      const { ingestStyleLibrary } = await import("../packages/ingest/dist/index.js");
      const result = await ingestStyleLibrary({ styleLibraryDir: join(root, "style-library"), store,
        namespace: "default", sources: ["assistant-ui"], force: true });
      receipt.reingest = { performed: true, ingested: result.ingestedComponents.length };
    }
    persistStage("request_contract");
    const briefArg = process.argv.indexOf("--brief");
    if (briefArg < 0 || !process.argv[briefArg + 1]) fail("brief_required");
    const request = S.GenerateUiRequestSchema.parse(makeRequest(designPrompt(readFileSync(resolve(process.argv[briefArg + 1]!), "utf8").replace(/\r\n/g, "\n"))));
    assertPublicPayload(JSON.stringify(request));
    const key = randomBytes(32).toString("hex");
    const retriever = new Core.HybridRetriever(store);
    sessions = new Core.SqliteDesignSessionStore(":memory:");
    let composer: any = new C.DeterministicTemplateComposer();
    let app: any;
    let base = "http://127.0.0.1";
    const createApp = () => createUiuxApp({ store, retriever, composer, sessionStore: sessions,
      tenants: [{ tenantId: "agent-workbench-validation", apiKey: key, namespaces: ["default"],
        allowSpecializedExport: true, allowHostSourceExport: true, maxRequestsPerMinute: 30, maxUniqueComponentsPerHour: 100 }],
      adminKey: randomBytes(32).toString("hex"), signingSecret: randomBytes(32).toString("hex"),
      publicBaseUrl: base, traceStore: false });
    if (generate) {
      const { serve } = sr("@hono/node-server");
      await new Promise<void>((done, reject) => {
        listener = serve({ hostname: "127.0.0.1", port: 0, fetch: (req: Request) => app.fetch(req) }, () => done());
        listener.once("error", reject);
      });
      base = `http://127.0.0.1:${listener.address().port}`;
    }
    app = createApp();
    const api = async (route: string, body?: unknown): Promise<Response> => {
      const url = new URL(route, base);
      if (url.origin !== base) fail("foreign_api_origin");
      const options = { method: body === undefined ? "GET" : "POST", signal, redirect: "error" as const,
        headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }) };
      return generate ? loopbackRequest(base, url.href, key, signal, body) : app.request(url.href, options);
    };
    persistStage("catalog_search");
    const searches: any[] = [];
    const found = new Set<string>();
    for (const query of ["message pair", "agent plan", "tool group", "artifact card", "ToolGroup"]) {
      const search = S.CapabilitySearchRequestSchema.parse({ namespace: "default", query, limit: 8, maxTokens: 12000,
        filters: { framework: "react-tsx" } });
      const response = await api("/v1/capabilities/search", search);
      if (response.status !== 200) fail("catalog_search_failed");
      const value = await response.json();
      assertPublicPayload(JSON.stringify(value));
      const result = S.CapabilitySearchResponseSchema.parse(value);
      result.cards.forEach(card => found.add(card.contract.id));
      searches.push({ query: search.query, status: response.status,
        cards: result.cards.map(card => ({ componentId: card.contract.id, score: card.score })),
        responseSha256: hash(JSON.stringify(value)) });
    }
    artifact("search.json", searches);
    if (!ids.every(id => found.has(id))) fail("catalog_selection_missing");
    receipt.selectedComponentIds = ids;
    persistStage("license_and_native_mounts");
    const closure = store.getPrivateBundleClosure("default", ids);
    if (closure.components.length !== 4 || closure.missingInternalDeps.length) fail("closure_incomplete");
    const sources = closure.components.map((v: any) => {
      if (v.provenance.license !== "MIT" || !v.provenance.licenseText?.includes("Permission is hereby granted")) fail("license_unverified");
      return { componentId: v.id, license: v.provenance.license, licenseTextSha256: hash(v.provenance.licenseText),
        publicUrls: Object.values(v.provenance).filter((x: any) => typeof x === "string" && /^https:\/\/(?:github\.com|(?:www\.)?assistant-ui\.com)\//.test(x)),
        sourceFilesSha256: hash(JSON.stringify(v.sourceFiles)) };
    });
    artifact("sources.json", sources);
    const mother = [...closure.components.flatMap((v: any) => v.sourceFiles.map((f: any) => f.content)),
      ...closure.sharedModules.map((v: any) => v.content)].flatMap((source: string) => {
      const fragments: string[] = [];
      for (let i = 0; i + 160 <= source.length; i += 80) fragments.push(source.slice(i, i + 160));
      return fragments;
    });
    const secrets = [process.env.ANTHROPIC_AUTH_TOKEN, process.env.ANTHROPIC_API_KEY, key].filter((x): x is string => !!x);
    const guard = (value: unknown) => assertPublicPayload(typeof value === "string" ? value : JSON.stringify(value), secrets, mother);
    if (diagnose) {
      diagnostic = new DiagnosticCapture({
        request,
        guard: value => {
          guard(value);
          if (!C.checkOutputForVaultLeak(value, closure).passed) fail("diagnostic_snapshot_leak");
        },
        persist: snapshot => {
          const temporary = join(scratch, "diagnostic.next.json");
          writeFileSync(temporary, JSON.stringify(snapshot), { mode: 0o600 });
          renameSync(temporary, join(scratch, "diagnostic.json"));
        },
        onEvent: event => {
          receipt.tools.push({ ...event, elapsedMs: Date.now() - started });
          receipt.diagnostic = { snapshotId: basename(scratch), snapshotAvailable: diagnostic!.snapshotAvailable,
            firstRejection: diagnostic!.rejection };
          save();
          process.stdout.write(JSON.stringify({ event: "diagnostic-tool", ...event }) + "\n");
        },
      });
    }
    const hostStack = Core.resolveHostStackProfile(request.hostStack);
    const blueprint = await new C.DeterministicPlanner().plan({ request, hostStack, catalog: {
      getPublicContractsByIds: (x: string[]) => store.getPublicContractsByIds("default", x),
      getDesignTokens: () => store.getDesignTokens("default"), searchCapabilities: () => fail("unexpected_planner_search") } });
    const solved = C.resolveBlueprintCompatibility({ blueprint, namespace: "default", deliveryMode: request.deliveryMode,
      explicitComponentIds: new Set(ids), store, hostStack });
    const prepared = await prepareClaudeHostMode({ namespace: "default", store, solved, pageTitle: request.targetTitle ?? "循迹",
      lang: "zh-CN", exportMode: { hostFramework: "react-tsx" }, scheme: "light" });
    if (!prepared.mode || prepared.fallbacks.length || prepared.mode.slots.length !== 4) fail("joint_native_compile_failed");
    receipt.nativeMounts = 4;
    receipt.fallbacks = 0;
    persistStage("outbound_preflight");
    let inspected = false;
    const inspect = (params: any) => {
      if (params.tools.some((t: any) => !allowedTools.has(t.name))) fail("unexpected_model_tool");
      guard({ system: params.system, messages: params.messages, tools: params.tools.map((t: any) => ({ name: t.name, description: t.description, input_schema: t.input_schema })) });
      const payload = JSON.parse(params.messages[0].content);
      if (payload.hostMounts?.length !== 4 || payload.hostFallbacks?.length) fail("native_slots_missing");
      if (JSON.stringify(payload.hostMounts.map((m: any) => m.componentId).sort()) !== JSON.stringify([...ids].sort())) fail("native_slots_mismatch");
      inspected = true;
    };
    const diagnosticClient: any = { beta: { messages: { toolRunner(params: any) { inspect(params); fail("offline_diagnostic_stop"); } } } };
    try {
      await new C.ClaudeUiComposer({ client: diagnosticClient, model: receipt.model, planningMode: "selected-components" })
        .compose({ request, store, retriever, hostSourceExport: true });
    } catch (error) {
      if (!inspected) throw error;
    }
    if (!inspected) fail("outbound_preflight_not_reached");
    receipt.outboundPreflight = "passed";
    if (!generate) { receipt.status = "preflight-passed"; return; }
    persistStage("gateway_configuration");
    if (!process.env.ANTHROPIC_BASE_URL || !process.env.ANTHROPIC_AUTH_TOKEN) fail("gateway_configuration_missing");
    const upstream = assertLocalGateway(process.env.ANTHROPIC_BASE_URL);
    const Anthropic = cr("@anthropic-ai/sdk").default;
    const client = new Anthropic({ baseURL: upstream.href, authToken: process.env.ANTHROPIC_AUTH_TOKEN,
      apiKey: null, maxRetries: 0, logLevel: "off",
      fetch: async (url: any, options: any) => {
        diagnostic?.signal.throwIfAborted();
        if (new URL(String(url)).origin !== upstream.origin) fail("foreign_gateway_origin");
        guard(options.body);
        const wire = JSON.parse(options.body);
        if (!Array.isArray(wire.tools) || wire.tools.some((t: any) => !allowedTools.has(t.function?.name))) fail("unexpected_wire_tool");
        receipt.networkRequests++;
        const signals = [signal, ...(diagnostic ? [diagnostic.signal] : []), ...(options.signal ? [options.signal] : [])];
        try {
          const response = await fetch(url, { ...options, signal: AbortSignal.any(signals), redirect: "error" });
          receipt.requests.push({ status: response.status, elapsedMs: Date.now() - started });
          save();
          return response;
        } catch (error) {
          receipt.transportFailure = safeFailure(error);
          receipt.requests.push({ status: null, elapsedMs: Date.now() - started, failure: receipt.transportFailure });
          save();
          throw error;
        }
      } });
    client.fetch = C.kimiMessagesFetch(client.fetch.bind(client));
    const runner = client.beta.messages.toolRunner.bind(client.beta.messages);
    client.beta.messages.toolRunner = (params: any) => {
      inspect(params);
      for (const tool of params.tools) {
        const original = tool.run.bind(tool);
        tool.run = async (input: unknown) => {
          if (diagnostic) return diagnostic.run(tool.name, input, original);
          const result = await original(input);
          guard(result);
          let value: any = {};
          try { value = typeof result === "string" ? JSON.parse(result) : result; } catch { /* Status only. */ }
          const status = typeof value?.status === "string" && /^[a-z_]+$/.test(value.status) ? value.status : "returned";
          receipt.tools.push({ name: tool.name, status, elapsedMs: Date.now() - started });
          save();
          process.stdout.write(JSON.stringify({ event: "tool", name: tool.name, status }) + "\n");
          return result;
        };
      }
      return runner(params); // Preserve SDK APIPromise and runner semantics.
    };
    composer = new C.ClaudeUiComposer({ client, model: receipt.model, planningMode: "selected-components" });
    app = createApp();
    persistStage("generation");
    const response = await api("/v1/generate", request);
    const raw = await response.text();
    receipt.response = { status: response.status, sha256: hash(raw), bytes: Buffer.byteLength(raw) };
    if (diagnostic?.rejection) {
      receipt.status = "diagnostic-stopped";
      receipt.failureStage = diagnostic.rejection.stage;
      receipt.failure = { reason: "first_rejection_captured" };
      return;
    }
    const value = JSON.parse(raw);
    if (response.status !== 201) {
      receipt.platformError = { code: safeCode(value.code), ownerModule: safeCode(value.ownerModule) };
      fail("generation_failed");
    }
    const result = S.GenerateUiResponseSchema.parse(value);
    // Preserve the authorized API delivery privately before harness assertions, never in logs.
    if (diagnose) writeFileSync(join(scratch, "api-delivery.json"), raw, { flag: "wx", mode: 0o600 });
    persistStage("export_validation");
    const manifest = result.specializedExport?.manifest;
    if (!manifest || !result.specializedExport?.files) fail("specialized_export_missing");
    if (manifest.components.some(c => c.license !== "MIT")
      || JSON.stringify(manifest.components.map(c => c.componentId).sort()) !== JSON.stringify([...ids].sort())) fail("export_components_mismatch");
    const files = exportFiles(result.specializedExport.files, manifest);
    if (files.some(f => !S.isSafeExportPath(f.path))) fail("export_path_invalid");
    const preview = await api(result.previewUrl);
    const html = await preview.text();
    if (preview.status !== 200 || !/<html\b/i.test(html) || !ids.every(id => html.includes(id))) fail("preview_invalid");
    // API files and preview are saved unchanged, never reconstructed or patched.
    for (const file of files) {
      const dest = join(out, file.path);
      mkdirSync(dirname(dest), { recursive: true });
      writeFileSync(dest, file.contents, { flag: "wx" });
    }
    writeFileSync(join(out, "preview.html"), html, { flag: "wx" });
    receipt.files = files.map(f => ({ path: f.path, sha256: f.sha256, bytes: Buffer.byteLength(f.contents) }));
    receipt.preview = { sha256: hash(html), bytes: Buffer.byteLength(html) };
    receipt.manifest = manifest;
    receipt.usage = result.usage;
    receipt.status = "delivered-awaiting-browser";
  } catch (error) {
    receipt.status = diagnostic?.rejection ? "diagnostic-stopped" : "failed";
    receipt.failureStage = diagnostic?.rejection?.stage ?? stage;
    receipt.failure = diagnostic?.rejection ? { reason: "first_rejection_captured" } : safeFailure(error);
    receipt.deadlineReached = signal.aborted; process.exitCode = diagnostic?.rejection ? 0 : 1;
  } finally {
    cancellation.abort();
    receipt.elapsedMs = Date.now() - started;
    save();
    listener?.closeAllConnections(); listener?.close();
    sessions?.close(); store?.close();
    process.stdout.write(JSON.stringify({ output: out, ...receipt }) + "\n");
  }
}

// A separate supervisor enforces a wall-clock cutoff even during blocking native work.
async function cli() {
  if (process.argv.includes("--worker")) {
    try { await run(process.env.UIUX_WORKBENCH_OUTPUT!); }
    catch (error) {
      const receipt = { status: "failed", failureStage: "package_loading", failure: safeFailure(error) };
      writeFileSync(join(process.env.UIUX_WORKBENCH_OUTPUT!, "receipt.json"), JSON.stringify(receipt, null, 2));
      process.stdout.write(JSON.stringify(receipt) + "\n"); process.exitCode = 1;
    }
    return;
  }
  const out = join(root, "data/export-samples", `agent-workbench-${new Date().toISOString().replace(/[:.]/g, "-")}-${randomBytes(3).toString("hex")}`);
  mkdirSync(out, { recursive: true });
  const child = spawn(process.execPath, [...process.execArgv, fileURLToPath(import.meta.url), ...process.argv.slice(2), "--worker"],
    { env: { ...process.env, UIUX_WORKBENCH_OUTPUT: out }, stdio: ["ignore", "inherit", "ignore"] });
  let expired = false;
  const timer = setTimeout(() => { expired = true; child.kill("SIGKILL"); }, budgetMs);
  child.on("error", () => { clearTimeout(timer); process.exitCode = 1; });
  child.on("exit", code => {
    clearTimeout(timer);
    if (expired) {
      let prior: any = {};
      try { prior = JSON.parse(readFileSync(join(out, "receipt.json"), "utf8")); } catch {}
      writeFileSync(join(out, "receipt.json"), JSON.stringify({ ...prior, status: "failed", failureStage: prior.stage,
        failure: { reason: "total_deadline" }, deadlineReached: true }, null, 2));
      process.stdout.write(JSON.stringify({ output: out, status: "failed", reason: "total_deadline" }) + "\n");
    }
    process.exitCode = expired ? 1 : (code ?? 1);
  });
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await cli();
