import { checkMotherIntegrity, motherIntegrityError, parseStyleRules } from "@uiux-agent/composer";
import { describe, expect, it } from "vitest";

/**
 * Spec 16, gate G-MOTHER: mother components are placed and extended, never
 * restyled. The page may style its own shell, wrappers and text elements; it
 * must not reach inside a mount, use selectors that would land on a mounted
 * component's elements, or set inherited text styles on a mount's wrappers.
 */

function page(markup: string): string {
  return [
    "import { mountHostNodes } from \"uiux:host-runtime\";",
    `const markup = \`${markup}\`;`,
    "export function mountApp(root: HTMLElement): void {",
    "  root.innerHTML = markup;",
    "  mountHostNodes(root);",
    "}",
  ].join("\n");
}

const MARKUP = [
  "<main class=\"shell\">",
  "<h1 class=\"shell-title\">Launch</h1>",
  "<section class=\"node\" id=\"pricing\">",
  "<h2>Pricing</h2>",
  "<p class=\"lede\">Plans for every team.</p>",
  "<div data-uiux-mount=\"node-pricing\" class=\"uiux-host-root\"></div>",
  "</section>",
  "</main>",
].join("");

const rules = (css: string): string[] => checkMotherIntegrity(css, page(MARKUP)).map((issue) => `${issue.ruleId} ${issue.selector ?? issue.property}`);

describe("G-MOTHER: mother component integrity", () => {
  it("accepts layout and text styles on the page's own elements", () => {
    const css = [
      "html { color: var(--text-primary); font-family: var(--font-sans); }",
      ".shell { display: grid; gap: 24px; padding: 32px; }",
      ".shell-title { color: var(--text-primary); font-size: 40px; }",
      ".node { position: relative; margin-block: 48px; }",
      ".node > h2 { margin: 0 0 12px; font-weight: 600; }",
      "#pricing .lede { color: var(--text-secondary); line-height: 1.6; }",
      ".uiux-host-trigger:hover { opacity: 0.9; }",
      "@media (max-width: 640px) { .shell { padding: 16px; } }",
      "@keyframes fade { from { opacity: 0; } to { opacity: 1; } }",
    ].join("\n");
    expect(rules(css)).toEqual([]);
  });

  it("rejects selectors that reach inside a mount", () => {
    expect(rules("[data-uiux-mount] button { border-radius: 0; }")).toContain("reaches-inside-mount [data-uiux-mount] button");
    expect(rules(".uiux-host-root .title { color: red; }")).toContain("reaches-inside-mount .uiux-host-root .title");
  });

  it("rejects bare element, universal and unknown-class selectors that would land on a component", () => {
    expect(rules("button { background: red; }")).toContain("untargeted-selector button");
    expect(rules("* { box-sizing: content-box; }")).toContain("untargeted-selector *");
    expect(rules(".node h2 { margin: 0; }")).toContain("untargeted-selector .node h2");
    expect(rules(".node .card-title { color: red; }")).toContain("untargeted-selector .node .card-title");
    expect(rules("@media (min-width: 1px) { p { margin: 0; } }")).toContain("untargeted-selector p");
  });

  it("rejects inherited text styles on wrappers of a mount, but lets the root set token values", () => {
    expect(rules(".node { color: #fff; }")).toContain("inherited-text-on-wrapper .node");
    expect(rules(".node { font-size: 12px; text-transform: uppercase; }")).toEqual([
      "inherited-text-on-wrapper .node",
      "inherited-text-on-wrapper .node",
    ]);
    expect(rules(".shell { font-family: var(--font-sans); }")).toEqual([]);
    expect(rules(".shell { color: #fff; }")).toContain("inherited-text-on-wrapper .shell");
    expect(rules("body { letter-spacing: 0.2em; }")).toContain("inherited-text-on-wrapper body");
  });

  it("flags inline text styles on a mount's wrappers", () => {
    const markup = MARKUP.replace("<section class=\"node\" id=\"pricing\">", "<section class=\"node\" id=\"pricing\" style=\"color: #aaa; padding: 8px\">");
    const issues = checkMotherIntegrity(".node { padding: 8px; }", page(markup));
    expect(issues.map((issue) => `${issue.ruleId} ${issue.property}`)).toEqual(["inline-text-on-wrapper color"]);
  });

  it("reads nested grouping rules and skips keyframes", () => {
    const parsed = parseStyleRules("@supports (display:grid) { @media (min-width: 1px) { .a, .b > c { color: red } } } @keyframes k { 0% { opacity: 0 } }");
    expect(parsed).toEqual([{ selectors: [".a", ".b > c"], declarations: [{ property: "color", value: "red" }] }]);
  });

  it("turns issues into a quality-gate error that names the selectors", () => {
    const error = motherIntegrityError("default", checkMotherIntegrity("button { color: red; }", page(MARKUP)), "node-pricing");
    expect(error.code).toBe("ERR_GATE_MOTHER_INTEGRITY");
    expect(error.httpStatus).toBe(422);
    expect(error.details.issues).toContain("button: untargeted-selector");
    expect(error.targetRef).toMatchObject({ gateId: "G-MOTHER", nodeId: "node-pricing" });
  });
});

