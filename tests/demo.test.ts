import { beforeAll, describe, expect, it } from "vitest";
import { POST as messages } from "../src/app/api/messages/route";
import { GET as expense } from "../src/app/api/expenses/[id]/route";
import { POST as undo } from "../src/app/api/changes/[id]/undo/route";
import { calendarDateInZone } from "../src/lib/dates";
import { listCities, listIdeas, updateCity } from "../src/lib/plan";
import { mutateHeaders, openTestSession, TEST_PASSWORD } from "./helpers";

async function sessionCookie(): Promise<string> {
  return openTestSession("Jarrod");
}

async function say(cookie: string, text: string, timeZone?: string) {
  const form = new FormData();
  form.set("text", text);
  if (timeZone) form.set("timeZone", timeZone);
  return messages(
    new Request("http://local/api/messages", {
      method: "POST",
      headers: { "sec-fetch-site": "same-origin", cookie, "x-nippon-trip": "trip-nippon-v3" },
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

});
