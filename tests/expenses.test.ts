import { beforeAll, describe, expect, it } from "vitest";
import { POST as messages } from "../src/app/api/messages/route";
import { POST as confirm } from "../src/app/api/expenses/[id]/confirm/route";
import { mutateHeaders, openTestSession, TEST_PASSWORD } from "./helpers";

async function sessionCookie(): Promise<string> {
  return openTestSession("Jarrod");
}

describe("demo expenses and confirm", () => {
  beforeAll(() => {
    process.env.ADMIN_PASSWORD = TEST_PASSWORD;
    process.env.VITEST = "true";
    process.env.PGLITE_MEMORY = "1";
    delete process.env.XAI_API_KEY;
  });

  it("drafts the ramen note in demo mode and logs a confirm once", async () => {
    const cookie = await sessionCookie();
    const form = new FormData();
    form.set("text", "I covered ¥9,600 for ramen for me, Joel, and Robby");
    const posted = await messages(
      new Request("http://local/api/messages", {
        method: "POST",
        headers: { "sec-fetch-site": "same-origin", cookie, "x-nippon-trip": "trip-nippon-v3" },
        body: form,
      }),
    );
    expect(posted.status).toBe(200);
    const body = await posted.json();
    const assistant = body.messages[1];
    expect(assistant.isDemo).toBe(true);
    expect(assistant.expenseId).toBeTruthy();

    const first = await confirm(new Request("http://local/api/expenses/x/confirm", { method: "POST", headers: mutateHeaders(cookie) }), {
      params: Promise.resolve({ id: assistant.expenseId }),
    });
    const firstBody = await first.json();
    expect(firstBody.expense.status).toBe("logged");
    expect(firstBody.expense.payload.totalJpy).toBe(9600);
    expect(firstBody.expense.payload.participants.sort()).toEqual(["Jarrod", "Joel", "Robby"]);
    const yen = firstBody.expense.payload.splits.map((s: { jpy: number }) => s.jpy);
    expect(yen.reduce((a: number, b: number) => a + b, 0)).toBe(9600);

    const second = await confirm(new Request("http://local/api/expenses/x/confirm", { method: "POST", headers: mutateHeaders(cookie) }), {
      params: Promise.resolve({ id: assistant.expenseId }),
    });
    const secondBody = await second.json();
    expect(secondBody.expense.status).toBe("logged");
  });
});

