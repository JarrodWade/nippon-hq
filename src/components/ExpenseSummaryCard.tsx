"use client";

import {
  formatDeliveryIssueNote,
  formatStopBadgeCount,
  formatSummaryJpy,
  formatSummaryUsd,
  type ExpenseSummary,
} from "./expense-summary";

export type ExpenseSummaryFilter = "confirmed" | "drafts" | "failed";

type StopItem = {
  key: ExpenseSummaryFilter;
  label: string;
  jaLabel: string;
  count: number;
  ringColor: string;
  dotColor: string;
  countClass: string;
};

export function ExpenseSummaryCard({
  currency = "JPY",
  summary,
  activeFilter,
  onSelectFilter,
}: {
  currency?: "USD" | "JPY" | null;
  summary: ExpenseSummary;
  activeFilter?: string;
  onSelectFilter?: (filter: ExpenseSummaryFilter) => void;
}) {
  const empty = !currency && !summary.loggedCount;
  const showUsd = Boolean(summary.nativeUsdCents) || (currency !== "JPY" && !summary.loggedTotalJpy);
  const issueNote = formatDeliveryIssueNote(summary.failedCount);

  const stops: StopItem[] = [
    {
      key: "confirmed",
      label: "Logged",
      jaLabel: "確定",
      count: summary.loggedCount,
      ringColor: summary.loggedCount > 0 ? "var(--rail-green)" : "var(--border-strong)",
      dotColor: "var(--rail-green)",
      countClass: "text-[var(--ink)]",
    },
    {
      key: "drafts",
      label: "Drafts",
      jaLabel: "下書",
      count: summary.draftCount,
      ringColor: summary.draftCount > 0 ? "var(--amber-ink)" : "var(--border-strong)",
      dotColor: "var(--amber-ink)",
      countClass: summary.draftCount > 0 ? "text-[var(--amber-ink)]" : "text-[var(--ink-muted)]",
    },
    {
      key: "failed",
      label: "Issues",
      jaLabel: "要確認",
      count: summary.failedCount,
      ringColor: summary.failedCount > 0 ? "var(--danger)" : "var(--border-strong)",
      dotColor: "var(--danger)",
      countClass: summary.failedCount > 0 ? "text-[var(--danger)]" : "text-[var(--ink-muted)]",
    },
  ];

  return (
    <section
      aria-label="Expense summary"
      className="mt-3 overflow-hidden rounded-2xl border border-[var(--border)] bg-[var(--surface)]"
    >
      {/* Top transit-line accent bar */}
      <div className="h-[3px] w-full bg-[var(--tokyo)]" aria-hidden="true" />

      {/* Station nameplate: Logged total */}
      <div className="flex items-center gap-3 px-3.5 pt-3 pb-2.5">
        <span
          className="inline-flex h-[42px] w-[42px] shrink-0 flex-col items-center justify-center rounded-full bg-[var(--surface-elevated)] text-[var(--ink)] shadow-xs select-none"
          style={{ border: "3px solid var(--tokyo)", lineHeight: 1 }}
          aria-hidden="true"
        >
          <span className="text-[8px] font-extrabold tracking-wider text-[var(--tokyo)]">
            EX
          </span>
          <span className="mt-[1px] text-[13px] font-extrabold tabular-nums">
            {formatStopBadgeCount(summary.loggedCount)}
          </span>
        </span>

        <div className="min-w-0 flex-1">
          <div className="flex items-center justify-between gap-2">
            <p className="flex items-center gap-1.5 text-[10.5px] font-bold uppercase tracking-[0.07em] text-[var(--ink-muted)]">
              <span>Logged</span>
              <span aria-hidden="true" className="opacity-45">·</span>
              <span className="font-semibold tracking-normal">精算</span>
            </p>
            <span className="inline-flex shrink-0 items-center rounded-full border border-[var(--border)] bg-[var(--surface-elevated)] px-2 py-0.5 text-[10px] font-bold tabular-nums text-[var(--ink-secondary)]">
              {summary.loggedCount} {summary.loggedCount === 1 ? "entry" : "entries"}
            </span>
          </div>

          <div className="mt-1 flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
            <p className="text-[22px] font-extrabold leading-none tracking-tight tabular-nums text-[var(--ink)]">
              {empty ? "—" : showUsd ? formatSummaryUsd(summary.loggedTotalUsd) : formatSummaryJpy(summary.loggedTotalJpy)}
            </p>
            <p className="text-xs font-semibold tabular-nums text-[var(--ink-muted)]">
              {empty ? null : showUsd ? (summary.loggedTotalJpy ? "incl. " + formatSummaryJpy(summary.loggedTotalJpy) + " converted" : "USD")
                : formatSummaryUsd(summary.loggedTotalUsd)}
            </p>
          </div>

          {issueNote ? (
            <p className="mt-1.5 flex items-center gap-1.5 text-[11px] font-semibold text-[var(--danger)]">
              <span
                className="h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--danger)]"
                aria-hidden="true"
              />
              <span>{issueNote}</span>
            </p>
          ) : null}
        </div>
      </div>

      {/* Horizontal Japanese train-stop status rail */}
      <div className="border-t border-[var(--border)] bg-[var(--surface-input)]/60 px-2.5 py-2">
        <div className="relative grid grid-cols-3 gap-1">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute left-[16.67%] right-[16.67%] top-[13px] h-[2px] -translate-y-1/2 rounded-full bg-[var(--track-line)]"
          />

          {stops.map((stop) => {
            const selected = activeFilter === stop.key;
            const hasCount = stop.count > 0;
            const content = (
              <>
                <span
                  aria-hidden="true"
                  className="relative z-10 inline-flex h-3.5 w-3.5 items-center justify-center rounded-full bg-[var(--surface)] transition-transform"
                  style={{
                    border: `2.5px solid ${stop.ringColor}`,
                    boxShadow: selected ? `0 0 0 2px var(--surface-elevated)` : undefined,
                  }}
                >
                  {hasCount ? (
                    <span
                      className="h-1.5 w-1.5 rounded-full"
                      style={{ background: stop.dotColor }}
                    />
                  ) : null}
                </span>
                <span className="mt-1.5 flex items-baseline justify-center gap-1 leading-none">
                  <span className="text-[11px] font-bold text-[var(--ink-secondary)]">
                    {stop.label}
                  </span>
                  <span className={`text-xs font-extrabold tabular-nums ${stop.countClass}`}>
                    {stop.count}
                  </span>
                </span>
                <span
                  aria-hidden="true"
                  className="mt-0.5 text-[9.5px] font-medium leading-none tracking-wider text-[var(--ink-muted)]"
                >
                  {stop.jaLabel}
                </span>
              </>
            );

            if (!onSelectFilter) {
              return (
                <div
                  key={stop.key}
                  className="flex min-h-[44px] flex-col items-center rounded-xl px-1 pt-1.5 pb-1 text-center"
                >
                  {content}
                </div>
              );
            }

            return (
              <button
                key={stop.key}
                type="button"
                aria-pressed={selected}
                aria-label={`${stop.label}: ${stop.count}`}
                onClick={() => onSelectFilter(stop.key)}
                className={`flex min-h-[44px] flex-col items-center rounded-xl px-1 pt-1.5 pb-1 text-center transition active:scale-95 ${
                  selected
                    ? "bg-[var(--surface-elevated)] ring-1 ring-[var(--border-strong)]"
                    : "hover:bg-[var(--surface-elevated)]/60"
                }`}
              >
                {content}
              </button>
            );
          })}
        </div>
      </div>
    </section>
  );
}
