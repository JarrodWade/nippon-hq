"use client";

import { useMemo, useState } from "react";
import { applyRangeTap, dateInRange, monthGrid, parseYearMonth, shiftMonth } from "@/lib/date-range";
import { formatDateRange, formatDateWithWeekday } from "./city-theme";

const WEEKDAYS = ["S", "M", "T", "W", "T", "F", "S"];

function monthTitle(year: number, month: number): string {
  return new Intl.DateTimeFormat("en-US", { month: "long", year: "numeric", timeZone: "UTC" }).format(
    new Date(Date.UTC(year, month - 1, 1)),
  );
}

function fallbackMonth(start: string, hint: string | null | undefined): { year: number; month: number } {
  const localToday = new Intl.DateTimeFormat("en-CA", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
  return parseYearMonth(start) ?? parseYearMonth(hint ?? "") ?? parseYearMonth(localToday) ?? {
    year: 2027,
    month: 5,
  };
}

export type CalendarReferenceRange = {
  id: string;
  label: string;
  start: string;
  end: string;
  colorVar: string;
};

export function DateRangeField({
  id,
  label,
  start,
  end,
  onChange,
  startLabel = "Start",
  endLabel = "End",
  placeholder = "Pick dates",
  hintDate,
  otherRanges,
}: {
  id: string;
  label: string;
  start: string;
  end: string;
  onChange: (next: { start: string; end: string }) => void;
  startLabel?: string;
  endLabel?: string;
  placeholder?: string;
  hintDate?: string | null;
  otherRanges?: CalendarReferenceRange[];
}) {
  const [open, setOpen] = useState(false);
  const initial = fallbackMonth(start, hintDate);
  const [year, setYear] = useState(initial.year);
  const [month, setMonth] = useState(initial.month);
  const cells = useMemo(() => monthGrid(year, month), [year, month]);
  const display = formatDateRange(start || null, end || start || null);
  const waitingForEnd = Boolean(start && !end);
  const refRanges = useMemo(
    () => (otherRanges ?? []).filter((r) => Boolean(r.start && r.end)),
    [otherRanges],
  );

  const openCalendar = () => {
    const next = fallbackMonth(start, hintDate);
    setYear(next.year);
    setMonth(next.month);
    setOpen(true);
  };

  const pick = (date: string) => {
    onChange(applyRangeTap({ start, end }, date));
  };

  const moveMonth = (delta: number) => {
    const next = shiftMonth(year, month, delta);
    setYear(next.year);
    setMonth(next.month);
  };

  return (
    <div>
      <button
        type="button"
        id={id}
        aria-expanded={open}
        aria-controls={`${id}-calendar`}
        onClick={() => (open ? setOpen(false) : openCalendar())}
        className="flex min-h-[48px] w-full items-center gap-3 px-3.5 py-1.5 text-left"
      >
        <span className="w-[6.75rem] shrink-0 text-[15px] text-[var(--ink)]">{label}</span>
        <span className={`min-w-0 flex-1 text-left text-base ${display ? "text-[var(--ink)]" : "text-[var(--ink-muted)]"}`}>
          {display ?? placeholder}
        </span>
      </button>
      {open ? (
        <div id={`${id}-calendar`} className="border-t border-[var(--border)] bg-[var(--bg)] px-3 pb-3 pt-2">
          <p className="px-1 pb-2 text-xs text-[var(--ink-muted)]">
            {waitingForEnd ? `Tap the ${endLabel.toLowerCase()} date` : `Tap ${startLabel.toLowerCase()}, then ${endLabel.toLowerCase()}`}
          </p>
          <div className="mb-2 flex items-center justify-between gap-2">
            <button
              type="button"
              aria-label="Previous month"
              onClick={() => moveMonth(-1)}
              className="inline-flex h-11 w-11 items-center justify-center rounded-full bg-[var(--surface)] text-lg font-semibold text-[var(--ink)]"
            >
              ‹
            </button>
            <p className="text-sm font-semibold text-[var(--ink)]">{monthTitle(year, month)}</p>
            <button
              type="button"
              aria-label="Next month"
              onClick={() => moveMonth(1)}
              className="inline-flex h-11 w-11 items-center justify-center rounded-full bg-[var(--surface)] text-lg font-semibold text-[var(--ink)]"
            >
              ›
            </button>
          </div>
          <div className="grid grid-cols-7 gap-y-1">
            {WEEKDAYS.map((day, index) => (
              <span key={`${day}-${index}`} className="py-1 text-center text-[11px] font-semibold text-[var(--ink-muted)]">
                {day}
              </span>
            ))}
            {cells.map((date, index) => {
              if (!date) return <span key={`empty-${index}`} />;
              const isStart = date === start;
              const isEnd = Boolean(end) && date === end;
              const inBand = dateInRange(date, start, end);
              const selected = isStart || isEnd;
              const ranged = Boolean(start && end && start !== end);
              const matchingOthers = refRanges.filter((r) => dateInRange(date, r.start, r.end));
              const primaryOther = matchingOthers[0];
              const otherStyle =
                !inBand && primaryOther
                  ? {
                      background: `color-mix(in srgb, ${primaryOther.colorVar} 16%, transparent)`,
                    }
                  : undefined;
              const otherRound =
                !inBand && primaryOther
                  ? `${date === primaryOther.start ? "rounded-l-full" : ""} ${
                      date === primaryOther.end ? "rounded-r-full" : ""
                    }`
                  : "";
              const dayLabel = formatDateWithWeekday(date) ?? date;
              const fullLabel = matchingOthers.length
                ? `${dayLabel} · ${matchingOthers.map((r) => r.label).join(", ")}`
                : dayLabel;

              return (
                <button
                  key={date}
                  type="button"
                  title={matchingOthers.length ? matchingOthers.map((r) => r.label).join(", ") : undefined}
                  aria-label={fullLabel}
                  aria-pressed={selected || inBand}
                  onClick={() => pick(date)}
                  style={otherStyle}
                  className={`relative flex h-11 w-full items-center justify-center text-sm font-semibold ${
                    inBand ? "bg-[color-mix(in_srgb,var(--tokyo)_18%,transparent)]" : otherRound
                  } ${ranged && isStart ? "rounded-l-full" : ""} ${ranged && isEnd ? "rounded-r-full" : ""}`}
                >
                  <span
                    className={`relative inline-flex h-10 w-10 items-center justify-center rounded-full ${
                      selected ? "bg-[var(--tokyo)] text-white" : "text-[var(--ink)]"
                    }`}
                  >
                    {Number(date.slice(8, 10))}
                  </span>
                  {matchingOthers.length > 0 ? (
                    <span
                      aria-hidden="true"
                      className="pointer-events-none absolute bottom-1 left-1/2 flex -translate-x-1/2 items-center gap-0.5"
                    >
                      {matchingOthers.slice(0, 3).map((r) => (
                        <span
                          key={r.id}
                          className="h-1 w-3 rounded-full"
                          style={{ background: r.colorVar }}
                        />
                      ))}
                    </span>
                  ) : null}
                </button>
              );
            })}
          </div>
          {refRanges.length > 0 ? (
            <div className="mt-2.5 flex flex-wrap gap-x-3 gap-y-1.5 border-t border-[var(--border)] px-1 pt-2 text-[11px] text-[var(--ink-muted)]">
              {refRanges.map((r) => (
                <span key={r.id} className="inline-flex items-center gap-1.5 whitespace-nowrap">
                  <span
                    className="h-2 w-2 shrink-0 rounded-full"
                    style={{ background: r.colorVar }}
                    aria-hidden="true"
                  />
                  <span className="font-semibold text-[var(--ink)]">{r.label}</span>
                  <span className="tabular-nums">{formatDateRange(r.start, r.end)}</span>
                </span>
              ))}
            </div>
          ) : null}
          <div className="mt-2 flex gap-2">
            <button
              type="button"
              onClick={() => onChange({ start: "", end: "" })}
              className="min-h-[44px] flex-1 rounded-xl border border-[var(--border)] text-sm font-semibold text-[var(--ink)]"
            >
              Clear
            </button>
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="min-h-[44px] flex-1 rounded-xl bg-[var(--ink)] text-sm font-semibold text-[var(--bg)]"
            >
              Done
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
