import { POST as memoryPost, GET as memoryGet } from "../src/app/api/messages/memory/route";
import { POST as confirm } from "../src/app/api/messages/confirm/route";
import { createIdea, listIdeas } from "../src/lib/plan";
import * as xai from "../src/lib/xai";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { DELETE as messagesDelete, GET as messagesGet, POST as messagesPost } from "../src/app/api/messages/route";
import { GET as imageGet } from "../src/app/api/images/[id]/route";
import { compactPrivateChat, getPrivateSummary, listTripMemory } from "../src/lib/chat-memory";
import { sql } from "../src/lib/db";
import { clearPrivateChat, insertMessage, listMessages, promptHistory } from "../src/lib/store";
import { MAY_TRIP_ID } from "../src/lib/trip-context";
import { openTestSession, TEST_PASSWORD, mutateHeaders } from "./helpers";

const PNG = Buffer.from(
  "89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000a49444154789c63000100000500010d0a2db40000000049454e44ae426082",
  "hex",
);

async function postChat(cookie: string, text: string, image?: File) {
  const form = new FormData();
  form.set("text", text);
  if (image) form.set("image", image);
  return messagesPost(
    new Request("http://local/api/messages", {
      method: "POST",
      headers: { "sec-fetch-site": "same-origin", cookie, "x-nippon-trip": MAY_TRIP_ID },
      body: form,
    }),
  );
}

function mutation(handler: typeof memoryPost, cookie: string, data: object) {
  return handler(new Request("http://local/api/messages", { method: "POST", headers: mutateHeaders(cookie), body: JSON.stringify(data) }));
}

const reply = { text: "OK", output: [], toolCalls: [], citations: [], searched: false };
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

