import { beforeAll, describe, expect, it } from "vitest";
import { POST as unlock } from "../src/app/api/unlock/route";
import { POST as me } from "../src/app/api/me/route";
import { GET as members } from "../src/app/api/members/route";
import { POST as messages } from "../src/app/api/messages/route";
import { cookieFrom, mutateHeaders, TEST_PASSWORD } from "./helpers";
import { closeServer, completed, functionCall, json, listen, messageOutput, reasoningItem } from "./stub";

describe("assistant failure after a tool", () => {
  beforeAll(() => {
    process.env.ADMIN_PASSWORD = TEST_PASSWORD;
    process.env.VITEST = "true";
    process.env.PGLITE_MEMORY = "1";
  });

  it("keeps Undo and the draft link when xAI fails after a tool", async () => {
    const stub = await listen((_req, res, body) => {
      if (body.includes("function_call_output")) {
        json(res, 500, { error: "nope" });
        return;
      }
      json(
        res,
        200,
        completed([
          reasoningItem(),
          functionCall("call-1", "add_idea", {
            city: "Sapporo",
            title: "Night walk",
            category: "sight",
          }),
          functionCall("call-2", "create_expense_draft", {
            description: "Ramen",
            totalJpy: 9600,
            participants: ["Jarrod", "Joel", "Robby"],
          }),
        ]),
      );
    });
    process.env.XAI_API_KEY = "test-xai-key";
    process.env.XAI_BASE_URL = stub.url;

    const unlocked = await unlock(
      new Request("http://local/api/unlock", {
        method: "POST",
        headers: mutateHeaders(),
        body: JSON.stringify({ password: TEST_PASSWORD }),
      }),
    );
    const cookie = cookieFrom(unlocked);
    const list = await members(new Request("http://local/api/members", { headers: { cookie } }));
    const jarrod = ((await list.json()).members as { id: string; name: string }[]).find((m) => m.name === "Jarrod");
    await me(
      new Request("http://local/api/me", {
        method: "POST",
        headers: mutateHeaders(cookie),
        body: JSON.stringify({ memberId: jarrod?.id }),
      }),
    );
    const form = new FormData();
    form.set("text", "Add a walk and draft ramen");
    const response = await messages(
      new Request("http://local/api/messages", {
        method: "POST",
        headers: { "sec-fetch-site": "same-origin", cookie },
        body: form,
      }),
    );
    expect(response.status).toBe(200);
    const assistant = (await response.json()).messages[1];
    expect(assistant.text).toContain("couldn't reach Grok");
    expect(assistant.expenseId).toBeTruthy();
    expect(assistant.actions.some((a: { kind: string }) => a.kind === "undo-change")).toBe(true);

    await closeServer(stub.server);
    delete process.env.XAI_API_KEY;
    delete process.env.XAI_BASE_URL;
  });
});
