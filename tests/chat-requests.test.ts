import { afterEach, expect, it, vi } from "vitest";
import { POST } from "../src/app/api/messages/route";
import { POST as confirm } from "../src/app/api/messages/confirm/route";
import { writeIntents } from "../src/lib/chat-intent";
import type { ChatMessage } from "../src/lib/contract";
import { sql } from "../src/lib/db";
import { undoChange } from "../src/lib/changes";
import { listIdeas } from "../src/lib/plan";
import { clearPrivateChat, insertMessage, listMessages } from "../src/lib/store";
import * as xai from "../src/lib/xai";
import { mutateHeaders, openTestSession } from "./helpers";

afterEach(() => { vi.restoreAllMocks(); vi.unstubAllEnvs(); });

const reply = { text: "OK", output: [], toolCalls: [], citations: [], searched: false };
function call(name: string, fields: object) {
  return { callId: name, name, arguments: JSON.stringify(fields) };
}

async function setup() {
  const owner = await openTestSession();
  await sql("delete from llm_usage"); // Independent synthetic call budget per scenario.
  await clearPrivateChat();
  vi.stubEnv("XAI_API_KEY", "synthetic");
  const model = vi.spyOn(xai, "xaiRespond").mockResolvedValue(reply);
  const send = async (text: string, id?: string) => {
    const body = new FormData();
    body.set("text", text);
    if (id) body.set("requestId", id);
    const headers = new Headers(mutateHeaders(owner));
    headers.delete("content-type");
    const response = await POST(new Request("http://local/api/messages", {
      method: "POST", headers, body,
    }));
    expect(response.status).toBe(200);
    const { messages }: { messages: ChatMessage[] } = await response.json();
    expect(messages.map(m => m.role)).toEqual(["user", "assistant"]);
    expect(messages[0].createdAt < messages[1].createdAt).toBe(true);
    return messages[1];
  };
  return { model, send, owner };
}

it("keeps instant answers after their questions in history and incremental reads even when the clock hasn't advanced", async () => {
  const { send } = await setup();
  const prior = await insertMessage({ role: "assistant", authorId: null, text: "Earlier" });
  await sql("update chat_messages set created_at = now() + interval '5 seconds' where id = $1", [prior.id]);
  const answer = await send("What can you do?");
  const history = await listMessages();
  expect(history.map(m => m.role)).toEqual(["assistant", "user", "assistant"]);
  expect(history[0].createdAt < history[1].createdAt).toBe(true);
  expect((await listMessages(history[1].id)).map(m => m.id)).toEqual([answer.id]);
});

it("answers capability questions and vague followups without asking the model or authorizing writes", async () => {
  const { send, model } = await setup();
  const before = await listIdeas(null);
  for (const question of ["Ok, so you can’t add right?", "What are your capabilities?", "What can you do?",
    "Can you add coffee shops to our backlog?", "What can you actually do?", "Can you add coffee and food?"]) {
    const answer = await send(question);
    expect(answer.text).toContain("Add Kumo Coffee to the backlog");
    expect(answer.actions).toEqual([]);
  }
  await clearPrivateChat();
  await insertMessage({ role: "assistant", authorId: null, text: "Kumo Coffee and Red Bean. Want me to save them?" });
  for (const followup of ["Yes please", "Add those to backlog", "OK, add them to the backlog"]) {
    const answer = await send(followup);
    expect(answer.text).toContain("Please name");
    expect(answer.actions).toEqual([]);
  }
  expect(model).not.toHaveBeenCalled();
  expect(await listIdeas(null)).toEqual(before);
});

it("uses current explicit named commands for a backlog item and a date with once-only Undo", async () => {
  const { send, model } = await setup();
  for (const [title, suffix, date] of [["Kumo Coffee", "to the backlog", null], ["Bean House", "on 2028-02-18", "2028-02-18"]] as const) {
    const text = "Add " + title + " " + suffix;
    const fields = { title, category: "coffee", ...(date && { scheduledDate: date }) };
    model.mockResolvedValueOnce({ ...reply, toolCalls: [call("add_idea", fields)] });
    const id = "command-" + (date ?? "backlog");
    const result = await send(text, id);
    expect(result.actions[0].kind).toBe("undo-change");
    expect((await send(text, id)).id).toBe(result.id);
    expect((await listIdeas(null)).filter(i => i.title === title)).toMatchObject([{ scheduledDate: date }]);
    await undoChange(Number(result.actions[0].itemId), "Jarrod");
    expect((await listIdeas(null)).some(i => i.title === title)).toBe(false);
  }
});

