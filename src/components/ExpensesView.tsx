"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import type { ExpenseStatus } from "@/lib/contract";
import { ExpenseCard } from "./ExpenseCard";
import { useTrip } from "./TripProvider";

type FilterKey = "all" | "drafts" | "confirmed" | "failed" | "discarded";

const FILTERS: { key: FilterKey; label: string }[] = [
  { key: "all", label: "All" },
  { key: "drafts", label: "Drafts" },
  { key: "confirmed", label: "Confirmed" },
  { key: "failed", label: "Failed" },
  { key: "discarded", label: "Discarded" },
];

function matchesFilter(status: ExpenseStatus, filter: FilterKey): boolean {
  switch (filter) {
    case "all":
      return true;
    case "drafts":
      return status === "draft" || status === "sending";
    case "confirmed":
      return status === "sent" || status === "logged";
    case "failed":
      return status === "failed";
    case "discarded":
      return status === "discarded";
  }
}

export function ExpensesView() {
  const { bootstrap, expenses, loading, expensesError, refreshExpenses } = useTrip();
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
      if (exp.status === "draft" || exp.status === "failed") draftCount += 1;
      if (exp.status === "sent" || exp.status === "logged") {
        confirmedCount += 1;
        confirmedJpy += exp.payload.totalJpy;
        confirmedUsd += exp.payload.totalUsd;
      }
    }
    return { draftCount, confirmedCount, confirmedJpy, confirmedUsd };
  }, [expenses]);

  return (
    <main className="flex-1 safe-x pt-4 pb-10">
      <div className="flex items-start justify-between gap-2">
        <div>
          <h1 className="text-xl font-extrabold tracking-tight text-[var(--ink)]">Expenses</h1>
          <p className="mt-0.5 text-xs text-[var(--ink-muted)]">
            Draft from Chat notes or receipt photos, review splits, then Confirm.
          </p>
        </div>
        <Link
          href="/chat"
          className="inline-flex min-h-[44px] shrink-0 items-center rounded-full bg-[var(--ink)] px-3.5 text-xs font-bold text-[var(--bg)] active:scale-95"
        >
          + New in Chat
        </Link>
      </div>

      {bootstrap?.status.tracker === "test" ? (
        <div className="mt-3 rounded-2xl border border-[var(--amber-border)] bg-[var(--amber-bg)] px-3.5 py-2.5 text-xs font-medium text-[var(--amber-ink)]">
          Tracker test mode — confirming logs expenses locally here instead of sending to an external tracker.
        </div>
      ) : null}

      <div className="mt-3 grid grid-cols-2 gap-2.5">
        <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-3.5">
          <p className="text-[11px] font-bold uppercase tracking-wider text-[var(--ink-muted)]">
            Needs review
          </p>
          <p className="mt-1 text-2xl font-extrabold tabular-nums text-[var(--ink)]">
            {summary.draftCount}
          </p>
        </div>
        <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-3.5">
          <p className="text-[11px] font-bold uppercase tracking-wider text-[var(--ink-muted)]">
            Confirmed ({summary.confirmedCount})
          </p>
          <p className="mt-1 text-xl font-extrabold tabular-nums text-[var(--ink)]">
            ¥{summary.confirmedJpy.toLocaleString("en-US")}
          </p>
          <p className="text-xs font-semibold tabular-nums text-[var(--ink-muted)]">
            ${summary.confirmedUsd.toFixed(2)}
          </p>
        </div>
      </div>

      <div className="-mx-1 mt-3.5 flex gap-1.5 overflow-x-auto px-1 pb-1 no-scrollbar">
        {FILTERS.map((f) => {
          const active = filter === f.key;
          return (
            <button
              key={f.key}
              type="button"
              onClick={() => setFilter(f.key)}
              className={`min-h-[38px] shrink-0 rounded-full border px-3.5 text-xs font-bold transition active:scale-95 ${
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
            {filter === "all" ? "No expenses yet" : `No ${filter} expenses`}
          </p>
          <p className="mt-1.5 text-sm leading-relaxed text-[var(--ink-muted)]">
            {filter === "all"
              ? "Send a note or receipt photo in Chat — for example, “I covered ¥9,600 for ramen for me, Joel, and Robby” — to create a draft."
              : "Switch to All to view your other expenses."}
          </p>
          <div className="mt-4 flex justify-center gap-2">
            {filter !== "all" ? (
              <button
                type="button"
                onClick={() => setFilter("all")}
                className="min-h-[44px] rounded-xl border border-[var(--border)] bg-[var(--bg)] px-4 text-sm font-semibold text-[var(--ink)]"
              >
                Show all
              </button>
            ) : (
              <Link
                href="/chat"
                className="inline-flex min-h-[44px] items-center rounded-xl bg-[var(--tokyo)] px-4 text-sm font-bold text-white"
              >
                Open Chat
              </Link>
            )}
          </div>
        </div>
      ) : (
        <div className="mt-4 space-y-3">
          {filtered.map((expense) => (
            <ExpenseCard key={expense.id} expense={expense} />
          ))}
        </div>
      )}
    </main>
  );
}
