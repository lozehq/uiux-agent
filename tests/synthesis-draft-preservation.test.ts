import { UiBlueprintSchema, UiIrSchema } from "@uiux-agent/schema";
import { describe, expect, it } from "vitest";
import { SubmitPipeline } from "../packages/composer/src/plane-b/claude-submit.js";
import { nodePatchSubmitTool, synthesisSubmitTool } from "../packages/composer/src/plane-b/claude-submit-tools.js";

const blueprint = UiBlueprintSchema.parse({ title: "Agent", intentSummary: "Agent console", targetFramework: "html-css-js", layoutArchetype: "workspace",
  nodes: [{ nodeId: "node-main", componentId: "custom/main", region: "main", strategy: "create", title: "Agent", summary: "Local demo", rationale: "New interface" }] });
const css = ".pg-layout{display:grid;grid-template-columns:220px 1fr;gap:24px}.pg-main{background:#faf8f0;color:#16251e;padding:32px}";
const moduleText = 'export function mountApp(root) { root.innerHTML = \'<main class="pg-layout" data-uiux-node="node-main"><section class="pg-main">Task progress</section></main>\'; }';
const metadata = { title: "Agent", designRationale: "Workspace", usedCapabilities: [] };
const pipeline = () => new SubmitPipeline({ namespace: "default", closure: { components: [], sharedModules: [], mergedExternalDeps: {}, missingInternalDeps: [] }, tokens: null, gateOptions: {} });

describe("saved synthesis parts survive metadata-only submissions", () => {
  it.each(["", " \n\t"])("does not erase saved CSS or module with an inline blank %j", async blank => {
    const p = pipeline();
    p.saveDraft("vault_write_css", "css", css);
    p.saveDraft("vault_write_app_module", "appModuleTs", moduleText);
    const reply = await synthesisSubmitTool(p, blueprint).run({ ...metadata, css: blank, ...(blank ? { appModuleTs: blank } : {}) });
    expect(JSON.parse(reply as string).status).toBe("compiled_ok");
    expect(p.accepted?.output.css).toBe(css);
    expect(p.accepted?.output.appModuleTs).toBe(moduleText);
    expect(p.accepted?.bundle.css).toContain("grid-template-columns:220px 1fr");
  });

  it("repairs small CSS-only violations before requesting another model turn", async () => {
    const slotHtml = '<div class="uiux-host-root" data-uiux-mount="react" data-component-id="custom/main" data-uiux-props="{}"></div>';
    const appModuleTs = `import { mountHostNodes } from "uiux-host:runtime"; export function mountApp(root) { root.innerHTML = '<main class="pg-app"><section class="wrapper" data-uiux-node="node-main">${slotHtml}</section>${Array.from({ length: 12 }, (_, i) => `<p class="copy-${i}">Content</p>`).join("")}</main>'; mountHostNodes(root); }`;
    const safeCss = Array.from({ length: 12 }, (_, i) => `.copy-${i}{color:#18251f;margin:12px;padding:12px;background:#faf8f0;border-radius:8px}`).join("\n");
    const p = new SubmitPipeline({ namespace: "default", tokens: null, closure: { components: [], sharedModules: [], mergedExternalDeps: {}, missingInternalDeps: [] },
      host: { slots: [{ nodeId: "node-main", componentId: "custom/main", kind: "react", slotHtml }] },
      gateOptions: { host: { modules: new Map([["uiux-host:runtime", { loader: "js", contents: "export function mountHostNodes() {}" }]]), css: "", inlineScripts: [] } },
    });
    const reply = await synthesisSubmitTool(p, blueprint).run({ ...metadata, css: safeCss + "\n.wrapper{color:red}", appModuleTs });
    expect(JSON.parse(reply as string).status).toBe("compiled_ok");
    expect(p.accepted?.output.css).toContain(".copy-11");
    expect(p.accepted?.output.css).not.toContain("color:red");
  });

  it("does not call an empty or comment-only stylesheet a repaired page", async () => {
    const slotHtml = '<div class="uiux-host-root" data-uiux-mount="react" data-component-id="custom/main" data-uiux-props="{}"></div>';
    const appModuleTs = `import { mountHostNodes } from "uiux-host:runtime"; export function mountApp(root) { root.innerHTML = '<section class="wrapper" data-uiux-node="node-main">${slotHtml}</section>'; mountHostNodes(root); }`;
    const p = new SubmitPipeline({ namespace: "default", tokens: null, closure: { components: [], sharedModules: [], mergedExternalDeps: {}, missingInternalDeps: [] },
      host: { slots: [{ nodeId: "node-main", componentId: "custom/main", kind: "react", slotHtml }] },
      gateOptions: { host: { modules: new Map([["uiux-host:runtime", { loader: "js", contents: "export function mountHostNodes() {}" }]]), css: "", inlineScripts: [] } },
    });
    await synthesisSubmitTool(p, blueprint).run({ ...metadata, css: "/* keep */ .wrapper{color:red}", appModuleTs });
    expect(await p.salvage()).toBeNull();
    expect(p.accepted).toBeNull();
  });

  it("does not deliver a patch whose only change disappears during G-MOTHER salvage", async () => {
    const slotHtml = '<div class="uiux-host-root" data-uiux-mount="react" data-component-id="custom/main" data-uiux-props="{}"></div>';
    const nodeHtml = `<section data-uiux-node="node-main">${slotHtml}</section>`;
    const previousOutput = { ...metadata, css: "", appModuleTs: `import { mountHostNodes } from "uiux-host:runtime"; export function mountApp(root) { root.innerHTML = ${JSON.stringify(nodeHtml)}; mountHostNodes(root); }` };
    const p = new SubmitPipeline({ namespace: "default", nodeId: "node-main", tokens: null,
      closure: { components: [], sharedModules: [], mergedExternalDeps: {}, missingInternalDeps: [] },
      host: { slots: [{ nodeId: "node-main", componentId: "custom/main", kind: "react", slotHtml }] },
      gateOptions: { host: { modules: new Map([["uiux-host:runtime", { loader: "js", contents: "export function mountHostNodes() {}" }]]), css: "", inlineScripts: [] } },
    });
    const tool = nodePatchSubmitTool(p, { namespace: "default", targetNodeId: "node-main", changes: { instructions: "Make the wrapper red" },
      previousUiIr: UiIrSchema.parse({ nodes: blueprint.nodes }), previousOutput, requiresNodeTsx: false,
    });
    const reply = await tool.run({ nodeId: "node-main", nodeHtml, nodeCss: '[data-uiux-node="node-main"] { color: red; }' });
    expect(JSON.parse(reply as string).status).toBe("mother_integrity_error");
    expect(await p.salvage()).toBeNull();
    expect(p.accepted).toBeNull();
  });

  it("still applies an explicit nonempty inline correction", async () => {
    const p = pipeline();
    p.saveDraft("vault_write_css", "css", css);
    p.saveDraft("vault_write_app_module", "appModuleTs", moduleText);
    const corrected = css.replace("220px", "240px");
    await synthesisSubmitTool(p, blueprint).run({ ...metadata, css: corrected });
    expect(p.accepted?.output.css).toBe(corrected);
  });

  it("still accepts a deliberately empty first CSS draft for pages styled by their components", async () => {
    const p = pipeline();
    await synthesisSubmitTool(p, blueprint).run({ ...metadata, css: "", appModuleTs: moduleText });
    expect(p.accepted?.output.css).toBe("");
  });
});
