import { afterEach, expect, it, vi } from "vitest";
import { POST } from "../src/app/api/messages/route";
import { readAiEvents } from "../src/lib/ai-health";
import { openTestSession, readHeaders } from "./helpers";
import { completed, messageOutput } from "./stub";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

it("keeps one call and committed result across disconnect and retry, scoped to the pilot", async () => {
  const pilot = { tokenHash: "synthetic-subject", member: { id: "m-jarrod", name: "Fixture" } };
  const gate = Promise.withResolvers<void>();
  vi.stubEnv("XAI_API_KEY", "fixture");
  const provider = vi.fn(async () => {
    await gate.promise;
    return Response.json({
      ...completed([messageOutput("Fixture answer")]),
      usage: { input_tokens: 13, output_tokens: 2 },
    });
  });
  vi.stubGlobal("fetch", provider);
  const send = (cookie: string, stream: boolean) => {
    const form = new FormData();
    form.set("text", "Fixture question about a quiet walk");
    form.set("requestId", "fixture-disconnected");
    return POST(
      new Request("http://local/api/messages", {
        method: "POST",
        headers: {
          ...readHeaders(cookie),
          "sec-fetch-site": "same-origin",
          "x-chat-stream": "1",
          accept: stream ? "application/x-ndjson" : "application/json",
        },
        body: form,
      }),
    );
  };
  const owner = await openTestSession();
  const response = await send(owner, true);
  expect(response.headers.get("x-chat-measure")).toBe("1");
  const reader = response.body!.getReader();
  await reader.read();
  await reader.cancel();
  gate.resolve();
  await vi.waitFor(
    async () => {
      const events = await readAiEvents(pilot);
      expect(events.filter((e) => e.kind === "call")).toMatchObject([
        { feature: "chat", status: "ok", inputTokens: 13, outputTokens: 2 },
      ]);
      expect(events).toContainEqual(
        expect.objectContaining({
          kind: "outcome",
          feature: "chat",
          evidence: expect.objectContaining({ committed: true }),
        }),
      );
      const chat = events.find((e) => e.kind === "outcome" && e.feature === "chat");
      expect(chat?.evidence).not.toHaveProperty("firstDeltaMs");
      expect(chat?.evidence).not.toHaveProperty("firstTextMs");
      expect(new Set(events.map((e) => e.traceId)).size).toBe(1);
      expect(JSON.stringify(events)).not.toMatch(/fixture/i);
    },
    { timeout: 4000 },
  );
  expect((await (await send(owner, false)).json()).messages).toHaveLength(2);
  expect(provider).toHaveBeenCalledTimes(1);
  const before = await readAiEvents(pilot);
  expect(before.filter((e) => e.kind === "call")).toHaveLength(1);
  expect((await send(await openTestSession("Joel"), false)).status).toBe(200);
  expect(provider).toHaveBeenCalledTimes(2);
  expect(await readAiEvents(pilot)).toEqual(before);
});
