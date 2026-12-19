import { EXPORT_WATERMARK_TOKEN } from "./export-types.js";
import { serializeHtml, type PageTree } from "./page-tree.js";

/**
 * HTML host page: a small document with the preview markup, HTML mother
 * components inlined with their slot copy (their scripts were already removed
 * for the preview), the page and component stylesheets, and `page.js`.
 */
const escapeAttr = (text: string): string => text.replaceAll("&", "&amp;").replaceAll('"', "&quot;").replaceAll("<", "&lt;");
const escapeText = (text: string): string => text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");

export function buildHtmlPage(tree: PageTree, title: string, lang: string, stylesheets: string[]): string {
  const markup = serializeHtml(tree.nodes);
  return [
    "<!doctype html>",
    `<html lang="${escapeAttr(lang)}">`,
    "<head>",
    '<meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    `<title>${escapeText(title)}</title>`,
    ...stylesheets.map((sheet) => `<link rel="stylesheet" href="${escapeAttr(sheet)}">`),
    "</head>",
    "<body>",
    `<div id="uiux-root" class="uiux-export-root" data-uiux-wm="${EXPORT_WATERMARK_TOKEN}">${markup}</div>`,
    '<script type="module" src="./page.js"></script>',
    "</body>",
    "</html>",
    "",
  ].join("\n");
}

/** page.js for HTML hosts: the behavior code plus one call on the page root. */
export function buildHtmlScript(behaviorsJs: string): string {
  return `${behaviorsJs.trimEnd()}\n\nconst uiuxRoot = document.getElementById("uiux-root");\nif (uiuxRoot) wirePage(uiuxRoot);\n`;
}
