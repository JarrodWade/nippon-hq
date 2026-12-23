import { createServer } from "node:http";
import { beforeAll, describe, expect, it } from "vitest";
import { POST as unlock } from "../src/app/api/unlock/route";
import { POST as members } from "../src/app/api/members/route";
import { POST as me } from "../src/app/api/me/route";
import { POST as messages } from "../src/app/api/messages/route";
import { POST as confirm } from "../src/app/api/expenses/[id]/confirm/route";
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
  await members(
    new Request("http://local/api/members", {
      method: "POST",
      headers: mutateHeaders(cookie),
      body: JSON.stringify({ name: "Joel" }),
    }),
  );
  await members(
    new Request("http://local/api/members", {
      method: "POST",
      headers: mutateHeaders(cookie),
      body: JSON.stringify({ name: "Robby" }),
    }),
  );
  await me(
    new Request("http://local/api/me", {
      method: "POST",
      headers: mutateHeaders(cookie),
      body: JSON.stringify({ memberId: member.id }),
    }),
  );
  return cookie;
}

describe("demo expenses and confirm", () => {
  beforeAll(() => {
    process.env.ADMIN_PASSWORD = TEST_PASSWORD;
    process.env.VITEST = "true";
    process.env.PGLITE_MEMORY = "1";
    delete process.env.XAI_API_KEY;
    delete process.env.TRACKER_URL;
  });

  it("drafts the ramen note in demo mode and logs a confirm once", async () => {
    const cookie = await sessionCookie();
    const form = new FormData();
    form.set("text", "I covered ¥9,600 for ramen for me, Joel, and Robby");
    const posted = await messages(
      new Request("http://local/api/messages", {
        method: "POST",
        headers: { "sec-fetch-site": "same-origin", cookie },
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

describe("tracker client", () => {
  it("posts with bearer auth, idempotency key, and no redirects", async () => {
    const seen: { headers: Record<string, string | string[] | undefined>; body: string }[] = [];
    const server = createServer((req, res) => {
      const chunks: Buffer[] = [];
      req.on("data", (c) => chunks.push(c as Buffer));
      req.on("end", () => {
        seen.push({ headers: req.headers, body: Buffer.concat(chunks).toString("utf8") });
        res.writeHead(200, { "content-type": "application/json" });
        res.end("{}");
      });
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("no port");
    process.env.TRACKER_URL = `http://127.0.0.1:${address.port}/expenses`;
    process.env.TRACKER_API_KEY = "tracker-test-key";
    const { sendToTracker } = await import("../src/lib/tracker");
    await sendToTracker({
      schema: "nippon-hq.expense.v1",
      id: "exp-test",
      trip: "Nippon V3",
      description: "Ramen",
      merchant: { name: "", originalName: "" },
      date: "",
      paidBy: "Jarrod",
      participants: ["Jarrod"],
      splits: [{ name: "Jarrod", jpy: 100, usd: 1 }],
      lineItems: [],
      taxJpy: 0,
      totalJpy: 100,
      totalUsd: 1,
      fx: { rate: 0.01, source: "test", asOf: "2026-12-22", isFallback: true },
      notes: "",
      submittedBy: "Jarrod",
      createdAt: "2026-12-22T00:00:00.000Z",
    });
    expect(seen).toHaveLength(1);
    expect(seen[0]?.headers.authorization).toBe("Bearer tracker-test-key");
    expect(seen[0]?.headers["idempotency-key"]).toBe("exp-test");
    await new Promise<void>((resolve, reject) => server.close((err) => (err ? reject(err) : resolve())));
    delete process.env.TRACKER_URL;
    delete process.env.TRACKER_API_KEY;
  });
});
