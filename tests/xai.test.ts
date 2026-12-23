import { describe, expect, it } from "vitest";
import { xaiBaseUrl, xaiRespond } from "../src/lib/xai";
import { closeServer, completed, json, listen, messageOutput } from "./stub";

describe("xAI client", () => {
  it("defaults to the Grok API host and rejects any other host", () => {
    delete process.env.XAI_BASE_URL;
    expect(xaiBaseUrl()).toBe("https://api.x.ai/v1");
    process.env.XAI_BASE_URL = "https://api.grok.com/v1";
    expect(xaiBaseUrl()).toBe("https://api.grok.com/v1");
    process.env.XAI_BASE_URL = "https://example.com/v1";
    expect(() => xaiBaseUrl()).toThrow(/Grok API host/);
    delete process.env.XAI_BASE_URL;
  });

  it("posts a Responses request with store false and reads annotation citations", async () => {
    const stub = await listen((_req, res) => {
      json(
        res,
        200,
        completed(
          [messageOutput("Konbanwa", [{ url: "https://example.com/sapporo" }])],
          ["https://example.com/sapporo"],
        ),
      );
    });
    process.env.XAI_API_KEY = "test-xai-key";
    process.env.XAI_BASE_URL = stub.url;
    process.env.XAI_MODEL = "grok-4.7";
    const result = await xaiRespond({
      input: [{ role: "user", content: "hello" }],
      tools: [
        {
          type: "function",
          name: "read_trip",
          description: "Read",
          parameters: { type: "object", properties: {} },
        },
        { type: "web_search", filters: { excluded_domains: ["tabelog.com"] } },
      ],
    });
    expect(stub.requests[0]?.url).toBe("/responses");
    expect(stub.requests[0]?.headers.authorization).toBe("Bearer test-xai-key");
    const body = JSON.parse(stub.requests[0]!.body) as {
      store: boolean;
      model: string;
      include: string[];
      max_turns: number;
      tools: { type: string; filters?: { excluded_domains: string[] } }[];
    };
    expect(body.store).toBe(false);
    expect(body.model).toBe("grok-4.7");
    expect(body.include).toContain("reasoning.encrypted_content");
    expect(body.max_turns).toBe(4);
    expect(body.tools.some((tool) => tool.filters?.excluded_domains.includes("tabelog.com"))).toBe(true);
    expect(result.text).toBe("Konbanwa");
    expect(result.citations).toContain("https://example.com/sapporo");
    await closeServer(stub.server);
    delete process.env.XAI_API_KEY;
    delete process.env.XAI_BASE_URL;
    delete process.env.XAI_MODEL;
  });

  it("never puts the key or the response body in an error", async () => {
    const stub = await listen((_req, res) => {
      json(res, 500, { error: "secret-body-xyz", key: "test-xai-key" });
    });
    process.env.XAI_API_KEY = "test-xai-key";
    process.env.XAI_BASE_URL = stub.url;
    await expect(
      xaiRespond({ input: [{ role: "user", content: "hello" }], tools: [] }),
    ).rejects.toThrow("xAI returned 500");
    try {
      await xaiRespond({ input: [{ role: "user", content: "hello" }], tools: [] });
    } catch (err) {
      const message = err instanceof Error ? err.message : "";
      expect(message).not.toContain("secret-body-xyz");
      expect(message).not.toContain("test-xai-key");
    }
    await closeServer(stub.server);
    delete process.env.XAI_API_KEY;
    delete process.env.XAI_BASE_URL;
  });
});
