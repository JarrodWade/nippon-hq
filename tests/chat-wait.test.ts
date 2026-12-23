import { describe, expect, it } from "vitest";
import { ApiClientError } from "../src/components/api";
import { isTransientChatFailure } from "../src/components/chat-wait";
import { chatReplyPending } from "../src/lib/store";
import type { ChatMessage } from "../src/lib/contract";

function message(role: "user" | "assistant"): ChatMessage {
  return {
    id: role,
    author: role === "user" ? { id: "m-jarrod", name: "Jarrod" } : null,
    role,
    text: "hi",
    imageUrl: null,
    expenseId: null,
    actions: [],
    isDemo: false,
    createdAt: "2026-12-23T00:00:00.000Z",
  };
}

describe("chat wait helpers", () => {
  it("treats a user message with no reply yet as pending", () => {
    expect(chatReplyPending(message("user"))).toBe(true);
    expect(chatReplyPending(message("assistant"))).toBe(false);
    expect(chatReplyPending(null)).toBe(false);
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
