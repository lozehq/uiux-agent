import { describe, expect, it } from "vitest";
import { loadModelOptions } from "../packages/server/src/model-config.js";
import { createServer } from "node:http";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath, pathToFileURL } from "node:url";

describe("server model routing configuration", () => {
  it("keeps the existing composer default when no model is configured", () => {
    expect(loadModelOptions({})).toEqual({});
  });
  it("passes a gateway's explicit route unchanged, trimming only surrounding whitespace", () => {
    expect(loadModelOptions({ UIUX_MODEL: " auto/claude-opus-5-5 " })).toEqual({ model: "auto/claude-opus-5-5" });
    expect(loadModelOptions({ UIUX_MODEL: "auto/kimi-k3.1-pro" })).toEqual({ model: "auto/kimi-k3.1-pro" });
  });
  it.each(["", " ", "model\ninjection", "a".repeat(201)])("fails fast for invalid model configuration without echoing it", model => {
    expect(() => loadModelOptions({ UIUX_MODEL: model })).toThrow("Invalid UIUX_MODEL");
  });
});

it("uses UIUX_MODEL in the real server entry point and reports upstream rejection precisely", async () => {
  const repo = fileURLToPath(new URL("../", import.meta.url));
  const dir = mkdtempSync(path.join(tmpdir(), "uiux-model-startup-"));
  const models: string[] = [];
  const upstream = createServer((req, res) => {
    let body = "";
    req.on("data", data => { body += data; });
    req.on("end", () => {
      models.push(JSON.parse(body).model);
      res.writeHead(404, { "content-type": "application/json" });
      res.end(JSON.stringify({ error: { type: "not_found_error", message: "Offline provider rejection" } }));
    });
  });
  await new Promise<void>(resolve => upstream.listen(0, "127.0.0.1", resolve));
  const upstreamUrl = `http://127.0.0.1:${(upstream.address() as { port: number }).port}`;
  writeFileSync(path.join(dir, "tsconfig.json"), JSON.stringify({ compilerOptions: {
    paths: { "@uiux-agent/*": [path.join(repo, "packages/*/src/index.ts").replaceAll("\\", "/")] },
  } }));
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^(UIUX_|ANTHROPIC_)/i.test(key)));
  const child = spawn(process.execPath, ["--import", pathToFileURL(createRequire(import.meta.url).resolve("tsx")).href,
    path.join(repo, "packages/server/src/server.ts")], {
    cwd: repo, timeout: 25_000, stdio: ["ignore", "pipe", "pipe"],
    env: { ...env, NODE_ENV: "test", UIUX_HOST: "127.0.0.1", UIUX_PORT: "0", UIUX_TRACES: "off",
      UIUX_DB_PATH: path.join(dir, "registry.sqlite"), UIUX_MODEL: "auto/gateway-model",
      ANTHROPIC_BASE_URL: upstreamUrl, ANTHROPIC_API_KEY: "offline-test-key",
      TSX_TSCONFIG_PATH: path.join(dir, "tsconfig.json") },
  });
  const closed = once(child, "close");
  child.stderr.resume();
  try {
    let checked = false;
    for await (const line of createInterface({ input: child.stdout })) {
      const base = /listening on (http:\/\/127\.0\.0\.1:\d+)/.exec(line)?.[1];
      if (!base) continue;
      const response = await fetch(base + "/v1/generate", {
        method: "POST", headers: { authorization: "Bearer uiux_client_dev_key", "content-type": "application/json" },
        body: JSON.stringify({ prompt: "Create a local test interface" }), signal: AbortSignal.timeout(10_000),
      });
      expect(response.status).toBe(502);
      expect(await response.json()).toMatchObject({ code: "ERR_PLAN_MODEL_REJECTED", ownerModule: "PLAN", retryable: false });
      expect(models.length).toBeGreaterThan(0);
      expect(models.every(model => model === "auto/gateway-model")).toBe(true);
      checked = true;
      break;
    }
    expect(checked).toBe(true);
  } finally {
    child.kill();
    await closed;
    upstream.closeAllConnections();
    await new Promise<void>(resolve => upstream.close(() => resolve()));
    rmSync(dir, { recursive: true, force: true });
  }
}, 30_000);
