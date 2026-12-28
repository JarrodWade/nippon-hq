"use client";

import { useParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import type { ExpenseStatus } from "@/lib/contract";
import { expenseCurrency, type ExpenseCurrency } from "@/lib/money";
import { trackerTripUrl } from "@/lib/tracker-copy";
import { apiJson } from "./api";
import { submitExpenseDraft } from "./expense-draft";
import { ExpenseCard } from "./ExpenseCard";
import { ExpenseSummaryCard, type ExpenseSummaryFilter } from "./ExpenseSummaryCard";
import { isExpenseSummary, type ExpenseSummary, type ExpenseSummaryResponse } from "./expense-summary";
import { KobanCoinIcon, ShinkansenProgressBar } from "./icons/JapanUIElements";
import { prepareReceiptPhoto } from "./photo";
import { TrackerTokenPanel } from "./TrackerTokenPanel";
import { useTrip } from "./TripProvider";

type FilterKey = "all" | "drafts" | "confirmed" | "failed" | "discarded";

const KOBAN_PROVERBS = [
  "金運アップ · Good fortune on the tab!",
  "割り勘 · Split fair, eat well",
  "ごちそうさま · Worth every yen",
  "お会計 · Check, please!",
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

function ExpenseEntry({ currency, onDraft }: { currency: ExpenseCurrency; onDraft: () => void }) {
  const { requireMember, refreshExpenses, upsertExpenseLocal, showToast } = useTrip();
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const [preparing, setPreparing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [retry, setRetry] = useState<{ id: string; text: string; photo?: File | null } | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);

  const send = async (photo?: File | null) => {
    if (sending || preparing) return;
    if (!requireMember()) return;
    const trimmed = text.trim();
    if (!trimmed && !photo) return;
    if (/vpt_/i.test(trimmed)) {
      setError("Keep tracker tokens out of expense notes.");
      return;
    }
    setSending(true);
    setError(null);
    try {
      const form = new FormData();
      form.set("currency", currency);
      if (trimmed) form.append("text", trimmed);
      if (photo) form.append("image", photo, photo.name);
      form.append("timeZone", Intl.DateTimeFormat().resolvedOptions().timeZone);
      const id = retry?.text === trimmed && retry.photo === photo ? retry.id : crypto.randomUUID();
      setRetry({ id, text: trimmed, photo });
      const res = await submitExpenseDraft(form, id);
      setRetry(null);
      setText("");
      upsertExpenseLocal(res.expense);
      await refreshExpenses();
      onDraft();
      showToast(res.notice ?? "Draft ready for review in Nippon HQ.");
      window.setTimeout(() => {
        document.getElementById(`expense-${res.expense.id}`)?.scrollIntoView({ behavior: "smooth", block: "nearest" });
      }, 80);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not draft that expense.");
    } finally {
      setSending(false);
    }
  };

  const onPhoto = async (file: File | null) => {
    if (!file) return;
    setPreparing(true);
    setError(null);
    let prepared: File;
    try {
      prepared = await prepareReceiptPhoto(file);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not read that photo.");
      setPreparing(false);
      if (fileRef.current) fileRef.current.value = "";
      return;
    }
    setPreparing(false);
    if (fileRef.current) fileRef.current.value = "";
    await send(prepared);
  };

  return (
    <form
      onSubmit={(e: FormEvent) => {
        e.preventDefault();
        void send();
      }}
      className="mt-3 rounded-[20px] border border-[var(--border)] bg-[var(--surface)] p-2"
    >
      <p className="px-2 pb-1 text-xs text-[var(--ink-muted)]">
        Everyone on this trip can see drafts and receipt photos.
      </p>
      <label htmlFor="expense-note" className="sr-only">
        Expense note
      </label>
      <div className="flex items-center gap-2">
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
          className="inline-flex size-11 shrink-0 items-center justify-center rounded-full border border-[var(--border)] bg-[var(--bg)] text-[var(--ink-secondary)] transition active:scale-95 disabled:opacity-50"
        >
          {preparing ? (
            <span className="h-4 w-4 animate-spin rounded-full border-2 border-[var(--ink-muted)] border-t-transparent" />
          ) : (
            <svg viewBox="0 0 24 24" className="h-4.5 w-4.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z" />
              <circle cx="12" cy="13" r="4" />
            </svg>
          )}
        </button>
        <textarea
          id="expense-note"
          rows={1}
          value={text}
          onChange={(e) => setText(e.target.value)}
          aria-label={`Expense note in ${currency}`}
          placeholder={currency === "USD" ? "$123.45 for gas" : "¥900 ramen"}
          className="apple-form-control min-h-11 min-w-0 flex-1 resize-none bg-transparent px-1 py-2 text-base leading-snug text-[var(--ink)] placeholder:text-[var(--ink-muted)] focus:outline-none"
        />
        <button
          type="submit"
          disabled={sending || preparing || !text.trim()}
          className="inline-flex min-h-11 shrink-0 items-center rounded-full bg-[var(--tokyo)] px-4 text-sm font-bold text-black transition active:scale-95 disabled:opacity-40"
        >
          {sending ? "…" : "Draft"}
        </button>
      </div>
      {error ? (
        <p role="alert" className="mt-2 px-2 pb-1 text-xs text-[var(--danger)]">
          {error}
          {retry?.photo && retry.text === text.trim() ? (
            <button type="button" disabled={sending || preparing} onClick={() => void send(retry?.photo)}
              className="ml-2 underline">Retry receipt</button>
          ) : null}
        </p>
      ) : null}
    </form>
  );
}

export function ExpensesView({
  summaryOverride,
}: {
  summaryOverride?: ExpenseSummary;
} = {}) {
  const { bootstrap, expenses, loading, expensesError, refreshExpenses, showToast } = useTrip();
  const { tripId } = useParams<{ tripId: string }>();
  const currency = expenseCurrency(bootstrap?.trip);
  const trackerUrl = trackerTripUrl(tripId);
  const [filter, setFilter] = useState<FilterKey>("all");
  const [kobanSpinning, setKobanSpinning] = useState(false);
  const proverbIdxRef = useRef(0);
  const [liveSummary, setLiveSummary] = useState<ExpenseSummary | null>(null);
  const [summaryError, setSummaryError] = useState<string | null>(null);
  const [summaryLoading, setSummaryLoading] = useState(!summaryOverride);
  const scrolledHashRef = useRef<string | null>(null);

  useEffect(() => {
    if (expenses.length === 0) return;
    const hash = window.location.hash;
    if (!hash.startsWith("#expense-") || scrolledHashRef.current === hash) return;
    const target = document.getElementById(hash.slice(1));
    if (target) {
      scrolledHashRef.current = hash;
      target.scrollIntoView({ behavior: "smooth", block: "nearest" });
    }
  }, [expenses]);

  const loadSummary = useCallback(async () => {
    if (summaryOverride) return;
    try {
      const data = await apiJson<ExpenseSummaryResponse>("/api/expenses/summary");
      if (!isExpenseSummary(data.summary)) {
        throw new Error("Could not load expense summary.");
      }
      setLiveSummary(data.summary);
      setSummaryError(null);
    } catch (err) {
      setSummaryError(err instanceof Error ? err.message : "Could not load expense summary.");
    } finally {
      setSummaryLoading(false);
    }
  }, [summaryOverride]);

  useEffect(() => {
    void loadSummary();
  }, [loadSummary, expenses]);

  const summaryData = summaryOverride ?? liveSummary;

  const toggleSummaryFilter = (next: ExpenseSummaryFilter) => {
    setFilter((current) => (current === next ? "all" : next));
  };

  const flipKoban = () => {
    setKobanSpinning(false);
    window.requestAnimationFrame(() => setKobanSpinning(true));
    const line = KOBAN_PROVERBS[proverbIdxRef.current % KOBAN_PROVERBS.length]!;
    proverbIdxRef.current += 1;
    showToast(currency === "USD" ? line.replace("yen", "cent") : line);
  };

  const filtered = useMemo(
    () => expenses.filter((exp) => matchesFilter(exp.status, filter)),
    [expenses, filter],
  );

  const visibleSentCount = useMemo(
    () => filtered.filter((exp) => exp.status === "sent").length,
    [filtered],
  );

  const listCounts = useMemo(() => {
    let draftCount = 0;
    let confirmedCount = 0;
    let failedCount = 0;
    let discardedCount = 0;
    for (const exp of expenses) {
      if (exp.status === "draft") draftCount += 1;
      if (exp.status === "failed") failedCount += 1;
      if (exp.status === "discarded") discardedCount += 1;
      if (matchesFilter(exp.status, "confirmed")) {
        confirmedCount += 1;
      }
    }
    return { draftCount, confirmedCount, failedCount, discardedCount };
  }, [expenses]);

  const filterItems = useMemo(() => {
    const items: { key: FilterKey; label: string; count?: number }[] = [
      { key: "all", label: "All" },
      { key: "drafts", label: "Drafts", count: listCounts.draftCount > 0 ? listCounts.draftCount : undefined },
      { key: "confirmed", label: "Logged", count: listCounts.confirmedCount > 0 ? listCounts.confirmedCount : undefined },
    ];
    if (listCounts.failedCount > 0 || filter === "failed") {
      items.push({ key: "failed", label: "Issues", count: listCounts.failedCount > 0 ? listCounts.failedCount : undefined });
    }
    if (listCounts.discardedCount > 0 || filter === "discarded") {
      items.push({ key: "discarded", label: "Discarded", count: listCounts.discardedCount > 0 ? listCounts.discardedCount : undefined });
    }
    return items;
  }, [listCounts, filter]);

  return (
    <main className="flex-1 safe-x pt-4 pb-10">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-baseline gap-2">
          <h1 className="text-xl font-extrabold tracking-tight text-[var(--ink)]">Expenses</h1>
          <span className="text-xs font-medium tracking-wider text-[var(--ink-muted)]">お会計</span>
        </div>
        <button
          type="button"
          onClick={flipKoban}
          onAnimationEnd={() => setKobanSpinning(false)}
          aria-label="Flip lucky koban coin"
          title="金運アップ"
          className="inline-flex size-11 items-center justify-center rounded-full transition active:scale-90"
        >
          <KobanCoinIcon size={28} className={kobanSpinning ? "koban-spin" : ""} />
        </button>
      </div>

      {summaryData ? (
        <ExpenseSummaryCard
          currency={currency}
          summary={summaryData}
          activeFilter={filter}
          onSelectFilter={toggleSummaryFilter}
        />
      ) : summaryError ? (
        <div
          role="alert"
          className="mt-3 rounded-2xl border border-[var(--danger)]/30 bg-[var(--danger-bg)] p-4 text-sm text-[var(--danger)]"
        >
          <p className="font-bold">Could not load expense summary</p>
          {!/^Could not load expense(?: summary|s)\.?$/i.test(summaryError) && <p className="mt-1 text-xs">{summaryError}</p>}
          <button
            type="button"
            onClick={() => {
              setSummaryError(null);
              setSummaryLoading(true);
              void loadSummary();
            }}
            className="mt-3 min-h-[44px] rounded-xl border border-[var(--danger)]/40 px-4 text-xs font-bold"
          >
            Retry
          </button>
        </div>
      ) : summaryLoading ? (
        <div className="mt-3 rounded-2xl border border-[var(--border)] bg-[var(--surface)] px-5 py-6">
          <ShinkansenProgressBar label="Loading expense summary…" />
        </div>
      ) : null}

      {currency ? (
        <ExpenseEntry key={currency} currency={currency} onDraft={() => setFilter("all")} />
      ) : bootstrap ? (
        <p role="status" className="mt-4 text-sm">Choose USD or JPY in Trip Settings to add expenses.</p>
      ) : null}

      {currency === "JPY" ? <TrackerTokenPanel /> : null}

      <div className="no-scrollbar mt-3.5 flex items-center gap-1.5 overflow-x-auto pb-0.5">
        {filterItems.map((f) => {
          const active = filter === f.key;
          return (
            <button
              key={f.key}
              type="button"
              aria-pressed={active}
              onClick={() => setFilter(f.key)}
              className={`inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-full border px-3.5 text-xs font-bold transition active:scale-95 ${
                active
                  ? "border-transparent bg-[var(--ink)] text-[var(--bg)]"
                  : "border-[var(--border)] bg-[var(--surface)] text-[var(--ink)]"
              }`}
            >
              <span>{f.label}</span>
              {f.count !== undefined ? (
                <span
                  className={`tabular-nums ${
                    active ? "text-[var(--bg)]/70" : "text-[var(--ink-muted)]"
                  }`}
                >
                  {f.count}
                </span>
              ) : null}
            </button>
          );
        })}
      </div>

      {loading && expenses.length === 0 ? (
        <div className="mt-5 rounded-2xl border border-[var(--border)] bg-[var(--surface)] px-5 py-6">
          <ShinkansenProgressBar label="Loading expenses…" />
        </div>
      ) : expensesError && expenses.length === 0 ? (
        <div
          role="alert"
          className="mt-4 rounded-2xl border border-[var(--danger)]/30 bg-[var(--danger-bg)] p-4 text-sm text-[var(--danger)]"
        >
          <p className="font-bold">Could not load expenses</p>
          {expensesError !== "Could not load expenses." && <p className="mt-1 text-xs">{expensesError}</p>}
          <button
            type="button"
            onClick={() => void refreshExpenses()}
            className="mt-3 min-h-[44px] rounded-xl border border-[var(--danger)]/40 px-4 text-xs font-bold"
          >
            Retry
          </button>
        </div>
      ) : filtered.length === 0 ? (
        <div className="mt-4 flex flex-col items-center rounded-3xl border border-dashed border-[var(--border-strong)] bg-[var(--surface)] px-5 py-8 text-center">
          <KobanCoinIcon size={40} />
          <p className="mt-3 text-base font-bold text-[var(--ink)]">
            {filter === "all" ? "No expenses yet" : filter === "failed" ? "No delivery issues" : filter === "drafts" ? "No drafts" : filter === "confirmed" ? "No logged expenses" : "No discarded expenses"}
          </p>
          {filter === "all" ? (
            <p className="mt-1 text-xs text-[var(--ink-muted)]">
              Add a note or snap a receipt above
            </p>
          ) : (
            <button
              type="button"
              onClick={() => setFilter("all")}
              className="mt-4 min-h-[40px] rounded-full border border-[var(--border)] bg-[var(--bg)] px-4 text-xs font-semibold text-[var(--ink)]"
            >
              Show all
            </button>
          )}
        </div>
      ) : (
        <div className="mt-3.5 space-y-2.5">
          {visibleSentCount > 0 ? (
            <div
              role="status"
              className="flex items-center justify-between gap-2.5 rounded-2xl border border-[var(--success)]/25 bg-[var(--success-bg)]/55 px-3.5 py-2.5 text-xs leading-snug text-[var(--ink-secondary)]"
            >
              <div className="flex min-w-0 items-start gap-2">
                <span
                  aria-hidden="true"
                  className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--success)]"
                />
                <p className="min-w-0">
                  <span className="font-bold text-[var(--ink)]">
                    {visibleSentCount === 1 ? "Draft sent." : `${visibleSentCount} drafts sent.`}
                  </span>{" "}
                  In Payments → Paste from notes, choose who paid and check the split.
                </p>
              </div>
              {trackerUrl ? (
                <a
                  href={trackerUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex min-h-11 shrink-0 items-center whitespace-nowrap rounded-full border border-[var(--border)] bg-[var(--surface)] px-2.5 text-[11px] font-bold text-[var(--osaka)] transition active:scale-95"
                >
                  Open tracker ↗
                </a>
              ) : null}
            </div>
          ) : null}
          {filtered.map((expense) => (
            <div key={expense.id} id={`expense-${expense.id}`} className="scroll-mt-2">
              <ExpenseCard expense={expense} showSentHint={false} />
            </div>
          ))}
        </div>
      )}
    </main>
  );
}
