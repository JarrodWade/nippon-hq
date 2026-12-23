import { createServer } from "node:http";
import { beforeAll, describe, expect, it } from "vitest";
import { POST as unlock } from "../src/app/api/unlock/route";
import { POST as me } from "../src/app/api/me/route";
import { GET as members } from "../src/app/api/members/route";
import { POST as messages } from "../src/app/api/messages/route";
import { cookieFrom, mutateHeaders, TEST_PASSWORD } from "./helpers";

describe("assistant failure after a tool", () => {
  beforeAll(() => {
    process.env.ADMIN_PASSWORD = TEST_PASSWORD;
    process.env.VITEST = "true";
    process.env.PGLITE_MEMORY = "1";
  });

  it("keeps Undo and the draft link when xAI fails after a tool", async () => {
    const server = createServer((req, res) => {
      const chunks: Buffer[] = [];
      req.on("data", (chunk) => chunks.push(chunk as Buffer));
      req.on("end", () => {
        const body = Buffer.concat(chunks).toString("utf8");
        if (body.includes('"role":"tool"') || body.includes("tool_call_id")) {
          res.writeHead(500, { "content-type": "application/json" });
          res.end(JSON.stringify({ error: "nope" }));
          return;
        }
        res.writeHead(200, { "content-type": "application/json" });
        res.end(
          JSON.stringify({
            choices: [
              {
                message: {
                  content: null,
                  tool_calls: [
                    {
                      id: "call-1",
                      type: "function",
                      function: {
                        name: "add_item",
                        arguments: JSON.stringify({
                          dayNumber: 1,
                          city: "Tokyo",
                          title: "Night walk",
                          category: "sight",
                        }),
                      },
                    },
                    {
                      id: "call-2",
                      type: "function",
                      function: {
                        name: "create_expense_draft",
                        arguments: JSON.stringify({
                          description: "Ramen",
                          totalJpy: 9600,
                          participants: ["Jarrod", "Joel", "Robby"],
                        }),
                      },
                    },
                  ],
                },
              },
            ],
          }),
        );
      });
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("no port");
    process.env.XAI_API_KEY = "test-xai-key";
    process.env.XAI_BASE_URL = `http://127.0.0.1:${address.port}`;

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
    expect(assistant.actions.some((a: { kind: string }) => a.kind === "undo-add")).toBe(true);

    await new Promise<void>((resolve, reject) => server.close((err) => (err ? reject(err) : resolve())));
    delete process.env.XAI_API_KEY;
    delete process.env.XAI_BASE_URL;
  });
});