it("offers only a scoped activity preview for a conversational request and requires the owner of the preview", async () => {
  const { send, model, owner } = await setup();
  const other = await openTestSession("Sam");
  const title = "Poppy Café";
  model.mockResolvedValueOnce({ ...reply, toolCalls: [
    call("add_city", { name: "Unasked" }), call("add_idea", { title, category: "coffee" }),
  ] });
  const result = await send("Yes, please add Poppy Café to our backlog");
  const writes = model.mock.calls[0][0].tools.filter(t => t.type === "function" && /^(add|remove|update)_/.test(t.name));
  expect(writes).toMatchObject([{ name: "add_idea" }]);
  expect(result.actions).toMatchObject([{ kind: "confirm-change", label: expect.stringContaining("Backlog") }]);
  expect((await listIdeas(null)).some(i => i.title === title)).toBe(false);
  const approve = (cookie: string) => confirm(new Request("http://local/api/messages/confirm", {
    method: "POST", headers: mutateHeaders(cookie),
    body: JSON.stringify({ messageId: result.id, actionId: result.actions[0].itemId }),
  }));
  expect((await approve(other)).status).toBe(409);
  expect((await approve(owner)).status).toBe(200);
  expect((await approve(owner)).status).toBe(409);
  expect((await listIdeas(null)).filter(i => i.title === title)).toHaveLength(1);
  expect((await listMessages()).find(m => m.id === result.id)?.actions[0].kind).toBe("undo-change");
});

it("previews a conversational date, corrects a false denial and blocks negative or informational requests", async () => {
  const { send, model } = await setup();
  const before = await listIdeas(null);
  const fields = { title: "Sun Cafe", category: "coffee", scheduledDate: "2028-04-30" };
  model.mockResolvedValueOnce({ ...reply, toolCalls: [call("add_idea", fields)] });
  const preview = await send("I’d like you to save Sun Cafe for April 30");
  expect(preview.actions).toMatchObject([{ kind: "confirm-change", label: expect.stringContaining("2028-04-30") }]);
  model.mockResolvedValueOnce({ ...reply, text: "I can only look things up." });
  expect((await send("Could you add Sun Cafe to the backlog?")).text).toContain("I can add activities");
  for (const text of ["No, don't add Sun Cafe", "Please do not add Sun Cafe", "Can you explain how to add a place?",
    "Maybe add Sun Cafe", "Add Sun Cafe if it’s open", "Yes please"]) {
    expect(writeIntents(text)).toEqual([]);
  }
  model.mockResolvedValueOnce({ ...reply, toolCalls: [call("add_idea", fields)] });
  const negative = await send("Don't add Sun Cafe to the backlog");
  expect(negative.actions).toEqual([]);
  expect(negative.text).toContain("No trip change");
  expect(await listIdeas(null)).toEqual(before);
});

it("keeps a bare yes read-only without a save offer and suppresses a false first-person save", async () => {
  const { send, model } = await setup();
  const before = await listIdeas(null);
  await insertMessage({ role: "assistant", authorId: null, text: "Want directions to Kumo Coffee?" });
  model.mockResolvedValueOnce({ ...reply, text: "I saved Kumo Coffee." });
  const result = await send("Yes please");
  expect(result.text).toContain("No trip change");
  expect(model.mock.calls[0][0].tools.some(t => t.type === "function" && /^(add|remove|update)_/.test(t.name))).toBe(false);
  expect(await listIdeas(null)).toEqual(before);
  expect(writeIntents("Add this flight")).toMatchObject([{ operation: "add", activityOnly: false }]);
});

