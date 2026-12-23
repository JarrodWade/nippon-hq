import { beforeAll, describe, expect, it } from "vitest";
import { POST as unlock } from "../src/app/api/unlock/route";
import { POST as members } from "../src/app/api/members/route";
import { POST as me } from "../src/app/api/me/route";
import { POST as messages } from "../src/app/api/messages/route";
import { GET as expense } from "../src/app/api/expenses/[id]/route";
import { POST as undo } from "../src/app/api/changes/[id]/undo/route";
import { calendarDateInZone } from "../src/lib/dates";
import { listCities, listIdeas, updateCity } from "../src/lib/plan";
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

async function say(cookie: string, text: string, timeZone?: string) {
  const form = new FormData();
  form.set("text", text);
  if (timeZone) form.set("timeZone", timeZone);
  return messages(
    new Request("http://local/api/messages", {
      method: "POST",
      headers: { "sec-fetch-site": "same-origin", cookie },
      body: form,
    }),
  );
}

describe("demo mode", () => {
  beforeAll(() => {
    process.env.ADMIN_PASSWORD = TEST_PASSWORD;
    process.env.VITEST = "true";
    process.env.PGLITE_MEMORY = "1";
    delete process.env.XAI_API_KEY;
  });

  it("adds an idea to a named city backlog and can undo it", async () => {
    const cookie = await sessionCookie();
    const posted = await say(cookie, "Add Canal walk to Sapporo");
    expect(posted.status).toBe(200);
    const assistant = (await posted.json()).messages[1];
    expect(assistant.isDemo).toBe(true);
    expect(assistant.text).toBe("Added Canal walk to Sapporo.");
    expect(assistant.actions.some((a: { kind: string }) => a.kind === "undo-change")).toBe(true);
    const rows = await listIdeas(null);
    const idea = rows.find((row) => row.title === "Canal walk");
    expect(idea?.day).toBeNull();

    const changeId = assistant.actions[0].itemId as string;
    const undone = await undo(
      new Request("http://local/api/changes/x", {
        method: "POST",
        headers: mutateHeaders(cookie),
        body: JSON.stringify({}),
      }),
      { params: Promise.resolve({ id: changeId }) },
    );
    expect(undone.status).toBe(200);
    expect((await listIdeas(null)).some((row) => row.title === "Canal walk")).toBe(false);
  });

  it("adds an idea to a named day in Sapporo", async () => {
    const cookie = await sessionCookie();
    const sapporo = (await listCities()).find((city) => city.name === "Sapporo")!;
    if (sapporo.dayCount < 2) await updateCity(sapporo.id, { dayCount: 2 }, { name: "Jarrod", via: "app" });
    const posted = await say(cookie, "Add Night market to Day 2 in Sapporo");
    const assistant = (await posted.json()).messages[1];
    expect(assistant.text).toBe("Added Night market to Day 2 in Sapporo.");
    const rows = await listIdeas(null);
    expect(rows.some((row) => row.title === "Night market" && row.day === 2)).toBe(true);
  });

  it("does not invent a city that is not on the trip", async () => {
    const cookie = await sessionCookie();
    const posted = await say(cookie, "Add Canal walk to Otaru");
    const assistant = (await posted.json()).messages[1];
    expect(assistant.text).toContain("Otaru");
    expect(assistant.text).toContain("Sapporo");
    expect((await listIdeas(null)).some((row) => row.title === "Canal walk")).toBe(false);
  });

  it("answers what's planned in Sapporo, weather, and remove", async () => {
    const cookie = await sessionCookie();
    await say(cookie, "Add Soup curry to Sapporo");
    const planned = await say(cookie, "what's planned in Sapporo");
    expect(((await planned.json()).messages[1].text as string).toLowerCase()).toContain("soup curry");
    const weather = await say(cookie, "weather");
    expect((await weather.json()).messages[1].text).toMatch(/Sapporo: .*(now|unavailable)/);
    const removed = await say(cookie, "remove Soup curry");
    expect((await removed.json()).messages[1].text).toContain("Removed");
  });

  it("dates a ramen draft with the sender's local day when the note has none", async () => {
    const cookie = await sessionCookie();
    const posted = await say(cookie, "I covered ¥9,600 for ramen for me, Joel, and Robby", "Pacific/Honolulu");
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
