import { beforeAll, describe, expect, it } from "vitest";
import { POST as messages } from "../src/app/api/messages/route";
import { askedForChange } from "../src/lib/assistant";
import { sql } from "../src/lib/db";
import { listIdeas } from "../src/lib/plan";
import { openTestSession, TEST_PASSWORD } from "./helpers";
import {
  closeServer,
  completed,
  functionCall,
  json,
  listen,
  messageOutput,
  reasoningItem,
  webSearchCall,
} from "./stub";

const PNG = Buffer.from(
  "89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000a49444154789c63000100000500010d0a2db40000000049454e44ae426082",
  "hex",
);

async function sessionCookie(): Promise<string> {
  return openTestSession("Jarrod");
}

describe("live assistant", () => {
  beforeAll(() => {
    process.env.ADMIN_PASSWORD = TEST_PASSWORD;
    process.env.VITEST = "true";
    process.env.PGLITE_MEMORY = "1";
  });

  it("runs a tool loop, passes reasoning back, omits create_expense_draft, and treats captionless photos as travel photos", async () => {
    const stub = await listen((_req, res, body) => {
      const parsed = JSON.parse(body) as {
        input: unknown[];
        store: boolean;
        tools: { type: string; name?: string }[];
      };
      expect(parsed.store).toBe(false);
      expect(parsed.tools.some((tool) => tool.name === "create_expense_draft")).toBe(false);
      if (body.includes("function_call_output")) {
        const input = parsed.input as { type?: string; encrypted_content?: string }[];
        expect(input.some((item) => item.type === "reasoning" && item.encrypted_content === "enc-keep-me")).toBe(true);
        json(res, 200, completed([messageOutput("Added Ramen Alley to Sapporo.")]));
        return;
      }
      json(
        res,
        200,
        completed([
          reasoningItem(),
          functionCall("call-r", "add_idea", {
            city: "Sapporo",
            title: "Ramen Alley",
            category: "food",
          }),
        ]),
      );
    });
    process.env.XAI_API_KEY = "test-xai-key";
    process.env.XAI_BASE_URL = stub.url;
    const cookie = await sessionCookie();
    const form = new FormData();
    form.set("image", new File([PNG], "menu.png", { type: "image/png" }));
    const posted = await messages(
      new Request("http://local/api/messages", {
        method: "POST",
        headers: { "sec-fetch-site": "same-origin", cookie, "x-nippon-trip": "trip-nippon-v3" },
        body: form,
      }),
    );
    expect(posted.status).toBe(200);
    const first = JSON.parse(stub.requests[0]!.body) as {
      input: { role?: string; content?: string | { type: string; text?: string; image_url?: string }[] }[];
    };
    const system = first.input.find((item) => item.role === "system");
    expect(typeof system?.content === "string" && system.content.includes("Expenses tab")).toBe(true);

    const user = first.input.find((item) => item.role === "user" && Array.isArray(item.content));
    const parts = Array.isArray(user?.content) ? user.content : [];
    expect(parts.some((part) => part.type === "input_image" && part.image_url?.startsWith("data:image/png"))).toBe(
      true,
    );
    const caption = parts.find((part) => part.type === "input_text")?.text ?? "";
    expect(caption).not.toContain("Read this receipt and draft an expense");
    expect(caption).toContain("translate");

    const assistant = (await posted.json()).messages[1];
    expect(assistant.expenseId).toBeNull();
    expect(assistant.actions).toEqual([]);
    expect(assistant.text).toContain("No trip change");
    expect((await listIdeas(null)).some(idea => idea.title === "Ramen Alley")).toBe(false);
    await closeServer(stub.server);
    delete process.env.XAI_API_KEY;
    delete process.env.XAI_BASE_URL;
  });

  it("refuses create_expense_draft if a model attempts to call it and creates no expense row", async () => {
    const [before] = await sql<{ n: string }>("select count(*)::text as n from expenses");
    const stub = await listen((_req, res, body) => {
      if (body.includes("function_call_output")) {
        json(res, 200, completed([messageOutput("Please log that in the Expenses tab.")]));
        return;
      }
      json(
        res,
        200,
        completed([
          functionCall("call-exp", "create_expense_draft", {
            description: "Ramen",
            totalJpy: 1200,
            participants: ["Jarrod"],
          }),
        ]),
      );
    });
    process.env.XAI_API_KEY = "test-xai-key";
    process.env.XAI_BASE_URL = stub.url;
    const cookie = await sessionCookie();
    const form = new FormData();
    form.set("text", "Log ¥1200 for ramen");
    const posted = await messages(
      new Request("http://local/api/messages", {
        method: "POST",
        headers: { "sec-fetch-site": "same-origin", cookie, "x-nippon-trip": "trip-nippon-v3" },
        body: form,
      }),
    );
    expect(posted.status).toBe(200);
    const body = await posted.json();
    expect(body.messages[1].expenseId).toBeNull();
    const follow = JSON.parse(stub.requests[1]!.body) as { input: { type?: string; output?: string }[] };
    const output = follow.input.find((item) => item.type === "function_call_output");
    expect(output?.output).toContain("Unknown tool create_expense_draft");
    const [after] = await sql<{ n: string }>("select count(*)::text as n from expenses");
    expect(Number(after?.n)).toBe(Number(before?.n));
    await closeServer(stub.server);
    delete process.env.XAI_API_KEY;
    delete process.env.XAI_BASE_URL;
  });

  it("blocks a write after web search unless the person asked for a change", async () => {
    expect(askedForChange("I paid ¥9600 for ramen")).toBe(false);
    expect(askedForChange("Add Ichiran to Tokyo")).toBe(true);

    const stub = await listen((_req, res, body) => {
      if (body.includes("function_call_output")) {
        json(res, 200, completed([messageOutput("Here are some places.")]));
        return;
      }
      json(
        res,
        200,
        completed([
          webSearchCall(),
          functionCall("call-w", "add_idea", { city: "Sapporo", title: "Injected shop", category: "food" }),
        ]),
      );
    });
    process.env.XAI_API_KEY = "test-xai-key";
    process.env.XAI_BASE_URL = stub.url;
    const cookie = await sessionCookie();
    const form = new FormData();
    form.set("text", "Recommend ramen in Sapporo");
    const posted = await messages(
      new Request("http://local/api/messages", {
        method: "POST",
        headers: { "sec-fetch-site": "same-origin", cookie, "x-nippon-trip": "trip-nippon-v3" },
        body: form,
      }),
    );
    expect(posted.status).toBe(200);
    expect((await listIdeas(null)).some((idea) => idea.title === "Injected shop")).toBe(false);
    const follow = JSON.parse(stub.requests[1]!.body) as { input: { type?: string; output?: string }[] };
    const output = follow.input.find((item) => item.type === "function_call_output");
    expect(output?.output).toContain("Web search already ran");
    await closeServer(stub.server);
    delete process.env.XAI_API_KEY;
    delete process.env.XAI_BASE_URL;
  });
});
