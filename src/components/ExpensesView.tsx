"use client";

import { useMemo, useRef, useState, type FormEvent } from "react";
import type { ExpenseStatus } from "@/lib/contract";
import { apiJson } from "./api";
import { isTransientChatFailure, waitForChatReply, type ChatApiResult } from "./chat-wait";
import { ExpenseCard } from "./ExpenseCard";
import { prepareReceiptPhoto } from "./photo";
import { TrackerTokenPanel } from "./TrackerTokenPanel";
import { useTrip } from "./TripProvider";

type FilterKey = "all" | "drafts" | "confirmed" | "failed" | "discarded";

const FILTERS: { key: FilterKey; label: string }[] = [
  { key: "all", label: "All" },
  { key: "drafts", label: "Drafts" },
  { key: "confirmed", label: "Logged" },
  { key: "failed", label: "Delivery issues" },
  { key: "discarded", label: "Discarded" },
];

function matchesFilter(status: ExpenseStatus, filter: FilterKey): boolean {
  switch (filter) {
    case "all":
      return true;
    case "drafts":
      return status === "draft";
    case "confirmed":
      return status !== "draft" && status !== "discarded";
    case "failed":
      return status === "failed";
    case "discarded":
      return status === "discarded";
  }
}

function ExpenseEntry({ onDraft }: { onDraft: () => void }) {
  const { requireMember, refresh, refreshExpenses, showToast } = useTrip();
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const [preparing, setPreparing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);

  const send = async (photo?: File | null) => {
    if (sending || preparing) return;
    if (!requireMember()) return;
    const trimmed = text.trim();
    if (!trimmed && !photo) return;
    if (/vpt_/i.test(trimmed)) {
      setError("Use Connect below to save a tracker token. Keep tokens out of expense notes.");
      return;
    }
    setSending(true);
    setError(null);
    try {
      const form = new FormData();
      if (trimmed) form.append("text", trimmed);
      if (photo) form.append("image", photo, photo.name);
      form.append("timeZone", Intl.DateTimeFormat().resolvedOptions().timeZone);
      let res: ChatApiResult;
      try {
        res = await apiJson<ChatApiResult>("/api/messages", {
          method: "POST",
          body: form,
        });
      } catch (err) {
        if (!isTransientChatFailure(err)) throw err;
        res = { messages: [], pending: true };
      }
      if (res.pending || !res.messages.some((message) => message.role === "assistant")) {
        const acceptedId = res.messages[0]?.id ?? null;
        res = await waitForChatReply(acceptedId);
      }
      setText("");
      await refreshExpenses();
      void refresh();
      const draftId = [...res.messages].reverse().find((m) => m.expenseId)?.expenseId;
      if (draftId) {
        onDraft();
        showToast("Draft ready for review in Nippon HQ.");
        window.setTimeout(() => {
          document.getElementById(`expense-${draftId}`)?.scrollIntoView({ behavior: "smooth", block: "nearest" });
        }, 80);
      } else {
        showToast("Note sent to chat.");
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not send.");
    } finally {
      setSending(false);
    }
  };

  const onPhoto = async (file: File | null) => {
    if (!file) return;
    setPreparing(true);
    setError(null);
    try {
      const prepared = await prepareReceiptPhoto(file);
      await send(prepared);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not read that photo.");
    } finally {
      setPreparing(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  };

  return (
    <form
      onSubmit={(e: FormEvent) => {
        e.preventDefault();
        void send();
      }}
      className="mt-3 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-3"
    >
      <label htmlFor="expense-note" className="sr-only">
        Expense note
      </label>
      <div className="flex items-end gap-2">
        <input
          ref={fileRef}
          type="file"
          accept="image/*"
          className="hidden"
          onChange={(e) => void onPhoto(e.target.files?.[0] ?? null)}
        />
        <button
          type="button"
          disabled={sending || preparing}
          onClick={() => fileRef.current?.click()}
          aria-label="Add a receipt photo"
          className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-[var(--border)] bg-[var(--bg)] text-[var(--ink)] disabled:opacity-50"
        >
          {preparing ? (
            <span className="h-4 w-4 animate-spin rounded-full border-2 border-[var(--ink-muted)] border-t-transparent" />
          ) : (
            <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z" />
              <circle cx="12" cy="13" r="4" />
            </svg>
          )}
        </button>
        <textarea
          id="expense-note"
          rows={2}
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="I covered ¥9,600 for ramen"
          className="min-h-[44px] min-w-0 flex-1 resize-none rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3 py-2.5 text-base text-[var(--ink)]"
        />
        <button
          type="submit"
          disabled={sending || preparing || !text.trim()}
          className="inline-flex min-h-[44px] shrink-0 items-center rounded-xl bg-[var(--tokyo)] px-3 text-sm font-semibold text-white disabled:opacity-40"
        >
          {sending ? "…" : "Draft"}
        </button>
      </div>
      {error ? (
        <p role="alert" className="mt-2 text-xs text-[var(--danger)]">
          {error}
        </p>
      ) : null}
    </form>
  );
}

export function ExpensesView() {
  const { expenses, loading, expensesError, refreshExpenses } = useTrip();
  const [filter, setFilter] = useState<FilterKey>("all");

  const filtered = useMemo(
    () => expenses.filter((exp) => matchesFilter(exp.status, filter)),
    [expenses, filter],
  );

  const summary = useMemo(() => {
    let draftCount = 0;
    let confirmedJpy = 0;
    let confirmedUsd = 0;
    let confirmedCount = 0;
    for (const exp of expenses) {
      if (exp.status === "draft") draftCount += 1;
      if (matchesFilter(exp.status, "confirmed")) {
        confirmedCount += 1;
        confirmedJpy += exp.payload.totalJpy;
        confirmedUsd += exp.payload.totalUsd;
      }
    }
    return { draftCount, confirmedCount, confirmedJpy, confirmedUsd };
  }, [expenses]);

  return (
    <main className="flex-1 safe-x pt-4 pb-10">
      <div>
        <h1 className="text-xl font-extrabold tracking-tight text-[var(--ink)]">Expenses</h1>
      </div>

      <ExpenseEntry onDraft={() => setFilter("all")} />

      <TrackerTokenPanel />

      <div className="mt-3 grid grid-cols-2 gap-2.5">
        <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-3.5">
          <p className="text-[11px] font-bold uppercase tracking-wider text-[var(--ink-muted)]">
            Local drafts
          </p>
          <p className="mt-1 text-2xl font-extrabold tabular-nums text-[var(--ink)]">
            {summary.draftCount}
          </p>
        </div>
        <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-3.5">
          <p className="text-[11px] font-bold uppercase tracking-wider text-[var(--ink-muted)]">
            Logged here ({summary.confirmedCount})
          </p>
          <p className="mt-1 text-xl font-extrabold tabular-nums text-[var(--ink)]">
            ¥{summary.confirmedJpy.toLocaleString("en-US")}
          </p>
          <p className="text-xs font-semibold tabular-nums text-[var(--ink-muted)]">
            ${summary.confirmedUsd.toFixed(2)}
          </p>
        </div>
      </div>

      <div className="mt-3.5 flex flex-wrap gap-1.5">
        {FILTERS.map((f) => {
          const active = filter === f.key;
          return (
            <button
              key={f.key}
              type="button"
              aria-pressed={active}
              onClick={() => setFilter(f.key)}
              className={`min-h-[44px] shrink-0 rounded-full border px-3.5 text-xs font-bold transition active:scale-95 ${
                active
                  ? "border-transparent bg-[var(--ink)] text-[var(--bg)]"
                  : "border-[var(--border)] bg-[var(--surface)] text-[var(--ink)]"
              }`}
            >
              {f.label}
            </button>
          );
        })}
      </div>

      {loading && expenses.length === 0 ? (
        <div className="mt-4 space-y-3" aria-busy="true">
          {Array.from({ length: 2 }).map((_, i) => (
            <div key={i} className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4">
              <div className="h-4 w-28 animate-pulse rounded bg-[var(--border)]" />
              <div className="mt-2 h-6 w-48 animate-pulse rounded bg-[var(--border)]" />
              <div className="mt-3 h-11 w-full animate-pulse rounded-xl bg-[var(--border)]" />
            </div>
          ))}
        </div>
      ) : expensesError && expenses.length === 0 ? (
        <div
          role="alert"
          className="mt-4 rounded-2xl border border-[var(--danger)]/30 bg-[var(--danger-bg)] p-4 text-sm text-[var(--danger)]"
        >
          <p className="font-bold">Could not load expenses</p>
          <p className="mt-1 text-xs">{expensesError}</p>
          <button
            type="button"
            onClick={() => void refreshExpenses()}
            className="mt-3 min-h-[44px] rounded-xl border border-[var(--danger)]/40 px-4 text-xs font-bold"
          >
            Retry
          </button>
        </div>
      ) : filtered.length === 0 ? (
        <div className="mt-4 rounded-3xl border border-dashed border-[var(--border-strong)] bg-[var(--surface)] px-5 py-8 text-center">
          <p className="text-base font-bold text-[var(--ink)]">
            {filter === "all" ? "No expenses yet" : filter === "failed" ? "No delivery issues" : filter === "drafts" ? "No drafts" : filter === "confirmed" ? "No logged expenses" : "No discarded expenses"}
          </p>
          {filter !== "all" ? (
            <button
              type="button"
              onClick={() => setFilter("all")}
              className="mt-4 min-h-[44px] rounded-xl border border-[var(--border)] bg-[var(--bg)] px-4 text-sm font-semibold text-[var(--ink)]"
            >
              Show all
            </button>
          ) : null}
        </div>
      ) : (
        <div className="mt-4 space-y-3">
          {filtered.map((expense) => (
            <div key={expense.id} id={`expense-${expense.id}`} className="scroll-mt-2">
              <ExpenseCard expense={expense} />
            </div>
          ))}
        </div>
      )}
    </main>
  );
}
