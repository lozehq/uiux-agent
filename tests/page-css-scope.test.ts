import { checkMotherIntegrity, flattenPageCss, scopePageCss, scopeSelector, stripMotherViolations } from "@uiux-agent/composer";
import { describe, expect, it } from "vitest";

/**
 * Spec 17, layer 1 and section 6: page CSS is rewritten so it only matches
 * inside the page root and never on or inside a mount, and after self-repair
 * runs out the reported violations are removed so the page still ships.
 */

const ROOT = { root: "#uiux-app" };
const EX = ":not(.uiux-host-root, .uiux-host-root *)";

describe("page CSS scope: selector rewrite", () => {
  it("puts every selector under the page root and away from mounts", () => {
    expect(scopeSelector(".card", ROOT)).toBe(`:where(#uiux-app) .card${EX}`);
    expect(scopeSelector(".shell > .title:hover", ROOT)).toBe(`:where(#uiux-app) .shell > .title:hover${EX}`);
    expect(scopeSelector(".a, .b .c", ROOT)).toBe(`:where(#uiux-app) .a${EX}, :where(#uiux-app) .b .c${EX}`);
  });

  it("keeps a pseudo-element after the mount exclusion", () => {
    expect(scopeSelector(".card::before", ROOT)).toBe(`:where(#uiux-app) .card${EX}::before`);
    expect(scopeSelector(".card:hover::after", ROOT)).toBe(`:where(#uiux-app) .card:hover${EX}::after`);
  });

  it("keeps a qualified html or body in front of the root and drops a bare one", () => {
    expect(scopeSelector("html.dark .card", ROOT)).toBe(`html.dark :where(#uiux-app) .card${EX}`);
    expect(scopeSelector("body .card", ROOT)).toBe(`:where(#uiux-app) .card${EX}`);
    expect(scopeSelector(":root", ROOT)).toBe(":where(#uiux-app)");
    expect(scopeSelector("html", ROOT)).toBe(":where(#uiux-app)");
  });

  it("lets the mount runtime's trigger buttons, which sit inside the mount element, be styled", () => {
    expect(scopeSelector(".uiux-host-trigger:hover", ROOT)).toBe(":where(#uiux-app) .uiux-host-trigger:hover:not(.uiux-host-root)");
  });

  it("adds the same specificity to every rule, so the page's own order holds", () => {
    // :where() adds nothing and :not(a, b) adds its most specific argument, one class.
    const css = scopePageCss(".a { color: red; } .a.b { color: blue; }", ROOT);
    expect(css).toContain(`:where(#uiux-app) .a${EX} {`);
    expect(css).toContain(`:where(#uiux-app) .a.b${EX} {`);
  });
});

