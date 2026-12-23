import { beforeAll, describe, expect, it } from "vitest";
import { POST as unlock } from "../src/app/api/unlock/route";
import { POST as members } from "../src/app/api/members/route";
import { POST as me } from "../src/app/api/me/route";
import { POST as messages } from "../src/app/api/messages/route";
import { GET as expense } from "../src/app/api/expenses/[id]/route";
import { calendarDateInZone } from "../src/lib/dates";
import { cookieFrom, mutateHeaders, TEST_PASSWORD } from "./helpers";

async function sessionCookie(): Promise<string> {
  const unlocked = await unlock(
    new Request("http://local/api/unlock", {
      method: "POST",
      headers: mutateHeaders(),
      body: JSON.stringify({ password: TEST_PASSWORD }),
    }),
  );
  const cookie = cookieFrom(unlocked);
  const created = await members(
    new Request("http://local/api/members", {
      method: "POST",
      headers: mutateHeaders(cookie),
      body: JSON.stringify({ name: "Jarrod" }),
    }),
  );
  const member = (await created.json()).member as { id: string };
  await me(
    new Request("http://local/api/me", {
      method: "POST",
      headers: mutateHeaders(cookie),
      body: JSON.stringify({ memberId: member.id }),
    }),
  );
  return cookie;
}

describe("demo mode", () => {
  beforeAll(() => {
    process.env.ADMIN_PASSWORD = TEST_PASSWORD;
    process.env.VITEST = "true";
    process.env.PGLITE_MEMORY = "1";
    delete process.env.XAI_API_KEY;
  });

  it("adds an item when the message names a day", async () => {
    const cookie = await sessionCookie();
    const form = new FormData();
    form.set("text", "Add Night market to Day 5 in Kyoto");
    const posted = await messages(
      new Request("http://local/api/messages", {
        method: "POST",
        headers: { "sec-fetch-site": "same-origin", cookie },
        body: form,
      }),
    );
    expect(posted.status).toBe(200);
    const assistant = (await posted.json()).messages[1];
    expect(assistant.isDemo).toBe(true);
    expect(assistant.text).toBe("Added Night market to Day 5 in Kyoto.");
    expect(assistant.actions.some((a: { kind: string }) => a.kind === "undo-add")).toBe(true);

    const { listItems } = await import("../src/lib/store");
    const rows = await listItems();
    expect(rows.some((row) => row.title === "Night market" && row.dayNumber === 5 && row.city === "Kyoto")).toBe(true);
  });

  it("dates a ramen draft with the sender's local day when the note has none", async () => {
    const cookie = await sessionCookie();
    const form = new FormData();
    form.set("text", "I covered ¥9,600 for ramen for me, Joel, and Robby");
    form.set("timeZone", "Pacific/Honolulu");
    const posted = await messages(
      new Request("http://local/api/messages", {
        method: "POST",
        headers: { "sec-fetch-site": "same-origin", cookie },
        body: form,
      }),
    );
    expect(posted.status).toBe(200);
    const assistant = (await posted.json()).messages[1];
    expect(assistant.expenseId).toBeTruthy();
    const got = await expense(new Request("http://local/api/expenses/x", { headers: { cookie } }), {
      params: Promise.resolve({ id: assistant.expenseId }),
    });
    const payload = (await got.json()).expense.payload as { date: string };
    expect(payload.date).toBe(calendarDateInZone("Pacific/Honolulu"));
  });
});
