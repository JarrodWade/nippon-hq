import { afterEach, beforeAll, expect, it, vi } from "vitest";
import { GET, POST } from "../src/app/api/messages/route";
import { runTurnWrite, setWeatherProgress } from "../src/lib/chat-turn";
import { sql, transaction } from "../src/lib/db";
import { failChatTurn, insertMessage, turnMessages } from "../src/lib/store";
import { currentTrip, runWithTrip } from "../src/lib/trip-context";
import { createTrip } from "../src/lib/trips";
import * as weather from "../src/lib/weather/get-weather";
import * as xai from "../src/lib/xai";
import { openTestSession, readHeaders, TEST_TRIP } from "./helpers";

let cookie: string;
beforeAll(async () => { cookie = await openTestSession(); });
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

function begin(requestId: string) {
  return insertMessage({ requestId, role: "user", authorId: currentTrip().user.id, text: "Hello" });
}

async function poll(query: string, trip = TEST_TRIP, session = cookie) {
  const response = await GET(new Request("http://local/api/messages?" + query, {
    headers: readHeaders(session, trip),
  }));
  expect(response.status).toBe(200);
  return response.json();
}

it("reports only verified tool stages across reconnects and stores one final reply", async () => {
  const requestId = "reconnect";
  const query = "requestId=" + requestId;
  const snapshots: unknown[] = [];
  const result = { text: "", output: [], citations: [], searched: false, toolCalls: [] };
  vi.stubEnv("XAI_API_KEY", "stub");
  vi.spyOn(weather, "getTripWeather").mockImplementationOnce(async () => {
    const turn = await poll(query);
    snapshots.push(turn.progress, (await poll("after=" + turn.messages[0].id)).progress);
    throw new Error("private weather failure");
  });
  const model = vi.spyOn(xai, "xaiRespond")
    .mockImplementationOnce(async () => {
      snapshots.push((await poll(query)).progress);
      return { ...result, output: [{ type: "reasoning", content: "private reasoning" }],
        toolCalls: [{ callId: "a", name: "read_weather", arguments: '{"private":"canary"}' }] };
    })
    .mockImplementationOnce(async () => {
      snapshots.push((await poll(query)).progress);
      return { ...result, toolCalls: [{ callId: "b", name: "add_idea",
        arguments: JSON.stringify({ city: "Sapporo", title: "Private title", category: "sites" }) }] };
    })
    .mockImplementationOnce(async () => {
      snapshots.push((await poll(query)).progress);
      return { ...result, text: "Done" };
    });
  const form = new FormData();
  form.set("text", "Add Private title to Sapporo");
  form.set("requestId", requestId);
  const send = () => POST(new Request("http://local/api/messages", {
    method: "POST", headers: { ...readHeaders(cookie), "sec-fetch-site": "same-origin" }, body: form,
  }));
  const completed = await (await send()).json();
  const checking = { requestId, label: "Checking weather" };
  expect(snapshots).toEqual([null, checking, checking, null]);
  expect(completed.messages[1].actions[0].kind).toBe("confirm-change");
  expect(completed).toMatchObject({ pending: false, progress: null });
  expect(completed.messages.map((m: { role: string }) => m.role)).toEqual(["user", "assistant"]);
  expect((await (await send()).json()).messages).toEqual(completed.messages);
  expect(model).toHaveBeenCalledTimes(2);
});

it("isolates the same request across concurrent trips and private threads", async () => {
  const scope = currentTrip();
  const trip = await createTrip(scope.user, { name: "Another trip", month: 2 });
  const requestId = "same";
  const query = "requestId=" + requestId;
  await Promise.all([begin(requestId), runWithTrip({ ...scope, tripId: trip.id }, () => begin(requestId))]);
  await setWeatherProgress(requestId, true);
  expect((await poll(query)).progress).toEqual({ requestId, label: "Checking weather" });
  expect(await poll(query, trip.id)).toMatchObject({ pending: true, progress: null });
  expect(await poll(query, TEST_TRIP, await openTestSession("Robby"))).toMatchObject({
    pending: false, progress: null, messages: [],
  });
  await failChatTurn(requestId);
  expect(await poll(query)).toMatchObject({ pending: false, progress: null });
});

