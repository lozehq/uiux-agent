/**
 * Drains a Claude tool runner and sums its usage. As a last resort (Step 14),
 * when a turn ends without any tool call while delivery is still pending, it
 * pushes the reply back with a fixed follow-up. The first follow-up leaves tool
 * choice and thinking as they were: a model that only announced the call ("I'll
 * submit it now") usually makes it when asked, and some gateways answer a
 * forced tool choice with an empty reply. A later follow-up forces the next
 * delivery tool for one turn. The forced turn runs with thinking off, because
 * the API does not combine a forced tool choice with thinking; thinking stays
 * off for the rest of that run, since a tool loop cannot switch it back on mid-way.
 */

interface ContentBlockLike {
  type: string;
}

interface FinalMessageLike {
  model: string;
  stop_reason?: string | null;
  content: ContentBlockLike[];
  usage: { input_tokens: number; output_tokens: number; cache_read_input_tokens?: number | null };
}

interface MessageStreamLike {
  [Symbol.asyncIterator](): AsyncIterator<unknown>;
  finalMessage(): Promise<FinalMessageLike>;
}

interface MessageParamLike {
  role: "user" | "assistant";
  content: unknown;
}

interface RunnerParamsLike {
  messages: MessageParamLike[];
  [key: string]: unknown;
}

export interface ToolRunnerLike {
  [Symbol.asyncIterator](): AsyncIterator<MessageStreamLike>;
  setMessagesParams?: (mutator: (params: RunnerParamsLike) => RunnerParamsLike) => void;
  /** SDK caches tool results, so calling this early does not dispatch them twice. */
  generateToolResponse?: () => Promise<unknown>;
}

export interface DrainOptions {
  /** The tool that delivers the next missing part, or null once delivery is done. */
  pendingTool(): string | null;
  /** Fixed follow-up text for a turn that ended without a tool call. */
  nudgeText(tool: string): string;
  /** Follow-ups allowed per run (default 2: one plain, then one forced); 0 turns the fallback off. */
  maxNudges?: number;
  /** False for models whose mandatory reasoning is incompatible with forced tool choice. */
  forceFinalNudge?: boolean;
  onNudge?(tool: string): void;
  /** Opt-in, side-effect-free submission validation after the SDK stops on a mislabeled end_turn. */
  endTurnSubmission?: { name: string; run(input: unknown): Promise<unknown> };
  /** End once the submitted output is verified; skip an otherwise redundant model closing reply. */
  stopOnDelivery?: boolean;
}

export interface DrainResult {
  model: string | undefined;
  inputTokens: number;
  outputTokens: number;
  cacheReadInputTokens: number;
  fallbackUsed: boolean;
  nudges: number;
  /** Safe protocol metadata only: no reply text, tool arguments or tool IDs. */
  turns: number;
  stopReason: string | null;
  endTurnToolMismatch: boolean;
}

const STOP_REASONS = new Set(["end_turn", "tool_use", "max_tokens", "model_context_window_exceeded", "refusal", "stop_sequence", "pause_turn"]);
const THINKING_BLOCKS = new Set(["thinking", "redacted_thinking"]);

/** Response blocks as request params: drops response-only fields such as `citations: null`. */
function asParamBlocks(blocks: ContentBlockLike[]): unknown[] {
  return blocks.map((block) => {
    const value = block as ContentBlockLike & Record<string, unknown>;
    if (value.type === "text") return { type: "text", text: value.text };
    if (value.type === "tool_use") return { type: "tool_use", id: value.id, name: value.name, input: value.input };
    return value;
  });
}