describe("page CSS scope: stylesheets", () => {
  it("keeps custom properties on html and :root global, so token defaults still reach portals", () => {
    const css = scopePageCss("html { --pg-gap: 8px; color: var(--text-primary); }\n:root { --accent-primary: red; }", ROOT);
    expect(css).toMatch(/html \{\s*--pg-gap: 8px;?\s*\}/);
    expect(css).toMatch(/:root \{\s*--accent-primary: red;?\s*\}/);
    expect(css).toMatch(/:where\(#uiux-app\) \{\s*color: var\(--text-primary\);?\s*\}/);
  });

  it("moves those custom properties onto the root when globalCustomProperties is off (export)", () => {
    const css = scopePageCss("html { --font-sans: Inter; color: red; }\n:root { --accent-primary: red; }", { root: ".uiux-export-root", globalCustomProperties: false });
    expect(css).not.toMatch(/(^|\})\s*(html|:root) \{/);
    // html keeps its low weight (0,0,0 under :where), :root keeps (0,1,0) on the root itself.
    expect(css).toMatch(/:where\(\.uiux-export-root\) \{\s*--font-sans: Inter;?\s*\}/);
    expect(css).toMatch(/(^|\s)\.uiux-export-root \{\s*--accent-primary: red;?\s*\}/);
    expect(css).toMatch(/:where\(\.uiux-export-root\) \{\s*color: red;?\s*\}/);
  });

  it("rewrites inside @media, @supports, @container and @layer", () => {
    const css = scopePageCss("@media (min-width: 600px) { .a { gap: 4px; } } @layer page { @supports (display: grid) { .b { display: grid; } } }", ROOT);
    expect(css).toContain(`@media (min-width: 600px) { :where(#uiux-app) .a${EX}`);
    expect(css).toContain(`:where(#uiux-app) .b${EX}`);
  });

  it("keeps @keyframes and @font-face as they are and drops other at-rules", () => {
    const css = scopePageCss("@keyframes pulse { from { opacity: 0; } to { opacity: 1; } } @font-face { font-family: X; src: local(X); } @scope (.a) { p { color: red; } } @page { margin: 0; }", ROOT);
    expect(css).toContain("@keyframes pulse { from { opacity: 0; } to { opacity: 1; } }");
    expect(css).toContain("@font-face");
    expect(css).not.toContain("@scope");
    expect(css).not.toContain("@page");
  });

  it("flattens CSS nesting before rewriting", () => {
    expect(flattenPageCss(".card { padding: 8px; &:hover { color: red; } .title { margin: 0; } }").replace(/\s+/g, " "))
      .toBe(".card { padding: 8px; } .card:hover { color: red; } .card .title { margin: 0; }");
    const css = scopePageCss(".card { @media (min-width: 600px) { padding: 16px; } }", ROOT).replace(/\s+/g, " ");
    expect(css).toContain(`@media (min-width: 600px) { :where(#uiux-app) .card${EX}`);
  });

  it("drops a selector it cannot read and leaves an empty stylesheet alone", () => {
    expect(scopePageCss(".a > { color: red; } .b { color: blue; }", ROOT)).not.toContain(".a");
    expect(scopePageCss("", ROOT)).toBe("");
  });
});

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

const MODULE = page([
  "<main class=\"shell\">",
  "<h1 class=\"shell-title\">Launch</h1>",
  "<section class=\"node\" id=\"pricing\">",
  "<p class=\"lede\">Plans for every team.</p>",
  "<div data-uiux-mount=\"node-pricing\" class=\"uiux-host-root\"></div>",
  "</section>",
  "</main>",
].join(""));

describe("G-MOTHER salvage: remove what was reported", () => {
  it("removes violating selectors and declarations and keeps the rest", () => {
    const css = [
      ".shell { display: grid; gap: 24px; }",
      ".node { display: flex; color: red; opacity: .5; }",
      ".node p, .lede { margin: 0; }",
      ".node .uiux-host-root button { color: blue; }",
      ".shell-title { font-size: 40px !important; }",
      "@scope (.node) { p { color: red; } }",
    ].join("\n");
    const issues = checkMotherIntegrity(css, MODULE);
    expect(issues.length).toBeGreaterThan(0);
    const cleaned = stripMotherViolations(css, issues);
    expect(cleaned).not.toBeNull();
    expect(checkMotherIntegrity(cleaned!.css, MODULE)).toEqual([]);
    expect(cleaned!.css).toContain("gap: 24px");
    expect(cleaned!.css).toContain("display: flex");
    expect(cleaned!.css).toContain(".lede");
    expect(cleaned!.css).not.toContain("opacity");
    expect(cleaned!.css).not.toContain("button");
    expect(cleaned!.css).not.toContain("!important");
    expect(cleaned!.css).not.toContain("@scope");
    expect(cleaned!.removed.length).toBe(issues.length);
  });

  it("gives up when an issue is not in the CSS", () => {
    const module = page("<main class=\"shell\"><section class=\"node\" style=\"color:red\"><div data-uiux-mount=\"node-a\" class=\"uiux-host-root\"></div></section></main>");
    const issues = checkMotherIntegrity(".shell { display: grid; }", module);
    expect(issues.length).toBeGreaterThan(0);
    expect(stripMotherViolations(".shell { display: grid; }", issues)).toBeNull();
  });
});
