import { describe, expect, it } from "vitest";
import { UiBlueprintSchema } from "../packages/schema/src/index.js";
import { checkMotherIntegrity } from "../packages/composer/src/gates/g-mother.js";
import { stripMotherViolations } from "../packages/composer/src/plane-b/page-css-scope.js";
import { SubmitPipeline } from "../packages/composer/src/plane-b/claude-submit.js";
import { synthesisSubmitTool } from "../packages/composer/src/plane-b/claude-submit-tools.js";
import { HOST_SYNTH_PROMPT } from "../packages/composer/src/plane-b/claude-prompts.js";

const slotHtml = '<div class="uiux-host-root" data-uiux-mount="react" data-component-id="custom/main" data-uiux-props="{}"></div>';
const markup = `<main class="app"><section class="thread" data-uiux-node="node-main">${slotHtml}</section><button class="send">Send</button>${Array.from({ length: 12 }, (_, i) => `<p class="copy-${i}">Content</p>`).join("")}</main>`;
const moduleText = `import { mountHostNodes } from "uiux-host:runtime"; export function mountApp(root) { root.innerHTML = ${JSON.stringify(markup)}; mountHostNodes(root); }`;
const safeCss = Array.from({ length: 12 }, (_, i) => `.copy-${i}{color:#18251f;margin:12px;padding:12px;background:#faf8f0;border-radius:8px}`).join("\n");
const blueprint = UiBlueprintSchema.parse({ title: "Agent", intentSummary: "Agent workspace", targetFramework: "html-css-js", layoutArchetype: "workspace",
  nodes: [{ nodeId: "node-main", componentId: "custom/main", region: "main", strategy: "create", title: "Agent", summary: "Test", rationale: "Test" }] });

function pipeline() {
  return new SubmitPipeline({ namespace: "default", tokens: null, closure: { components: [], sharedModules: [], mergedExternalDeps: {}, missingInternalDeps: [] },
    host: { slots: [{ nodeId: "node-main", componentId: "custom/main", kind: "react", slotHtml }] },
    gateOptions: { host: { modules: new Map([["uiux-host:runtime", { loader: "js", contents: "export function mountHostNodes() {}" }]]), css: "", inlineScripts: [] } },
  });
}

describe("owned scrolling without changing mother components", () => {
  it.each(["overflow-y:auto", "overflow-x:scroll", "overflow:auto", "overflow:auto scroll"])("permits %s on a known page wrapper", declaration => {
    expect(checkMotherIntegrity(`.thread{${declaration}}`, moduleText)).toEqual([]);
  });
  it.each(["hidden", "clip", "auto hidden", "var(--pg-overflow)", "inherit"])("still rejects clipping or unprovable overflow %s", value => {
    expect(checkMotherIntegrity(`.thread{overflow:${value}}`, moduleText)).toEqual(expect.arrayContaining([expect.objectContaining({ ruleId: "wrapper-non-layout" })]));
  });
  it.each([".uiux-host-root", ".uiux-host-root p", "html", "body", ".unknown"])("does not extend the exception to %s", selector => {
    expect(checkMotherIntegrity(`${selector}{overflow-y:auto}`, moduleText).length).toBeGreaterThan(0);
  });
  it("still rejects !important on an otherwise allowed scroll property", () => {
    expect(checkMotherIntegrity(".thread{overflow-y:auto!important}", moduleText)).toEqual(expect.arrayContaining([expect.objectContaining({ ruleId: "important" })]));
  });
});

describe("automatic repair preserves behavioral CSS", () => {
  it.each(["transform:translateX(102%)", "overflow-y:hidden", "visibility:hidden", "pointer-events:none", "animation:close 1s forwards"])("refuses deletion of %s even when text removal is tiny", async declaration => {
    const css = `${safeCss}\n.thread{${declaration}}`;
    const issues = checkMotherIntegrity(css, moduleText);
    expect(issues.length).toBeGreaterThan(0);
    expect(stripMotherViolations(css, issues)).toBeNull();
    const p = pipeline();
    const reply = JSON.parse(await synthesisSubmitTool(p, blueprint).run({
      title: "Agent", designRationale: "Test", usedCapabilities: [], css, appModuleTs: moduleText,
    }) as string);
    expect(reply.status).toBe("mother_integrity_error");
    expect(await p.salvage()).toBeNull();
    expect(p.accepted).toBeNull();
    expect(p.drafts.css).toBe(css);
  });
  it("does not delete whole selectors that carry hiding state", () => {
    const css = ".unknown-state{display:none}";
    expect(stripMotherViolations(css, checkMotherIntegrity(css, moduleText))).toBeNull();
  });
  it("preserves functional declarations inside an unsupported at-rule instead of dropping it", () => {
    const css = "@scope (.app) { .thread{display:none} }";
    expect(stripMotherViolations(css, checkMotherIntegrity(css, moduleText))).toBeNull();
  });
  it("still repairs a harmless forbidden color without sacrificing valid scroll behavior", async () => {
    const p = pipeline();
    const reply = JSON.parse(await synthesisSubmitTool(p, blueprint).run({
      title: "Agent", designRationale: "Test", usedCapabilities: [], css: `${safeCss}\n.thread{overflow-y:auto;color:red}`, appModuleTs: moduleText,
    }) as string);
    expect(reply.status).toBe("compiled_ok");
    expect(p.accepted?.output.css).toContain("overflow-y:auto");
    expect(p.accepted?.output.css).not.toContain("color:red");
  });
});

it("gives the model explicit non-destructive scroll, hidden-state and accessible control instructions", () => {
  expect(HOST_SYNTH_PROMPT).toContain(".pg-empty-state.is-hidden");
  expect(HOST_SYNTH_PROMPT).toContain("overflow-y: auto");
  expect(HOST_SYNTH_PROMPT).toContain("aria-label");
  expect(HOST_SYNTH_PROMPT).toContain("error and retry");
  expect(HOST_SYNTH_PROMPT).not.toContain("filter, transform, overflow, or inherited");
});