export async function drainToolRunner(runner: unknown, options: DrainOptions): Promise<DrainResult> {
  const loop = runner as ToolRunnerLike;
  const result: DrainResult = { model: undefined, inputTokens: 0, outputTokens: 0, cacheReadInputTokens: 0, fallbackUsed: false, nudges: 0, turns: 0, stopReason: null, endTurnToolMismatch: false };
  let terminalSubmission: { input: unknown } | undefined;
  const maxNudges = options.maxNudges ?? 2;
  // Set after a nudge: the following turn's reply must hand tool choice back to the model.
  let forcedTurnPending = false;
  for await (const stream of loop) {
    terminalSubmission = undefined;
    const started = new Map<number, { id: string; name: string; input: unknown; json?: string }>();
    const completed = new Map<string, { name: string; input: unknown }>();
    for await (const event of stream) {
      // finalMessage() alone can contain parseable but unfinished JSON. Require a closed tool block.
      if (!options.endTurnSubmission || typeof event !== "object" || event === null) continue;
      const e = event as {
        type?: string; index?: number;
        content_block?: { type?: string; id?: string; name?: string; input?: unknown };
        delta?: { type?: string; partial_json?: string };
      };
      if (typeof e.index !== "number") continue;
      const block = e.content_block;
      if (e.type === "content_block_start" && block?.type === "tool_use" && typeof block.id === "string" && typeof block.name === "string") {
        started.set(e.index, { id: block.id, name: block.name, input: block.input });
      } else if (e.type === "content_block_delta" && e.delta?.type === "input_json_delta" && typeof e.delta.partial_json === "string") {
        const call = started.get(e.index);
        if (call) call.json = (call.json ?? "") + e.delta.partial_json;
      } else if (e.type === "content_block_stop") {
        const call = started.get(e.index);
        if (call) {
          try {
            // SDK partial JSON parsing may invent closing braces. Recovery must use strict wire JSON.
            const input: unknown = call.json === undefined ? call.input : JSON.parse(call.json);
            completed.set(call.id, { name: call.name, input });
          } catch { /* An incomplete/malformed argument is not eligible for terminal submission. */ }
        }
      }
    }
    const message = await stream.finalMessage();
    result.turns += 1;
    result.stopReason = message.stop_reason && STOP_REASONS.has(message.stop_reason) ? message.stop_reason : null;
    result.model = message.model;
    result.inputTokens += message.usage.input_tokens;
    result.outputTokens += message.usage.output_tokens;
    result.cacheReadInputTokens += message.usage.cache_read_input_tokens ?? 0;
    result.fallbackUsed ||= message.content.some((block) => block.type === "fallback");
    const calls = message.content.filter((block) => block.type === "tool_use");
    const calledTool = calls.length > 0;
    if (message.stop_reason === "end_turn" && calledTool) {
      result.endTurnToolMismatch = true;
      if (options.endTurnSubmission) {
        const call = calls[0] as ContentBlockLike & { id?: string; name?: string; input?: unknown };
        const wireCall = typeof call.id === "string" ? completed.get(call.id) : undefined;
        if (calls.length === 1 && call.name === options.endTurnSubmission.name && wireCall?.name === call.name) {
          terminalSubmission = { input: wireCall.input };
        }
        // Let the SDK finish without rewriting history or accidentally executing other calls in this reply.
        continue;
      }
    }
    // A prior forced nudge must not make the SDK execute a refused/truncated terminal call either.
    if (options.endTurnSubmission && calledTool && message.stop_reason !== "tool_use") continue;
    if (forcedTurnPending && typeof loop.setMessagesParams === "function") {
      forcedTurnPending = false;
      if (calledTool) {
        // Reset before dispatch: setMessagesParams invalidates the SDK's cached tool response.
        loop.setMessagesParams((params) => ({
          ...params,
          messages: [...params.messages, { role: "assistant", content: asParamBlocks(message.content) }],
          tool_choice: { type: "auto" },
        }));
      }
    }
    if (options.stopOnDelivery && message.stop_reason === "tool_use" && calledTool && typeof loop.generateToolResponse === "function") {
      await loop.generateToolResponse();
      if (options.pendingTool() === null) break;
    }
    if (typeof loop.setMessagesParams !== "function") continue;

    const tool = options.pendingTool();
    if (calledTool || !tool || result.nudges >= maxNudges) continue;
    result.nudges += 1;
    options.onNudge?.(tool);
    const kept = message.content.filter(
      (block) => !THINKING_BLOCKS.has(block.type) && !(block.type === "text" && !String((block as { text?: unknown }).text ?? "").trim()),
    );
    const reply = { role: "assistant" as const, content: kept.length > 0 ? asParamBlocks(kept) : [{ type: "text", text: "(no reply text)" }] };
    const followUp = { role: "user" as const, content: options.nudgeText(tool) };
    // The last follow-up allowed forces the tool; any earlier one only asks.
    const force = options.forceFinalNudge !== false && result.nudges >= maxNudges;
    loop.setMessagesParams((params) => ({
      ...params,
      messages: [...params.messages, reply, followUp],
      ...(force ? { tool_choice: { type: "tool", name: tool }, thinking: { type: "disabled" } } : {}),
    }));
    forcedTurnPending = force;
  }
  // After iteration the SDK has settled its own tools. Never resubmit something it already accepted.
  if (terminalSubmission && options.endTurnSubmission && options.pendingTool() === options.endTurnSubmission.name) {
    await options.endTurnSubmission.run(terminalSubmission.input);
  }
  return result;
}