it("does not infer a date or silently save a mismatched tool target for an explicit backlog command", async () => {
  const { send, model, owner } = await setup();
  const before = await listIdeas(null);
  model.mockResolvedValueOnce({ ...reply, toolCalls: [
    call("add_idea", { title: "Kumo Coffee", category: "coffee", scheduledDate: "2028-04-18", startTime: "14:00" }),
  ] });
  const result = await send("Save Kumo Coffee to my backlog");
  expect(result.actions).toMatchObject([{ kind: "confirm-change", label: expect.stringContaining("Backlog") }]);
  expect(result.actions[0].label).not.toMatch(/2028-04-18|14:00/);
  expect(await listIdeas(null)).toEqual(before);
  const response = await confirm(new Request("http://local/api/messages/confirm", {
    method: "POST", headers: mutateHeaders(owner),
    body: JSON.stringify({ messageId: result.id, actionId: result.actions[0].itemId }),
  }));
  expect(response.status).toBe(200);
  expect((await listIdeas(null)).find(i => i.title === "Kumo Coffee")).toMatchObject({ scheduledDate: null, startTime: null });
});

const offerText = "**Sora Coffee** · coffee · Kyoto\n\nA small roaster. Want me to add Sora Coffee to the backlog?";
const source = "https://example.com/kumo";
async function tripDates(end = "2031-04-06") {
  await sql("update trips set start_date = '2031-04-01', end_date = $1 where id = 'trip-nippon-v3'", [end]);
}

it("accepts one fresh visible offer, keeps details and Undo, and replays the same receipt on retry", async () => {
  const { send, model } = await setup();
  model.mockResolvedValueOnce({ ...reply, text: offerText, citations: [source] });
  await send("Recommend one coffee roaster in Kyoto");
  const answer = await send("Yes", "accept-kumo-123");
  expect(answer.actions[0]?.kind).toBe("undo-change");
  expect((await send("Yes", "accept-kumo-123")).id).toBe(answer.id);
  expect(model).toHaveBeenCalledTimes(1);
  expect((await listIdeas(null)).filter(i => i.title === "Sora Coffee")).toMatchObject([
    { area: "Kyoto", category: "coffee", url: source, scheduledDate: null, startTime: null },
  ]);
  await send("Yes please");
  expect((await listIdeas(null)).filter(i => i.title === "Sora Coffee")).toHaveLength(1);
  await undoChange(Number(answer.actions[0].itemId), "Jarrod");
  expect((await listIdeas(null)).some(i => i.title === "Sora Coffee")).toBe(false);
});

it("overrides a backlog offer with one local Friday and leaves the time flexible", async () => {
  const { send, model } = await setup();
  await tripDates();
  for (const text of ["Add it to Friday", "Could you put that on Friday please?", "Yes, save this for Fri!"]) {
    model.mockResolvedValueOnce({ ...reply, text: offerText.replace("add Sora Coffee", "save it") });
    await send("Any good coffee nearby?");
    const answer = await send(text);
    expect(answer.text).toContain("2031-04-04");
    expect((await listIdeas(null)).find(i => i.title === "Sora Coffee")).toMatchObject({
      area: "Kyoto", category: "coffee", scheduledDate: "2031-04-04", startTime: null,
    });
    await undoChange(Number(answer.actions[0].itemId), "Jarrod");
  }
  expect(model).toHaveBeenCalledTimes(3);
});

it("accepts a visible activity preview once, retaining its details and invalidating the button", async () => {
  const { send, model, owner } = await setup();
  const fields = { title: "Sun Café", area: "Uji", category: "coffee", notes: "Hand drip", url: source };
  model.mockResolvedValueOnce({ ...reply, toolCalls: [call("add_idea", fields)] });
  const preview = await send("Please save Sun Café to our backlog");
  const accepted = await send("Yes please!");
  expect(accepted.actions[0]?.kind).toBe("undo-change");
  expect((await listIdeas(null)).filter(i => i.title === fields.title)).toMatchObject([fields]);
  const replay = await confirm(new Request("http://local/api/messages/confirm", {
    method: "POST", headers: mutateHeaders(owner),
    body: JSON.stringify({ messageId: preview.id, actionId: preview.actions[0].itemId }),
  }));
  expect(replay.status).toBe(409);
});

