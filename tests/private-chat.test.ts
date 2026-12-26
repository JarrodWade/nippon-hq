import { beforeAll, describe, expect, it } from "vitest";
import { DELETE as messagesDelete, GET as messagesGet, POST as messagesPost } from "../src/app/api/messages/route";
import { GET as imageGet } from "../src/app/api/images/[id]/route";
import { compactPrivateChat, getPrivateSummary, listTripMemory } from "../src/lib/chat-memory";
import { sql } from "../src/lib/db";
import { insertMessage, listArchiveMessages, listMessages } from "../src/lib/store";
import { enterTrip, MAY_TRIP_ID } from "../src/lib/trip-context";
import { openTestSession, TEST_PASSWORD } from "./helpers";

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

describe("private chat", () => {
  beforeAll(() => {
    process.env.ADMIN_PASSWORD = TEST_PASSWORD;
    process.env.VITEST = "true";
    process.env.PGLITE_MEMORY = "1";
    delete process.env.XAI_API_KEY;
  });

  it("keeps each person's chat private and shares trip memory", async () => {
    const jarrod = await openTestSession("Jarrod");
    const robby = await openTestSession("Robby");

    const posted = await postChat(jarrod, "Remember that Robby wants vegetarian ramen in Sapporo.");
    expect(posted.status).toBe(200);
    const postedBody = (await posted.json()) as { messages: { text: string }[]; memory: { fact: string }[] };
    expect(postedBody.messages.some((message) => message.text.includes("vegetarian ramen"))).toBe(true);
    expect(postedBody.memory.some((row) => row.fact.includes("vegetarian ramen"))).toBe(true);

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

});
