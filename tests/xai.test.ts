import { createServer } from "node:http";
import { describe, expect, it } from "vitest";
import { xaiChat } from "../src/lib/xai";

describe("xAI client", () => {
  it("calls the OpenAI-compatible chat completions endpoint", async () => {
    const server = createServer((req, res) => {
      const chunks: Buffer[] = [];
      req.on("data", (c) => chunks.push(c as Buffer));
      req.on("end", () => {
        const body = JSON.parse(Buffer.concat(chunks).toString("utf8")) as { model: string; tools: unknown[] };
        expect(req.url).toBe("/chat/completions");
        expect(req.headers.authorization).toBe("Bearer test-xai-key");
        expect(body.model).toBe("grok-4.7");
        expect(body.tools.length).toBeGreaterThan(0);
        res.writeHead(200, { "content-type": "application/json" });
        res.end(JSON.stringify({ choices: [{ message: { content: "Konbanwa", tool_calls: [] } }] }));
      });
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("no port");
    process.env.XAI_API_KEY = "test-xai-key";
    process.env.XAI_BASE_URL = `http://127.0.0.1:${address.port}`;
    const result = await xaiChat({
      messages: [{ role: "user", content: "hello" }],
      tools: [
        {
          type: "function",
          function: { name: "read_itinerary", description: "Read", parameters: { type: "object", properties: {} } },
        },
      ],
    });
    expect(result.content).toBe("Konbanwa");
    await new Promise<void>((resolve, reject) => server.close((err) => (err ? reject(err) : resolve())));
    delete process.env.XAI_API_KEY;
    delete process.env.XAI_BASE_URL;
  });
});
