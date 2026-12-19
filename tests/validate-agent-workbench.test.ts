import { describe, expect, it } from "vitest";
import { DatabaseSync } from "node:sqlite";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServer, type RequestListener } from "node:http";
import { loopbackRequest } from "../scripts/workbench-http.mts";
import {
  assertPublicPayload, assertLocalGateway, backupRegistry, deadlineSignal,
  exportFiles, hash, safeFailure, makeRequest, designPrompt,
} from "../scripts/validate-agent-workbench.mts";

describe("agent workbench validation boundary", () => {
  it("allows guidance mentioning private field names, including encoded tool schemas", () => {
    expect(() => assertPublicPayload(JSON.stringify({
      system: "Never return sourceFiles, privateVault or licenseText.",
      messages: [{ content: JSON.stringify({ prompt: "Do not expose sourceFiles", example: "one\ntwo\nthree" }) }],
    }))).not.toThrow();
  });
  it.each([
    { sourceFiles: [] }, { messages: [{ content: '{"privateVault":{}}' }] },
    { prompt: "read C:\\Users\\private\\key" }, { prompt: "/home/user/.env" },
    { prompt: "token-super-secret" }, { prompt: "function privateMother() { return 42; }" },
  ])("rejects actual private material %#", (value) => {
    expect(() => assertPublicPayload(JSON.stringify(value), ["token-super-secret"],
      ["function privateMother() { return 42; }"])).toThrow();
  });
  it("only accepts explicit local HTTP gateways without credentials", () => {
    expect(assertLocalGateway("http://127.0.0.1:3425").hostname).toBe("127.0.0.1");
    for (const url of ["https://example.com", "http://localhost.evil", "http://u:p@localhost", "file:///tmp/key"]) {
      expect(() => assertLocalGateway(url)).toThrow();
    }
  });
  it("validates exact export hashes, unique safe paths and manifest membership", () => {
    const file = { path: "src/Page.tsx", contents: "API generated", sha256: hash("API generated") };
    const manifest = { entry: file.path, files: [{ path: file.path, sha256: file.sha256 }] };
    expect(exportFiles([file], manifest)).toEqual([file]);
    for (const path of ["../x", "/x", "C:/x", "src\\x", "receipt.json"]) {
      expect(() => exportFiles([{ ...file, path }], manifest)).toThrow();
    }
    expect(() => exportFiles([{ ...file, contents: "tampered" }], manifest)).toThrow();
    expect(() => exportFiles([file, file], manifest)).toThrow();
    expect(() => exportFiles([file], { ...manifest, files: [] })).toThrow();
  });
  it("builds the specialized React request from only model-visible brief sections", () => {
    const prompt = designPrompt("# title\n## 视觉方向\nwarm\n## 结构和内容\nchat\n## 交互要求\nstop\n## 平台实施范围\nC:/secret");
    expect(prompt).not.toContain("C:/secret");
    expect(makeRequest(prompt).deliveryMode).toBe("specialized-export");
    expect(makeRequest(prompt).componentIds).toHaveLength(4);
  });
  it("accepts the actual export contract whose manifest omits its own hash", () => {
    const page = { path: "uiux-export/SynthesizedPage.tsx", contents: "export default function Page() {}", sha256: hash("export default function Page() {}") };
    const manifest = { entry: page.path, files: [{ path: page.path, sha256: page.sha256 }] };
    const contents = JSON.stringify(manifest, null, 2);
    const self = { path: "uiux-export/uiux-export.json", contents, sha256: hash(contents) };
    expect(exportFiles([page, self], manifest)).toEqual([page, self]);
    const mismatched = JSON.stringify({ ...manifest, entry: "other.tsx" });
    expect(() => exportFiles([page, { ...self, contents: mismatched, sha256: hash(mismatched) }], manifest)).toThrow();
    expect(() => exportFiles([page, self, { path: "extra.txt", contents: "", sha256: hash("") }], manifest)).toThrow();
  });
  it("never serializes exception text or stacks", () => {
    expect(JSON.stringify(safeFailure(new Error("C:/secret KEY source")))).not.toContain("secret");
    expect(safeFailure(new TypeError("fetch failed", { cause: { code: "UND_ERR_HEADERS_TIMEOUT" } })))
      .toMatchObject({ errorType: "TypeError", causeCode: "UND_ERR_HEADERS_TIMEOUT" });
  });
  it("uses SQLite consistent backup including WAL without changing source rows", async () => {
    const dir = mkdtempSync(join(tmpdir(), "workbench-test-"));
    const source = join(dir, "source.sqlite");
    const db = new DatabaseSync(source);
    try {
      db.exec("PRAGMA journal_mode=WAL; CREATE TABLE evidence(value); INSERT INTO evidence VALUES (42)");
      await backupRegistry(source, join(dir, "backup.sqlite"));
      const copy = new DatabaseSync(join(dir, "backup.sqlite"), { readOnly: true });
      try { expect(copy.prepare("SELECT value FROM evidence").get()?.value).toBe(42); }
      finally { copy.close(); }
      expect(db.prepare("SELECT count(*) AS n FROM evidence").get()?.n).toBe(1);
    } finally { db.close(); rmSync(dir, { recursive: true, force: true }); }
  });
  it("actually aborts a pending operation at its deadline", async () => {
    const signal = deadlineSignal(15);
    await new Promise<void>((resolve) => {
      const keepAlive = setTimeout(resolve, 100);
      signal.addEventListener("abort", () => { clearTimeout(keepAlive); resolve(); });
    });
    expect(signal.aborted).toBe(true);
  });
});

describe("workbench local HTTP lifecycle", () => {
  async function withServer(handler: RequestListener, test: (base: string) => Promise<void>) {
    const server = createServer(handler);
    await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
    const address = server.address() as { port: number };
    try { await test(`http://127.0.0.1:${address.port}`); }
    finally {
      server.closeAllConnections();
      await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
    }
  }
  it("waits for a delayed generation response using the caller deadline", async () => {
    await withServer((_req, res) => {
      setTimeout(() => { res.writeHead(201, { "content-type": "application/json" }); res.end('{"revision":1}'); }, 40);
    }, async base => {
      const response = await loopbackRequest(base, "/v1/generate", "test-key", AbortSignal.timeout(2000), { prompt: "test" });
      expect(response.status).toBe(201);
      expect(await response.json()).toEqual({ revision: 1 });
    });
  });
  it("closes the request when the caller cancels, including after headers", async () => {
    await withServer((_req, res) => { res.writeHead(200); res.write("partial"); }, async base => {
      await expect(loopbackRequest(base, "/preview", "key", AbortSignal.timeout(30))).rejects.toMatchObject({ name: "AbortError" });
    });
  });
  it("rejects foreign targets before sending authorization and never follows redirects", async () => {
    await withServer((_req, res) => { res.writeHead(302, { location: "http://example.com" }); res.end(); }, async base => {
      await expect(loopbackRequest(base, "http://example.com", "key", AbortSignal.timeout(1000))).rejects.toThrow("foreign_api_origin");
      await expect(loopbackRequest(base, "/redirect", "key", AbortSignal.timeout(1000))).rejects.toThrow("api_redirect");
    });
  });
});
