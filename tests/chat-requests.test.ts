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
