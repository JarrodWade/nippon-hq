import { afterEach, describe, expect, it, vi } from "vitest";
import { sendChatTurn } from "../src/components/chat-wait";
import { GET, POST } from "../src/app/api/messages/route";
import { sql } from "../src/lib/db";
import { openTestSession, readHeaders } from "./helpers";

afterEach(() => vi.unstubAllGlobals());

describe("chat wait helpers", () => {
  it("reconciles a dropped response after commit and deduplicates retry, photo, and itinerary writes without drafting an expense", async () => {
    const cookie = await openTestSession();
    const headers = { ...readHeaders(cookie), "sec-fetch-site": "same-origin" };
    const form = new FormData();
    form.set("text", "Add Soup curry spot to Sapporo");
    form.set("image", new File([new Uint8Array([255, 216, 255])], "photo.jpg"));
    const counts = () =>
      sql(
        "select (select count(*) from images)::int as images, (select count(*) from expenses)::int as drafts, (select count(*) from ideas where title = 'Soup curry spot')::int as ideas",
      );
    const [before] = await counts();
    let dropped = false;
    vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
      const request = new Request("http://local" + url, { ...init, headers });
      if (init.method !== "POST") return GET(request);
      const response = await POST(request);
      if (!dropped) {
        dropped = true;
        throw new TypeError("Failed to fetch");
      }
      return response;
    });
    const result = await sendChatTurn(form, "after");
    expect(result.messages[1].expenseId).toBeNull();
    expect((await sendChatTurn(form, "after")).messages).toEqual(result.messages);
    expect(await counts()).toEqual([
      {
        images: Number(before.images) + 1,
        drafts: Number(before.drafts),
        ideas: Number(before.ideas),
      },
    ]);
    const other = await GET(
      new Request("http://local/api/messages?requestId=after", {
        headers: readHeaders(await openTestSession("Joel")),
      }),
    );
    expect((await other.json()).messages).toEqual([]);
  });
});
