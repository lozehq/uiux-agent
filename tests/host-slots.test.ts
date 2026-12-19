import {
  HOST_RUNTIME_IMPORT,
  buildHostSlotHtml,
  validateHostSlots,
  type HostNodeMount,
  type HostSlotSpec,
} from "@uiux-agent/composer";
import { describe, expect, it } from "vitest";

const heroMount: HostNodeMount = { kind: "react", spec: { props: { title: "Aurora", count: 3 }, callbacks: [], controlled: [] } };
const gridMount: HostNodeMount = { kind: "vue", spec: { props: { items: ["a", "b"] }, callbacks: ["onPick"], controlled: [] } };

const slots: HostSlotSpec[] = [
  { nodeId: "node-hero", componentId: "aurora-hero", kind: "react", slotHtml: buildHostSlotHtml("aurora-hero", heroMount) },
  { nodeId: "node-grid", componentId: "kanban-board", kind: "vue", slotHtml: buildHostSlotHtml("kanban-board", gridMount) },
];

interface ModuleParts {
  imports?: string;
  hero?: string;
  grid?: string;
  shellExtra?: string;
  cta?: string;
  mountCall?: string;
}

function appModule(parts: ModuleParts = {}): string {
  const hero = parts.hero ?? `<section class="hero" data-uiux-node="node-hero"><h2>Hero</h2>${slots[0]!.slotHtml}</section>`;
  const grid = parts.grid ?? `<div class="grid" data-uiux-node="node-grid"><p>Board</p>${slots[1]!.slotHtml}</div>`;
  const markup = `<main>${parts.shellExtra ?? ""}${hero}${grid}<section data-uiux-node="node-cta">${parts.cta ?? "<button>Go</button>"}</section></main>`;
  return `${parts.imports ?? HOST_RUNTIME_IMPORT}

const MARKUP = ${JSON.stringify(markup)};
export function mountApp(root: HTMLElement): void {
  root.innerHTML = MARKUP;
  ${parts.mountCall ?? "mountHostNodes(root);"}
}
`;
}

function rules(source: string, nodeIds?: string[]) {
  return validateHostSlots(source, slots, nodeIds).map((issue) => `${issue.ruleId}${issue.nodeId ? `@${issue.nodeId}` : ""}`);
}