it("asks about repeated Fridays, missing dates and ambiguous places without changing the trip", async () => {
  const { send, model } = await setup();
  await tripDates("2031-04-13");
  const before = await listIdeas(null);
  for (const [offer, response, question] of [
    [offerText, "Add it to Friday", "2031-04-04 or 2031-04-11"],
    [offerText, "Add it to 2031-04-20", "Which trip date"],
    ["**Sun Café**\n**Moon Café**\nWant me to add it to the backlog?", "Yes", "Please name"],
    ["Want me to add those to the backlog?", "Sure", "Please name"],
    ["Want directions? Want me to add Moon Café to the backlog?", "Yes", "Please name"],
  ]) {
    model.mockResolvedValueOnce({ ...reply, text: offer });
    await send("Any coffee suggestions?");
    const answer = await send(response);
    expect(answer.text).toContain(question);
    expect(answer.actions).toEqual([]);
  }
  expect(await listIdeas(null)).toEqual(before);
});

it("does not accept expired, negated, intervening or other users' offers", async () => {
  const { send, model } = await setup();
  const before = await listIdeas(null);
  const offer = await insertMessage({ role: "assistant", authorId: null, text: offerText });
  await sql("update chat_messages set created_at = now() - interval '16 minutes' where id = $1", [offer.id]);
  expect((await send("Yes")).text).toContain("expired");
  for (const response of ["No", "Yes, but don't add it", "Not yet", "Maybe", "What time is it?"]) {
    model.mockResolvedValueOnce({ ...reply, text: offerText });
    await send("Suggest coffee");
    await send(response);
    expect((await send("yes")).actions).toEqual([]);
  }
  await clearPrivateChat();
  const other = await insertMessage({ role: "assistant", authorId: null, text: offerText });
  await sql("update chat_messages set thread_user_id = 'm-sam' where id = $1", [other.id]);
  expect((await send("Add it to the backlog")).actions).toEqual([]);
  expect(await listIdeas(null)).toEqual(before);
});

it("uses the answer to a repeated-weekday clarification and schedules the same backlog record", async () => {
  const { send, model } = await setup();
  await tripDates("2031-04-13");
  model.mockResolvedValueOnce({ ...reply, text: offerText, citations: [source] });
  await send("Suggest one café");
  const saved = await send("Yep!");
  const record = (await listIdeas(null)).find(i => i.title === "Sora Coffee")!;
  expect(record.scheduledDate).toBeNull();
  expect((await send("Add it to Friday")).text).toContain("2031-04-04 or 2031-04-11");
  const moved = await send("The second one");
  expect(moved.text).toContain("2031-04-11");
  expect((await listIdeas(null)).filter(i => i.title === "Sora Coffee")).toMatchObject([
    { id: record.id, scheduledDate: "2031-04-11", startTime: null, area: "Kyoto", url: source },
  ]);
  await undoChange(Number(moved.actions[0].itemId), "Jarrod");
  await undoChange(Number(saved.actions[0].itemId), "Jarrod");
});

it("accepts a named day offer and refuses duplicate offers and stale previews", async () => {
  const { send, model } = await setup();
  await tripDates();
  const text = "Would you like me to add **Tori Ramen** to Friday?";
  model.mockResolvedValueOnce({ ...reply, text });
  await send("Find a ramen place");
  const saved = await send("Sure, please");
  expect(saved.text).toContain("2031-04-04");
  model.mockResolvedValueOnce({ ...reply, text });
  await send("Find a ramen place");
  expect((await send("yes")).text).toContain("already in the trip");
  model.mockResolvedValueOnce({ ...reply, toolCalls: [call("add_idea", { title: "Tori Café", area: "Tokyo", category: "coffee" })] });
  await send("Save Tori Café");
  await undoChange(Number(saved.actions[0].itemId), "Jarrod");
  expect((await send("yes")).text).toContain("expired");
  expect((await listIdeas(null)).some(i => i.title === "Tori Café")).toBe(false);
});

it("asks for the destination when missing and accepts a conversational day answer", async () => {
  const { send, model } = await setup();
  await tripDates();
  model.mockResolvedValueOnce({ ...reply, text: "I recommend Niji Coffee. Want me to add it?" });
  await send("Suggest a café");
  expect((await send("yes")).text).toContain("Which trip date");
  expect((await listIdeas(null)).some(i => i.title === "Niji Coffee")).toBe(false);
  expect((await send("Friday")).text).toContain("2031-04-04");
  expect((await listIdeas(null)).find(i => i.title === "Niji Coffee")).toMatchObject({
    scheduledDate: "2031-04-04", startTime: null,
  });
  expect(model).toHaveBeenCalledTimes(1);
});
