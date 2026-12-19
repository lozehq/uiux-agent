import { createRequire } from "node:module";
import { describe, expect, it, vi } from "vitest";
import { kimiMessagesFetch } from "../packages/composer/src/kimi-transport.js";

const Anthropic = createRequire(new URL("../packages/composer/package.json", import.meta.url))("@anthropic-ai/sdk").default;
const sse = (chunks: unknown[]) => new Response(chunks.map(c => `data: ${JSON.stringify(c)}\n\n`).join("") + "data: [DONE]\n\n", { headers: { "content-type": "text/event-stream" } });

describe("Kimi native transport beneath the existing Messages tool runner", () => {
  it("streams split parallel tools, preserves reasoning for the next native request, and counts usage", async () => {
    const bodies: any[] = [];
    const transport = vi.fn(async (url: RequestInfo | URL, options?: RequestInit) => {
      expect(String(url)).toBe("https://gateway.invalid/v1/chat/completions");
      expect(new Headers(options?.headers).get("authorization")).toBe("Bearer local-fixture");
      bodies.push(JSON.parse(options!.body as string));
      if (bodies.length === 1) return sse([
        { model: "kimi-k3.1-pro", choices: [{ delta: { reasoning_content: "PRIVATE_REASONING_FIXTURE" } }] },
        { choices: [{ delta: { tool_calls: [{ index: 0, id: "call_a", type: "function", function: { name: "save", arguments: '{"value":' } }, { index: 1, id: "call_b", type: "function", function: { name: "save", arguments: '{"value":2}' } }] } }] },
        { choices: [{ delta: { tool_calls: [{ index: 0, function: { arguments: '1}' } }] }, finish_reason: "tool_calls" }] },
        { choices: [], usage: { prompt_tokens: 30, completion_tokens: 12 } },
      ]);
      return sse([{ model: "kimi-k3.1-pro", choices: [{ delta: { content: "Done." }, finish_reason: "stop" }], usage: { prompt_tokens: 40, completion_tokens: 2 } }]);
    });
    const client = new Anthropic({ authToken: "local-fixture", apiKey: null, baseURL: "https://gateway.invalid", maxRetries: 0, fetch: kimiMessagesFetch(transport) });
    const run = vi.fn(async ({ value }: { value: number }) => `saved:${value}`);
    const runner = client.beta.messages.toolRunner({ model: "auto/kimi-k3.1-pro", thread: false, stream: true, max_tokens: 2048, max_iterations: 2,
      messages: [{ role: "user", content: "Submit two values." }],
      tools: [{ name: "save", input_schema: { type: "object", $defs: { value: { type: "integer" } }, properties: { value: { $ref: "#/$defs/value" } }, required: ["value"] }, run }],
    });
    const messages = [];
    for await (const stream of runner) { for await (const _ of stream) {} messages.push(await stream.finalMessage()); }
    expect(run).toHaveBeenCalledTimes(2);
    expect(run.mock.calls.map(([arg]) => arg.value)).toEqual([1, 2]);
    expect(messages[0].stop_reason).toBe("tool_use");
    expect(messages[0].usage).toMatchObject({ input_tokens: 30, output_tokens: 12 });
    expect(messages[1].content).toEqual([expect.objectContaining({ type: "text", text: "Done." })]);
    expect(bodies[1].messages).toEqual(expect.arrayContaining([
      expect.objectContaining({ role: "assistant", reasoning_content: "PRIVATE_REASONING_FIXTURE", tool_calls: expect.any(Array) }),
      { role: "tool", tool_call_id: "call_a", content: "saved:1" }, { role: "tool", tool_call_id: "call_b", content: "saved:2" },
    ]));
    expect(bodies[0].reasoning_effort).toBe("low");
    expect(bodies[0].tools[0].function.parameters).toEqual({ type: "object", properties: { value: { type: "integer" } }, required: ["value"] });
    expect(bodies[0]).not.toHaveProperty("thinking");
  });

  it("keeps a truncated response truncated and never invokes its tool", async () => {
    const transport = vi.fn(async () => sse([{ model: "kimi-k3.1-pro", choices: [{ delta: { tool_calls: [{ index: 0, id: "truncated", type: "function", function: { name: "save", arguments: '{"value":1' } }] }, finish_reason: "length" }] }]));
    const client = new Anthropic({ apiKey: "fixture", baseURL: "https://gateway.invalid", maxRetries: 0, fetch: kimiMessagesFetch(transport) });
    const run = vi.fn(async () => "saved");
    const runner = client.beta.messages.toolRunner({ model: "auto/kimi-k3.1-pro", thread: false, stream: true, max_tokens: 100, max_iterations: 1,
      messages: [{ role: "user", content: "Go" }], tools: [{ name: "save", input_schema: { type: "object" }, run }] });
    for await (const stream of runner) { for await (const _ of stream) {} expect((await stream.finalMessage()).stop_reason).toBe("max_tokens"); }
    expect(run).not.toHaveBeenCalled();
  });

  it("cancels an upstream stream while its next chunk is pending", async () => {
    const cancelled = vi.fn();
    let source!: ReadableStreamDefaultController<Uint8Array>;
    const native = new ReadableStream<Uint8Array>({
      start(controller) { source = controller; controller.enqueue(new TextEncoder().encode('data: {"model":"kimi-k3.1-pro","choices":[{"delta":{"content":"first"}}]}\n\n')); },
      cancel() { cancelled(); },
    });
    const adapted = kimiMessagesFetch(vi.fn(async () => new Response(native)));
    const response = await adapted("https://gateway.invalid/v1/messages", { method: "POST", body: JSON.stringify({ model: "auto/kimi-k3.1-pro", stream: true, messages: [{ role: "user", content: "demo" }] }) });
    const reader = response.body!.getReader();
    await reader.read(); await reader.read(); await reader.read();
    const pending = reader.read();
    await new Promise(resolve => setImmediate(resolve));
    const stop = reader.cancel();
    const result = await Promise.race([stop.then(() => "cancelled"), new Promise(resolve => setTimeout(() => resolve("hung"), 100))]);
    if (result === "hung") source.close();
    await Promise.allSettled([pending, stop]);
    expect(result).toBe("cancelled");
    expect(cancelled).toHaveBeenCalled();
  });

  it("preserves method, authentication and cancellation from a Request object", async () => {
    const abort = new AbortController();
    const upstream = vi.fn(async (_url: RequestInfo | URL, options?: RequestInit) => {
      expect(options?.method).toBe("POST");
      expect(new Headers(options?.headers).get("authorization")).toBe("Bearer fixture");
      abort.abort();
      expect(options?.signal?.aborted).toBe(true);
      return new Response("denied", { status: 403 });
    });
    const adapted = kimiMessagesFetch(upstream);
    await adapted(new Request("https://gateway.invalid/v1/messages", { method: "POST", headers: { authorization: "Bearer fixture" }, signal: abort.signal }), {
      body: JSON.stringify({ model: "auto/kimi-k3.1-pro", stream: true, messages: [{ role: "user", content: "demo" }] }),
    });
  });

  it("does not turn upstream errors or an unfinished stream into successful Messages responses", async () => {
    const denied = new Response(JSON.stringify({ error: { type: "permission_error" } }), { status: 403 });
    const refused = kimiMessagesFetch(vi.fn(async () => denied));
    const options = { method: "POST", body: JSON.stringify({ model: "auto/kimi-k3.1-pro", stream: true, messages: [{ role: "user", content: "demo" }] }) };
    expect(await refused("https://gateway.invalid/v1/messages", options)).toBe(denied);
    const incomplete = kimiMessagesFetch(vi.fn(async () => sse([{ model: "kimi-k3.1-pro", choices: [{ delta: { content: "partial" } }] }])));
    const response = await incomplete("https://gateway.invalid/v1/messages", options);
    await expect(response.text()).rejects.toThrow(/terminal reason/);
  });

  it("passes through non-Kimi requests and rejects unsupported content instead of dropping it", async () => {
    const upstream = vi.fn(async () => new Response("ok"));
    const wrapped = kimiMessagesFetch(upstream);
    const input = { method: "POST", body: JSON.stringify({ model: "claude-opus-5-5", stream: true, messages: [] }) };
    await wrapped("https://gateway.invalid/v1/messages", input);
    expect(upstream).toHaveBeenCalledWith("https://gateway.invalid/v1/messages", input);
    await expect(wrapped("https://gateway.invalid/v1/messages", { method: "POST", body: JSON.stringify({ model: "auto/kimi-k3.1-pro", stream: true, messages: [{ role: "user", content: [{ type: "image", source: {} }] }] }) })).rejects.toThrow(/unsupported/i);
    expect(upstream).toHaveBeenCalledTimes(1);
  });
});
