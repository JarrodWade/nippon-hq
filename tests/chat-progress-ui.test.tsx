import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Bootstrap, ChatMessage } from "../src/lib/contract";
import {
  normalizeChatProgress,
  pendingStatusCopy,
  sendChatTurn,
  type ChatProgress,
} from "../src/components/chat-wait";

const sampleBootstrap: Bootstrap = {
  trip: {
    name: "Japan February",
    month: 2,
    windowNote: "",
    startDate: "2027-02-11",
    endDate: "2027-02-23",
  },
  me: { id: "m-jarrod", name: "Jarrod", photoUrl: null },
  members: [{ id: "m-jarrod", name: "Jarrod", photoUrl: null }],
  cities: [],
  stays: [],
  ideas: [],
  flights: [],
  trains: [],
  documents: [],
  unmatchedMail: [],
  pendingMail: [],
  forwardingAddress: null,
  memberEmail: null,
  memberEmailVerified: false,
  status: { tracker: "live", llm: "live", google: "off", legacyTrackerToken: false },
};

let activeBootstrap: Bootstrap = sampleBootstrap;

const sampleMessages: ChatMessage[] = [
  {
    id: "msg-1",
    role: "assistant",
    author: null,
    text: "## Sapporo plan\n\n- **Soup Curry Garaku** for lunch\n- Check the forecast before Odori Park",
    imageUrl: null,
    expenseId: "exp-1",
    actions: [],
    isDemo: false,
    createdAt: "2027-02-11T09:00:00.000Z",
  },
  {
    id: "msg-2",
    requestId: "req-progress-1",
    role: "user",
    author: { id: "m-jarrod", name: "Jarrod", photoUrl: null },
    text: "Check Sapporo weather and add Moerenuma Park to day 2",
    imageUrl: null,
    expenseId: null,
    actions: [],
    isDemo: false,
    createdAt: "2027-02-11T09:01:00.000Z",
  },
];

vi.mock("next/navigation", () => ({
  useParams: () => ({ tripId: "trip-japan-feb" }),
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  usePathname: () => "/trips/trip-japan-feb/chat",
  useSearchParams: () => new URLSearchParams(),
}));

vi.mock("../src/components/TripProvider", () => ({
  useTrip: () => ({
    bootstrap: activeBootstrap,
    expenses: [
      {
        id: "exp-1",
        status: "logged",
        payload: {
          schema: "nippon-hq.expense.v1",
          id: "exp-1",
          trip: "Japan February",
          description: "Soup Curry Garaku",
          merchant: { name: "Garaku", originalName: "GARAKU" },
          date: "2027-02-11",
          paidBy: "Jarrod",
          participants: ["Jarrod"],
          splits: [{ name: "Jarrod", jpy: 1850, usd: 12.1 }],
          lineItems: [],
          taxJpy: 0,
          totalJpy: 1850,
          totalUsd: 12.1,
          fx: { rate: 153, source: "test", asOf: "2027-02-11", isFallback: false },
          notes: "",
          submittedBy: "Jarrod",
          createdAt: "2027-02-11T09:00:00.000Z",
        },
        error: null,
      },
    ],
    loading: false,
    error: null,
    refresh: vi.fn(),
    requireMember: () => true,
    showToast: vi.fn(),
    undoChange: vi.fn(),
  }),
}));

import { ChatView } from "../src/components/ChatView";

