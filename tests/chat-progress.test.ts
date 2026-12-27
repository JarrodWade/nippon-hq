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
  expect(snapshots).toEqual([null, checking, checking, null, { requestId, label: "Trip updated" }]);
  expect(completed).toMatchObject({ pending: false, progress: null });
  expect(completed.messages.map((m: { role: string }) => m.role)).toEqual(["user", "assistant"]);
  expect((await (await send()).json()).messages).toEqual(completed.messages);
  expect(model).toHaveBeenCalledTimes(3);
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
