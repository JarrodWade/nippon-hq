import { beforeAll, describe, expect, it } from "vitest";
import { POST as draftExpense } from "../src/app/api/expenses/draft/route";
import { POST as confirm } from "../src/app/api/expenses/[id]/confirm/route";
import { sql } from "../src/lib/db";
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

  it("drafts the ramen note via /api/expenses/draft without writing chat_messages and logs a confirm once", async () => {
    const cookie = await sessionCookie();
    const [chatBefore] = await sql<{ n: string }>("select count(*)::text as n from chat_messages");

    const form = new FormData();
    form.set("text", "I covered ¥9,600 for ramen for me, Joel, and Robby");
    const posted = await draftExpense(
      new Request("http://local/api/expenses/draft", {
        method: "POST",
        headers: { "sec-fetch-site": "same-origin", cookie, "x-nippon-trip": "trip-nippon-v3" },
        body: form,
      }),
    );
    expect(posted.status).toBe(200);
    const body = await posted.json();
    expect(body.isDemo).toBe(true);
    expect(body.expense.status).toBe("draft");
    expect(body.expense.id).toBeTruthy();

    const [chatAfter] = await sql<{ n: string }>("select count(*)::text as n from chat_messages");
    expect(Number(chatAfter?.n)).toBe(Number(chatBefore?.n));

    const first = await confirm(
      new Request("http://local/api/expenses/x/confirm", { method: "POST", headers: mutateHeaders(cookie) }),
      {
        params: Promise.resolve({ id: body.expense.id }),
      },
    );
    const firstBody = await first.json();
    expect(firstBody.expense.status).toBe("logged");
    expect(firstBody.expense.payload.totalJpy).toBe(9600);
    expect(firstBody.expense.payload.participants.sort()).toEqual(["Jarrod", "Joel", "Robby"]);
    const yen = firstBody.expense.payload.splits.map((s: { jpy: number }) => s.jpy);
    expect(yen.reduce((a: number, b: number) => a + b, 0)).toBe(9600);

    const second = await confirm(
      new Request("http://local/api/expenses/x/confirm", { method: "POST", headers: mutateHeaders(cookie) }),
      {
        params: Promise.resolve({ id: body.expense.id }),
      },
    );
    const secondBody = await second.json();
    expect(secondBody.expense.status).toBe("logged");
  });
});
