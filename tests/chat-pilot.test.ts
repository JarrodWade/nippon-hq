import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { POST } from "../src/app/api/messages/route";
import { POST as confirm } from "../src/app/api/messages/confirm/route";
import { POST as find } from "../src/app/api/places/find/route";
import { flushAiEvents, readAiEvents, withAiPilot } from "../src/lib/ai-health";
import { compactPrivateChat } from "../src/lib/chat-memory";
import { ChatTiming } from "../src/lib/chat-timing";
import * as plan from "../src/lib/plan";
import { sql } from "../src/lib/db";
import { clearPrivateChat, insertMessage } from "../src/lib/store";
import { mutateHeaders, openTestSession, readHeaders } from "./helpers";
import { completed, functionCall, messageOutput, reasoningItem } from "./stub";

const session = { tokenHash: "synthetic-canary", member: { id: "m-jarrod", name: "Pilot" } };
const events = () => readAiEvents(session);
const queue: unknown[][] = [];
const provider = vi.fn(async () => {
  const output = queue.shift();
  if (!output) return new Response(null, { status: 503 });
  return Response.json({ ...completed(output), usage: { input_tokens: 10, output_tokens: 5 } });
});

beforeEach(async () => {
  await sql("delete from ai_health_events");
  await sql("delete from llm_usage");
  await clearPrivateChat();
  queue.length = 0;
  provider.mockClear();
  vi.stubEnv("XAI_API_KEY", "canary-key");
  vi.stubEnv("XAI_BASE_URL", "http://127.0.0.1:1");
  vi.stubGlobal("fetch", provider);
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

async function post(text: string, id: string, name = "Jarrod", stream = false) {
  const body = new FormData();
  body.set("requestId", id);
  body.set("text", text);
  const headers = new Headers(readHeaders(await openTestSession(name)));
  headers.set("sec-fetch-site", "same-origin");
  if (stream) {
    headers.set("accept", "application/x-ndjson");
    headers.set("x-chat-stream", "1");
  }
  const response = await POST(new Request("http://local/api/messages", { method: "POST", headers, body }));
  expect(response.status).toBe(200);
  return response;
}

it("enables local render timing only for the pilot, excludes a friend and flushes detached outcomes", async () => {
  for (const name of ["Joel", "Jarrod"]) {
    queue.push([messageOutput("Canary answer")]);
    const response = await post("hello", "canary-request", name, true);
    expect(response.headers.get("x-chat-measure")).toBe(name === "Jarrod" ? "1" : null);
    await response.text();
    if (name === "Joel") expect(await events()).toEqual([]);
  }
  await vi.waitFor(async () => expect(await events()).toHaveLength(2));
  const [outcome, call] = await events();
  expect(call).toMatchObject({ feature: "chat", kind: "call", status: "ok", outputTokens: 5 });
  expect(outcome.evidence).toMatchObject({ committed: true, streamed: false, words: 2, characters: 13 });
  expect(outcome.evidence).toMatchObject({
    acceptMs: expect.any(Number), contextMs: expect.any(Number), checksMs: expect.any(Number),
    modelMs: expect.any(Number), commitMs: expect.any(Number),
  });
  expect(outcome.evidence.firstTextMs).toBeUndefined();
  expect(JSON.stringify([call, outcome])).not.toMatch(/canary|hello|Jarrod|Joel/i);
});

it("starts server first content at a Journey preview, separates model text and ignores status", async () => {
  await withAiPilot(session, async () => {
    const start = performance.now();
    const timing = new ChatTiming(start);
    timing.published({ type: "status", label: "Checking itinerary" });
    const clock = vi.spyOn(performance, "now");
    try {
      timing.published({ type: "delta", text: "**" });
      clock.mockReturnValue(start + 20);
      timing.published({ type: "schedule", text: "Canary flight" });
      clock.mockReturnValue(start + 400);
      timing.published({ type: "delta", text: "Canary" });
      timing.published({ type: "reset" });
      clock.mockReturnValue(start + 800);
      timing.report(true, "canary-id", { text: "Final", actions: [], isDemo: false });
    } finally {
      clock.mockRestore();
    }
    await flushAiEvents();
  });
  expect((await events())[0].evidence).toMatchObject({
    firstTextMs: 20, firstDeltaMs: 400, elapsedMs: 800, reset: true, streamed: true,
  });
});

async function approve(reply: Response, status = 200) {
  const m = (await reply.json()).messages[1];
  const choice = m.placeReview;
  const selection = choice ? { selected: choice.selected, date: choice.date } : { actionId: m.actions[0].itemId };
  const response = await confirm(new Request("http://local/api/messages/confirm", {
    method: "POST", headers: mutateHeaders(await openTestSession()), body: JSON.stringify({ messageId: m.id, ...selection }),
  }));
  expect(response.status).toBe(status);
}
const hikeList = "**Canary Hill** · sites · North\n\n**Forest Trail** · sites · West\n\nWhich should I save to the backlog?";
it("needs one round for a committed exact backlog save, reconciles a batch and skips a replay", async () => {
  queue.push([functionCall("canary", "add_idea", { title: "Canary Hill", category: "sites" })]);
  const reply = await post("Add Canary Hill to my backlog", "canary-one");
  expect((await reply.clone().json()).messages[1].actions[0].kind).toBe("confirm-change");
  await approve(reply);
  expect(provider).toHaveBeenCalledTimes(1);
  queue.push([messageOutput(hikeList)]);
  await post("Suggest two hikes", "canary-offer");
  await approve(await post("Add them all", "canary-save"));
  await post("Add them all", "canary-save");
  expect(provider).toHaveBeenCalledTimes(2);
  const data = await events();
  expect(data[0].evidence).toMatchObject({ retried: true, reused: true });
  const saved = data.find(event => event.feature === "selection" && event.evidence.confirmed);
  expect(saved?.evidence).toMatchObject({ requested: 1, saved: 1, hasReceipt: true });
  const proposal = data.find(event => event.feature === "selection" && event.evidence.existing);
  expect(proposal?.evidence).toMatchObject({ requested: 2, existing: 1, saved: 0, hasReceipt: false });
  expect(data.some(e => e.evidence.recommendations === 2)).toBe(true);
  expect(data[0].operationId).toEqual(proposal?.operationId);
  expect(data.find(e => e.evidence.toolCalls === 1)?.evidence).toMatchObject({ saveIntent: true, toolCalls: 1, rounds: 1, hasReceipt: false, proposal: true });
  expect(JSON.stringify(data)).not.toMatch(/canary|hikes|forest/i);
});

it("retains batch intent without a save count or receipt after rollback", async () => {
  const list = hikeList.replace("Canary Hill", "Canyon Hill").replace("Forest Trail", "Valley Trail");
  queue.push([messageOutput(list)]);
  await post("Suggest hikes", "rollback-list");
  const create = plan.createIdea;
  const insert = vi.spyOn(plan, "createIdea").mockImplementationOnce(create).mockRejectedValueOnce(new Error("canary"));
  await approve(await post("Add them all", "rollback-save"), 500);
  expect(insert).toHaveBeenCalledTimes(2);
  const outcome = (await events()).find(e => e.feature === "selection");
  expect(outcome).toMatchObject({ status: "failed", evidence: { requested: 2, hasReceipt: false } });
  expect(outcome?.evidence.saved).toBeUndefined();
  expect((await plan.listIdeas(null)).some(i => i.title === "Canyon Hill")).toBe(false);
});

it("distinguishes clarification, blocked claims, invalid tool calls and provider failure", async () => {
  await post("Add them all", "clarify");
  expect((await events())[0].evidence.clarification).toBe(true);
  queue.push([reasoningItem("hidden-canary"), messageOutput("I saved Canary.")]);
  await post("Add Canary", "unsupported");
  expect((await events())[0]).toMatchObject({ status: "blocked", evidence: { claim: true, hasReceipt: false } });
  queue.push([functionCall("canary", "canary_unknown", {})], [messageOutput("Please check.")]);
  await post("Where is the park?", "tool");
  expect((await events())[0]).toMatchObject({ status: "partial", evidence: { toolErrors: 1, rounds: 2 } });
  await post("Help with a sign", "failed");
  expect((await events())[0].status).toBe("fallback");
  expect(JSON.stringify(await events())).not.toMatch(/canary|park/i);
});

it("tags selection, summary and place calls with bounded evidence and no content", async () => {
  queue.push([messageOutput("**Elm Path** · sites · North\n\n**Cedar Trail** · sites · West\n\nWhich should I save to the backlog?")],
    [functionCall("canary", "select_places", { indices: [1] })]);
  await post("Suggest hikes", "canary-offer");
  await approve(await post("Can you save the Cedar hike please?", "canary-selection"));
  const selected = await events();
  expect(selected.find(e => e.kind === "call" && e.feature === "selection")).toBeDefined();
  expect(selected.find(e => e.kind === "outcome" && e.feature === "selection")?.evidence.saved).toBe(1);

  queue.push([messageOutput("Canary summary")]);
  for (let index = 0; index < 41; index++) {
    await insertMessage({ authorId: session.member.id, role: "user", text: "Canary" });
  }
  await withAiPilot(session, async () => {
    await compactPrivateChat("synthetic");
    await flushAiEvents();
  });
  expect((await events())[0]).toMatchObject({ feature: "memory", evidence: { summary: true, committed: true } });

  queue.push([messageOutput(JSON.stringify({ places: [{ name: "Canary" }] }))]);
  const response = await find(new Request("http://local/api/places/find", {
    method: "POST", headers: mutateHeaders(await openTestSession()), body: JSON.stringify({ query: "Canary" }),
  }));
  expect(response.status).toBe(200);
  const all = await events();
  expect(all[0]).toMatchObject({ feature: "places", status: "invalid", evidence: { matched: 0, skipped: 1 } });
  expect(all.filter(e => e.kind === "call").map(e => e.feature)).toEqual(["places", "memory", "selection", "chat"]);
  expect(JSON.stringify(all)).not.toMatch(/canary|cedar|hikes/i);
});
