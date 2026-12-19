import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { StyleCatalogStore } from "../packages/studio/src/catalog.js";
import { LivePreviewCompiler } from "../packages/studio/src/preview-compiler.js";
import { getReactPreviewFixture } from "../packages/studio/src/preview-fixtures.js";

const catalog = new StyleCatalogStore(fileURLToPath(new URL("../style-library/", import.meta.url)));
const compiler = new LivePreviewCompiler(catalog);

const contracts = {
  "agent-console": ["AgentConsole", "data.team", "data.agents", "data.run.spans", "data.evals.cases", "data.usage.days", "data.limits.limits", "data.context.segments"],
  "chart-card": ["ChartCard", "data.labels", "data.series"],
  "chat-thread": ["ChatThread", "data.messages"],
  "coding-agent": ["CodingAgent", "data.messages", "data.files", "data.terminal.lines", "data.checkpoints"],
  "confirmation-card": ["ConfirmationCard", "data.items"],
  "data-table": ["DataTable", "data", "columns"],
  "delivery-heatmap": ["DeliveryHeatmap", "endpoints", "labels"],
  "deploy-timeline": ["DeployTimeline", "deploys"],
  "disclosure": ["Accordion", "items"],
  "eval-results": ["EvalResults", "data.cases"],
  "form-card": ["FormCard", "data.fields"],
  "hex-density": ["HexDensity", "points"],
  "iso-bars": ["IsoBars", "labels", "back"],
  "mcp-servers": ["McpServers", "data"],
  "mirror-strips": ["MirrorStrips", "columns", "rows"],
  "radar-chart": ["RadarChart", "axes", "series.values"],
  "rate-limits": ["RateLimits", "data.limits"],
  "renewal-rings": ["RenewalRings", "contracts"],
  "response-feedback": ["ResponseFeedback"],
  "run-trace": ["RunTrace", "data.spans"],
  "slot-picker": ["SlotPicker", "data.slots"],
  "source-list": ["SourceList", "data.sources"],
  "support-widget": ["SupportWidget", "data.messages"],
  "tab-panels": ["Tabs"],
  "text-field": ["TextField"],
  "tool-call-block": ["ToolCallBlock"],
  "usage-summary": ["UsageSummary", "data.days", "data.models"],
  "eval-race": ["EvalRace", "racers"],
  "agent-status": ["AgentStatus"],
  "lap-timer": ["LapTimer"],
  "tool-call-graph": ["ToolCallGraph", "tools"],
  "voice-session": ["VoiceSession", "turns"],
  "conversation-list": ["ConversationList", "data"],
  "range-slider": ["Slider", "defaultValue"],
} as const;

function fixtureFor(slug: string) {
  const detail = catalog.getComponentDetail(`tuffui/${slug}`, false)!;
  expect(detail, slug).toBeTruthy();
  const fixture = getReactPreviewFixture(detail);
  expect(fixture, slug).toBeDefined();
  return fixture!;
}

