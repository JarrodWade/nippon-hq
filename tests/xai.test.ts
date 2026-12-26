import { describe, expect, it } from "vitest";
import { xaiBaseUrl } from "../src/lib/xai";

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
});
