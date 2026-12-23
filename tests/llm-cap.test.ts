import { createServer } from "node:http";
import { beforeAll, describe, expect, it } from "vitest";
import { POST as unlock } from "../src/app/api/unlock/route";
import { POST as me } from "../src/app/api/me/route";
import { GET as members } from "../src/app/api/members/route";
import { POST as messages } from "../src/app/api/messages/route";
import { sql } from "../src/lib/db";
import { cookieFrom, mutateHeaders, TEST_PASSWORD } from "./helpers";

async function readyCookie(): Promise<string> {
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
  return cookie;
}

describe("xAI caps and message length", () => {
  beforeAll(() => {
    process.env.ADMIN_PASSWORD = TEST_PASSWORD;
    process.env.VITEST = "true";
    process.env.PGLITE_MEMORY = "1";
  });

  it("rejects message text over 4000 characters", async () => {
    const cookie = await readyCookie();
    const form = new FormData();
    form.set("text", "a".repeat(4001));
    const response = await messages(
      new Request("http://local/api/messages", {
        method: "POST",
        headers: { "sec-fetch-site": "same-origin", cookie },
        body: form,
      }),
    );
    expect(response.status).toBe(400);
  });

  it("reserves one usage row per xAI call", async () => {
    const server = createServer((req, res) => {
      const chunks: Buffer[] = [];
      req.on("data", (chunk) => chunks.push(chunk as Buffer));
      req.on("end", () => {
        const body = Buffer.concat(chunks).toString("utf8");
        res.writeHead(200, { "content-type": "application/json" });
        if (body.includes('"role":"tool"') || body.includes("tool_call_id")) {
          res.end(JSON.stringify({ choices: [{ message: { content: "Here is the plan.", tool_calls: [] } }] }));
          return;
        }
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
                      function: { name: "read_itinerary", arguments: "{}" },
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
    const cookie = await readyCookie();
    const before = await sql<{ n: string }>("select count(*)::text as n from llm_usage");
    const form = new FormData();
    form.set("text", "What is on day 1?");
    const response = await messages(
      new Request("http://local/api/messages", {
        method: "POST",
        headers: { "sec-fetch-site": "same-origin", cookie },
        body: form,
      }),
    );
    expect(response.status).toBe(200);
    const after = await sql<{ n: string }>("select count(*)::text as n from llm_usage");
    expect(Number(after[0]?.n ?? 0) - Number(before[0]?.n ?? 0)).toBe(2);
    await new Promise<void>((resolve, reject) => server.close((err) => (err ? reject(err) : resolve())));
    delete process.env.XAI_API_KEY;
    delete process.env.XAI_BASE_URL;
  });
});