it("never advertises a no-op, rolled back change or expired stage", async () => {
  const requestId = "rollback";
  const query = "requestId=" + requestId;
  const user = await begin(requestId);
  await runTurnWrite(requestId, async () => ({ actions: [] }));
  expect((await poll(query)).progress).toBeNull();
  const write = () => runTurnWrite(requestId, async () => ({
    action: { kind: "undo-change", label: "Private", itemId: "1" },
  }));
  await expect(transaction(async () => {
    await write();
    throw new Error("interrupted");
  })).rejects.toThrow("interrupted");
  expect((await poll(query)).progress).toBeNull();
  await setWeatherProgress(requestId, true);
  await sql("update chat_messages set reply_deadline = now() - interval '1 second' where id = $1", [user.id]);
  expect((await turnMessages(requestId)).progress).toBeNull();
  await expect(write()).rejects.toThrow("expired");
  expect(await poll(query)).toMatchObject({ pending: false, progress: null });
  await setWeatherProgress(requestId, true);
  expect(await sql("select progress_stage, tool_results from chat_messages where id = $1", [user.id]))
    .toEqual([{ progress_stage: null, tool_results: [] }]);
});

it("streams only the sender acknowledgement, rechecks permission on read and logs durations only", async () => {
  vi.stubEnv("XAI_API_KEY", "stub");
  vi.stubEnv("CHAT_TIMINGS", "1");
  const log = vi.spyOn(console, "info").mockImplementation(() => {});
  const gate = Promise.withResolvers<void>();
  const model = vi.spyOn(xai, "xaiRespond").mockImplementation(async () => {
    await gate.promise;
    return { text: "private-response", output: [], citations: [], searched: false, toolCalls: [] };
  });
  const form = new FormData();
  form.set("text", "private-question");
  form.set("requestId", "stream-canary");
  const send = () => POST(new Request("http://local/api/messages", {
    method: "POST", headers: { ...readHeaders(cookie), "sec-fetch-site": "same-origin", accept: "application/x-ndjson" },
    body: form,
  }));
  const response = await send();
  expect(response.headers.get("cache-control")).toContain("no-store");
  const reader = response.body!.getReader();
  const ack = JSON.parse(new TextDecoder().decode((await reader.read()).value));
  expect(ack.messages).toHaveLength(1);
  expect(ack.messages[0].role).toBe("user");
  expect(ack.pending).toBe(true);
  expect((await (await send()).json()).pending).toBe(true);
  gate.resolve();
  expect((await reader.read()).done).toBe(true);
  expect((await poll("requestId=stream-canary")).messages[1].text).toBe("private-response");
  expect((await poll("requestId=stream-canary", TEST_TRIP, await openTestSession("Joel"))).messages).toEqual([]);
  expect(model).toHaveBeenCalledTimes(1);
  expect(log).toHaveBeenCalledWith("chat.timing", {
    calls: 1, committed: true, totalMs: expect.any(Number),
    ms: { accept: expect.any(Number), checks: expect.any(Number), context: expect.any(Number),
      model: expect.any(Number), commit: expect.any(Number) },
  });
  expect(JSON.stringify(log.mock.calls)).not.toMatch(/private-|stream-canary/);
});

it("finishes once after the mobile reader disconnects during a tool loop", async () => {
  vi.stubEnv("XAI_API_KEY", "stub");
  const gate = Promise.withResolvers<void>();
  const result = { text: "Final answer", output: [], citations: [], searched: false, toolCalls: [] };
  const model = vi.spyOn(xai, "xaiRespond").mockResolvedValue(result).mockImplementationOnce(async () => {
    await gate.promise;
    return { ...result, text: "Preliminary", toolCalls: [{ name: "read_trip", arguments: "{}", callId: "read" }] };
  });
  const form = new FormData();
  form.set("text", "Check my trip");
  form.set("requestId", "stream-disconnect");
  const send = () => POST(new Request("http://local/api/messages", {
    method: "POST", headers: { ...readHeaders(cookie), "sec-fetch-site": "same-origin", accept: "application/x-ndjson" },
    body: form,
  }));
  const reader = (await send()).body!.getReader();
  await reader.read();
  await reader.cancel();
  gate.resolve();
  await vi.waitFor(async () => {
    const turn = await poll("requestId=stream-disconnect");
    expect(turn.pending).toBe(false);
    expect(turn.messages.map((m: { text: string }) => m.text)).toEqual(["Check my trip", "Final answer"]);
  });
  expect((await (await send()).json()).messages).toHaveLength(2);
  expect(model).toHaveBeenCalledTimes(2);
});

it("uses a single read for fresh status and reconciles expired receipts on demand", async () => {
  const user = await begin("expiry-read");
  const action = { kind: "undo-change" as const, label: "Saved", itemId: "42" };
  await runTurnWrite("expiry-read", async () => ({ action }));
  const query = "requestId=expiry-read";
  expect((await poll(query)).pending).toBe(true);
  await sql("update chat_messages set reply_deadline = now() - interval '1 second' where id = $1", [user.id]);
  const expired = await poll(query);
  expect(expired.pending).toBe(false);
  expect(expired.messages[0]).toMatchObject({ turnStatus: "failed", actions: [action] });
  expect(expired.messages[0]).not.toHaveProperty("expired");
  expect(await poll(query)).toEqual(expired);
});
