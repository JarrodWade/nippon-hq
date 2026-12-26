import { beforeAll, describe, expect, it } from "vitest";
import { POST as messages } from "../src/app/api/messages/route";
import { POST as confirm } from "../src/app/api/expenses/[id]/confirm/route";
import { GET as getToken, PUT as putToken } from "../src/app/api/tracker-token/route";
import { GET as bootstrap } from "../src/app/api/bootstrap/route";
import { mutateHeaders, openTestSession, readHeaders, TEST_PASSWORD } from "./helpers";

async function sessionFor(name: string): Promise<{ cookie: string; memberId: string }> {
  const cookie = await openTestSession(name);
  const memberId = name === "Jarrod" ? "m-jarrod" : name === "Joel" ? "m-joel" : name === "Robby" ? "m-robby" : "m-sam";
  return { cookie, memberId };
}

describe("per-member tracker tokens", () => {
  beforeAll(() => {
    process.env.ADMIN_PASSWORD = TEST_PASSWORD;
    process.env.VITEST = "true";
    process.env.PGLITE_MEMORY = "1";
    delete process.env.XAI_API_KEY;
  });

  it("stores a token for the current member and never returns it", async () => {
    const jarrod = await sessionFor("Jarrod");
    const saved = await putToken(
      new Request("http://local/api/tracker-token", {
        method: "PUT",
        headers: mutateHeaders(jarrod.cookie),
        body: JSON.stringify({ token: "vpt_jarrod_token_xx" }),
      }),
    );
    expect(saved.status).toBe(200);
    expect(await saved.json()).toEqual({ saved: true });

    const status = await getToken(new Request("http://local/api/tracker-token", { headers: readHeaders(jarrod.cookie) }));
    const body = await status.json();
    expect(body).toEqual({ saved: true });
    expect(JSON.stringify(body)).not.toContain("vpt_");

    const joel = await sessionFor("Joel");
    const joelStatus = await getToken(new Request("http://local/api/tracker-token", { headers: readHeaders(joel.cookie) }));
    expect(await joelStatus.json()).toEqual({ saved: false });

    const live = await bootstrap(new Request("http://local/api/bootstrap", { headers: { cookie: jarrod.cookie, "x-nippon-trip": "trip-nippon-v3" } }));
    expect((await live.json()).status.tracker).toBe("live");
    const testMode = await bootstrap(new Request("http://local/api/bootstrap", { headers: { cookie: joel.cookie, "x-nippon-trip": "trip-nippon-v3" } }));
    expect((await testMode.json()).status.tracker).toBe("test");
  });

  it("keeps legacy empty confirmation requests local even with a saved connection", async () => {
    const jarrod = await sessionFor("Jarrod");
    await putToken(
      new Request("http://local/api/tracker-token", {
        method: "PUT",
        headers: mutateHeaders(jarrod.cookie),
        body: JSON.stringify({ token: "vpt_jarrod_token_xx" }),
      }),
    );

    const form = new FormData();
    form.set("text", "I covered ¥9,600 for ramen for me, Joel, and Robby");
    const posted = await messages(
      new Request("http://local/api/messages", {
        method: "POST",
        headers: { "sec-fetch-site": "same-origin", cookie: jarrod.cookie, "x-nippon-trip": "trip-nippon-v3" },
        body: form,
      }),
    );
    const assistant = (await posted.json()).messages[1];
    const confirmed = await confirm(
      new Request("http://local/api/expenses/x/confirm", { method: "POST", headers: mutateHeaders(jarrod.cookie) }),
      { params: Promise.resolve({ id: assistant.expenseId }) },
    );
    const expense = (await confirmed.json()).expense;
    expect(expense.status).toBe("logged");
    expect(JSON.stringify(expense)).not.toContain("vpt_");
  });
});
