/**
 * Offline replay of a guarded diagnostic snapshot, never a new model generation.
 * node scripts/replay-agent-workbench.mts --snapshot <private-directory>/diagnostic.json
 */
import { readFileSync, writeFileSync, mkdtempSync, mkdirSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { dirname, join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { backupRegistry, assertPublicPayload, safeFailure, exportFiles, hash } from "./validate-agent-workbench.mts";
import { replayToolCalls, summarizeReply, type DiagnosticSnapshot, type DiagnosticSummary } from "./workbench-diagnostics.mts";

export async function replaySnapshot(snapshotFile: string, deliveryDirectory?: string) {
  const C = await import("../packages/composer/dist/index.js");
  const Core = await import("../packages/core/dist/index.js");
  const S = await import("../packages/schema/dist/index.js");
  const snapshot = JSON.parse(readFileSync(snapshotFile, "utf8")) as DiagnosticSnapshot;
  if (snapshot.formatVersion !== 1 || !snapshot.snapshotAvailable || !Array.isArray(snapshot.calls)
    || !snapshot.calls.length || snapshot.calls.length > 100) throw new Error("HARNESS:invalid_snapshot");
  const request = S.GenerateUiRequestSchema.parse(snapshot.request);
  const scratch = mkdtempSync(join(tmpdir(), "uiux-workbench-replay-"));
  await backupRegistry(join(dirname(snapshotFile), "registry.sqlite"), join(scratch, "registry.sqlite"));
  const store = new Core.SqliteRegistryStore(join(scratch, "registry.sqlite"));
  const reports: DiagnosticSummary[] = [];
  let replayed = false;
  try {
    const closure = store.getPrivateBundleClosure(request.namespace, request.componentIds ?? []);
    const guard = (value: unknown) => {
      assertPublicPayload(JSON.stringify(value), [
        process.env.ANTHROPIC_API_KEY, process.env.ANTHROPIC_AUTH_TOKEN,
      ].filter((x): x is string => !!x));
      if (!C.checkOutputForVaultLeak(value, closure).passed) throw new Error("HARNESS:unsafe_replay_snapshot");
    };
    // There is no real SDK, fetch, gateway URL or model client in this replay.
    const client: any = { beta: { messages: { toolRunner(params: any) {
      return { async *[Symbol.asyncIterator]() {
        await replayToolCalls(params.tools, snapshot.calls, guard, (call, reply) => {
          reports.push(summarizeReply(call.name, reply, guard));
        });
        replayed = true;
        yield {
          async *[Symbol.asyncIterator]() { /* no provider stream */ },
          async finalMessage() {
            return { model: "offline-diagnostic-replay", stop_reason: "end_turn", content: [],
              usage: { input_tokens: 0, output_tokens: 0 } };
          },
        };
      } };
    } } } };
    let pipelineCode: string | undefined;
    let pipelineFailure: ReturnType<typeof safeFailure> | undefined;
    let accepted = false;
    let delivery: Record<string, unknown> | undefined;
    try {
      const composer = new C.ClaudeUiComposer({ client, model: "auto/kimi-k3.1-pro", planningMode: "selected-components" });
      if (deliveryDirectory) {
        const { createUiuxApp } = await import("../packages/server/dist/index.js");
        const key = randomBytes(32).toString("hex");
        const sessions = new Core.SqliteDesignSessionStore(":memory:");
        try {
          const app = createUiuxApp({ store, retriever: new Core.HybridRetriever(store), composer,
            sessionStore: sessions, traceStore: false,
            tenants: [{ tenantId: "offline-workbench-replay", apiKey: key, namespaces: [request.namespace],
              allowSpecializedExport: true, allowHostSourceExport: true, maxRequestsPerMinute: 20, maxUniqueComponentsPerHour: 100 }],
            adminKey: randomBytes(32).toString("hex"), signingSecret: randomBytes(32).toString("hex") });
          const response = await app.request("/v1/generate", { method: "POST",
            headers: { authorization: `Bearer ${key}`, "content-type": "application/json" }, body: JSON.stringify(request) });
          if (response.status !== 201) throw new Error("HARNESS:replay_api_rejected");
          const result = S.GenerateUiResponseSchema.parse(await response.json());
          const exported = result.specializedExport;
          if (!exported?.files || !exported.manifest) throw new Error("HARNESS:replay_export_missing");
          const files = exportFiles(exported.files, exported.manifest);
          const preview = await app.request(result.previewUrl);
          if (preview.status !== 200) throw new Error("HARNESS:replay_preview_rejected");
          const html = await preview.text();
          mkdirSync(deliveryDirectory); // Refuse an existing output directory.
          for (const file of files) {
            const target = join(deliveryDirectory, file.path);
            mkdirSync(dirname(target), { recursive: true });
            writeFileSync(target, file.contents, { flag: "wx" });
          }
          writeFileSync(join(deliveryDirectory, "preview.html"), html, { flag: "wx" });
          delivery = { apiStatus: 201, previewStatus: 200, files: files.map(f => ({ path: f.path, sha256: f.sha256 })),
            previewSha256: hash(html), manifest: exported.manifest };
        } finally { sessions.close(); }
      } else {
        await composer.compose({ request, store, retriever: new Core.HybridRetriever(store), hostSourceExport: true });
      }
      accepted = true;
    } catch (error) {
      if (!replayed) throw error;
      if (error instanceof C.ComposerError) pipelineCode = error.code;
      pipelineFailure = safeFailure(error);
    }
    const last = reports.at(-1);
    const lastOriginal = snapshot.calls.at(-1)!;
    const expected = snapshot.rejection ?? summarizeReply(lastOriginal.name, lastOriginal.reply, guard);
    return {
      mode: deliveryDirectory ? "offline-api-tool-replay" : "offline-tool-replay", networkRequests: 0,
      originalCandidateHashes: snapshot.calls.map(c => c.inputSha256),
      expected, actual: last,
      reproduced: Boolean(last && JSON.stringify(last) === JSON.stringify(expected)),
      pipelineAcceptedAfterReplay: accepted, pipelineCode, pipelineFailure, reports, delivery,
    };
  } finally { store.close(); }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  for (const method of ["log", "info", "warn", "debug", "error"] as const) console[method] = () => {};
  try {
    const index = process.argv.indexOf("--snapshot");
    if (index < 0 || !process.argv[index + 1]) throw new Error("HARNESS:snapshot_required");
    const file = resolve(process.argv[index + 1]!);
    const deliveryIndex = process.argv.indexOf("--deliver");
    const deliveryDir = deliveryIndex < 0 ? undefined : resolve(process.argv[deliveryIndex + 1] ?? "");
    if (deliveryIndex >= 0 && !process.argv[deliveryIndex + 1]) throw new Error("HARNESS:delivery_directory_required");
    const result = await replaySnapshot(file, deliveryDir);
    writeFileSync(join(dirname(file), "replay-report.json"), JSON.stringify(result, null, 2));
    process.stdout.write(JSON.stringify(result) + "\n");
    if (deliveryDir && result.delivery) writeFileSync(join(deliveryDir, "replay-report.json"), JSON.stringify(result, null, 2), { flag: "wx" });
    if (!result.reproduced || (deliveryDir && !result.delivery)) process.exitCode = 1;
  } catch (error) {
    process.stdout.write(JSON.stringify({ status: "replay-failed", ...safeFailure(error) }) + "\n");
    process.exitCode = 1;
  }
}
