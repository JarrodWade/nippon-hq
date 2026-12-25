"use client";

import { useLayoutEffect, useRef } from "react";
import { dayDate } from "@/lib/trip-day";
import { formatDayHeading, getCityTheme } from "./city-theme";

const weekdayFormat = new Intl.DateTimeFormat("en-US", { weekday: "short", timeZone: "UTC" });

export function DateStrip({
  dayCount,
  startDate,
  cityName,
  plannedDays,
  today,
  visibleDay,
  onPick,
}: {
  dayCount: number;
  startDate: string | null;
  cityName: string;
  plannedDays: Set<number>;
  today: string;
  visibleDay: number | null;
  onPick: (day: number) => void;
}) {
  const stripRef = useRef<HTMLDivElement | null>(null);
  const theme = getCityTheme(cityName);

  useLayoutEffect(() => {
    const strip = stripRef.current;
    const current = strip?.querySelector<HTMLButtonElement>('[aria-current="location"]');
    if (!strip || !current) return;
    if (strip.contains(document.activeElement) && document.activeElement !== current) return;

    const stripRect = strip.getBoundingClientRect();
    const buttonRect = current.getBoundingClientRect();
    const leftOverflow = buttonRect.left - stripRect.left - 8;
    const rightOverflow = buttonRect.right - stripRect.right + 8;
    if (leftOverflow < 0 || rightOverflow > 0) {
      strip.scrollBy({ left: leftOverflow < 0 ? leftOverflow : rightOverflow });
    }
  }, [visibleDay]);

  if (dayCount <= 0) return null;

  return (
    <div id="date-strip" className="trip-date-strip mt-3 border-b border-[var(--border)] bg-[var(--bg)]">
      <div
        ref={stripRef}
        className="-mx-2 flex gap-1.5 overflow-x-auto px-2 py-1.5 no-scrollbar"
        role="group"
        aria-label={`${cityName} itinerary days`}
      >
        {Array.from({ length: dayCount }, (_, i) => i + 1).map((day) => {
          const heading = formatDayHeading(day, startDate);
          const date = dayDate(startDate, day);
          const isToday = date === today;
          const current = visibleDay === day;
          const weekday = date ? weekdayFormat.format(new Date(`${date}T00:00:00Z`)) : `D${day}`;
          const dayNum = date ? String(Number(date.slice(8, 10))) : String(day);
          const label = [heading.primary, heading.dateLabel, isToday ? "Today" : null].filter(Boolean).join(", ");
          return (
            <button
              key={day}
              type="button"
              aria-current={current ? "location" : undefined}
              aria-controls={`day-${day}`}
              aria-label={label}
              onClick={() => onPick(day)}
              className={`flex min-h-12 min-w-12 shrink-0 flex-col items-center justify-center rounded-xl border px-2 py-1 tabular-nums active:scale-[0.97] ${
                current
                  ? "border-black/60 bg-white font-bold text-black"
                  : "border-white/[0.08] bg-[#1C1C1E] text-white"
              } ${isToday && !current ? "ring-1 ring-inset ring-[var(--tokyo)]" : ""}`}
            >
              <span className={`text-[10px] uppercase ${current ? "font-bold" : "font-semibold text-white/70"}`}>
                {weekday}
              </span>
              <span className="text-sm font-extrabold">{dayNum}</span>
              <span
                className="mt-0.5 h-1.5 w-1.5 rounded-full"
                style={plannedDays.has(day) ? { background: current ? theme.cssVar : "var(--tokyo)" } : undefined}
                aria-hidden="true"
              />
            </button>
          );
        })}
      </div>
    </div>
  );
}