/**
 * Spec 17: the ways around the spec 16 gate that the probes found. Each row of
 * spec 17 section 2 is either reported by the gate here or isolated by the
 * selector rewrite (page-css-scope tests).
 */
describe("G-MOTHER: spec 17 rules", () => {
  const ids = (css: string, markup = MARKUP, module?: string): string[] =>
    checkMotherIntegrity(css, module ?? page(markup)).map((issue) => `${issue.ruleId} ${issue.selector ?? issue.property ?? issue.detail}`);

  it("treats ancestors outside the markup as possible wrappers of a mount", () => {
    expect(ids("html button { color: red; }")).toContain("untargeted-selector html button");
    expect(ids("body * { margin: 0; }")).toContain("untargeted-selector body *");
    expect(ids(".uiux-export-root h3 { color: red; }")).toContain("untargeted-selector .uiux-export-root h3");
    expect(ids(".app .card { color: red; }")).toContain("untargeted-selector .app .card");
    expect(ids(":root p { margin: 0; }")).toContain("untargeted-selector :root p");
  });

  it("rejects child and sibling selectors that can land on the mount element", () => {
    expect(ids(".lede ~ div { display: none; }")).toContain("styles-mount-root .lede ~ div");
    expect(ids("h2 + p + [data-uiux-mount] { width: 100vw; }")).toContain("styles-mount-root h2 + p + [data-uiux-mount]");
    expect(ids("#pricing > div { transform: scale(0.9); }")).toContain("styles-mount-root #pricing > div");
    expect(ids(".node > * { background: red; }")).toContain("styles-mount-root .node > *");
    expect(ids(".uiux-host-root { display: none; }")).toContain("styles-mount-root .uiux-host-root");
    // A child or sibling that cannot be the mount stays allowed.
    expect(ids(".node > h2 { margin: 0; } .lede ~ p { margin: 0; }")).toEqual([]);
  });

  it("lets a wrapper of a mount set layout only", () => {
    expect(ids(".node { opacity: 0.5; filter: grayscale(1); zoom: 0.8; }")).toEqual([
      "wrapper-non-layout .node",
      "wrapper-non-layout .node",
      "wrapper-non-layout .node",
    ]);
    expect(ids(".node { overflow: hidden; transform: translateY(4px); }").every((line) => line === "wrapper-non-layout .node")).toBe(true);
    expect(ids(".node:hover { opacity: 0.8; }")).toContain("wrapper-non-layout .node:hover");
    expect(ids(".node.is-open { opacity: 0.8; }")).toContain("wrapper-non-layout .node.is-open");
    // The section holds the mount directly, so no card chrome around it.
    expect(ids(".node { background: var(--surface-elevated); border-radius: 18px; }")).toEqual([
      "wrapper-non-layout .node",
      "wrapper-non-layout .node",
    ]);
    // Layout, the page root's surface and a ::before decoration are fine.
    expect(ids([
      ".node { display: grid; position: relative; z-index: 1; margin-block: 48px; padding: 24px; gap: 12px; max-width: 1200px; isolation: isolate; }",
      ".shell { background: var(--surface-canvas); border-top: 1px solid var(--border-subtle); }",
      ".node::before { content: \"\"; position: absolute; inset: 0; opacity: 0.4; background: var(--accent-primary); }",
    ].join("\n"))).toEqual([]);
  });

  it("lists the inherited properties the spec 16 list missed", () => {
    expect(ids(".node { fill: red; cursor: wait; visibility: hidden; text-decoration: underline; pointer-events: none; all: unset; }")).toEqual([
      "inherited-text-on-wrapper .node",
      "inherited-text-on-wrapper .node",
      "inherited-text-on-wrapper .node",
      "inherited-text-on-wrapper .node",
      "inherited-text-on-wrapper .node",
      "inherited-text-on-wrapper .node",
    ]);
  });

  it("allows only --pg-* custom properties", () => {
    expect(ids(".node { --primary: red; --radius: 0; }")).toEqual(["redefines-token .node", "redefines-token .node"]);
    expect(ids(":root { --accent-primary: red; --spacing: 2px; }")).toEqual(["redefines-token :root", "redefines-token :root"]);
    expect(ids(".shell-title { --font-sans: serif; }")).toEqual(["redefines-token .shell-title"]);
    expect(ids("@property --radius-card { syntax: '<length>'; inherits: true; initial-value: 0px; }")).toEqual(["redefines-token @property --radius-card"]);
    expect(ids(":root { --pg-gap: 24px; } .shell { --pg-tint: var(--accent-primary); gap: var(--pg-gap); }")).toEqual([]);
  });

  it("rejects !important anywhere in page CSS", () => {
    expect(ids(".shell-title { color: var(--text-primary) !important; }")).toEqual(["important .shell-title"]);
    const markup = MARKUP.replace("<main class=\"shell\">", "<main class=\"shell flex\">");
    expect(ids(".flex { display: block !important; }", markup)).toContain("important .flex");
  });

  it("rejects at-rules other than the grouping, keyframes, font-face and property rules", () => {
    expect(ids("@scope (.node) { button { color: red; } }")).toEqual(["unsupported-at-rule @scope (.node)"]);
    expect(ids("@starting-style { .node button { opacity: 0; } }")).toEqual(["unsupported-at-rule @starting-style"]);
    expect(ids("@layer page { .shell { padding: 8px; } } @layer a, b;")).toEqual([]);
  });

  it("reads CSS nesting with its parent selector", () => {
    expect(ids(".node { & button { color: red; } }")).toContain("untargeted-selector .node button");
    expect(ids(".node { h2 { margin: 0; } }")).toContain("untargeted-selector .node h2");
    expect(ids(".shell-title { &:hover { color: var(--accent-primary); } }")).toEqual([]);
    expect(ids(".node { @media (min-width: 1px) { opacity: 0.5; } }")).toContain("wrapper-non-layout .node");
  });

  it("rejects <style> in markup and utility classes the CSS does not define", () => {
    const styled = MARKUP.replace("<h2>Pricing</h2>", "<style>.uiux-host-root button{color:red}</style><h2>Pricing</h2>");
    expect(ids("", styled)).toContain("style-element <style>");
    const utility = MARKUP.replace("<section class=\"node\" id=\"pricing\">", "<section class=\"node text-white/70 leading-loose [&_p]:!text-red-500 *:rounded-none\" id=\"pricing\">");
    expect(ids(".node { padding: 8px; }", utility)).toEqual([
      "utility-class text-white/70",
      "utility-class leading-loose",
      "utility-class [&_p]:!text-red-500",
      "utility-class *:rounded-none",
    ]);
    // The page's own class names are hooks; a defined one is fine even if it reads like a utility.
    const hooks = MARKUP.replace("<main class=\"shell\">", "<main class=\"shell grid\">");
    expect(ids(".grid { display: grid; }", hooks)).toEqual([]);
    expect(ids("", hooks)).toEqual(["utility-class grid"]);
  });

  it("rejects script that injects styles, queries inside a mount or restyles elements", () => {
    const script = (body: string): string => [
      "import { mountHostNodes } from \"uiux:host-runtime\";",
      `const markup = \`${MARKUP}\`;`,
      "export function mountApp(root: HTMLElement): void {",
      "  root.innerHTML = markup;",
      "  mountHostNodes(root);",
      `  ${body}`,
      "}",
    ].join("\n");
    const run = (body: string): string[] => ids("", MARKUP, script(body));
    expect(run("root.querySelectorAll('.uiux-host-root button').forEach((b) => b.remove());")).toContain("script-query querySelectorAll(\".uiux-host-root button\")");
    expect(run("root.querySelector('.node button');")).toContain("script-query querySelector(\".node button\")");
    expect(run("document.querySelector('.lede');")).toContain("script-query document.querySelector");
    expect(run("root.getElementsByTagName('button');")).toContain("script-query getElementsByTagName");
    expect(run("const s = document.createElement('style'); s.textContent = 'button{color:red}'; root.append(s);")).toContain("script-style-injection createElement(\"style\")");
    expect(run("document.adoptedStyleSheets = [new CSSStyleSheet()];")).toEqual(expect.arrayContaining(["script-style-injection adoptedStyleSheets", "script-style-injection new CSSStyleSheet"]));
    expect(run("const n = root.querySelector('.node') as HTMLElement; n.style.color = 'red';")).toContain("script-restyle style.color");
    expect(run("const n = root.querySelector('.node') as HTMLElement; n.className = 'node text-white';")).toContain("script-restyle className");
    expect(run("const n = root.querySelector('.node') as HTMLElement; n.setAttribute('style', 'color:red');")).toContain("script-restyle setAttribute(\"style\")");
    expect(run("const n = root.querySelector('.node') as HTMLElement; n.style.setProperty('--primary', 'red');")).toContain("script-restyle style.setProperty(\"--primary\")");
    expect(run("const n = root.querySelector('.node') as HTMLElement; n.classList.add('opacity-50');")).toContain("script-restyle classList.add(\"opacity-50\")");
  });

  it("allows ordinary page behavior in script", () => {
    const body = [
      "const lede = root.querySelector<HTMLElement>('#pricing .lede');",
      "lede?.classList.toggle('is-open', true);",
      "lede?.style.setProperty('--pg-offset', '4px');",
      "const badge = document.createElement('span');",
      "badge.className = 'badge';",
      "badge.style.marginLeft = '8px';",
      "lede?.append(badge);",
      "root.querySelectorAll('[data-uiux-node=\"node-pricing\"]').forEach(() => undefined);",
    ].join(" ");
    const module = [
      "import { mountHostNodes } from \"uiux:host-runtime\";",
      `const markup = \`${MARKUP.replace("<section class=\"node\" id=\"pricing\">", "<section class=\"node\" id=\"pricing\" data-uiux-node=\"node-pricing\">")}\`;`,
      "export function mountApp(root: HTMLElement): void {",
      "  root.innerHTML = markup;",
      "  mountHostNodes(root);",
      `  ${body}`,
      "}",
    ].join("\n");
    expect(ids(".lede.is-open { color: var(--text-primary); } [data-uiux-node=\"node-pricing\"] { padding: 8px; }", MARKUP, module)).toEqual([]);
  });

  it("keeps server CSS to the spec 16 rules", () => {
    const css = ".shell { color: var(--text-primary); -webkit-font-smoothing: antialiased; background: #000; } .node { pointer-events: none; } html { --surface-canvas: #090b10; } .uiux-sr-only { position: absolute !important; }";
    expect(checkMotherIntegrity(css, page(MARKUP), { source: "server" })).toEqual([]);
    expect(checkMotherIntegrity(css, page(MARKUP)).map((issue) => issue.ruleId)).toEqual(expect.arrayContaining(["inherited-text-on-wrapper", "redefines-token"]));
  });
});
