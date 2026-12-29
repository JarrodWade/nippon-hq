import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { webSearchTool, xaiRespond } from "../src/lib/xai";
import { completed, functionCall, messageOutput, reasoningItem, webSearchCall } from "./stub";

const type = "response.output_text.delta";
const headers = { "Content-Type": "text/event-stream; charset=utf-8" };
const frame = (event: { type: string; [k: string]: unknown }) =>
  "event: " + event.type + "\r\ndata: " + JSON.stringify(event) + "\r\n\r\n";
const finish = (...items: unknown[]) => frame({ type: "response.completed", response: completed(items) });
const observers = () => ({ onText: vi.fn(), onSearch: vi.fn() });
const options = { feature: "chat" as const, input: [], tools: [webSearchTool()] };
beforeEach(() => {
  vi.stubEnv("XAI_API_KEY", "mock");
  vi.stubEnv("XAI_BASE_URL", "http://127.0.0.1:1/v1");
});
afterEach(() => vi.unstubAllEnvs());

it("delivers split UTF-8 answer deltas before completion, then uses the complete output and citations", async () => {
  let feed!: ReadableStreamDefaultController<Uint8Array>;
  const response = new Response(new ReadableStream({ start(c) { feed = c; } }), { headers });
  const stream = observers();
  const first = Promise.withResolvers<void>();
  stream.onText.mockImplementationOnce(() => first.resolve());
  const fetchImpl = vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
    expect(JSON.parse(String(init?.body))).toMatchObject({
      stream: true, store: false, include: ["reasoning.encrypted_content"], max_turns: 4,
    });
    return response;
  });
  let finished = false;
  const turn = xaiRespond({ ...options, stream, fetchImpl }).finally(() => { finished = true; });
  const encoder = new TextEncoder();
  const prefix = ": keepalive\n\n" + frame({ type: "response.reasoning_summary_text.delta", delta: "private" }) +
    frame({ type: "response.output_item.added", item: { type: "message", role: "assistant", id: "msg_1" } }) +
    frame({ type, delta: "東京", item_id: "msg_1", output_index: 1, content_index: 0 });
  for (const byte of encoder.encode(prefix)) feed.enqueue(Uint8Array.of(byte));
  await first.promise;
  expect(finished).toBe(false);
  expect(stream.onText.mock.calls).toEqual([["東京"]]);
  const output = [reasoningItem(), messageOutput("東京へ", [{ url: "https://example.test/train" }])];
  feed.enqueue(encoder.encode('data: {"type":"response.output_text.delta",\ndata: "item_id":"msg_1","delta":"へ"}\n\n' + finish(...output)));
  expect(await turn).toMatchObject({ text: "東京へ", output, citations: ["https://example.test/train"] });
  expect(stream.onText.mock.calls).toEqual([["東京"], ["へ"]]);
  expect(fetchImpl).toHaveBeenCalledTimes(1);
});

it("gates tool-enabled streams on explicit final phase, excluding draft, reasoning and search data", async () => {
  const stream = { ...observers(), requireFinalPhase: true };
  const draft = { ...messageOutput("private"), phase: "commentary", id: "draft" };
  const answer = { ...messageOutput("OK"), phase: "final_answer", id: "final" };
  const body = [
    frame({ type, delta: "unmarked" }),
    frame({ type: "response.output_item.added", item: draft, output_index: 0 }),
    frame({ type, delta: "private", item_id: "draft" }),
    frame({ type: "response.reasoning_summary_text.delta", phase: "final_answer", delta: "reasoning" }),
    frame({ type: "response.output_item.added", item: { ...webSearchCall(), status: "in_progress" } }),
    frame({ type: "response.web_search_call.searching", item_id: "ws_1" }),
    frame({ type, delta: "tool data", phase: "final_answer" }),
    frame({ type: "response.output_item.done", item: webSearchCall() }),
    frame({ type: "response.output_item.added", item: answer, output_index: 2 }),
    frame({ type, delta: "ignored", item_id: "final", phase: "commentary" }),
    frame({ type, delta: "OK", item_id: "final" }),
    finish(draft, webSearchCall(), answer),
  ].join("");
  const result = await xaiRespond({ ...options, stream, fetchImpl: async () => new Response(body, { headers }) });
  expect(stream.onText.mock.calls).toEqual([["OK"]]);
  expect(stream.onSearch.mock.calls).toEqual([[true], [false]]);
  expect(result).toMatchObject({ text: "OK", searched: true, output: [draft, webSearchCall(), answer] });
});