describe("private chat", () => {
  beforeAll(() => {
    process.env.ADMIN_PASSWORD = TEST_PASSWORD;
    process.env.VITEST = "true";
    process.env.PGLITE_MEMORY = "1";
    delete process.env.XAI_API_KEY;
  });

  it("keeps reminders private and shares only explicitly published notes", async () => {
    const jarrod = await openTestSession("Jarrod");
    const robby = await openTestSession("Robby");

    const posted = await postChat(jarrod, "Remember that Robby wants vegetarian ramen in Sapporo.");
    expect(posted.status).toBe(200);
    const postedBody = (await posted.json()) as { messages: { text: string }[]; memory: { fact: string }[] };
    expect(postedBody.messages.some((message) => message.text.includes("vegetarian ramen"))).toBe(true);
    expect(postedBody.memory).toEqual([]);
    const fact = "Robby wants vegetarian ramen in Sapporo.";
    const share = await mutation(memoryPost, jarrod, { action: "share", fact });
    expect(share.status).toBe(200);
    const { memory: [note] } = await share.json();
    expect(note).toMatchObject({ fact, canRemove: true });

    const jarrodChat = await messagesGet(
      new Request("http://local/api/messages", { headers: { cookie: jarrod, "x-nippon-trip": MAY_TRIP_ID } }),
    );
    const jarrodBody = (await jarrodChat.json()) as { messages: { text: string }[]; hasArchive: boolean };
    expect(jarrodBody.messages.some((message) => message.text.includes("vegetarian ramen"))).toBe(true);
    expect(jarrodBody.hasArchive).toBe(true);

    const robbyChat = await messagesGet(
      new Request("http://local/api/messages", { headers: { cookie: robby, "x-nippon-trip": MAY_TRIP_ID } }),
    );
    const robbyBody = (await robbyChat.json()) as {
      messages: { text: string }[];
      memory: { fact: string; saidBy: string }[];
    };
    expect(robbyBody.messages.some((message) => message.text.includes("vegetarian ramen"))).toBe(false);
    expect(robbyBody.memory.some((row) => row.fact.includes("vegetarian ramen") && row.saidBy === "Jarrod")).toBe(true);

    const archive = await messagesGet(
      new Request("http://local/api/messages?archive=1", {
        headers: { cookie: robby, "x-nippon-trip": MAY_TRIP_ID },
      }),
    );
    const archiveBody = (await archive.json()) as { messages: { text: string }[]; archive: boolean };
    expect(archiveBody.archive).toBe(true);
    expect(archiveBody.messages.some((message) => message.text.includes("vegetarian ramen"))).toBe(false);
    expect(archiveBody.messages.length).toBeGreaterThan(0);
    const remove = { action: "remove", id: note.id };
    expect((await mutation(memoryPost, robby, remove)).status).toBe(404);
    expect((await mutation(memoryPost, jarrod, remove)).status).toBe(200);
    expect(await listTripMemory()).toEqual([]);
    const notes = await memoryGet(new Request("http://local/api/messages/memory", { headers: mutateHeaders(robby) }));
    expect(await notes.json()).toMatchObject({ memory: [], usage: { used: 0, limit: 80 } });
  });

  it("deletes only the requesting member's private chat when calling DELETE /api/messages", async () => {
    const jarrod = await openTestSession("Jarrod");
    const sam = await openTestSession("Sam");

    const jPost = await postChat(jarrod, "Old test chat from Jarrod only.");
    expect(jPost.status).toBe(200);
    const sPost = await postChat(sam, "Private ramen list for Sam only.");
    expect(sPost.status).toBe(200);

    // Neither person can see the other's messages before delete.
    const jBefore = await (
      await messagesGet(
        new Request("http://local/api/messages", { headers: { cookie: jarrod, "x-nippon-trip": MAY_TRIP_ID } }),
      )
    ).json() as { messages: { text: string }[] };
    const sBefore = await (
      await messagesGet(
        new Request("http://local/api/messages", { headers: { cookie: sam, "x-nippon-trip": MAY_TRIP_ID } }),
      )
    ).json() as { messages: { text: string }[] };
    expect(jBefore.messages.some((m) => m.text.includes("Old test chat"))).toBe(true);
    expect(jBefore.messages.some((m) => m.text.includes("Sam only"))).toBe(false);
    expect(sBefore.messages.some((m) => m.text.includes("Sam only"))).toBe(true);
    expect(sBefore.messages.some((m) => m.text.includes("Old test chat"))).toBe(false);

    // Jarrod deletes his chat.
    const del = await messagesDelete(
      new Request("http://local/api/messages", {
        method: "DELETE",
        headers: { "sec-fetch-site": "same-origin", cookie: jarrod, "x-nippon-trip": MAY_TRIP_ID },
      }),
    );
    expect(del.status).toBe(200);
    const delBody = (await del.json()) as { messages: unknown[]; deleted: number };
    expect(delBody.messages).toEqual([]);
    expect(delBody.deleted).toBeGreaterThan(0);

    // Jarrod's old test chat is gone; Sam's private chat is untouched.
    const jAfter = await (
      await messagesGet(
        new Request("http://local/api/messages", { headers: { cookie: jarrod, "x-nippon-trip": MAY_TRIP_ID } }),
      )
    ).json() as { messages: { text: string }[] };
    const sAfter = await (
      await messagesGet(
        new Request("http://local/api/messages", { headers: { cookie: sam, "x-nippon-trip": MAY_TRIP_ID } }),
      )
    ).json() as { messages: { text: string }[] };
    expect(jAfter.messages.some((m) => m.text.includes("Old test chat"))).toBe(false);
    expect(sAfter.messages.some((m) => m.text.includes("Sam only"))).toBe(true);
  });

  it("keeps private image ownership durable and clears bytes without allowing a shared attachment", async () => {
    const owner = await openTestSession();
    const other = await openTestSession("Sam");
    const posted = await postChat(owner, "Menu", new File([PNG], "menu.png", { type: "image/png" }));
    const id = (await posted.json()).messages[0].imageUrl.split("/").at(-1);
    const read = (cookie: string) => imageGet(new Request("http://local/api/images/" + id, { headers: { cookie } }),
      { params: Promise.resolve({ id }) });
    expect((await read(owner)).status).toBe(200);
    expect((await read(other)).status).toBe(404);
    await expect(createIdea({ title: "Cannot share", category: "food", confirmationImageId: id },
      { name: "Other", via: "app" })).rejects.toThrow("Upload this file");
    await clearPrivateChat();
    expect((await read(owner)).status).toBe(404);
    expect((await read(other)).status).toBe(404);
    expect(await sql("select id from images where id=$1", [id])).toEqual([]);
  });

  it("batches summary calls and prevents delayed completion from undoing a clear", async () => {
    await clearPrivateChat();
    const append = async (n: number) => {
      for (let i = 0; i < n; i++) await insertMessage({ authorId: "m-jarrod", role: "user", text: "Private " + i });
    };
    vi.stubEnv("XAI_API_KEY", "stub");
    const summarize = vi.spyOn(xai, "xaiRespond").mockResolvedValue({ ...reply, text: "Old summary" });
    await append(42);
    await compactPrivateChat("batch");
    expect(await getPrivateSummary()).toBe("Old summary");
    await append(8);
    await compactPrivateChat("batch");
    expect(summarize).toHaveBeenCalledTimes(1);
    summarize.mockImplementationOnce(async () => {
      await clearPrivateChat();
      await append(2);
      return { ...reply, text: "Stale summary" };
    });
    await append(2);
    await compactPrivateChat("batch");
    expect(summarize).toHaveBeenCalledTimes(2);
    expect(await getPrivateSummary()).toBe("");
  });

  it("bounds prompt reads at the requesting turn and advances summaries without gaps", async () => {
    await clearPrivateChat();
    const append = (n: number, requestId?: string) =>
      insertMessage({ authorId: "m-jarrod", role: "user", text: "line-" + n, requestId });
    for (let i = 0; i < 85; i++) await append(i);
    await append(85, "boundary");
    await append(86);
    // PGlite can assign the same created_at to adjacent inserts. Compare
    // against the release's full-history ordering, including the ID tie break.
    const all = await listMessages();
    const end = all.findIndex(m => m.requestId === "boundary");
    const history = await promptHistory("boundary", 40);
    expect(history.map(m => m.id)).toEqual(all.slice(end - 40, end).map(m => m.id));
    expect(await promptHistory("missing", 40)).toEqual([]);
    vi.stubEnv("XAI_API_KEY", "stub");
    const model = vi.spyOn(xai, "xaiRespond").mockResolvedValue({ ...reply, text: "Earlier facts" });
    await compactPrivateChat("catch-up");
    await compactPrivateChat("catch-up");
    const batches = model.mock.calls.map(([request]) => JSON.stringify(request.input).match(/line-\d+/g));
    expect(batches.flat()).toEqual(all.slice(0, -30).map(m => m.text));
    const owner = await openTestSession();
    await postChat(owner, "Current question");
    const prompt = JSON.stringify(model.mock.calls[2][0].input);
    expect(prompt).toContain("Earlier facts");
    expect(prompt.match(/line-\d+/g)).toEqual(all.slice(-30).map(m => m.text));
    await clearPrivateChat();
  });

  it("does not publish memory on failures or obey an unauthorized tool on a read-only turn", async () => {
    const owner = await openTestSession();
    vi.stubEnv("XAI_API_KEY", "stub");
    const ai = vi.spyOn(xai, "xaiRespond").mockRejectedValueOnce(new Error("interrupted"))
      .mockResolvedValueOnce({ ...reply, toolCalls: [
        { name: "remember_group_fact", arguments: '{"fact":"not shared"}', callId: "memory" },
        { name: "add_idea", arguments: '{"title":"private stop","category":"sites"}', callId: "add" },
      ] }).mockResolvedValue(reply);
    await postChat(owner, "Remember that I need privacy.");
    await postChat(owner, "What can I see today?");
    expect(await listTripMemory()).toEqual([]);
    expect(ai.mock.calls[1][0].tools.some(t => t.type === "function" && /^(add|remove|update|remember)_/.test(t.name))).toBe(false);
    expect((await listIdeas(null)).some(i => i.title === "private stop")).toBe(false);
  });

  it("binds a destructive preview to one member, revision and use, with persistent Undo", async () => {
    const owner = await openTestSession();
    const other = await openTestSession("Sam");
    const actor = { name: "Traveler", via: "app" as const };
    const { value: idea } = await createIdea({ title: "Original walk", category: "sites" }, actor);
    const preview = async () => {
      const answer = (await (await postChat(owner, "Remove Original walk")).json()).messages[1];
      expect(answer.actions[0]).toMatchObject({ kind: "confirm-change", label: expect.stringContaining("Original walk") });
      expect(answer.actions[0]).not.toHaveProperty("proposal");
      return { messageId: answer.id, actionId: answer.actions[0].itemId };
    };
    const stale = await preview();
    await createIdea({ title: "Another walk", category: "sites" }, actor);
    expect((await mutation(confirm, owner, stale)).status).toBe(409);
    const pending = await preview();
    expect((await mutation(confirm, other, pending)).status).toBe(409);
    expect((await listIdeas(null)).some(row => row.id === idea.id)).toBe(true);
    expect((await mutation(confirm, owner, pending)).status).toBe(200);
    expect((await mutation(confirm, owner, pending)).status).toBe(409);
    expect((await listIdeas(null)).some(row => row.id === idea.id)).toBe(false);
    expect((await listMessages()).find(m => m.id === pending.messageId)?.actions[0].kind).toBe("undo-change");
  });

  it("reviews model-supplied fields the person did not request, rejecting other operations", async () => {
    const owner = await openTestSession();
    vi.stubEnv("XAI_API_KEY", "stub");
    vi.spyOn(xai, "xaiRespond").mockResolvedValueOnce({ ...reply, toolCalls: [
      { name: "remove_idea", arguments: '{"id":"unknown"}', callId: "delete" },
      { name: "add_idea", arguments: '{"title":"Tea house","notes":"Unexpected note","category":"food"}', callId: "tea" },
    ] }).mockResolvedValue(reply);
    const msg = (await (await postChat(owner, "Add Tea house")).json()).messages[1];
    expect(msg.actions).toEqual([{ kind: "confirm-change", label: expect.stringContaining("Unexpected note"), itemId: expect.any(String) }]);
    expect((await listIdeas(null)).some(i => i.title === "Tea house")).toBe(false);
  });

  it("sends rounded location only on a nearby request with explicit consent", async () => {
    const owner = await openTestSession();
    vi.stubEnv("XAI_API_KEY", "stub");
    const model = vi.spyOn(xai, "xaiRespond").mockResolvedValue(reply);
    for (const [text, consent] of [["Which day is it?", "1"], ["Coffee nearby?", "0"], ["Coffee nearby?", "1"]]) {
      const form = new FormData();
      form.set("text", text);
      form.set("latitude", "35.12345");
      form.set("longitude", "139.87654");
      form.set("shareLocation", consent);
      const response = await messagesPost(new Request("http://local/api/messages", {
        method: "POST", headers: { "sec-fetch-site": "same-origin", cookie: owner, "x-nippon-trip": MAY_TRIP_ID }, body: form,
      }));
      expect(response.status).toBe(200);
    }
    expect(model).toHaveBeenCalledTimes(3);
    const prompts = model.mock.calls.map(([body]) => JSON.stringify(body.input));
    expect(prompts[0]).not.toContain("35.12");
    expect(prompts[1]).not.toContain("35.12");
    expect(prompts[2]).toContain("35.12, 139.88");
    expect(prompts[2]).not.toContain("35.12345");
  });

  it("resets a stale private chat cursor after another device clears the conversation", async () => {
    const owner = await openTestSession();
    const old = await insertMessage({ role: "user", authorId: "m-jarrod", text: "Cleared text" });
    await clearPrivateChat();
    const response = await messagesGet(new Request("http://local/api/messages?after=" + old.id,
      { headers: mutateHeaders(owner) }));
    const body = await response.json();
    expect(body.reset).toBe(true);
    expect(JSON.stringify(body.messages)).not.toContain("Cleared text");
  });

  it("stops a Grok tool loop after a clear without making another paid request", async () => {
    const owner = await openTestSession();
    vi.stubEnv("XAI_API_KEY", "stub");
    const model = vi.spyOn(xai, "xaiRespond").mockImplementationOnce(async () => {
      await clearPrivateChat();
      return { ...reply, toolCalls: [{ name: "read_trip", arguments: "{}", callId: "read" }] };
    }).mockResolvedValue(reply);
    const response = await postChat(owner, "Remember what we planned");
    expect(response.status).toBe(200);
    expect(model).toHaveBeenCalledTimes(1);
    expect(await listTripMemory()).toEqual([]);
  });
});