afterEach(() => {
  activeBootstrap = sampleBootstrap;
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("chat progress label helpers", () => {
  it("accepts only the two verified labels and falls back to null for anything else", () => {
    expect(normalizeChatProgress({ requestId: "r1", label: "Checking weather" })).toEqual({
      requestId: "r1",
      label: "Checking weather",
    });
    expect(normalizeChatProgress({ requestId: "r1", label: "Trip updated" })).toEqual({
      requestId: "r1",
      label: "Trip updated",
    });
    expect(normalizeChatProgress(null)).toBeNull();
    expect(normalizeChatProgress(undefined)).toBeNull();
    expect(normalizeChatProgress({ requestId: "", label: "Checking weather" })).toBeNull();
    expect(normalizeChatProgress({ requestId: "r1", label: "Streaming…" })).toBeNull();
    expect(normalizeChatProgress({ requestId: "r1", label: "Private tool output" })).toBeNull();
  });

  it("maps null progress to the existing Thinking message and verified labels to their exact text", () => {
    expect(pendingStatusCopy(null)).toEqual({
      label: "Thinking…",
      sublabel: "考え中…",
    });
    expect(pendingStatusCopy({ requestId: "r1", label: "Checking weather" })).toEqual({
      label: "Checking weather",
      sublabel: "天気を確認中…",
    });
    expect(pendingStatusCopy({ requestId: "r1", label: "Trip updated" })).toEqual({
      label: "Trip updated",
      sublabel: "予定を更新しました",
    });
  });

  it("reports progress transitions across GET /api/messages polls in sendChatTurn", async () => {
    vi.useFakeTimers();
    const requestId = "req-poll-1";
    const userMsg: ChatMessage = { ...sampleMessages[1]!, requestId };
    const assistantMsg: ChatMessage = {
      id: "msg-3",
      requestId,
      role: "assistant",
      author: null,
      text: "Done! Added Moerenuma Park.",
      imageUrl: null,
      expenseId: null,
      actions: [],
      isDemo: false,
      createdAt: "2027-02-11T09:01:10.000Z",
    };

    const pollPayloads = [
      { messages: [userMsg], pending: true, progress: { requestId, label: "Checking weather" } },
      { messages: [userMsg], pending: true, progress: null },
      { messages: [userMsg], pending: true, progress: { requestId, label: "Trip updated" } },
      { messages: [userMsg, assistantMsg], pending: false, progress: null },
    ];
    let pollIndex = 0;

    vi.stubGlobal("fetch", async (_url: string, init?: RequestInit) => {
      if (init?.method === "POST") {
        return new Response(JSON.stringify({ messages: [userMsg], pending: true }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      const next = pollPayloads[Math.min(pollIndex++, pollPayloads.length - 1)]!;
      return new Response(JSON.stringify(next), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    });

    const seen: (ChatProgress | null)[] = [];
    const form = new FormData();
    form.set("text", userMsg.text);

    const promise = sendChatTurn(
      form,
      requestId,
      undefined,
      (progress) => seen.push(progress),
    );
    await vi.runAllTimersAsync();
    const result = await promise;

    expect(seen).toEqual([
      { requestId, label: "Checking weather" },
      null,
      { requestId, label: "Trip updated" },
      null,
    ]);
    expect(result.pending).toBe(false);
    expect(result.messages).toHaveLength(2);
  });
});

describe("ChatView pending progress rendering", () => {
  it("shows the existing Thinking message when pending with progress null while preserving trip header, Markdown, and train-stop chip", () => {
    const html = renderToStaticMarkup(
      React.createElement(ChatView, {
        initialMessages: sampleMessages,
        initialPending: true,
        initialProgress: null,
      }),
    );

    expect(html).toContain("Japan February chat");
    expect(html).toContain("Sapporo plan");
    expect(html).toContain("<strong");
    expect(html).toContain("Soup Curry Garaku");
    expect(html).toContain(">EX<");
    expect(html).toContain("Thinking…");
    expect(html).toContain("考え中…");
    expect(html).not.toContain("Checking weather");
    expect(html).not.toContain("Trip updated");
  });

  it("shows Checking weather instead of Thinking… when weather progress is active", () => {
    const html = renderToStaticMarkup(
      React.createElement(ChatView, {
        initialMessages: sampleMessages,
        initialPending: true,
        initialProgress: { requestId: "req-progress-1", label: "Checking weather" },
      }),
    );

    expect(html).toContain("Checking weather");
    expect(html).not.toContain("Thinking…");
  });

  it("shows Trip updated instead of Thinking… when trip update progress is active", () => {
    const html = renderToStaticMarkup(
      React.createElement(ChatView, {
        initialMessages: sampleMessages,
        initialPending: true,
        initialProgress: { requestId: "req-progress-1", label: "Trip updated" },
      }),
    );

    expect(html).toContain("Trip updated");
    expect(html).not.toContain("Thinking…");
  });

  it("does not show a pending progress bubble when not awaiting a reply", () => {
    const html = renderToStaticMarkup(
      React.createElement(ChatView, {
        initialMessages: sampleMessages,
        initialPending: false,
        initialProgress: { requestId: "req-progress-1", label: "Trip updated" },
      }),
    );

    expect(html).not.toContain("Thinking…");
    expect(html).not.toContain("Checking weather");
    expect(html).not.toContain("Trip updated");
  });

  it("renders the Sharaku bot avatar on assistant messages and Thinking bubble, and shows Archived badge for past trips", () => {
    const activeHtml = renderToStaticMarkup(
      React.createElement(ChatView, {
        initialMessages: sampleMessages,
        initialPending: true,
        initialProgress: null,
      }),
    );

    const avatarMatches = activeHtml.match(/\/images\/yooo-avatar\.jpg/g) ?? [];
    // Header (1) + assistant message (1) + Thinking bubble (1)
    expect(avatarMatches.length).toBeGreaterThanOrEqual(3);
    expect(activeHtml).not.toContain(">Archived<");

    activeBootstrap = {
      ...sampleBootstrap,
      trip: {
        ...sampleBootstrap.trip,
        name: "Autumn Kyoto",
        startDate: "2025-10-01",
        endDate: "2025-10-12",
      },
    };
    const pastHtml = renderToStaticMarkup(
      React.createElement(ChatView, {
        initialMessages: sampleMessages,
        initialPending: false,
      }),
    );
    expect(pastHtml).toContain("Autumn Kyoto chat");
    expect(pastHtml).toContain(">Archived<");
    expect(pastHtml).toContain("Ask about this archived trip");
  });
});
