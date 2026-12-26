import { beforeAll, describe, expect, it } from "vitest";
import { POST as messages } from "../src/app/api/messages/route";
import { sql } from "../src/lib/db";
import { openTestSession, TEST_PASSWORD } from "./helpers";
import { closeServer, completed, functionCall, json, listen, messageOutput } from "./stub";

async function readyCookie(): Promise<string> {
  return openTestSession("Jarrod");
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
        headers: { "sec-fetch-site": "same-origin", cookie, "x-nippon-trip": "trip-nippon-v3" },
        body: form,
      }),
    );
    expect(response.status).toBe(400);
  });

});
