import { beforeAll, describe, expect, it } from "vitest";
import { GET as messagesGet, POST as messagesPost } from "../src/app/api/messages/route";
import { insertMessage, latestMessage } from "../src/lib/store";
import { openTestSession, TEST_PASSWORD } from "./helpers";

describe("chat pending replies", () => {
  beforeAll(() => {
    process.env.ADMIN_PASSWORD = TEST_PASSWORD;
    process.env.VITEST = "true";
    process.env.PGLITE_MEMORY = "1";
    delete process.env.XAI_API_KEY;
  });

  it("reports pending while the latest stored message is still from a person", async () => {
    const cookie = await openTestSession("Jarrod");
    await insertMessage({
      authorId: "m-jarrod",
      role: "user",
      text: "What's the plan in Sapporo?",
    });
    expect((await latestMessage())?.role).toBe("user");

    const pending = await messagesGet(
      new Request("http://local/api/messages", {
        headers: { cookie, "x-nippon-trip": "trip-nippon-v3" },
      }),
    );
    expect(pending.status).toBe(200);
    expect((await pending.json()).pending).toBe(true);

    const form = new FormData();
    form.set("text", "weather");
    const posted = await messagesPost(
      new Request("http://local/api/messages", {
        method: "POST",
        headers: { "sec-fetch-site": "same-origin", cookie, "x-nippon-trip": "trip-nippon-v3" },
        body: form,
      }),
    );
    expect(posted.status).toBe(200);
    const body = (await posted.json()) as { messages: { role: string }[]; pending: boolean };
    expect(body.pending).toBe(false);
    expect(body.messages[1]?.role).toBe("assistant");

    const settled = await messagesGet(
      new Request("http://local/api/messages", {
        headers: { cookie, "x-nippon-trip": "trip-nippon-v3" },
      }),
    );
    expect((await settled.json()).pending).toBe(false);
  });
});
