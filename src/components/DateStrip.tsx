"use client";

import { formatDayHeading, getCityTheme } from "./city-theme";
import { dayDate } from "@/lib/trip-day";

export function DateStrip({
  dayCount,
  startDate,
  cityName,
  plannedDays,
  today,
  activeDay,
  onPick,
}: {
  dayCount: number;
  startDate: string | null;
  cityName: string;
  plannedDays: Set<number>;
  today: string;
  activeDay: number | null;
  onPick: (day: number) => void;
}) {
  if (dayCount <= 0) return null;
  const theme = getCityTheme(cityName);

  return (
    <div
      className="sticky z-20 -mx-4 mt-3 flex gap-1.5 overflow-x-auto bg-[var(--bg)]/95 px-4 py-1.5 no-scrollbar backdrop-blur-md"
      style={{ top: "calc(env(safe-area-inset-top, 0px) + 6.6rem)" }}
      role="tablist"
      aria-label="Trip days"
    >
      {Array.from({ length: dayCount }, (_, i) => i + 1).map((day) => {
        const heading = formatDayHeading(day, startDate);
        const date = dayDate(startDate, day);
        const isToday = date === today;
        const active = activeDay === day;
        const weekday = date
          ? new Intl.DateTimeFormat("en-US", { weekday: "short", timeZone: "UTC" }).format(
              new Date(`${date}T00:00:00Z`),
            )
          : `D${day}`;
        const dayNum = date ? String(Number(date.slice(8, 10))) : String(day);
        return (
          <button
            key={day}
            type="button"
            role="tab"
            aria-selected={active}
            aria-label={heading.dateLabel ? `${heading.primary}, ${heading.dateLabel}` : heading.primary}
            onClick={() => onPick(day)}
            className={`flex min-h-[56px] min-w-[48px] shrink-0 flex-col items-center justify-center rounded-2xl border px-2 py-1.5 transition active:scale-[0.97] ${
              active
                ? "border-transparent text-white"
                : isToday
                  ? "border-[var(--tokyo)] bg-[var(--surface)] text-[var(--ink)]"
                  : "border-[var(--border)] bg-[var(--surface)] text-[var(--ink)]"
            }`}
            style={active ? { background: theme.cssVar } : undefined}
          >
            <span className={`text-[10px] font-semibold uppercase ${active ? "text-white/85" : "text-[var(--ink-muted)]"}`}>
              {weekday}
            </span>
            <span className="text-sm font-extrabold tabular-nums">{dayNum}</span>
            <span
              className={`mt-0.5 h-1.5 w-1.5 rounded-full ${
                plannedDays.has(day) ? (active ? "bg-white" : "bg-[var(--tokyo)]") : "bg-transparent"
              }`}
              aria-hidden="true"
            />
            {isToday ? <span className="sr-only">Today</span> : null}
          </button>
        );
      })}
    </div>
  );
}
