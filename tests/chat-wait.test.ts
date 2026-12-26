import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiClientError } from "../src/components/api";
import { isTransientChatFailure, sendChatTurn } from "../src/components/chat-wait";
import { GET, POST } from "../src/app/api/messages/route";
import { sql } from "../src/lib/db";
import { openTestSession, readHeaders } from "./helpers";

afterEach(() => vi.unstubAllGlobals());

describe("chat wait helpers", () => {
  it("keeps an unconfirmed photo draft when the POST drops before commit and history has a welcome", async () => {
    const form = new FormData();
    form.set("image", new File(["photo"], "photo.jpg"));
    const accepted = vi.fn();
    const fetch = vi.fn().mockRejectedValueOnce(new TypeError("Failed to fetch"))
      .mockResolvedValueOnce(Response.json({ messages: [{ role: "assistant", text: "Welcome" }], pending: false }));
    vi.stubGlobal("fetch", fetch);
    await expect(sendChatTurn(form, "before", accepted)).rejects.toThrow("Delivery unconfirmed");
    expect(accepted).not.toHaveBeenCalled();
    expect(form.get("image")).toBeInstanceOf(File);
    expect(fetch.mock.calls[1][0]).toBe("/api/messages?requestId=before");
  });

  it("reconciles a dropped response after commit and deduplicates retry, photo and draft", async () => {
    const cookie = await openTestSession();
    const headers = { ...readHeaders(cookie), "sec-fetch-site": "same-origin" };
    const form = new FormData();
    form.set("image", new File([new Uint8Array([255, 216, 255])], "photo.jpg"));
    const counts = () => sql("select (select count(*) from images)::int as images, count(*)::int as drafts from expenses");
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
    expect(result.messages[1].expenseId).toBeTruthy();
    expect((await sendChatTurn(form, "after")).messages).toEqual(result.messages);
    expect(await counts()).toEqual([{ images: Number(before.images) + 1, drafts: Number(before.drafts) + 1 }]);
    const other = await GET(new Request("http://local/api/messages?requestId=after", {
      headers: readHeaders(await openTestSession("Joel")),
    }));
    expect((await other.json()).messages).toEqual([]);
  });

  it("retains acknowledgement across a failed GET without another POST", async () => {
    const user = { role: "user", requestId: "confirmed" };
    const fetch = vi.fn().mockResolvedValueOnce(Response.json({ messages: [user], pending: true }))
      .mockRejectedValueOnce(new TypeError("Failed to fetch"))
      .mockResolvedValueOnce(Response.json({ messages: [user, { role: "assistant", requestId: "confirmed" }], pending: false }));
    vi.stubGlobal("fetch", fetch);
    expect((await sendChatTurn(new FormData(), "confirmed")).messages).toHaveLength(2);
    expect(fetch.mock.calls.filter(([, init]) => init.method === "POST")).toHaveLength(1);
  });

  it("treats gateway and browser timeouts as transient so a late reply is not a failure", () => {
    expect(isTransientChatFailure(new ApiClientError("Gateway Timeout", 504))).toBe(true);
    expect(isTransientChatFailure(new ApiClientError("Request failed (502)", 502))).toBe(true);
    expect(isTransientChatFailure(new Error("The request timed out."))).toBe(true);
    expect(isTransientChatFailure(new Error("Failed to fetch"))).toBe(true);
    expect(isTransientChatFailure(new ApiClientError("Message is too long", 400))).toBe(false);
    expect(isTransientChatFailure(new Error("Pick a display name first"))).toBe(false);
  });
});
