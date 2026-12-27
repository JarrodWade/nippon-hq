"use client";

import { useEffect, useState } from "react";
import type { City } from "@/lib/contract";
import { formatDayClock } from "@/lib/day-items";
import type { JourneyDay } from "@/lib/journey";
import { journeyToday } from "@/lib/journey-today";
import { formatDateWithWeekday } from "./city-theme";

export type JourneyJump = { date: string; itemKey?: string };

export function JourneyToday({ days, cities, onJump }: {
  days: JourneyDay[];
  cities: City[];
  onJump: (target: JourneyJump) => void;
}) {
  const [now, setNow] = useState<Date | null>(null);

  useEffect(() => {
    let timer: number;
    function tick() {
      window.clearTimeout(timer);
      const current = new Date();
      setNow(current);
      // Booking clocks have minute precision. Refresh at each minute and on return.
      timer = window.setTimeout(tick, 60_000 - current.getTime() % 60_000);
    }
    tick();
    document.addEventListener("visibilitychange", tick);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", tick);
    };
  }, []);

  const summary = now && journeyToday(days, cities, now, Intl.DateTimeFormat().resolvedOptions().timeZone);
  if (!summary) return null;

  const { today, next } = summary;
  return (
    <div className="mt-2 flex gap-1 rounded-2xl bg-[var(--surface)] p-1">
      <button type="button" onClick={() => onJump({ date: today })}
        className="min-h-11 shrink-0 rounded-xl bg-[var(--surface-elevated)] px-3 text-left text-xs font-bold">
        <span className="block text-[var(--tokyo)]">Today ↓</span>
        <span>{formatDateWithWeekday(today)}</span>
      </button>
      {next && (
        <button type="button" onClick={() => onJump({ date: next.date, itemKey: next.item.key })}
          className="min-h-11 min-w-0 flex-1 rounded-xl px-2 text-left text-xs">
          <span className="block font-bold text-[var(--osaka)]">
            Up next · {next.date !== today && formatDateWithWeekday(next.date) + " · "}{formatDayClock(next.time)}
          </span>
          <span className="block truncate font-semibold">
            {next.item.label}{next.item.kind === "flight" && (next.item.arrival ? " arrival" : " departure")}
          </span>
        </button>
      )}
    </div>
  );
}
