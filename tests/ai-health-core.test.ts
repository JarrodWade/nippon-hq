import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { withSession } from "../src/lib/http";
import { sql, transaction } from "../src/lib/db";
import {
  withAiPilot,
  readAiEvents,
  recordAiOutcome,
  flushAiEvents,
  isAiPilotActive,
} from "../src/lib/ai-health";
import { webSearchTool, xaiRespond } from "../src/lib/xai";
import { openTestSession, readHeaders } from "./helpers";
import { completed, messageOutput } from "./stub";

const pilot = { tokenHash: "synthetic-subject", member: { id: "m-jarrod", name: "Fixture" } };
const friend = { tokenHash: "other", member: { id: "m-joel", name: "Jarrod" } };
const canary = "PRIVATE-CANARY";
const usage = {
  input_tokens: 75,
  output_tokens: 15,
  input_tokens_details: { cached_tokens: 50 },
  output_tokens_details: { reasoning_tokens: 7 },
  secret: canary,
};
const success = { ...completed([messageOutput(canary)]), usage };
const request = { feature: "chat" as const, input: [], tools: [] };

beforeEach(async () => {
  vi.stubEnv("XAI_API_KEY", "fixture");
  vi.stubEnv("XAI_MODEL", "grok-4.7");
  await sql("delete from ai_health_events");
});
afterEach(() => vi.unstubAllEnvs());

it("gates observations on the verified account, not a header, trip, display name or payload", async () => {
  await Promise.all(
    ["Jarrod", "Joel"].map(async (name) => {
      const headers = new Headers(readHeaders(await openTestSession(name)));
      headers.set("x-user-id", pilot.member.id);
      const response = await withSession(new Request("https://example.test/", { headers }), {}, async () => {
        expect(isAiPilotActive()).toBe(name === "Jarrod");
        await xaiRespond({
          ...request,
          feature: name === "Jarrod" ? "chat" : "memory",
          fetchImpl: async () => Response.json(success),
        });
        recordAiOutcome("chat", "ok", { words: name === "Jarrod" ? 4 : 99 }, canary);
        return Response.json({});
      });
      expect(response.status).toBe(200);
    }),
  );
  await expect(readAiEvents(friend)).rejects.toMatchObject({ status: 404 });
  const events = await readAiEvents(pilot);
  expect(events).toHaveLength(2);
  expect(events.every((e) => e.feature === "chat")).toBe(true);
  expect(events[0].evidence.words).toBe(4);
  expect(events[0].traceId).toBe(events[1].traceId);
  expect(events[1]).toMatchObject({
    kind: "call",
    status: "ok",
    model: "grok-4.7",
    inputTokens: 75,
    outputTokens: 15,
    cachedTokens: 50,
    reasoningTokens: 7,
    searches: 0,
    latencyMs: expect.any(Number),
  });
  expect(JSON.stringify(await sql("select * from ai_health_events"))).not.toMatch(
    /PRIVATE-CANARY|m-jarrod|Jarrod|fixture|user:test/,
  );
});

it("captures only completed SSE usage and redacts invalid evidence, provider failures and nonstandard models", async () => {
  vi.stubEnv("XAI_MODEL", canary);
  await withAiPilot(pilot, async () => {
    const frame = { type: "response.completed", response: success };
    await xaiRespond({
      ...request,
      stream: { onText: vi.fn(), onSearch: vi.fn() },
      fetchImpl: async () =>
        new Response("data: " + JSON.stringify(frame) + "\n\n", {
          headers: { "content-type": "text/event-stream" },
        }),
    });
    await xaiRespond({ ...request, fetchImpl: async () => Response.json(completed([messageOutput("ok")])) });
    await expect(
      xaiRespond({ ...request, fetchImpl: async () => new Response(canary, { status: 429 }) }),
    ).rejects.toThrow();
    await expect(xaiRespond({ ...request, fetchImpl: async () => new Response(canary) })).rejects.toThrow();
    await expect(
      xaiRespond({
        ...request,
        fetchImpl: async () => {
          throw new DOMException(canary, "TimeoutError");
        },
      }),
    ).rejects.toThrow();
    recordAiOutcome("chat", "ok", { words: -1 });
    recordAiOutcome("chat", "ok", { words: 1, secret: canary } as { words: number });
    recordAiOutcome("chat", "ok", { words: canary } as unknown as { words: number });
    await flushAiEvents();
  });
  const events = (await readAiEvents(pilot)).reverse();
  expect(events.map((e) => e.status)).toEqual(["ok", "ok", "limited", "invalid", "timeout"]);
  expect(events[0]).toMatchObject({ model: "other", inputTokens: 75, outputTokens: 15 });
  expect(events[1].inputTokens).toBeUndefined();
  expect(events[2].evidence.providerStatus).toBe(429);
  expect(events[4].evidence.headersMs).toBeUndefined();
  expect(JSON.stringify(await sql("select * from ai_health_events"))).not.toContain(canary);
});

