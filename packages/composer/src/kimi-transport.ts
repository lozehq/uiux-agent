import { isKimi3Model } from "./model-request-policy.js";
import { inlineLocalSchemaRefs } from "./tool-schema.js";

type Json = Record<string, unknown>;
const object = (value: unknown): Json => {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Unsupported Kimi protocol object.");
  return value as Json;
};
const text = (value: unknown): string => {
  if (typeof value !== "string") throw new Error("Unsupported Kimi protocol text.");
  return value;
};
const blocks = (value: unknown): Json[] => {
  if (typeof value === "string") return [{ type: "text", text: value }];
  if (!Array.isArray(value)) throw new Error("Unsupported Kimi content.");
  return value.map(object);
};

/** Text and local function tools only. Unsupported blocks fail rather than being silently lost. */
function nativeMessages(input: Json): Json[] {
  const messages: Json[] = [];
  if (input.system) messages.push({ role: "system", content: blocks(input.system).map(b => {
    if (b.type !== "text") throw new Error("Unsupported Kimi system content.");
    return text(b.text);
  }).join("\n") });
  if (!Array.isArray(input.messages)) throw new Error("Missing Kimi messages.");
  for (const value of input.messages) {
    const message = object(value);
    const content = blocks(message.content);
    if (message.role === "assistant") {
      const prose: string[] = [], reasoning: string[] = [], calls: Json[] = [];
      for (const b of content) {
        if (b.type === "text") prose.push(text(b.text));
        else if (b.type === "thinking") reasoning.push(text(b.thinking));
        else if (b.type === "tool_use") calls.push({ id: text(b.id), type: "function", function: { name: text(b.name), arguments: JSON.stringify(b.input) } });
        else throw new Error("Unsupported Kimi assistant content.");
      }
      messages.push({ role: "assistant", content: prose.join("\n") || null,
        ...(reasoning.length ? { reasoning_content: reasoning.join("") } : {}), ...(calls.length ? { tool_calls: calls } : {}),
      });
    } else if (message.role === "user") {
      let prose: string[] = [];
      const flush = () => { if (prose.length) messages.push({ role: "user", content: prose.join("\n") }); prose = []; };
      for (const b of content) {
        if (b.type === "text") prose.push(text(b.text));
        else if (b.type === "tool_result") {
          flush();
          const result = blocks(b.content ?? "").map(part => {
            if (part.type !== "text") throw new Error("Unsupported Kimi tool result.");
            return text(part.text);
          }).join("\n");
          messages.push({ role: "tool", tool_call_id: text(b.tool_use_id), content: `${b.is_error ? "Tool error: " : ""}${result}` });
        } else throw new Error("Unsupported Kimi user content.");
      }
      flush();
    } else throw new Error("Unsupported Kimi message role.");
  }
  return messages;
}

async function* chunks(reader: ReadableStreamDefaultReader<Uint8Array>): AsyncGenerator<Json> {
  const decoder = new TextDecoder();
  let pending = "";
  try {
    while (true) {
      const next = await reader.read();
      pending += next.done ? decoder.decode() : decoder.decode(next.value, { stream: true });
      pending = pending.replaceAll("\r\n", "\n");
      if (next.done && pending.trim()) pending += "\n\n";
      let end: number;
      while ((end = pending.indexOf("\n\n")) !== -1) {
        const frame = pending.slice(0, end); pending = pending.slice(end + 2);
        const data = frame.split("\n").filter(line => line.startsWith("data:")).map(line => line.slice(5).trimStart()).join("\n");
        if (!data) continue;
        if (data === "[DONE]") return;
        try { yield object(JSON.parse(data)); } catch { throw new Error("Malformed Kimi stream event."); }
      }
      if (next.done) return;
    }
  } finally { await reader.cancel().catch(() => {}); reader.releaseLock(); }
}

