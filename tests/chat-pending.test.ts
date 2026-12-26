import { beforeAll, describe, expect, it } from "vitest";
import { GET as messagesGet, POST as messagesPost } from "../src/app/api/messages/route";
import { sql } from "../src/lib/db";
import { runTurnWrite } from "../src/lib/chat-turn";
import { assistantTurn } from "../src/lib/assistant";
import { insertMessage, latestMessage } from "../src/lib/store";
import { openTestSession, TEST_PASSWORD } from "./helpers";

describe("chat pending replies", () => {
  beforeAll(() => {
    process.env.ADMIN_PASSWORD = TEST_PASSWORD;
    process.env.VITEST = "true";
    process.env.PGLITE_MEMORY = "1";
    delete process.env.XAI_API_KEY;
  });

  it("expires an interrupted turn on reload and reconciles existing tool writes without replay", async () => {
    const cookie = await openTestSession("Jarrod");
    const user = await insertMessage({
      requestId: "interrupted",
      authorId: "m-jarrod",
      role: "user",
      text: "Add Night walk to Sapporo",
    });
    expect((await latestMessage())?.role).toBe("user");

    const pending = await messagesGet(
      new Request("http://local/api/messages", {
        headers: { cookie, "x-nippon-trip": "trip-nippon-v3" },
      }),
    );
    expect(pending.status).toBe(200);
    expect((await pending.json()).pending).toBe(true);

    const saved = await assistantTurn({
      requestId: "interrupted", text: "Add Night walk to Sapporo", me: "Jarrod", members: ["Jarrod"],
      sessionHash: "test", imageId: null, imageMime: null,
    });
    expect(saved.actions).toHaveLength(1);
    await sql("update chat_messages set reply_deadline = now() - interval '1 second' where id = $1", [user.id]);
    const headers = { "sec-fetch-site": "same-origin", cookie, "x-nippon-trip": "trip-nippon-v3" };
    const reload = await messagesGet(new Request("http://local/api/messages", { headers }));
    const recovered = await reload.json();
    expect(recovered.pending).toBe(false);
    expect(recovered.messages.at(-1)).toMatchObject({ actions: saved.actions, replyFailure: expect.stringContaining("saved") });
    await expect(runTurnWrite("interrupted", async () => {
      await sql("update chat_messages set text = 'late write' where id = $1", [user.id]);
      return { actions: [] };
    })).rejects.toThrow("expired");
    const form = new FormData();
    form.set("text", "Add Night walk to Sapporo");
    form.set("requestId", "interrupted");
    const replay = await messagesPost(new Request("http://local/api/messages", { method: "POST", headers, body: form }));
    expect((await replay.json()).messages).toEqual([recovered.messages.at(-1)]);
    expect(await sql("select id from ideas where title = 'Night walk'")).toHaveLength(1);
    form.set("requestId", "next");
    form.set("text", "weather");
    const next = await messagesPost(new Request("http://local/api/messages", { method: "POST", headers, body: form }));
    expect((await next.json()).messages[1].role).toBe("assistant");
  });

  it("records failure without a fallback insert and recovers the already saved expense", async () => {
    const cookie = await openTestSession();
    const headers = { "sec-fetch-site": "same-origin", cookie, "x-nippon-trip": "trip-nippon-v3" };
    const form = new FormData();
    form.set("requestId", "failed-insert");
    form.set("image", new File([new Uint8Array([255, 216, 255])], "receipt.jpg"));
    await sql(`alter table chat_messages add constraint test_reply_failure
      check (role <> 'assistant' or request_id <> 'failed-insert')`);
    try {
      const post = () => messagesPost(new Request("http://local/api/messages", { method: "POST", headers, body: form }));
      const result = await (await post()).json();
      expect(result.pending).toBe(false);
      expect(result.messages).toHaveLength(1);
      expect(result.messages[0]).toMatchObject({ turnStatus: "failed", expenseId: expect.any(String) });
      expect((await (await post()).json()).messages).toEqual(result.messages);
      expect(await sql("select id from expenses where id = $1", [result.messages[0].expenseId])).toHaveLength(1);
    } finally {
      await sql("alter table chat_messages drop constraint test_reply_failure");
    }
  });
});
