import { beforeAll, describe, expect, it } from "vitest";
import { POST as messages } from "../src/app/api/messages/route";
import { POST as confirm } from "../src/app/api/messages/confirm/route";
import { listMessages } from "../src/lib/store";
import { mutateHeaders, openTestSession, TEST_PASSWORD } from "./helpers";
import { closeServer, completed, functionCall, json, listen, reasoningItem } from "./stub";

describe("assistant failure after a tool", () => {
  beforeAll(() => {
    process.env.ADMIN_PASSWORD = TEST_PASSWORD;
    process.env.VITEST = "true";
    process.env.PGLITE_MEMORY = "1";
  });

  it("can confirm and undo without contacting xAI again after a proposal", async () => {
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
            category: "sites",
          }),
        ]),
      );
    });
    process.env.XAI_API_KEY = "test-xai-key";
    process.env.XAI_BASE_URL = stub.url;

    const cookie = await openTestSession("Jarrod");
    const form = new FormData();
    form.set("text", "Add a night walk to Sapporo");
    const response = await messages(
      new Request("http://local/api/messages", {
        method: "POST",
        headers: { "sec-fetch-site": "same-origin", cookie, "x-nippon-trip": "trip-nippon-v3" },
        body: form,
      }),
    );
    expect(response.status).toBe(200);
    const assistant = (await response.json()).messages[1];
    expect(assistant.actions[0].kind).toBe("confirm-change");
    expect(assistant.expenseId).toBeNull();
    const saved = await confirm(new Request("http://local/api/messages/confirm", {
      method: "POST", headers: mutateHeaders(cookie),
      body: JSON.stringify({ messageId: assistant.id, actionId: assistant.actions[0].itemId }),
    }));
    expect(saved.status).toBe(200);
    expect((await listMessages()).find(m => m.id === assistant.id)?.actions[0].kind).toBe("undo-change");

    await closeServer(stub.server);
    delete process.env.XAI_API_KEY;
    delete process.env.XAI_BASE_URL;
  });
});
