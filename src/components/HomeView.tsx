"use client";

import Link from "next/link";
import { useState } from "react";
import type { ChatAction, ChatMessage } from "@/lib/contract";
import { apiJson } from "./api";
import { ChatComposer } from "./ChatComposer";
import { ExpenseCard } from "./ExpenseCard";
import { ItineraryView } from "./ItineraryView";
import { SafeLinkedText } from "./StationBadge";
import { SafariHomeScreenHint } from "./TripShell";
import { useTrip } from "./TripProvider";
import { WeatherWidget } from "./WeatherWidget";

export function HomeView() {
  const { refresh, showToast } = useTrip();
  const [latestReply, setLatestReply] = useState<ChatMessage | null>(null);
  const [doneActions, setDoneActions] = useState<Record<string, string>>({});

  const runAction = async (action: ChatAction) => {
    const key = `${action.kind}:${action.itemId}`;
    try {
      if (action.kind === "restore") {
        await apiJson(`/api/items/${encodeURIComponent(action.itemId)}/restore`, {
          method: "POST",
        });
        setDoneActions((prev) => ({ ...prev, [key]: "Restored" }));
        showToast("Restored itinerary stop");
      } else if (action.kind === "undo-add") {
        await apiJson(`/api/items/${encodeURIComponent(action.itemId)}`, {
          method: "DELETE",
        });
        setDoneActions((prev) => ({ ...prev, [key]: "Removed" }));
        showToast("Undid itinerary addition");
      }
      void refresh();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Could not undo action.", {
        tone: "error",
      });
    }
  };

  return (
    <>
      <main className="flex-1 safe-x pt-4 pb-28">
        <SafariHomeScreenHint />
        <WeatherWidget />

        {latestReply ? (
          <section
            aria-label="Latest assistant reply"
            className="mt-4 rounded-3xl border border-[var(--tokyo)]/35 bg-[var(--surface)] p-4 shadow-xs"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-[var(--tokyo)]" />
                <span className="text-xs font-bold text-[var(--ink)]">Assistant reply</span>
                {latestReply.isDemo ? (
                  <span className="rounded-full border border-[var(--border)] bg-[var(--bg)] px-2 py-0.5 text-[10px] font-bold text-[var(--ink-muted)]">
                    Demo
                  </span>
                ) : null}
              </div>
              <div className="flex items-center gap-2">
                <Link
                  href="/chat"
                  className="inline-flex min-h-[36px] items-center rounded-full bg-[var(--bg)] px-3 text-xs font-bold text-[var(--osaka)]"
                >
                  Open chat →
                </Link>
                <button
                  type="button"
                  onClick={() => setLatestReply(null)}
                  aria-label="Dismiss reply preview"
                  className="inline-flex h-9 w-9 items-center justify-center rounded-full text-[var(--ink-muted)]"
                >
                  ×
                </button>
              </div>
            </div>

            <p className="mt-2 text-sm leading-relaxed text-[var(--ink)] whitespace-pre-wrap break-words">
              <SafeLinkedText text={latestReply.text} />
            </p>

            {latestReply.actions.length > 0 ? (
              <div className="mt-2.5 flex flex-wrap gap-2">
                {latestReply.actions.map((action) => {
                  const key = `${action.kind}:${action.itemId}`;
                  const done = doneActions[key];
                  return (
                    <button
                      key={key}
                      type="button"
                      disabled={Boolean(done)}
                      onClick={() => void runAction(action)}
                      className="min-h-[40px] rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3.5 text-xs font-bold text-[var(--ink)] disabled:opacity-50"
                    >
                      {done ?? action.label}
                    </button>
                  );
                })}
              </div>
            ) : null}

            {latestReply.expenseId ? (
              <div className="mt-3">
                <ExpenseCard expenseId={latestReply.expenseId} />
              </div>
            ) : null}
          </section>
        ) : null}

        <ItineraryView />
      </main>

      <ChatComposer
        onSent={(messages) => {
          const reply = [...messages].reverse().find((m) => m.role === "assistant") ?? null;
          if (reply) setLatestReply(reply);
        }}
      />
    </>
  );
}
