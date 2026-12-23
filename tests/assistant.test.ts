import { beforeAll, describe, expect, it } from "vitest";
import { POST as unlock } from "../src/app/api/unlock/route";
import { POST as members } from "../src/app/api/members/route";
import { POST as me } from "../src/app/api/me/route";
import { POST as messages } from "../src/app/api/messages/route";
import { askedForChange } from "../src/lib/assistant";
import { listIdeas } from "../src/lib/plan";
import { cookieFrom, mutateHeaders, TEST_PASSWORD } from "./helpers";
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
  await me(
    new Request("http://local/api/me", {
      method: "POST",
      headers: mutateHeaders(cookie),
      body: JSON.stringify({ memberId: member.id }),
    }),
  );
  return cookie;
}

describe("live assistant", () => {
  beforeAll(() => {
    process.env.ADMIN_PASSWORD = TEST_PASSWORD;
    process.env.VITEST = "true";
    process.env.PGLITE_MEMORY = "1";
  });

  it("treats only the person's own words as a request to change the trip", () => {
    expect(askedForChange("Recommend ramen in Sapporo")).toBe(false);
    expect(askedForChange("Add Garaku to Sapporo")).toBe(true);
    expect(askedForChange("Can you add Garaku to Sapporo?")).toBe(true);
    expect(askedForChange("What should we add to the Sapporo list?")).toBe(false);
  });

  it("runs a tool loop, passes reasoning back, and sends receipt images as input_image", async () => {
    const stub = await listen((_req, res, body) => {
      const parsed = JSON.parse(body) as { input: unknown[]; store: boolean };
      expect(parsed.store).toBe(false);
      if (body.includes("function_call_output")) {
        const input = parsed.input as { type?: string; encrypted_content?: string }[];
        expect(input.some((item) => item.type === "reasoning" && item.encrypted_content === "enc-keep-me")).toBe(true);
        json(res, 200, completed([messageOutput("Draft ready.")]));
        return;
      }
      json(
        res,
        200,
        completed([
          reasoningItem(),
          functionCall("call-r", "create_expense_draft", {
            description: "Ramen",
            totalJpy: 1200,
            taxJpy: 100,
            date: "2027-05-02",
            participants: ["Jarrod"],
            lineItems: [{ original: "味噌ラーメン", translated: "Miso ramen", quantity: 1, amountJpy: 1100 }],
          }),
        ]),
      );
    });
    process.env.XAI_API_KEY = "test-xai-key";
    process.env.XAI_BASE_URL = stub.url;
    const cookie = await sessionCookie();
    const form = new FormData();
    form.set("text", "Read this receipt");
    form.set("image", new File([PNG], "receipt.png", { type: "image/png" }));
    const posted = await messages(
      new Request("http://local/api/messages", {
        method: "POST",
        headers: { "sec-fetch-site": "same-origin", cookie },
        body: form,
      }),
    );
    expect(posted.status).toBe(200);
    const first = JSON.parse(stub.requests[0]!.body) as {
      input: { role?: string; content?: { type: string; image_url?: string }[] }[];
    };
    const user = first.input.find((item) => item.role === "user" && Array.isArray(item.content));
    expect(user?.content?.some((part) => part.type === "input_image" && part.image_url?.startsWith("data:image/png"))).toBe(
      true,
    );
    expect((await posted.json()).messages[1].expenseId).toBeTruthy();
    await closeServer(stub.server);
    delete process.env.XAI_API_KEY;
    delete process.env.XAI_BASE_URL;
  });

  it("blocks a write after web search unless the person asked for a change", async () => {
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
        headers: { "sec-fetch-site": "same-origin", cookie },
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
