import { beforeAll, describe, expect, it } from "vitest";
import { POST as messages } from "../src/app/api/messages/route";
import { openTestSession, TEST_PASSWORD } from "./helpers";
import { closeServer, completed, functionCall, json, listen, reasoningItem } from "./stub";

describe("assistant failure after a tool", () => {
  beforeAll(() => {
    process.env.ADMIN_PASSWORD = TEST_PASSWORD;
    process.env.VITEST = "true";
    process.env.PGLITE_MEMORY = "1";
  });

  it("keeps Undo when xAI fails after an itinerary tool", async () => {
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
    expect(assistant.text).toContain("couldn't reach Grok");
    expect(assistant.expenseId).toBeNull();
    expect(assistant.actions.some((a: { kind: string }) => a.kind === "undo-change")).toBe(true);

    await closeServer(stub.server);
    delete process.env.XAI_API_KEY;
    delete process.env.XAI_BASE_URL;
  });
});