it("passes through completed call and reasoning items without exposing tool arguments or later text", async () => {
  const stream = observers();
  const call = functionCall("one", "read_trip", { city: "Tokyo" });
  const output = [reasoningItem(), call];
  const body = frame({ type: "response.output_item.added", item: call }) +
    frame({ type: "response.function_call_arguments.delta", delta: "secret" }) +
    frame({ type, phase: "final_answer", delta: "unconfirmed" }) + finish(...output);
  const result = await xaiRespond({ ...options, stream, fetchImpl: async () => new Response(body, { headers }) });
  expect(result).toMatchObject({ output, toolCalls: [{ callId: "one", name: "read_trip", arguments: call.arguments }] });
  expect(stream.onText).not.toHaveBeenCalled();
});

it.each([
  'data: {"type":"response.completed"\n\n',
  'data: [DONE]\n\n',
  'event: response.reasoning_text.delta\ndata: {"type":"response.output_text.delta","delta":"secret"}\n\n',
  frame({ type: "response.failed", error: "private" }),
  frame({ type: "response.incomplete" }),
  frame({ type: "response.completed", response: { status: "completed" } }),
  frame({ type: "response.output_item.done", item: functionCall("one", "read_trip", {}) }),
  finish({ ...functionCall("one", "add_idea", {}), status: "incomplete" }),
  finish({ ...functionCall("one", "add_idea", {}), arguments: '{"title":' }),
  finish(functionCall("one", "add_idea", {}), functionCall("one", "add_idea", {})),
])("fails closed on bad or interrupted event %# without replay", async tail => {
  const stream = observers();
  const body = frame({ type: "response.web_search_call.in_progress", item_id: "ws_1" }) + tail;
  const fetchImpl = vi.fn(async () => new Response(body, { headers }));
  await expect(xaiRespond({ ...options, stream, fetchImpl })).rejects.toThrow("xAI returned an unreadable response");
  expect(stream.onText).not.toHaveBeenCalled();
  expect(stream.onSearch.mock.calls).toEqual([[true], [false]]);
  expect(fetchImpl).toHaveBeenCalledTimes(1);
});

it("accepts buffered JSON on the same request and leaves other callers unchanged", async () => {
  const stream = observers();
  const fetchImpl = vi.fn(async (_url: RequestInfo | URL, _init?: RequestInit) => Response.json(completed([messageOutput("answer")])));
  expect((await xaiRespond({ ...options, stream, fetchImpl })).text).toBe("answer");
  expect(stream.onText).not.toHaveBeenCalled();
  expect((await xaiRespond({ ...options, fetchImpl })).text).toBe("answer");
  expect(JSON.parse(String(fetchImpl.mock.calls[1][1]?.body))).not.toHaveProperty("stream");
  expect(fetchImpl).toHaveBeenCalledTimes(2);
});

it("waits for async authorization before advancing through coalesced answer frames", async () => {
  const gate = Promise.withResolvers<void>();
  const entered = Promise.withResolvers<void>();
  const stream = observers();
  stream.onText.mockImplementationOnce(async () => {
    entered.resolve();
    await gate.promise;
  });
  const body = frame({ type, delta: "a" }) + frame({ type, delta: "b" }) + finish(messageOutput("ab"));
  const result = xaiRespond({ ...options, stream, fetchImpl: async () => new Response(body, { headers }) });
  await entered.promise;
  await new Promise(resolve => setTimeout(resolve, 0));
  expect(stream.onText.mock.calls).toEqual([["a"]]);
  gate.resolve();
  expect((await result).text).toBe("ab");
  expect(stream.onText.mock.calls).toEqual([["a"], ["b"]]);
});