/** Translate protocol events only; the existing SDK still owns tool dispatch and iteration limits. */
async function* messageEvents(reader: ReadableStreamDefaultReader<Uint8Array>, model: string): AsyncGenerator<Uint8Array> {
  const encoder = new TextEncoder();
  const event = (type: string, value: Json) => encoder.encode(`event: ${type}\ndata: ${JSON.stringify({ type, ...value })}\n\n`);
  const tools = new Map<number, { block: number; id: string; name: string; json: string }>();
  let count = 0, thought: number | undefined, prose: number | undefined;
  let started = false, finish: string | undefined, usage: Json = {};
  for await (const chunk of chunks(reader)) {
    if (chunk.error) throw new Error("Kimi stream reported an upstream error.");
    if (!started) {
      started = true;
      yield event("message_start", { message: { id: typeof chunk.id === "string" ? chunk.id : "msg_kimi", type: "message", role: "assistant", model: typeof chunk.model === "string" ? chunk.model : model, content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 0, output_tokens: 0 } } });
    }
    if (chunk.usage) usage = object(chunk.usage);
    if (!Array.isArray(chunk.choices) || !chunk.choices.length) continue;
    const choice = object(chunk.choices[0]);
    if (typeof choice.finish_reason === "string") finish = choice.finish_reason;
    const delta = choice.delta ? object(choice.delta) : {};
    if (typeof delta.reasoning_content === "string" && delta.reasoning_content) {
      if (thought === undefined) { thought = count++; yield event("content_block_start", { index: thought, content_block: { type: "thinking", thinking: "", signature: "" } }); }
      yield event("content_block_delta", { index: thought, delta: { type: "thinking_delta", thinking: delta.reasoning_content } });
    }
    if (typeof delta.content === "string" && delta.content) {
      if (prose === undefined) { prose = count++; yield event("content_block_start", { index: prose, content_block: { type: "text", text: "" } }); }
      yield event("content_block_delta", { index: prose, delta: { type: "text_delta", text: delta.content } });
    }
    for (const value of Array.isArray(delta.tool_calls) ? delta.tool_calls : []) {
      const call = object(value), fn = object(call.function ?? {});
      if (!Number.isInteger(call.index)) throw new Error("Malformed Kimi tool index.");
      const index = call.index as number;
      let saved = tools.get(index);
      if (!saved) {
        saved = { block: count++, id: text(call.id), name: text(fn.name), json: "" }; tools.set(index, saved);
        yield event("content_block_start", { index: saved.block, content_block: { type: "tool_use", id: saved.id, name: saved.name, input: {} } });
      }
      if (typeof fn.arguments === "string") {
        saved.json += fn.arguments;
        yield event("content_block_delta", { index: saved.block, delta: { type: "input_json_delta", partial_json: fn.arguments } });
      }
    }
  }
  if (!started || !finish) throw new Error("Kimi stream ended without a terminal reason.");
  if (finish === "tool_calls") {
    try { for (const call of tools.values()) JSON.parse(call.json); } catch { throw new Error("Incomplete Kimi tool arguments."); }
  }
  for (let index = 0; index < count; index++) yield event("content_block_stop", { index });
  const stop = finish === "tool_calls" ? "tool_use" : finish === "stop" ? "end_turn" : finish === "length" ? "max_tokens" : "refusal";
  yield event("message_delta", { delta: { stop_reason: stop, stop_sequence: null }, usage: { input_tokens: Number(usage.prompt_tokens ?? 0), output_tokens: Number(usage.completion_tokens ?? 0) } });
  yield event("message_stop", {});
}

/** Opt-in native Kimi transport for a gateway exposing both Messages and Chat Completions on one origin. */
export function kimiMessagesFetch(upstream: typeof fetch = globalThis.fetch): typeof fetch {
  return async (input, init) => {
    const source = input instanceof Request ? input : undefined;
    const url = new URL(source ? source.url : String(input));
    if (!url.pathname.endsWith("/messages")) return upstream(input, init);
    const bodyText = typeof init?.body === "string" ? init.body : source && init?.body === undefined ? await source.clone().text() : undefined;
    if (!bodyText) return upstream(input, init);
    const body = object(JSON.parse(bodyText));
    if (typeof body.model !== "string" || !isKimi3Model(body.model)) return upstream(input, init);
    const options: RequestInit = { ...(source ? {
      method: source.method, headers: source.headers, signal: source.signal, credentials: source.credentials,
      cache: source.cache, mode: source.mode, referrer: source.referrer, referrerPolicy: source.referrerPolicy,
      integrity: source.integrity, keepalive: source.keepalive,
    } : {}), ...init };
    if (body.stream !== true) throw new Error("Kimi transport requires streaming.");
    const choice = body.tool_choice ? object(body.tool_choice) : undefined;
    if (choice && choice.type !== "auto" && choice.type !== "none") throw new Error("Kimi 3 does not support forced tool choice with mandatory thinking.");
    const effort = body.reasoning_effort;
    const native: Json = { model: body.model, messages: nativeMessages(body), stream: true, stream_options: { include_usage: true }, max_tokens: body.max_tokens,
      reasoning_effort: effort === "high" || effort === "max" ? effort : "low",
    };
    if (Array.isArray(body.tools)) native.tools = body.tools.map(value => {
      const t = object(value);
      return { type: "function", function: { name: text(t.name), description: t.description, parameters: inlineLocalSchemaRefs(object(t.input_schema)) } };
    });
    if (choice) native.tool_choice = choice.type;
    url.pathname = url.pathname.replace(/\/messages$/, "/chat/completions");
    const headers = new Headers(options.headers);
    headers.delete("anthropic-beta"); headers.delete("anthropic-version"); headers.delete("content-length");
    const abort = new AbortController();
    const signal = options.signal ? AbortSignal.any([options.signal, abort.signal]) : abort.signal;
    const response = await upstream(url.toString(), { ...options, redirect: init?.redirect ?? "error", signal, headers, body: JSON.stringify(native) });
    if (!response.ok || !response.body) return response;
    const reader = response.body.getReader();
    const iterator = messageEvents(reader, body.model);
    let cancelled = false;
    const translated = new ReadableStream<Uint8Array>({
      async pull(controller) {
        try { const next = await iterator.next(); if (!cancelled) { if (next.done) controller.close(); else controller.enqueue(next.value); } }
        catch (error) { if (!cancelled) controller.error(error); }
      },
      async cancel(reason) {
        cancelled = true;
        abort.abort(reason);
        await reader.cancel(reason).catch(() => {}); // Unblock the pending next() before closing the iterator.
        await iterator.return(undefined);
      },
    });
    return new Response(translated, { status: response.status, headers: { "content-type": "text/event-stream" } });
  };
}