it("measures overlapping search activity before a timeout without logging queries or event contents", async () => {
  const clock = vi.spyOn(performance, "now").mockReturnValue(0);
  try {
    await withAiPilot(pilot, async () => {
      const frames = [
        [350, "response.created", ""],
        [400, "response.web_search_call.in_progress", "a"],
        [420, "response.web_search_call.searching", "b"],
        [800, "response.web_search_call.completed", "a"],
        [1000, "response.web_search_call.completed", "b"],
        [1500, "response.web_search_call.in_progress", "c"],
      ] as const;
      let i = 0;
      await expect(xaiRespond({
        ...request, tools: [webSearchTool()], focusedSearch: true,
        stream: { onText: vi.fn(), onSearch: vi.fn() },
        fetchImpl: async () => {
          clock.mockReturnValue(250);
          return new Response(new ReadableStream({
            pull(controller) {
              const frame = frames[i++];
              if (!frame) {
                clock.mockReturnValue(60000);
                controller.error(new DOMException(canary, "TimeoutError"));
                return;
              }
              const [time, type, item_id] = frame;
              clock.mockReturnValue(time);
              const data = JSON.stringify({ type, item_id, query: canary });
              controller.enqueue(new TextEncoder().encode("data: " + data + "\n\n"));
            },
          }, { highWaterMark: 0 }), { headers: { "content-type": "text/event-stream" } });
        },
      })).rejects.toThrow();
      await flushAiEvents();
    });
  } finally {
    clock.mockRestore();
  }
  const events = await readAiEvents(pilot);
  expect(events).toHaveLength(1);
  expect(events[0]).toMatchObject({ status: "timeout", latencyMs: 60000, evidence: {
    providerStatus: 200, headersMs: 250, firstEventMs: 350, firstSearchMs: 400, searchMs: 59100, searchLimit: 2,
  } });
  expect(JSON.stringify(events)).not.toContain(canary);
});

it("separates requests, links opaque operations, bounds data, expires and purges on write", async () => {
  for (let i = 0; i < 2; i++)
    await withAiPilot(pilot, async () => {
      for (let j = 0; j < 150; j++) recordAiOutcome("expense", "ok", { lineItems: j }, canary);
      await flushAiEvents();
    });
  const events = await readAiEvents(pilot);
  expect(events.length).toBe(256);
  expect(new Set(events.map((e) => e.traceId)).size).toBe(2);
  expect(new Set(events.map((e) => e.operationId)).size).toBe(1);
  expect(events[0].operationId).toMatch(/^[a-f0-9]{32}$/);
  await sql("update ai_health_events set recorded_at=now()-interval '15 days'");
  expect(await readAiEvents(pilot)).toEqual([]);
  await withAiPilot(pilot, async () => {
    recordAiOutcome("document", "ok", { items: 3 });
    await flushAiEvents();
  });
  expect(await sql("select seq from ai_health_events")).toHaveLength(1);
});

it("leaves a successful provider response intact through a missing telemetry table", async () => {
  await sql("alter table ai_health_events rename to hidden_ai_health_events");
  try {
    const result = await withAiPilot(pilot, async () => {
      const reply = await xaiRespond({ ...request, fetchImpl: async () => Response.json(success) });
      await flushAiEvents();
      return reply;
    });
    expect(result.text).toBe(canary);
    expect(await transaction((q) => q("select 1 as ok"))).toEqual([{ ok: 1 }]);
  } finally {
    await sql("alter table hidden_ai_health_events rename to ai_health_events");
  }
});

it("keeps one request scope across late callbacks, without joining a different verified session", async () => {
  const gate = Promise.withResolvers<void>();
  const detached = (account: typeof pilot) =>
    withAiPilot(account, async () => {
      recordAiOutcome("document", "ok", { verified: true });
      const work = gate.promise
        .then(async () => {
          await xaiRespond({
            ...request,
            feature: "document",
            fetchImpl: async () => Response.json(success),
          });
          recordAiOutcome("document", "ok", { items: 2, firstDeltaMs: undefined });
        })
        .finally(flushAiEvents);
      // Simulate response closing before extraction has finished.
      await flushAiEvents();
      return { work };
    });
  const [{ work: a }, { work: b }] = await Promise.all([detached(pilot), detached(friend)]);
  expect(await readAiEvents(pilot)).toHaveLength(1);
  await withAiPilot(friend, async () => gate.resolve());
  await Promise.all([a, b]);
  const rows = await readAiEvents(pilot);
  expect(rows).toHaveLength(3);
  expect(new Set(rows.map((e) => e.traceId)).size).toBe(1);
  expect(rows[0].evidence).toEqual({ items: 2 });
});
