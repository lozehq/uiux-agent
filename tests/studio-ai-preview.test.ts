import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { StyleCatalogStore } from "../packages/studio/src/catalog.js";
import { LivePreviewCompiler } from "../packages/studio/src/preview-compiler.js";
import { getReactPreviewFixture } from "../packages/studio/src/preview-fixtures.js";
import { getComponentPreviewThemes } from "../packages/studio/src/preview-themes.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const catalog = new StyleCatalogStore(path.join(root, "style-library"));
const compiler = new LivePreviewCompiler(catalog);
const ids = ["tuffui/ai-chat", "tuffui/model-picker", "spectrumui/task-rows"] as const;

interface ChatSample {
  title: string;
  conversations: Array<{ id: string; title: string; updatedAt: string }>;
  activeId: string;
  messages: Array<{ id: string; role: string; content: string; at: string }>;
  starters: unknown[];
  context: { limit: number; segments: Array<{ tokens: number }> };
  user: { name: string };
}
interface PickerSample {
  models: Array<{ id: string; name: string; provider: string; speed: number; price: { input: number; output: number }; context: number }>;
  defaultValue: string;
  usage: { input: number; output: number };
}
interface TaskSample {
  variant: string;
  tasks: Array<{ id: string; title: string; status: string; note: string }>;
}

async function previewProps(id: typeof ids[number], mode: "raw" | "auto") {
  const detail = catalog.getComponentDetail(id, true)!;
  const preview = await compiler.compileComponentPreview(detail, { mode, useLocalTailwind: true });
  expect(preview.compileError).toBeNull();
  expect(preview.usedComponentId).toBe(id);
  const raw = /\bFIXTURE_PROPS = (.+);\n/.exec(preview.html)![1]!;
  const props = JSON.parse(raw) as Record<string, unknown> | null;
  expect(props, `${id} ${mode} needs an explicit preview contract`).not.toBeNull();
  return props!;
}

describe("Spectrum AI Chat Card preview themes", () => {
  const id = "spectrumui/ai-chat-card";
  const detail = catalog.getComponentDetail(id, true)!;

  it("uses native theme choices even when paired demo metadata is present", () => {
    const themes = getComponentPreviewThemes(catalog, detail);
    expect(themes.raw.map(option => option.id)).toEqual(["original", "light", "dark"]);
    expect(themes.demo).toEqual(themes.raw);
    expect(detail.demoComponent?.id).toBe(`${id}-demo`);
    expect(getComponentPreviewThemes(catalog, { ...detail, demoComponent: null })).toEqual(themes);
  });

  it.each(["auto", "demo", "raw"] as const)("keeps Tailwind dark utilities and semantic foregrounds on the same scheme in %s mode", async mode => {
    for (const themeId of ["original", "light", "dark"] as const) {
      const preview = await compiler.compileComponentPreview(detail, {
        mode, themeId, embed: mode === "auto", useLocalTailwind: true,
      });
      expect(preview.compileError).toBeNull();
      expect(preview.usedComponentId).toBe(id);
      expect(preview.usedDemo).toBe(false);
      expect(preview.html).toContain(`data-uiux-theme="${themeId}"`);
      expect(preview.html).toContain(`class="${themeId === "original" ? "" : themeId}" data-uiux-theme=`);
      expect(preview.html).toContain("@custom-variant dark (&:where(.dark, .dark *));");
      expect(preview.html).toMatch(/:root\.dark\s*\{[^}]*--foreground:\s*#fafafa/i);
    }
  });
});

describe("Studio native AI preview contracts", () => {
  it.each(["raw", "auto"] as const)("provides AIChat with a complete readable conversation in %s mode", async mode => {
    const props = await previewProps("tuffui/ai-chat", mode);
    const data = props.data as ChatSample;
    expect(data.conversations.some(conversation => conversation.id === data.activeId)).toBe(true);
    expect(data.title.length).toBeGreaterThan(0);
    expect(data.messages.length).toBeGreaterThan(0);
    expect(data.messages.some(message => /sample|示例/i.test(message.content))).toBe(true);
    for (const message of data.messages) {
      expect(message.content.trim().length).toBeGreaterThan(0);
      expect(["user", "assistant"]).toContain(message.role);
      expect(Number.isFinite(Date.parse(message.at))).toBe(true);
    }
    expect(data.conversations.every(conversation => Number.isFinite(Date.parse(conversation.updatedAt)))).toBe(true);
    expect(Array.isArray(data.starters)).toBe(true);
    expect(data.context.limit).toBeGreaterThan(data.context.segments.reduce((sum, segment) => sum + segment.tokens, 0));
    expect(data.user.name.length).toBeGreaterThan(0);
    expect(props).not.toHaveProperty("sidebarOpen");
  });

  it.each(["raw", "auto"] as const)("provides complete fictitious model costs without freezing selection in %s mode", async mode => {
    const props = await previewProps("tuffui/model-picker", mode) as unknown as PickerSample;
    expect(props.models.length).toBeGreaterThan(1);
    expect(new Set(props.models.map(model => model.id)).size).toBe(props.models.length);
    expect(props.models.some(model => model.id === props.defaultValue)).toBe(true);
    for (const model of props.models) {
      expect(model.name).toMatch(/sample|示例/i);
      expect(model.provider.length).toBeGreaterThan(0);
      expect(model.speed).toBeGreaterThan(0);
      expect(model.price.input).toBeGreaterThan(0);
      expect(model.price.output).toBeGreaterThan(0);
      expect(model.context).toBeGreaterThan(props.usage.input + props.usage.output);
    }
    expect(props).not.toHaveProperty("value");
    expect(props).not.toHaveProperty("open");
    expect(props).not.toHaveProperty("highlighted");
    expect(props).not.toHaveProperty("formatCost");
  });

  it.each(["raw", "auto"] as const)("provides queued task notes for native expansion in %s mode", async mode => {
    const props = await previewProps("spectrumui/task-rows", mode) as unknown as TaskSample;
    expect(props.variant).toBe("Default");
    expect(props.tasks.length).toBeGreaterThan(0);
    for (const task of props.tasks) {
      expect(task.title.length).toBeGreaterThan(0);
      expect(task.status).toBe("queued");
      expect(task.note).toMatch(/sample|示例/i);
      expect(task.note).toMatch(/no.*execut|not.*execut|未.*执行/i);
    }
  });

  it("uses the existing fixture lookup only for the three exact assets", () => {
    for (const id of ids) {
      const detail = catalog.getComponentRecord(id)!;
      expect(getReactPreviewFixture(detail)).toBeDefined();
      expect(getReactPreviewFixture({ ...detail, id: `other/${detail.slug}`, sourceId: "other" })).toBeUndefined();
    }
  });
});