describe("Studio TUFFUI native preview contracts", () => {
  it.each(Object.entries(contracts))("mounts %s with its native export and required sample arrays", async (slug, contract) => {
    const [name, ...fields] = contract;
    const fixture = fixtureFor(slug);
    expect(fixture.exportName).toBe(name);
    for (const field of fields) {
      const value = field.split(".").reduce<unknown>((obj, key) =>
        (obj as Record<string, unknown> | undefined)?.[key], fixture.props);
      expect(Array.isArray(value), `${slug}: ${field}`).toBe(true);
      expect((value as unknown[]).length).toBeGreaterThan(0);
    }
    const detail = catalog.getComponentDetail(`tuffui/${slug}`, true)!;
    const result = await compiler.compileComponentPreview(detail, { embed: true, mode: "raw" });
    expect(result.compileError, slug).toBeNull();
    expect(result.usedDemo).toBe(false);
    expect(result.usedComponentId).toBe(detail.id);
    expect(result.html).toContain(`FIXTURE_EXPORT = "${name}"`);
    expect(getReactPreviewFixture({ ...detail, id: `other/${slug}`, sourceId: "other" })).toBeUndefined();
  });

  it("keeps native fields uncontrolled and supplies the Tabs context", () => {
    const field = fixtureFor("text-field").props;
    expect(field).toHaveProperty("label");
    expect(field).not.toHaveProperty("children");
    expect(field).not.toHaveProperty("value");
    expect(fixtureFor("response-feedback").props ?? {}).not.toHaveProperty("value");
    const tabs = fixtureFor("tab-panels");
    expect(tabs.props).toHaveProperty("defaultValue");
    expect(tabs.render).toContain("TargetMod.TabList");
    expect(tabs.render).toContain("TargetMod.TabPanel");
    expect(tabs.render).toContain("<Component");
    expect(fixtureFor("tool-call-block").props).toHaveProperty("data.args");
    expect(fixtureFor("support-widget").props).toHaveProperty("data.bot.name");
  });

  it("keeps chart dimensions, table keys and sample timestamps coherent", () => {
    const chart = fixtureFor("chart-card").props!.data as { labels: string[]; series: { values: number[] }[] };
    for (const series of chart.series) {
      expect(series.values).toHaveLength(chart.labels.length);
      expect(series.values.every(Number.isFinite)).toBe(true);
    }
    const heatmap = fixtureFor("delivery-heatmap").props as { labels: string[]; endpoints: { buckets: { attempts: number; failed: number }[] }[] };
    for (const endpoint of heatmap.endpoints) {
      expect(endpoint.buckets).toHaveLength(heatmap.labels.length);
      expect(endpoint.buckets.every(b => b.failed >= 0 && b.failed <= b.attempts)).toBe(true);
    }
    const race = fixtureFor("eval-race").props as { total: number; perLap: number; racers: { scored: number }[] };
    expect(race.perLap).toBeGreaterThan(0);
    expect(race.racers.every(r => Number.isFinite(r.scored) && r.scored <= race.total)).toBe(true);
    const graph = fixtureFor("tool-call-graph").props as { tools: { calls: number; p50Ms: number; errorRate: number }[] };
    for (const tool of graph.tools) {
      expect([tool.calls, tool.p50Ms, tool.errorRate].every(Number.isFinite)).toBe(true);
      expect(tool.errorRate).toBeGreaterThanOrEqual(0);
      expect(tool.errorRate).toBeLessThanOrEqual(1);
    }
    const table = fixtureFor("data-table").props as { data: Record<string, unknown>[]; columns: { key: string }[] };
    for (const row of table.data) for (const column of table.columns) expect(row).toHaveProperty(column.key);
    for (const slug of ["chat-thread", "support-widget", "coding-agent"]) {
      const { messages } = fixtureFor(slug).props!.data as { messages: { at: string; content: string }[] };
      expect(messages.every(m => Number.isFinite(Date.parse(m.at)) && m.content.trim())).toBe(true);
    }
  });

  it.each(["chart-card", "deploy-timeline", "eval-race", "radar-chart"])("keeps %s accessible table semantics without expanding the preview document", async slug => {
    const detail = catalog.getComponentDetail(`tuffui/${slug}`, false)!;
    for (const embed of [true, false]) {
      const preview = await compiler.compileComponentPreview(detail, { embed });
      expect(preview.compileError).toBeNull();
      expect(preview.html).toContain("#root table.sr-only");
      expect(preview.html).toMatch(/#root table\.sr-only\s*\{[^}]*position:\s*fixed/);
      expect(preview.html).not.toMatch(/#root table\.sr-only\s*\{[^}]*(?:display:\s*none|visibility:\s*hidden)/);
      expect(preview.html).toContain('"caption"');
    }
  });

  it("does not apply chart accessibility layout rules to unrelated previews", async () => {
    for (const id of ["tuffui/text-field", "tuffui/data-table", "spectrumui/ai-chat-card"]) {
      const detail = catalog.getComponentDetail(id, false)!;
      const preview = await compiler.compileComponentPreview(detail, { embed: true });
      expect(preview.html).not.toContain("#root table.sr-only");
    }
  });

  it("uses the native source panel with valid claim references", () => {
    const props = fixtureFor("source-list").props as { variant: string; data: { sources: { id: string }[]; claims: { sourceIds: string[] }[] } };
    expect(props.variant).toBe("panel");
    const ids = new Set(props.data.sources.map(source => source.id));
    expect(props.data.claims.length).toBeGreaterThan(0);
    expect(props.data.claims.every(claim => claim.sourceIds.every(id => ids.has(id)))).toBe(true);
  });

  it("uses two ordered numeric slider thumbs without forcing controlled state", () => {
    const props = fixtureFor("range-slider").props as { defaultValue: number[]; min: number; max: number };
    expect(props.defaultValue).toHaveLength(2);
    expect(props.defaultValue.every(Number.isFinite)).toBe(true);
    expect(props.defaultValue[0]!).toBeGreaterThanOrEqual(props.min);
    expect(props.defaultValue[0]!).toBeLessThan(props.defaultValue[1]!);
    expect(props.defaultValue[1]!).toBeLessThanOrEqual(props.max);
    expect(props).not.toHaveProperty("value");
  });

  it.each(["ai-chat", "background-agents", "conversation-list", "date-field", "file-changes", "json-viewer", "message-log", "tool-call-graph", "voice-session"])("makes tall %s controls reachable in gallery only", async slug => {
    const detail = catalog.getComponentDetail(`tuffui/${slug}`, false)!;
    const embed = await compiler.compileComponentPreview(detail, { embed: true });
    const full = await compiler.compileComponentPreview(detail, { embed: false });
    expect(embed.html).toContain('data-preview-layout="scroll"');
    expect(full.html).not.toContain('data-preview-layout="scroll"');
  });
});
