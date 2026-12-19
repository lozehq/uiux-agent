import { describe, expect, it } from "vitest";
import { compileCssModule, isCssModulePath } from "../packages/composer/src/plane-b/css-modules.js";

describe("preview CSS modules", () => {
  it("scopes local classes and exports the class map", () => {
    const sheet = `.root { padding: .5rem 1.25em; background: url("img/a.b.png"); }
.root.primary > .label, .icon:hover { content: ".fake"; }
@media (min-width: 37.5em) { .root { width: 50.5%; } }
:global(.dark) .root { color: #fff; }
.btn-lg { font: 12px/1.5 Inter; }`;
    const result = compileCssModule("button/button.module.css", sheet);
    const { root, primary, label, icon } = result.classes;
    expect(root).toMatch(/^button_root__[a-f0-9]{6}$/);
    expect(Object.keys(result.classes).sort()).toEqual(["btn-lg", "icon", "label", "primary", "root"]);
    expect(result.css).toContain(`.${root}.${primary} > .${label}, .${icon}:hover`);
    expect(result.css).toContain('url("img/a.b.png")');
    expect(result.css).toContain('content: ".fake"');
    expect(result.css).toContain("padding: .5rem 1.25em");
    expect(result.css).toContain("(min-width: 37.5em)");
    expect(result.css).toContain("width: 50.5%");
    expect(result.css).toContain(`.dark .${root}`);
    expect(result.css).not.toContain(":global");
    expect(result.css).toContain("font: 12px/1.5 Inter");
    expect(result.js).toContain("export default Object.fromEntries(");
    expect(result.js).toContain(`export const root = "${root}";`);
    expect(result.js).not.toContain("export const btn-lg");
  });

  it("supports class names that collide with internal bindings and Object properties", async () => {
    const result = compileCssModule("special.module.css", ".classes, .constructor, .toString, .__proto__ { color: red; }");
    const module = await import(`data:text/javascript;base64,${Buffer.from(result.js).toString("base64")}`);
    for (const name of ["classes", "constructor", "toString", "__proto__"]) {
      expect(typeof result.classes[name]).toBe("string");
      expect(result.css).toContain(`.${result.classes[name]}`);
      expect(module.default[name]).toBe(result.classes[name]);
      expect(module[name]).toBe(result.classes[name]);
    }
  });

  it("keeps strict-mode binding names in the default class map without invalid named exports", async () => {
    const result = compileCssModule("reserved.module.css", ".arguments, .eval { color: red; }");
    const module = await import(`data:text/javascript;base64,${Buffer.from(result.js).toString("base64")}`);
    for (const name of ["arguments", "eval"]) {
      expect(module.default[name]).toBe(result.classes[name]);
      expect(result.css).toContain(`.${module.default[name]}`);
    }
  });

  it("gives the same names for the same file and different names for another file", () => {
    const a = compileCssModule("a/x.module.css", ".root{}");
    expect(compileCssModule("a/x.module.css", ".root{}").classes.root).toBe(a.classes.root);
    expect(compileCssModule("b/x.module.css", ".root{}").classes.root).not.toBe(a.classes.root);
  });

  it("recognises module stylesheets only", () => {
    expect(isCssModulePath("uiux-vault:/a/b.module.css")).toBe(true);
    expect(isCssModulePath("a/b.css")).toBe(false);
  });
});
