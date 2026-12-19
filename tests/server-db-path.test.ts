import { spawn } from "node:child_process";
import { once } from "node:events";
import { copyFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath, pathToFileURL } from "node:url";
import { SqliteRegistryStore } from "@uiux-agent/core";
import { HeuristicComponentEnricher, ingestComponentDirectory } from "@uiux-agent/ingest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const repo = fileURLToPath(new URL("../", import.meta.url));
const workspace = mkdtempSync(path.join(tmpdir(), "uiux-db-path-"));
const serverDir = path.join(workspace, "packages/server");

beforeAll(async () => {
  // Reproduce the workspace layout without ever opening the developer's registry.
  const original = path.join(repo, "packages/server");
  mkdirSync(serverDir, { recursive: true });
  cpSync(path.join(original, "src"), path.join(serverDir, "src"), { recursive: true });
  copyFileSync(path.join(original, "package.json"), path.join(serverDir, "package.json"));
  symlinkSync(path.join(original, "node_modules"), path.join(serverDir, "node_modules"), "junction");
  // Like Vitest's aliases, use current workspace sources rather than stale or missing dist/.
  writeFileSync(path.join(workspace, "tsconfig.json"), JSON.stringify({ compilerOptions: {
    paths: { "@uiux-agent/*": [path.join(repo, "packages/*/src/index.ts").replaceAll("\\", "/")] },
  } }));

  const registry = new SqliteRegistryStore(path.join(workspace, "data/registry.sqlite"));
  try {
    await ingestComponentDirectory({
      sourceDir: path.join(repo, "fixtures/components"), namespace: "default", store: registry,
      enricher: new HeuristicComponentEnricher(),
    });
  } finally {
    registry.close();
  }
});
afterAll(() => rmSync(workspace, { recursive: true, force: true }));

async function searchFrom(cwd: string, dbOverride?: string): Promise<string[]> {
  // Do not inherit tenants, real embedding endpoints, or an operator's DB override.
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.toUpperCase().startsWith("UIUX_")));
  const child = spawn(process.execPath, ["--import", pathToFileURL(createRequire(import.meta.url).resolve("tsx")).href, path.join(serverDir, "src/server.ts")], {
    cwd, timeout: 25_000, stdio: ["ignore", "pipe", "pipe"],
    env: { ...env, NODE_ENV: "test", UIUX_HOST: "127.0.0.1", UIUX_PORT: "0", UIUX_TRACES: "off",
      UIUX_COMPOSER_MODE: "deterministic", TSX_TSCONFIG_PATH: path.join(workspace, "tsconfig.json"),
      ...(dbOverride === undefined ? {} : { UIUX_DB_PATH: dbOverride }) },
  });
  const closed = once(child, "close");
  let stderr = "";
  child.stderr.on("data", (data) => { stderr += data; });
  try {
    for await (const line of createInterface({ input: child.stdout })) {
      const url = /listening on (http:\/\/127\.0\.0\.1:\d+)/.exec(line)?.[1];
      if (!url) continue;
      const res = await fetch(`${url}/v1/capabilities/search`, {
        method: "POST", headers: { "content-type": "application/json", authorization: "Bearer uiux_client_dev_key" },
        body: JSON.stringify({ query: "聚光灯 便当网格", limit: 3 }), signal: AbortSignal.timeout(5_000),
      });
      expect(res.status).toBe(200);
      const body = await res.json() as { cards: Array<{ contract: { id: string } }> };
      return body.cards.map(({ contract }) => contract.id);
    }
    throw new Error(`Gateway stopped before listening: ${stderr}`);
  } finally {
    child.kill();
    await closed;
  }
}

describe("registry path at gateway startup", () => {
  it.each([".", "packages/server"])("finds ingested assets with the default path from %s", async (cwd) => {
    expect(await searchFrom(path.join(workspace, cwd))).toContain("spotlight-bento");
    expect(existsSync(path.join(serverDir, "data/registry.sqlite"))).toBe(false);
  });

  it.each(["relative", "absolute"])("honors %s UIUX_DB_PATH instead of the populated default", async (kind) => {
    const override = kind === "relative" ? "custom/relative.sqlite" : path.join(workspace, "custom/absolute.sqlite");
    expect(await searchFrom(serverDir, override)).toEqual([]);
    expect(existsSync(path.resolve(serverDir, override))).toBe(true);
  });
});
