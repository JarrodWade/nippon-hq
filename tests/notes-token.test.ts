import { createServer } from "node:http";
import { beforeAll, describe, expect, it } from "vitest";
import { POST as unlock } from "../src/app/api/unlock/route";
import { POST as members } from "../src/app/api/members/route";
import { POST as me } from "../src/app/api/me/route";
import { POST as messages } from "../src/app/api/messages/route";
import { POST as confirm } from "../src/app/api/expenses/[id]/confirm/route";
import { GET as getToken, PUT as putToken } from "../src/app/api/tracker-token/route";
import { GET as bootstrap } from "../src/app/api/bootstrap/route";
import { cookieFrom, mutateHeaders, TEST_PASSWORD } from "./helpers";

async function sessionFor(name: string): Promise<{ cookie: string; memberId: string }> {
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
      body: JSON.stringify({ name }),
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
  return { cookie, memberId: member.id };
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

    const status = await getToken(new Request("http://local/api/tracker-token", { headers: { cookie: jarrod.cookie } }));
    const body = await status.json();
    expect(body).toEqual({ saved: true });
    expect(JSON.stringify(body)).not.toContain("vpt_");

    const joel = await sessionFor("Joel");
    const joelStatus = await getToken(new Request("http://local/api/tracker-token", { headers: { cookie: joel.cookie } }));
    expect(await joelStatus.json()).toEqual({ saved: false });

    const live = await bootstrap(new Request("http://local/api/bootstrap", { headers: { cookie: jarrod.cookie } }));
    expect((await live.json()).status.tracker).toBe("live");
    const testMode = await bootstrap(new Request("http://local/api/bootstrap", { headers: { cookie: joel.cookie } }));
    expect((await testMode.json()).status.tracker).toBe("test");
  });

  it("sends a confirmed expense as a draft with the confirming member token", async () => {
    const seen: { authorization: string | undefined; body: string }[] = [];
    const server = createServer((req, res) => {
      const chunks: Buffer[] = [];
      req.on("data", (c) => chunks.push(c as Buffer));
      req.on("end", () => {
        seen.push({ authorization: req.headers.authorization, body: Buffer.concat(chunks).toString("utf8") });
        res.writeHead(202, { "content-type": "application/json" });
        res.end(JSON.stringify({ id: "note-1", status: "pending_review", duplicate: false }));
      });
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("no port");
    process.env.NOTES_URL = `http://127.0.0.1:${address.port}/notes`;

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
        headers: { "sec-fetch-site": "same-origin", cookie: jarrod.cookie },
        body: form,
      }),
    );
    const assistant = (await posted.json()).messages[1];
    const confirmed = await confirm(
      new Request("http://local/api/expenses/x/confirm", { method: "POST", headers: mutateHeaders(jarrod.cookie) }),
      { params: Promise.resolve({ id: assistant.expenseId }) },
    );
    const expense = (await confirmed.json()).expense;
    expect(expense.status).toBe("sent");
    expect(seen).toHaveLength(1);
    expect(seen[0]?.authorization).toBe("Bearer vpt_jarrod_token_xx");
    const note = JSON.parse(seen[0]?.body ?? "{}") as { text: string; request_id: string };
    expect(note.text).toMatch(/^\d{4}-\d{2}-\d{2} .+ 9600 JPY, Jarrod paid$/);
    expect(note.request_id).toBeTruthy();

    await new Promise<void>((resolve, reject) => server.close((err) => (err ? reject(err) : resolve())));
    delete process.env.NOTES_URL;
  });
});
