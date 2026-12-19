import { tmpdir } from "node:os";
import path from "node:path";
import { expect, it, vi } from "vitest";
import { StyleCatalogStore } from "../packages/studio/src/catalog.js";
import { LivePreviewCompiler } from "../packages/studio/src/preview-compiler.js";

it("identifies an observed local vendor response in srcdoc without guessing at opaque errors", async () => {
  const catalog = new StyleCatalogStore(path.join(tmpdir(), "studio-module-error-fixture"));
  const compiler = new LivePreviewCompiler(catalog);
  const { html, compileError } = await compiler.compileCustomCodePreview({
    code: "export default function Fixture() { return <button>Local fixture</button>; }",
  });
  expect(compileError).toBeNull();
  const bridge = Array.from(html.matchAll(/<script>([\s\S]*?)<\/script>/g), (match) => match[1]!)
    .find((script) => script.includes("window.__uiuxModuleLoadFailed ="));
  expect(bridge).toBeDefined();
  const root = { childElementCount: 0, innerHTML: "" };
  const parent = { postMessage: vi.fn() };
  const frame: { parent: typeof parent; addEventListener: () => void; __uiuxModuleLoadFailed?: () => void } = {
    parent, addEventListener() {},
  };
  const resources = [
    { name: "http://studio.example/vendor/missing.mjs?ignored=value", responseStatus: 404 },
    { name: "https://not-studio.example/vendor/remote.mjs", responseStatus: 503 },
    { name: "http://studio.example/api/components/private", responseStatus: 500 },
  ];
  new Function("window", "document", "location", "performance", bridge!)(
    frame,
    { baseURI: "http://studio.example/", getElementById: () => root },
    { origin: "null", pathname: "srcdoc" },
    { getEntriesByType: () => resources },
  );
  frame.__uiuxModuleLoadFailed!();
  expect(root.innerHTML).toContain("预览依赖请求失败");
  expect(root.innerHTML).toContain("/vendor/missing.mjs (HTTP 404)");
  expect(root.innerHTML).not.toContain("ignored=value");
  expect(root.innerHTML).not.toContain("remote.mjs");
  expect(root.innerHTML).not.toContain("/api/components/private");
  expect(parent.postMessage).toHaveBeenLastCalledWith(expect.objectContaining({ status: "error", type: "uiux-preview-status" }), "*");

  resources[0]!.responseStatus = 0;
  frame.__uiuxModuleLoadFailed!();
  expect(root.innerHTML).toContain("预览模块加载失败");
  expect(root.innerHTML).not.toContain("HTTP");
  catalog.reload();
});
