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
import * as plan from "../src/lib/plan";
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
  const tap = (msg: ChatMessage) => {
    const choice = msg.placeReview;
    const fields = choice ? { selected: choice.selected, date: choice.date } : { actionId: msg.actions[0]?.itemId };
    return confirm(new Request("http://local/api/messages/confirm", {
      method: "POST", headers: mutateHeaders(owner), body: JSON.stringify({ messageId: msg.id, ...fields }),
    }));
  };
  const sendAndConfirm = async (text: string, id?: string) => {
    const before = await listIdeas(null);
    const proposal = await send(text, id);
    expect(await listIdeas(null)).toEqual(before);
    expect(proposal.placeReview || proposal.actions[0]?.kind === "confirm-change", proposal.text).toBeTruthy();
    expect((await tap(proposal)).status, proposal.text).toBe(200);
    return (await listMessages()).find(m => m.id === proposal.id)!;
  };
  return { model, send, owner, sendAndConfirm, tap };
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
    expect(answer.text).toMatch(/Please name|match that selection/);
    expect(answer.actions).toEqual([]);
  }
  expect(model).not.toHaveBeenCalled();
  expect(await listIdeas(null)).toEqual(before);
});

it("uses current explicit named commands for a backlog item and a date with once-only Undo", async () => {
  const { send, sendAndConfirm, model } = await setup();
  for (const [title, suffix, date] of [["Kumo Coffee", "to the backlog", null], ["Bean House", "on 2028-02-18", "2028-02-18"]] as const) {
    const text = "Add " + title + " " + suffix;
    const fields = { title, category: "coffee", ...(date && { scheduledDate: date }) };
    model.mockResolvedValueOnce({ ...reply, toolCalls: [call("add_idea", fields)] });
    const id = "command-" + (date ?? "backlog");
    const result = await sendAndConfirm(text, id);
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
  const { send, sendAndConfirm, model } = await setup();
  model.mockResolvedValueOnce({ ...reply, text: offerText, citations: [source] });
  await send("Recommend one coffee roaster in Kyoto");
  const answer = await sendAndConfirm("Yes", "accept-kumo-123");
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
  const { send, sendAndConfirm, model } = await setup();
  await tripDates();
  for (const text of ["Add it to Friday", "Could you put that on Friday please?", "Yes, save this for Fri!"]) {
    model.mockResolvedValueOnce({ ...reply, text: offerText.replace("add Sora Coffee", "save it") });
    await send("Any good coffee nearby?");
    const answer = await sendAndConfirm(text);
    expect(answer.text).toContain("2031-04-04");
    expect((await listIdeas(null)).find(i => i.title === "Sora Coffee")).toMatchObject({
      area: "Kyoto", category: "coffee", scheduledDate: "2031-04-04", startTime: null,
    });
    await undoChange(Number(answer.actions[0].itemId), "Jarrod");
  }
  expect(model).toHaveBeenCalledTimes(3);
});

it("accepts a visible activity preview once, retaining its details and invalidating the button", async () => {
  const { send, sendAndConfirm, model, owner } = await setup();
  const fields = { title: "Sun Café", area: "Uji", category: "coffee", notes: "Hand drip", url: source };
  model.mockResolvedValueOnce({ ...reply, toolCalls: [call("add_idea", fields)] });
  const preview = await send("Please save Sun Café to our backlog");
  const accepted = await sendAndConfirm("Yes please!");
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
    ["**Sun Café**\n**Moon Café**\nWant me to add it to the backlog?", "Yes", "backlog"],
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
  const { send, sendAndConfirm, model } = await setup();
  await tripDates("2031-04-13");
  model.mockResolvedValueOnce({ ...reply, text: offerText, citations: [source] });
  await send("Suggest one café");
  const saved = await sendAndConfirm("Yep!");
  const record = (await listIdeas(null)).find(i => i.title === "Sora Coffee")!;
  expect(record.scheduledDate).toBeNull();
  expect((await send("Add it to Friday")).text).toContain("2031-04-04 or 2031-04-11");
  const moved = await sendAndConfirm("The second one");
  expect(moved.actions[0].kind).toBe("undo-change");
  expect((await listIdeas(null)).filter(i => i.title === "Sora Coffee")).toMatchObject([
    { id: record.id, scheduledDate: "2031-04-11", startTime: null, area: "Kyoto", url: source },
  ]);
  await undoChange(Number(moved.actions[0].itemId), "Jarrod");
  await undoChange(Number(saved.actions[0].itemId), "Jarrod");
});

it("accepts a named day offer and refuses duplicate offers and stale previews", async () => {
  const { send, sendAndConfirm, model } = await setup();
  await tripDates();
  const text = "Would you like me to add **Tori Ramen** to Friday?";
  model.mockResolvedValueOnce({ ...reply, text });
  await send("Find a ramen place");
  const saved = await sendAndConfirm("Sure, please");
  expect((await listIdeas(null)).find(i => i.title === "Tori Ramen")?.scheduledDate).toBe("2031-04-04");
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
  const { send, sendAndConfirm, model } = await setup();
  await tripDates();
  model.mockResolvedValueOnce({ ...reply, text: "I recommend Niji Coffee. Want me to add it?" });
  await send("Suggest a café");
  expect((await send("yes")).placeReview?.date).toBeNull();
  expect((await listIdeas(null)).some(i => i.title === "Niji Coffee")).toBe(false);
  expect((await sendAndConfirm("Friday")).text).toContain("2031-04-04");
  expect((await listIdeas(null)).find(i => i.title === "Niji Coffee")).toMatchObject({
    scheduledDate: "2031-04-04", startTime: null,
  });
  expect(model).toHaveBeenCalledTimes(1);
});

const hikeNames = ["Mount Maruyama", "Mount Moiwa", "Sankakuyama", "Mount Hakkenzan"];
const hikes = hikeNames.map((title, i) => "**" + title + (i === 0 ? " (円山)" : "") +
  "** · sites · District " + i + ". Trail description. [Trail](https://example.test/path/" + i + ")").join("\n\n") +
  "\n\nWhich one should I save to the backlog?";
const savedHikes = async () => (await listIdeas(null)).filter(i => hikeNames.some(name => i.title.split(" (")[0] === name));

it("saves the offered Sapporo list for 'Can you add them all plz' without adding prose or asking again", async () => {
  const { send, sendAndConfirm, model } = await setup();
  const before = await listIdeas(null);
  const text = "**Otaru Canal** · sites · Otaru\nAbout 40 minutes by JR.\n\n" +
    "**Shiroi Koibito Park** · sites · Miyanosawa\nA short walk from Miyanosawa Station.\n\n" +
    "Mt. Moiwa is already in your backlog for a clear-night view. Which of these should I add to the backlog?";
  for (const request of ["Can you add them all plz", "Could you pls save all of those?", "Add them all to the backlog, plz!"]) {
    model.mockResolvedValueOnce({ ...reply, text });
    await send("Suggest winter sights near Sapporo");
    const answer = await sendAndConfirm(request);
    expect(answer.text, request).toContain("Added 2");
    expect(answer.actions).toMatchObject([{ kind: "undo-change" }]);
    const added = (await listIdeas(null)).filter(item => !before.some(old => old.id === item.id));
    expect(added.map(item => item.title).sort()).toEqual(["Otaru Canal", "Shiroi Koibito Park"]);
    await undoChange(Number(answer.actions[0].itemId), "Jarrod");
  }
  expect(model).toHaveBeenCalledTimes(3);
  expect(await listIdeas(null)).toEqual(before);
});

it("saves the four offered hikes once with one scoped Undo and no model follow-up", async () => {
  const { send, sendAndConfirm, model } = await setup();
  const log = vi.spyOn(console, "info").mockImplementation(() => {});
  vi.stubEnv("CHAT_TIMINGS", "1");
  model.mockResolvedValueOnce({ ...reply, text: hikes });
  await send("What hikes should we do?");
  const text = "Add them all to the backlog please!";
  const answer = await sendAndConfirm(text, "all-trails-123");
  expect(answer.text).toContain("Added 4");
  expect((await send(text, "all-trails-123")).id).toBe(answer.id);
  expect(answer.actions).toHaveLength(1);
  expect(model).toHaveBeenCalledTimes(1);
  expect(await savedHikes()).toHaveLength(4);
  expect((await savedHikes()).find(i => i.title === "Mount Moiwa")).toMatchObject({
    area: "District 1", category: "sites", url: "https://example.test/path/1", startTime: null, scheduledDate: null,
  });
  expect(JSON.stringify(log.mock.calls)).toContain('"selection":"proposed"');
  expect(JSON.stringify(log.mock.calls)).not.toMatch(/Mount|District|trails|backlog|example.test/);
  await undoChange(Number(answer.actions[0].itemId), "Jarrod");
  expect(await savedHikes()).toEqual([]);
});

it("resolves the remaining three and keeps the original record after undo", async () => {
  const { send, sendAndConfirm, model } = await setup();
  model.mockResolvedValueOnce({ ...reply, toolCalls: [call("add_idea", { title: hikeNames[0], category: "sites" })] });
  const original = await sendAndConfirm("Add Mount Maruyama to the backlog");
  const [existing] = await savedHikes();
  for (const response of ["Yes", "Bro yes", "Please yea", "The other three hikes you just mentioned", "Add them all to the backlog please!", "Add them all pls"]) {
    model.mockResolvedValueOnce({ ...reply, text: hikes });
    await send("Suggest four hikes");
    if (!response.startsWith("Add")) {
      model.mockResolvedValueOnce({ ...reply, text: "Only Mount Maruyama is in the backlog. Mount Moiwa, Sankakuyama and Mount Hakkenzan are missing. Want me to add those three now?" });
      await send("Did you add one or them all?");
    }
    const answer = await sendAndConfirm(response);
    expect(answer.text).toContain("Added 3");
    expect(await savedHikes()).toHaveLength(4);
    await undoChange(Number(answer.actions[0].itemId), "Jarrod");
    expect(await savedHikes()).toEqual([existing]);
  }
  await undoChange(Number(original.actions[0].itemId), "Jarrod");
});

it("saves explicit subsets, including a validated natural-language selection", async () => {
  const { send, sendAndConfirm, model } = await setup();
  for (const [response, indices] of [
    ["The first two", [0,1]], ["Add #3", [2]], ["Add the second and fourth", [1,3]],
    ["Can you save the Moiwa hike please?", [1]],
  ] as const) {
    model.mockResolvedValueOnce({ ...reply, text: hikes });
    await send("Suggest hikes");
    if (response.startsWith("Can")) model.mockResolvedValueOnce({ ...reply, toolCalls: [call("select_places", { indices })] });
    const answer = await sendAndConfirm(response);
    expect((await savedHikes()).map(i => i.title.split(" (")[0])).toEqual(indices.map(i => hikeNames[i]));
    await undoChange(Number(answer.actions[0].itemId), "Jarrod");
  }
  const selection = model.mock.calls.find(([args]) => args.tools.some(t => t.type === "function" && t.name === "select_places"));
  expect(selection?.[0].tools).toHaveLength(1);
});

it("rejects unsupported indices, negations, demo lists, unclear yes and ungrounded multi-tool drafts", async () => {
  const { send, model } = await setup();
  for (const response of ["Yes", "No, don't add those", "Add them all except the first", "Plz add them all except the first", "Add the Moiwa hike", "Add the first two"]) {
    model.mockResolvedValueOnce({ ...reply, text: hikes });
    await clearPrivateChat();
    const offered = await send("Suggest hikes");
    if (response === "Add the first two") await sql("update chat_messages set is_demo = true where request_id = $1", [offered.requestId]);
    if (response.includes("Moiwa")) model.mockResolvedValueOnce({ ...reply, toolCalls: [call("select_places", { indices: [0,1,99] })] });
    expect((await send(response)).actions, response).toEqual([]);
    expect(await savedHikes()).toEqual([]);
  }
  model.mockResolvedValueOnce({ ...reply, toolCalls: hikeNames.map(title => call("add_idea", { title, category:"sites" })) });
  expect((await send("Add a new walk")).actions).toEqual([]);
  expect(await savedHikes()).toEqual([]);
});

it("selects a named place then the rest, rolling back the entire group if an insert fails", async () => {
  const { send, sendAndConfirm, model, tap } = await setup();
  model.mockResolvedValueOnce({ ...reply, text: hikes });
  await send("Suggest hikes");
  const one = await sendAndConfirm("Mount Moiwa");
  expect(one.text).toContain("Added 1");
  const rest = await sendAndConfirm("Please add the rest");
  expect(rest.text).toContain("Added 3");
  await undoChange(Number(rest.actions[0].itemId), "Jarrod");
  expect((await savedHikes()).map(i => i.title)).toEqual(["Mount Moiwa"]);
  await undoChange(Number(one.actions[0].itemId), "Jarrod");
  model.mockResolvedValueOnce({ ...reply, text: hikes });
  await send("Suggest hikes");
  const insert = plan.createIdea;
  const spy = vi.spyOn(plan, "createIdea").mockImplementationOnce(insert).mockRejectedValueOnce(new Error("synthetic failure"));
  const result = await send("Add them all to the backlog");
  expect((await tap(result)).status).toBe(500);
  expect(spy).toHaveBeenCalledTimes(2);
  expect(result.actions).toEqual([]);
  expect(result.placeReview?.items).toHaveLength(4);
  expect(await savedHikes()).toEqual([]);
});

it("does not save incomplete lists or expose a different member's suggestions", async () => {
  const { send, model } = await setup();
  for (const [text, other] of [[hikes.replace("sites · District 2", "unknown"), false], [hikes, true]] as const) {
    await clearPrivateChat();
    model.mockResolvedValueOnce({ ...reply, text });
    const list = await send("Suggest hikes");
    if (other) await sql("update chat_messages set thread_user_id = 'm-sam' where request_id = $1", [list.requestId]);
    expect((await send("Add them all to the backlog please!")).actions).toEqual([]);
    expect(await savedHikes()).toEqual([]);
  }
});

it("requires every model call in an explicit named group to match before saving any", async () => {
  const { send, sendAndConfirm, model } = await setup();
  const names = hikeNames.slice(0, 2);
  const command = "Add Mount Maruyama and Mount Moiwa to the backlog";
  for (const draft of [hikeNames, names]) {
    model.mockResolvedValueOnce({ ...reply, toolCalls: draft.map(title => call("add_idea", { title, category: "sites" })) });
    const result = draft.length > 2 ? await send(command) : await sendAndConfirm(command);
    if (draft.length > 2) {
      expect(result.actions).toEqual([]);
      expect(await savedHikes()).toHaveLength(0);
    } else {
      expect(result.actions).toHaveLength(1);
      expect(await savedHikes()).toHaveLength(2);
      await undoChange(Number(result.actions[0].itemId), "Jarrod");
    }
  }
});

it("keeps numbered hike recommendations across days and unrelated trip changes", async () => {
  const { send, sendAndConfirm, model } = await setup();
  const text = hikeNames.map((name, i) => (i+1) + ". **" + name + "** — An easy trail.").join("\n") +
    "\nWant me to add them all to the backlog?";
  model.mockResolvedValueOnce({ ...reply, text });
  await send("Suggest hikes");
  const answer = await sendAndConfirm("Please yea");
  expect(answer.text).toContain("Added 4");
  await undoChange(Number(answer.actions[0].itemId), "Jarrod");
  await clearPrivateChat();
  model.mockResolvedValueOnce({ ...reply, text });
  const offered = await send("Suggest hikes");
  const update = await plan.createIdea({ title: "Something else", category: "food" }, { name: "Sam", via: "assistant" });
  await sql("update change_sets set at = (select created_at from chat_messages where id = $1) where id = $2",
    [offered.id, update.changeId]);
  expect(JSON.stringify(offered)).not.toContain("planRevision");
  await sql("update chat_messages set created_at = created_at - interval '30 days' where request_id = $1", [offered.requestId]);
  const retry = await sendAndConfirm("Add all four");
  expect(retry.text).toContain("Added 4");
  await undoChange(Number(retry.actions[0].itemId), "Jarrod");
  expect(await savedHikes()).toEqual([]);
  await undoChange(update.changeId!, "Sam");
});

it("links a fresh status offer through the first hike's receipt, including a clarification", async () => {
  const { send, sendAndConfirm, model } = await setup();
  model.mockResolvedValueOnce({ ...reply, text: hikes });
  await send("What hikes should we do?");
  const first = await sendAndConfirm("The first one");
  expect(first.text).toContain("Added 1");
  model.mockResolvedValueOnce({ ...reply, text: "Only Mount Maruyama made it onto the backlog. The other three — Mount Moiwa, Sankakuyama, and Mount Hakkenzan — are not there. Want me to add those three now?" });
  await send("Did you add one or them all?");
  await insertMessage({ role: "user", authorId: "m-jarrod", text: "Yes" });
  await insertMessage({ role: "assistant", authorId: null, text: "Please name the activity you want to add. Which place did you mean?" });
  const answer = await sendAndConfirm("The other three hikes you just mentioned");
  expect(answer.text).toContain("Added 3");
  expect(await savedHikes()).toHaveLength(4);
  await undoChange(Number(answer.actions[0].itemId), "Jarrod");
  expect((await savedHikes()).map(x => x.title)).toEqual(["Mount Maruyama (円山)"]);
  await undoChange(Number(first.actions[0].itemId), "Jarrod");
});

const winterPlaces = [
  {
    title: "Otaru Canal",
    category: "sites",
    area: "Otaru",
    reason: "Snowy warehouses.",
    url: "https://example.test/otaru",
  },
  {
    title: "Shiroi Koibito Park",
    category: "sites",
    area: "Miyanosawa",
    reason: "A short walk.",
    url: "https://example.test/park",
  },
  {
    title: "North Coffee",
    category: "coffee",
    area: "Sapporo",
    reason: "Try the house roast.",
    url: "https://example.test/coffee",
  },
];
const suggestions = (places = winterPlaces) => ({
  ...reply,
  searched: true,
  toolCalls: [call("recommend_places", { intro: "Mt. Moiwa is already in your backlog.", places })],
});
const addedPlaces = async () => (await listIdeas(null)).filter((i) => winterPlaces.some((p) => p.title === i.title));

it("formats a searched place list returned as text and supports add all without a second model call", async () => {
  const { send, sendAndConfirm, model } = await setup();
  const payload = JSON.stringify({ intro: "Two picks.", places: winterPlaces.slice(0, 2) });
  model.mockResolvedValueOnce({ ...reply, searched: true, text: payload, citations: [winterPlaces[0].url] });
  const list = await send("What do you recommend near my hotels?");
  expect(list.text).toContain("1. **" + winterPlaces[0].title);
  expect(list.text).not.toMatch(/"places"|\*\*Sources\*\*/);
  expect(await addedPlaces()).toHaveLength(0);
  const receipt = await sendAndConfirm("add them all");
  expect(receipt.actions[0].kind).toBe("undo-change");
  expect(model).toHaveBeenCalledTimes(1);
  const ideas = await addedPlaces();
  expect(ideas).toHaveLength(2);
  expect(ideas.find(i => i.title === winterPlaces[1].title)?.url).toBeFalsy();
  await undoChange(Number(receipt.actions[0].itemId), "Jarrod");
});

it("repairs older raw recommendations on read without editing stored messages or sharing unverified links", async () => {
  const { send, sendAndConfirm, model } = await setup();
  const raw = JSON.stringify({ intro: "Try these.", places: winterPlaces.slice(0, 2) }) +
    "\n\n**Sources**\n- https://example.test/other";
  await insertMessage({ role: "user", authorId: "m-jarrod", text: "Suggest nearby sights", requestId: "prior-list" });
  const original = await insertMessage({ role: "assistant", authorId: null, text: raw, requestId: "prior-list" });
  const history = await listMessages();
  expect(history.at(-1)?.text).toContain("1. **" + winterPlaces[0].title);
  expect(history.at(-1)?.text).not.toContain('"places"');
  expect((await sql("select text from chat_messages where id=$1", [original.id]))[0].text).toBe(raw);
  const receipt = await sendAndConfirm("add them all");
  expect(receipt.actions[0].kind).toBe("undo-change");
  expect(model).not.toHaveBeenCalled();
  expect((await addedPlaces()).filter(i => i.url)).toHaveLength(0);
  await undoChange(Number(receipt.actions[0].itemId), "Jarrod");
});

it("persists private numbered choices and resolves short conversational replies with one Undo", async () => {
  const { send, sendAndConfirm, model } = await setup();
  for (const [request, indices] of [
    ["Can you add them all plz", [0, 1, 2]],
    ["just the first two", [0, 1]],
    ["actually, just the second one", [1]],
    ["add them all thanks", [0, 1, 2]],
    ["save #2 and #3 pls!", [1, 2]],
    ["the last one", [2]],
  ] as const) {
    model.mockResolvedValueOnce(suggestions());
    const list = await send("Any winter sights near Sapporo?");
    expect(list.actions).toEqual([]);
    expect(list.text).toContain("2. **Shiroi Koibito Park**");
    expect(JSON.stringify(list)).not.toMatch(/sourceId|planRevision|recommend_places|"offer"/);
    const [row] = await sql<{ meta: { items: { id: number }[] } }>(
      "select tool_results->0->'offer' as meta from chat_messages where id = $1",
      [list.id],
    );
    expect(row.meta.items.map((o) => o.id)).toEqual([1, 2, 3]);
    expect(JSON.stringify(row.meta)).not.toContain("warehouses");
    const answer = await sendAndConfirm(request);
    expect(answer.actions, request).toMatchObject([{ kind: "undo-change" }]);
    const saved = await addedPlaces();
    expect(saved.map((x) => x.title).sort()).toEqual(indices.map((i) => winterPlaces[i].title).sort());
    expect(saved.every((x) => !x.scheduledDate && !x.notes)).toBe(true);
    await undoChange(Number(answer.actions[0].itemId), "Jarrod");
    expect(await addedPlaces()).toHaveLength(0);
  }
  expect(model).toHaveBeenCalledTimes(6);
});

it("only saves an unambiguous referent and resolves repeated Fridays without switching places", async () => {
  const { send, sendAndConfirm, model } = await setup();
  await tripDates();
  model.mockResolvedValueOnce(suggestions(winterPlaces.slice(0, 1)));
  await send("Recommend one place");
  const single = await sendAndConfirm("Put that one on Friday");
  expect(single.text).toContain("2031-04-04");
  await undoChange(Number(single.actions[0].itemId), "Jarrod");
  await tripDates("2031-04-13");
  for (const response of ["the second one", "2", "April 11"]) {
    model.mockResolvedValueOnce(suggestions());
    await send("Recommend three places");
    const clarify = await send("Put that one on Friday");
    expect(clarify.actions).toEqual([]);
    expect(clarify.text).toContain("Which");
    expect(clarify.placeReview).toMatchObject({ needsDate: true, selected: [] });
    const question = await send("Actually, just the first two on Friday");
    expect(question.text).toContain("2031-04-04 or 2031-04-11");
    expect(question.actions).toEqual([]);
    const result = await sendAndConfirm(response);
    expect(result.text).toContain("2031-04-11");
    expect((await addedPlaces()).map((x) => [x.title, x.scheduledDate, x.startTime])).toEqual(
      winterPlaces.slice(0, 2).map((x) => [x.title, "2031-04-11", null]),
    );
    await undoChange(Number(result.actions[0].itemId), "Jarrod");
  }
  expect(model).toHaveBeenCalledTimes(4);
});

it("asks before using a model-matched subset and rejects hidden or invalid indices", async () => {
  const { send, sendAndConfirm, model } = await setup();
  for (const [fields, valid] of [
    [{ indices: [2, 9] }, false],
    [{ indices: [2, 2] }, false],
    [{ indices: [2], scheduledDate: "2031-04-01" }, false],
    [{ indices: [2] }, true],
  ] as const) {
    model.mockResolvedValueOnce(suggestions());
    await send("Winter options near Sapporo");
    model.mockResolvedValueOnce({ ...reply, toolCalls: [call("select_places", fields)] });
    const choice = await send("Let's go with the coffee one");
    expect(model.mock.calls.at(-1)?.[0].tools).toMatchObject([{ name: "select_places" }]);
    expect(choice.actions).toEqual([]);
    expect(await addedPlaces()).toHaveLength(0);
    if (!valid) {
      expect(choice.text).toContain("Which");
      continue;
    }
    expect(choice.text).toBe("Add North Coffee to the backlog?");
    const answer = await sendAndConfirm("Yes pls!");
    expect((await addedPlaces()).map((x) => x.title)).toEqual(["North Coffee"]);
    await undoChange(Number(answer.actions[0].itemId), "Jarrod");
  }
});

it("binds corrections and confirmation pronouns to the visible subset", async () => {
  const { send, sendAndConfirm, model } = await setup();
  for (const text of ["add them", "actually, just the first one"]) {
    model.mockResolvedValueOnce(suggestions());
    await send("Suggest some places");
    model.mockResolvedValueOnce({ ...reply, toolCalls: [call("select_places", { indices: [1, 2] })] });
    const preview = await send("Go with the last two options");
    expect(preview.text).toBe("Add Shiroi Koibito Park, North Coffee to the backlog?");
    const saved = await sendAndConfirm(text);
    expect((await addedPlaces()).map((i) => i.title).sort()).toEqual(
      text === "add them" ? ["North Coffee", "Shiroi Koibito Park"] : ["Shiroi Koibito Park"],
    );
    await undoChange(Number(saved.actions[0].itemId), "Jarrod");
  }
});

it("rejects incomplete, duplicate, untrusted or demo structured offers", async () => {
  const { send, model } = await setup();
  for (const extra of [
    { notes: "secret" },
    { scheduledDate: "2031-04-01" },
    { url: "javascript:invalid" },
    { url: "https://tabelog.com/a" },
    { title: "Otaru Canal" },
    { title: "\n**Invalid**" },
  ]) {
    model.mockResolvedValueOnce(suggestions([winterPlaces[0], { ...winterPlaces[1], ...extra }]));
    const malformed = await send("Recommend some winter places");
    expect(malformed.text).toContain("couldn't verify");
    expect((await send("Add them all")).actions).toEqual([]);
  }
  model.mockResolvedValueOnce(suggestions());
  await clearPrivateChat();
  const offer = await send("Recommend some winter places");
  await sql("update chat_messages set is_demo = true where request_id = $1", [
    offer.requestId,
  ]);
  expect((await send("Save them all")).text).toContain("out of date");
  expect(await addedPlaces()).toHaveLength(0);
});

it("distinguishes descriptive answers from unsupported write claims", async () => {
  const { send, model } = await setup();
  const text = "Saved ideas for Sapporo include Mt. Moiwa.";
  model.mockResolvedValueOnce({ ...reply, text });
  expect((await send("What's in my backlog?")).text).toBe(text);
  model.mockResolvedValueOnce({ ...reply, text: "I added the park." });
  expect((await send("Tell me about the park")).text).toContain("No trip change");
});

it("retains the requested day through a place clarification and keeps day numbers distinct from date choices", async () => {
  const { send, sendAndConfirm, model } = await setup();
  await tripDates("2031-04-13");
  model.mockResolvedValueOnce(suggestions());
  const list = await send("Suggest three places");
  await sql("update chat_messages set created_at = created_at - interval '1 day' where request_id = $1", [list.requestId]);
  expect((await send("Put that one on Friday")).text).toContain("friday");
  expect((await send("the second one")).text).toContain("2031-04-04 or 2031-04-11");
  expect((await send("day 2")).actions).toHaveLength(0);
  const answer = await sendAndConfirm("day 4");
  expect((await addedPlaces()).map((i) => [i.title, i.scheduledDate])).toEqual([["Shiroi Koibito Park", "2031-04-04"]]);
  await undoChange(Number(answer.actions[0].itemId), "Jarrod");
  expect(model).toHaveBeenCalledTimes(1);
});

it("requires a real choice, blocks cross-user replies and never reparses private offers as legacy prose", async () => {
  const { send, sendAndConfirm, model } = await setup();
  for (const response of ["add it?", "add it？", "yes?", "schedule it", "Add the rest", "maybe add it", "no thanks"]) {
    model.mockResolvedValueOnce(suggestions(winterPlaces.slice(0, 1)));
    await send("Recommend one sight");
    expect((await send(response)).actions, response).toEqual([]);
  }
  model.mockResolvedValueOnce(suggestions());
  const privateList = await send("Any winter sights?");
  await sql("update chat_messages set thread_user_id = 'm-sam' where request_id = $1", [privateList.requestId]);
  expect((await send("Add them all plz")).actions).toEqual([]);
  model.mockResolvedValueOnce(suggestions());
  await send("Recommend some more");
  const changed = await plan.createIdea({ title: "Trip changed", category: "food" }, { name: "Sam", via: "assistant" });
  const result = await sendAndConfirm("Add all");
  expect(result.text).toContain("Added 3");
  await undoChange(Number(result.actions[0].itemId), "Jarrod");
  await undoChange(changed.changeId!, "Sam");
  expect(await addedPlaces()).toHaveLength(0);
});

it("reopens a months-old list, skips a friend's later addition and undoes only new places", async () => {
  const { send, sendAndConfirm, model } = await setup();
  model.mockResolvedValueOnce(suggestions());
  const list = await send("Suggest three places");
  await sql("update chat_messages set created_at = created_at - interval '90 days' where request_id = $1", [list.requestId]);
  const existing = await plan.createIdea({ title: winterPlaces[0].title, category: "sites" }, { name: "Sam", via: "assistant" });
  expect((await listMessages()).at(-1)?.id).toBe(list.id);
  const saved = await sendAndConfirm("Could you add them al?");
  expect(saved.text).toContain("Added 2");
  expect(saved.text).toContain("Already in the trip: 1");
  expect(model).toHaveBeenCalledTimes(1);
  await undoChange(Number(saved.actions[0].itemId), "Jarrod");
  expect((await addedPlaces()).map(i => i.id)).toEqual([existing.value.id]);
  await undoChange(existing.changeId!, "Sam");
});

it("allows an explicit retry after the old expiry refusal but never skips other conversation", async () => {
  const { send, sendAndConfirm, model } = await setup();
  model.mockResolvedValueOnce(suggestions());
  await send("Recommend winter places");
  await insertMessage({ role: "user", authorId: "m-jarrod", text: "Could you add them al?", requestId: "old-attempt" });
  await insertMessage({ role: "assistant", authorId: null, text: "That list is out of date. Which places should I add now?", requestId: "old-attempt" });
  const result = await sendAndConfirm("Add all three");
  expect(result.text).toContain("Added 3");
  expect(model).toHaveBeenCalledTimes(1);
  await undoChange(Number(result.actions[0].itemId), "Jarrod");
  model.mockResolvedValueOnce(suggestions());
  await send("Recommend winter places");
  await send("Tell me about trains");
  expect((await send("Add them all")).actions).toEqual([]);
  expect(await addedPlaces()).toHaveLength(0);
});

it("retains a single clear place recommendation overnight", async () => {
  const { send, sendAndConfirm, model } = await setup();
  model.mockResolvedValueOnce({ ...reply, text: offerText });
  const list = await send("Suggest coffee");
  await sql("update chat_messages set created_at = created_at - interval '1 day' where request_id = $1", [list.requestId]);
  const result = await sendAndConfirm("Yes");
  expect(result.text).toContain("Sora Coffee");
  await undoChange(Number(result.actions[0].itemId), "Jarrod");
});

it("stores only cited links, skips duplicates, ignores non-list commentary and replays a grouped receipt", async () => {
  const { send, sendAndConfirm, model } = await setup();
  const existing = await plan.createIdea(
    { title: winterPlaces[0].title, category: "sites" },
    { name: "Sam", via: "assistant" },
  );
  model.mockResolvedValueOnce({ ...suggestions(), citations: [winterPlaces[1].url] });
  await send("Suggest some winter sights");
  const answer = await sendAndConfirm("Add them all plz", "structured-all-123");
  expect(answer.text).toContain("Added 2");
  expect(answer.text).toContain("Already in the trip: 1");
  expect((await send("Add them all plz", "structured-all-123")).id).toBe(answer.id);
  const saved = await addedPlaces();
  expect(saved).toHaveLength(3);
  expect(saved.find((i) => i.title === winterPlaces[1].title)?.url).toBe(winterPlaces[1].url);
  expect(saved.find((i) => i.title === winterPlaces[2].title)?.url).toBeNull();
  await undoChange(Number(answer.actions[0].itemId), "Jarrod");
  expect((await addedPlaces()).map((i) => i.id)).toEqual([existing.value.id]);
  await undoChange(existing.changeId!, "Sam");
});

it("aligns the prompt with authorized tools, and marks a partial backlog instead of implying completeness", async () => {
  const { send, model } = await setup();
  const list = await listIdeas(null);
  const template = list[0] ?? { category: "sites", title: "Quiet park", area: "Sapporo" };
  const spy = vi.spyOn(plan, "listIdeas").mockResolvedValue(
    Array.from({ length: 42 }, (_, i) => ({
      ...template,
      id: "test" + i,
      title: "Park " + i,
      cityId: null,
      scheduledDate: null,
      day: null,
      startTime: null,
    })) as Awaited<ReturnType<typeof listIdeas>>,
  );
  await send("Which places have I saved?");
  const [rules, context] = model.mock.calls[0][0].input;
  expect(JSON.stringify(context)).toContain("showing 40 of 42");
  expect(JSON.stringify(rules)).toContain("backlog preview is incomplete");
  expect(JSON.stringify(rules)).not.toContain("Park 1");
  spy.mockRestore();
  await send("Can you add Glitch Coffee to the backlog?");
  const request = model.mock.calls.at(-1)![0];
  expect(JSON.stringify(request.input[0])).toContain("can prepare a review");
  expect(JSON.stringify(request.input[0])).not.toMatch(/Never call a write tool for a question|recommend_places/);
  expect(request.tools.some((t) => t.type === "function" && t.name === "add_idea")).toBe(true);
});

it("schedules a subset and hands unrelated questions back to the main assistant", async () => {
  const { send, sendAndConfirm, model } = await setup();
  await tripDates();
  model.mockResolvedValueOnce(suggestions());
  await send("Give me some options");
  const save = await sendAndConfirm("Could you schedule the first two for Friday?");
  expect(save.text).toContain("2031-04-04");
  expect((await addedPlaces()).map((i) => i.scheduledDate)).toEqual(["2031-04-04", "2031-04-04"]);
  await undoChange(Number(save.actions[0].itemId), "Jarrod");
  model.mockResolvedValueOnce(suggestions());
  await send("Recommend more places");
  model.mockResolvedValueOnce({ ...reply, text: "The canal is in Otaru." });
  expect((await send("Tell me more about the first one")).text).toBe("The canal is in Otaru.");
  expect(await addedPlaces()).toHaveLength(0);
});

const storeQuestion = "Are there beams, neighborhood, or wtaps stores in Sapporo";
const storeAnswer = "Yes for BEAMS. No flagship for NEIGHBORHOOD or WTAPS.\n\n" +
  "**BEAMS Sapporo** is at Minami 1-jo Nishi 3, a short walk from Sapporo Grand Hotel. " +
  "There is also a BEAMS in Stellar Place, near Sapporo Station.\n\n" +
  "NEIGHBORHOOD and WTAPS are stocked at **FIGURE SAPPORO** in Norbesa, not at brand stores.";

it("keeps the two Sapporo stores through retries, ranks hotel days and schedules a backlog row once", async () => {
  const { send, model, tap } = await setup();
  await tripDates();
  const actor = { name: "Jarrod", via: "app" as const };
  const { value: city } = await plan.createCity({ name: "Sapporo", timeZone: "Asia/Tokyo",
    startDate: "2031-04-02", endDate: "2031-04-05" }, actor);
  await plan.createStay({ name: "Sapporo Grand Hotel", cityId: city.id, checkIn: "2031-04-02", checkOut: "2031-04-05" }, actor);
  await plan.createIdea({ title: "Booked lunch", category: "food", scheduledDate: "2031-04-03", startTime: "13:00" }, actor);
  const existing = await plan.createIdea({ title: "BEAMS Sapporo", category: "sites" }, actor);
  const before = await listIdeas(null);
  model.mockResolvedValueOnce({ ...reply, text: storeAnswer, searched: true });
  const answer = await send(storeQuestion);
  expect(answer.placeReview?.items.map(i => i.title)).toEqual(["BEAMS Sapporo", "FIGURE SAPPORO"]);
  expect(answer.placeReview?.date).toBeNull();
  let proposal = answer;
  for (const request of ["Add both to a Sapporo day. Whatever you want", "Add both", "Add beams and figure"]) {
    proposal = await send(request);
    expect(proposal.placeReview, proposal.text).toMatchObject({ date: "2031-04-04", selected: [1, 2] });
    expect(await listIdeas(null)).toEqual(before);
  }
  expect(model).toHaveBeenCalledTimes(1);
  model.mockResolvedValueOnce({ ...reply, toolCalls: [call("select_places", { indices: [0, 1], destination: "auto" })] });
  proposal = await send("Could you squeeze these in wherever we have room?");
  expect(proposal.placeReview).toMatchObject({ date: "2031-04-04", selected: [1, 2] });
  expect(await listIdeas(null)).toEqual(before);
  expect((await tap(proposal)).status).toBe(200);
  expect((await tap(proposal)).status).toBe(409);
  const added = (await listIdeas(null)).filter(i => /BEAMS|FIGURE/.test(i.title));
  expect(added).toHaveLength(2);
  expect(added.find(i => i.title.startsWith("BEAMS"))?.id).toBe(existing.value.id);
  expect(added.every(i => !i.startTime && i.scheduledDate === "2031-04-04")).toBe(true);
  const receipt = (await listMessages()).find(m => m.id === proposal.id)!;
  expect(receipt.placeReview).toBeUndefined();
  await undoChange(Number(receipt.actions[0].itemId), "Jarrod");
  expect(await listIdeas(null)).toEqual(before);
  await undoChange(existing.changeId!, "Jarrod");
});

it("checks owner, destination and positions, then skips a friend's intervening save", async () => {
  const { send, model, owner } = await setup();
  const other = await openTestSession("Sam");
  await tripDates();
  model.mockResolvedValueOnce(suggestions());
  const answer = await send("Any winter sights?");
  const choose = (cookie: string, selected: number[], date: string | null = null) => confirm(new Request("http://local/api/messages/confirm", {
    method: "POST", headers: mutateHeaders(cookie), body: JSON.stringify({ messageId: answer.id, selected, date }),
  }));
  expect((await choose(other, [1])).status).toBe(409);
  expect((await choose(owner, [1,1])).status).toBe(400);
  expect((await choose(owner, [4])).status).toBe(409);
  expect((await choose(owner, [1], "2099-01-02")).status).toBe(409);
  expect(await addedPlaces()).toHaveLength(0);
  const existing = await plan.createIdea({ title: winterPlaces[0].title, category: "sites" }, { name: "Sam", via: "app" });
  expect((await choose(owner, [1,2])).status).toBe(200);
  expect((await addedPlaces()).map(i => i.title).sort()).toEqual(winterPlaces.slice(0,2).map(i => i.title).sort());
  const receipt = (await listMessages()).find(m => m.id === answer.id)!;
  await undoChange(Number(receipt.actions[0].itemId), "Jarrod");
  expect((await addedPlaces()).map(i => i.id)).toEqual([existing.value.id]);
  await undoChange(existing.changeId!, "Sam");
});

it("extracts visible names from unformatted search answers and refuses an invented name", async () => {
  const { send, model } = await setup();
  const before = await listIdeas(null);
  for (const title of ["Example Coffee", "Unmentioned shop"]) {
    model.mockResolvedValueOnce({ ...reply, searched: true, text: "Try Example Coffee by the riverside for a quiet afternoon." })
      .mockResolvedValueOnce({ ...reply, text: JSON.stringify({ places: [{ title, category: "coffee" }] }) });
    const result = await send("What are your cafe recommendations?");
    expect(result.placeReview?.items[0]?.title).toBe(title === "Example Coffee" ? title : undefined);
    expect(model.mock.calls.at(-1)?.[0].tools).toEqual([]);
    expect(await listIdeas(null)).toEqual(before);
  }
});

it("keeps city mismatches in the backlog, and offers editable choices on ambiguity", async () => {
  const { send, model } = await setup();
  model.mockResolvedValueOnce({ ...reply, text: storeAnswer });
  await send(storeQuestion);
  const fallback = await send("Add both to a Tokyo day");
  expect(fallback.placeReview).toMatchObject({ date: null, selected: [1, 2] });
  expect(fallback.text).toContain("couldn’t find a clear day");
  const ambiguous = await send("Add that one");
  expect(ambiguous.placeReview?.items).toHaveLength(2);
  expect(ambiguous.placeReview?.selected).toEqual([]);
});

it("can put just the places confirmed from the card on a date afterwards", async () => {
  const { send, model, owner, tap, sendAndConfirm } = await setup();
  await tripDates();
  model.mockResolvedValueOnce(suggestions());
  const list = await send("Any good sights?");
  const response = await confirm(new Request("http://local/api/messages/confirm", {
    method: "POST", headers: mutateHeaders(owner),
    body: JSON.stringify({ messageId: list.id, selected: [1,3], date: null }),
  }));
  expect(response.status).toBe(200);
  expect((await tap(list)).status).toBe(409);
  const saved = (await listMessages()).find(m => m.id === list.id)!;
  const moved = await sendAndConfirm("Put them on Friday");
  expect((await addedPlaces()).map(i => i.scheduledDate)).toEqual(["2031-04-04", "2031-04-04"]);
  expect((await addedPlaces()).map(i => i.title).sort()).toEqual([winterPlaces[0].title, winterPlaces[2].title].sort());
  await undoChange(Number(moved.actions[0].itemId), "Jarrod");
  await undoChange(Number(saved.actions[0].itemId), "Jarrod");
});

it("recovers both visible stores in a pre-update conversation after the old clarification loop", async () => {
  const { send, model } = await setup();
  async function oldTurn(requestId: string, user: string, answer: string) {
    await insertMessage({ role: "user", authorId: "m-jarrod", text: user, requestId });
    await sql("update chat_messages set turn_status = 'completed' where request_id = $1", [requestId]);
    await insertMessage({ role: "assistant", authorId: null, text: answer, requestId });
  }
  const refusal = "Please name the places to add to the backlog, or pick by number.";
  await oldTurn("old-stores", storeQuestion, storeAnswer);
  await oldTurn("old-day", "Add both to a Sapporo day. Whatever you want", refusal);
  await oldTurn("old-both", "Add both", refusal);
  const before = await listIdeas(null);
  const proposal = await send("Add beams and figure");
  expect(proposal.placeReview?.items.map(i => i.title)).toEqual(["BEAMS Sapporo", "FIGURE SAPPORO"]);
  expect(model).not.toHaveBeenCalled();
  expect(await listIdeas(null)).toEqual(before);
});

it("lets Grok weigh the local schedule and propose a flexible date with a recommendation, never an automatic save", async () => {
  const { send, model } = await setup();
  await tripDates();
  const actor = { name: "Jarrod", via: "app" as const };
  const { value: city } = await plan.createCity({ name: "Nagoya", timeZone: "Asia/Tokyo",
    startDate: "2031-04-02", endDate: "2031-04-05" }, actor);
  await plan.createStay({ name: "Central Nagoya", cityId: city.id, checkIn: "2031-04-02",
    checkOut: "2031-04-05", notes: "PRIVATE_DETAILS" }, actor);
  await plan.createIdea({ title: "Park walk", category: "sites", scheduledDate: "2031-04-03",
    startTime: "11:00", notes: "PRIVATE_DETAILS" }, actor);
  const before = await listIdeas(null);
  const places = ["Orchard Coffee", "Hill Coffee"].map(title => ({ ...winterPlaces[2], title, area: "Nagoya" }));
  const picks = (suggestedDate?: string) => ({ ...reply, searched: true,
    toolCalls: [call("recommend_places", { places, suggestedDate })] });
  model.mockResolvedValueOnce(picks("2031-04-03"));
  const review = await send("Find two cafés in Nagoya and fit them into our itinerary after our walk.");
  expect(review.placeReview).toMatchObject({ date: "2031-04-03", selected: [1, 2] });
  expect(review.text).toContain("on 2031-04-03?");
  const system = JSON.stringify(model.mock.calls[0][0].input[0]);
  expect(system).toContain("make a sensible choice");
  expect(system).not.toMatch(/read-only|80 words|Park walk/);
  expect(model.mock.calls[0][0].tools.some(t => t.type === "function" && t.name === "read_trip")).toBe(true);

  model.mockResolvedValueOnce(picks("2099-12-02"));
  const invalid = await send("Recommend a pair of coffee shops in Nagoya, pick a day.");
  expect(invalid.placeReview?.date).toBeNull();
  expect(invalid.text).not.toContain("2099");
  model.mockResolvedValueOnce(picks("2031-04-04"));
  const unscheduled = await send("Find two Nagoya cafés for the backlog");
  expect(unscheduled.placeReview?.date).toBeNull();
  model.mockResolvedValueOnce({ ...reply, toolCalls: [call("select_places", {
    indices: [0,1], destination: "auto", suggestedDate: "2031-04-03",
  })] });
  const fit = await send("Can you fit both in after that park walk?");
  expect(fit.placeReview).toMatchObject({ selected: [1,2], date: "2031-04-03" });
  const match = model.mock.calls.at(-1)![0];
  expect(match.tools.map(t => t.type === "function" && t.name)).toEqual(["select_places"]);
  expect(JSON.stringify(match.input)).toContain("Park walk");
  expect(JSON.stringify(match.input)).not.toContain("PRIVATE_DETAILS");
  expect(await listIdeas(null)).toEqual(before);
});

it("keeps the requested Friday when picking a place and remembers the unselected places", async () => {
  const { send, tap, model } = await setup();
  await tripDates();
  model.mockResolvedValueOnce(suggestions());
  await send("Recommend three places");
  const pick = await send("Add that one on Friday");
  expect(pick.placeReview).toMatchObject({ selected: [], date: "2031-04-04" });
  pick.placeReview!.selected = [2];
  expect((await tap(pick)).status).toBe(200);
  expect(await addedPlaces()).toMatchObject([{ title: winterPlaces[1].title, scheduledDate: "2031-04-04" }]);
  const remaining = await send("Add the remaining two to the backlog");
  expect(remaining.placeReview?.items.map(i => i.title)).toEqual([winterPlaces[0].title, winterPlaces[2].title]);
  expect(remaining.placeReview?.date).toBeNull();
  expect((await tap(remaining)).status).toBe(200);
  expect(await addedPlaces()).toHaveLength(3);
  expect(model).toHaveBeenCalledTimes(1);
  for (const id of [remaining.id, pick.id]) {
    const saved = (await listMessages()).find(m => m.id === id)!;
    await undoChange(Number(saved.actions[0].itemId), "Jarrod");
  }
});

it("keeps same-name venues in separate cities distinct during both proposal and save", async () => {
  const { send, sendAndConfirm, model } = await setup();
  await tripDates();
  const title = "Blue Bottle Coffee";
  const original = await plan.createIdea({ title, area: "Tokyo", category: "coffee", notes: "Leave this alone" },
    { name: "Sam", via: "app" });
  model.mockResolvedValueOnce(suggestions([{ ...winterPlaces[2], title, area: "Kyoto" }]));
  await send("Find coffee in Kyoto");
  const saved = await sendAndConfirm("Put that one on Friday");
  const branches = (await listIdeas(null)).filter(i => i.title === title);
  expect(branches).toHaveLength(2);
  expect(branches.find(i => i.area === "Tokyo")).toEqual(original.value);
  expect(branches.find(i => i.area === "Kyoto")).toMatchObject({ scheduledDate: "2031-04-04", notes: "" });
  await undoChange(Number(saved.actions[0].itemId), "Jarrod");
  await undoChange(original.changeId!, "Sam");
});

it("recovers old Grok tags on refresh, validates selection against the locked message and keeps Undo", async () => {
  const { tap, send, model } = await setup();
  const raw = '<grok type="recommend_places" intro="Try these." places="' + JSON.stringify(winterPlaces) +
    '" />\n\n**Sources**\n- ' + winterPlaces[0].url;
  const seed = async (requestId: string) => {
    await insertMessage({ role: "user", authorId: "m-jarrod", text: "Any sights?", requestId });
    return insertMessage({ role: "assistant", authorId: null, text: raw, requestId });
  };
  const original = await seed("legacy-tag");
  const list = (await listMessages()).at(-1)!;
  expect(list.text).toContain("Try these.");
  expect(list.placeReview?.items.map(i => i.title)).toEqual(winterPlaces.map(i => i.title));
  expect((await sql("select text from chat_messages where id=$1", [original.id]))[0].text).toBe(raw);
  list.placeReview!.selected = [1, 3];
  expect((await tap(list)).status).toBe(200);
  expect((await tap(list)).status).toBe(409);
  const saved = (await listMessages()).at(-1)!;
  expect(saved.placeReview).toBeUndefined();
  expect(saved.text).not.toContain("<grok");
  expect(saved.text).toContain("Added 2");
  expect((await addedPlaces()).filter(i => i.url).map(i => i.url)).toEqual([winterPlaces[0].url]);
  await undoChange(Number(saved.actions[0].itemId), "Jarrod");
  await seed("legacy-tag-followup");
  const picks = await send("Just the first two");
  expect(picks.placeReview?.items.map(i => i.title)).toEqual(winterPlaces.slice(0,2).map(i => i.title));
  expect(model).not.toHaveBeenCalled();
  expect(await addedPlaces()).toHaveLength(0);
});