describe("host mount slots", () => {
  it("puts the mount attributes and escaped props on the slot element", () => {
    const slot = slots[0]!.slotHtml;
    expect(slot).toMatch(/^<div class="uiux-host-root" data-uiux-mount="react" data-component-id="aurora-hero" data-uiux-props="[^"]*"><\/div>$/);
    expect(slot).toContain("&quot;title&quot;:&quot;Aurora&quot;");
    expect(slot).not.toContain("data-uiux-node");
  });

  it("accepts a module that places every slot verbatim inside its own node", () => {
    expect(validateHostSlots(appModule(), slots)).toEqual([]);
  });

  it("accepts a template literal and extra markup around the slot", () => {
    const source = `${HOST_RUNTIME_IMPORT}
export function mountApp(root: HTMLElement): void {
  root.innerHTML = \`<main><article class="x" data-uiux-node="node-hero"><div class="frame">${slots[0]!.slotHtml}</div><p>Caption</p></article><div data-uiux-node="node-grid">${slots[1]!.slotHtml}</div></main>\`;
  mountHostNodes(root);
}
`;
    expect(validateHostSlots(source, slots)).toEqual([]);
  });

  it("reports a missing slot with the node id", () => {
    expect(rules(appModule({ grid: `<div data-uiux-node="node-grid"><p>Hand-written board</p></div>` }))).toEqual(["missing-slot@node-grid"]);
  });

  it("reports a duplicated slot", () => {
    const hero = `<section data-uiux-node="node-hero">${slots[0]!.slotHtml}${slots[0]!.slotHtml}</section>`;
    expect(rules(appModule({ hero }))).toEqual(["duplicate-slot@node-hero", "stray-mount"]);
  });

  it("reports a slot placed in the wrong node", () => {
    const hero = `<section data-uiux-node="node-hero">${slots[1]!.slotHtml}</section>`;
    const grid = `<div data-uiux-node="node-grid">${slots[0]!.slotHtml}</div>`;
    expect(rules(appModule({ hero, grid }))).toEqual(["slot-tampered@node-hero", "slot-tampered@node-grid"]);
  });

  it("reports props changed by a single character", () => {
    const tampered = slots[0]!.slotHtml.replace("Aurora", "Aurorb");
    const hero = `<section data-uiux-node="node-hero">${tampered}</section>`;
    expect(rules(appModule({ hero }))).toEqual(["slot-tampered@node-hero", "stray-mount"]);
  });

  it("reports a mount marker in the page shell or in a hand-written node", () => {
    const stray = `<div data-uiux-mount="react" data-component-id="aurora-hero"></div>`;
    expect(rules(appModule({ shellExtra: stray }))).toEqual(["stray-mount"]);
    expect(rules(appModule({ cta: `<button>Go</button>${slots[1]!.slotHtml}` }))).toEqual(["stray-mount"]);
  });

  it("reports a mount marker that only code creates", () => {
    const setAttribute = 'mountHostNodes(root); root.querySelector("button")?.setAttribute("data-uiux-mount", "react");';
    expect(rules(appModule({ mountCall: setAttribute }))).toEqual(["stray-mount"]);
    const dataset = "const el = document.createElement('div'); el.dataset.uiuxMount = 'vue'; root.append(el); mountHostNodes(root);";
    expect(rules(appModule({ mountCall: dataset }))).toEqual(["stray-mount"]);
  });

  it("rejects any import other than the runtime import", () => {
    expect(rules(appModule({ imports: `${HOST_RUNTIME_IMPORT}\nimport React from "react";` }))).toEqual(["disallowed-import"]);
    expect(rules(appModule({ imports: `${HOST_RUNTIME_IMPORT}\nexport { createApp } from "vue";` }))).toEqual(["disallowed-import"]);
    expect(rules(appModule({ mountCall: 'mountHostNodes(root); const fs = require("fs");' }))).toEqual(["disallowed-import"]);
    expect(rules(appModule({ imports: `${HOST_RUNTIME_IMPORT}\n${HOST_RUNTIME_IMPORT}` }))).toEqual(["disallowed-import"]);
  });

  it("rejects a wrong form of the runtime import", () => {
    expect(rules(appModule({ imports: 'import "uiux-host:runtime";' }))).toEqual(["disallowed-import", "missing-runtime-import"]);
    expect(rules(appModule({ imports: 'import * as host from "uiux-host:runtime";' }))).toEqual(["disallowed-import", "missing-runtime-import"]);
    expect(rules(appModule({ imports: 'import { mountHostNodes as mount } from "uiux-host:runtime";' }))).toEqual(["disallowed-import", "missing-runtime-import"]);
    expect(rules(appModule({ imports: "" }))).toEqual(["missing-runtime-import"]);
  });

  it("requires the mount call", () => {
    expect(rules(appModule({ mountCall: "" }))).toEqual(["missing-mount-call"]);
  });

  it("checks only the target node during a patch but still catches stray markers", () => {
    const grid = `<div data-uiux-node="node-grid"><p>no slot</p></div>`;
    expect(rules(appModule({ grid }), ["node-hero"])).toEqual([]);
    expect(rules(appModule({ grid }), ["node-grid"])).toEqual(["missing-slot@node-grid"]);
    const stray = `<i data-uiux-mount="vue"></i>`;
    expect(rules(appModule({ shellExtra: stray }), ["node-hero"])).toEqual(["stray-mount"]);
  });

  it("gives fixed guidance without echoing page content", () => {
    const issues = validateHostSlots(appModule({ grid: `<div data-uiux-node="node-grid">secret-ish</div>` }), slots);
    expect(issues[0]!.message).not.toContain("secret-ish");
    expect(issues[0]!.message).toContain("slotHtml");
  });
});
