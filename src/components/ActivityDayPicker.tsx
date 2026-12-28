"use client";

import { useLayoutEffect, useRef } from "react";
import type { City } from "@/lib/contract";
import type { JourneyDay } from "@/lib/journey";
import { activityDayContext } from "@/lib/activity-day";
import { formatDateWithWeekday, getCityTheme } from "./city-theme";
import { DayStationBadge, ModalSheet } from "./StationBadge";

export function ActivityDayPicker({ days, cities, subtitle, selected, busy, onPick, onClose }: {
  days: JourneyDay[];
  cities: City[];
  subtitle: string;
  selected?: string;
  busy: boolean;
  onPick: (date: string) => void;
  onClose: () => void;
}) {
  const editing = selected !== undefined;
  const current = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    current.current?.scrollIntoView({ block: "nearest", behavior: "instant" });
  }, []);
  return (
    <ModalSheet open focusPanel title={editing ? "Choose a day" : "Schedule activity"} subtitle={subtitle} onClose={onClose}>
      <form className="mb-2 flex items-center gap-2" onSubmit={e => {
        e.preventDefault();
        onPick(String(new FormData(e.currentTarget).get("date")));
      }}>
        <div className="relative min-w-0 flex-1">
          <input type="date" aria-label="Activity date" name="date" defaultValue={selected} required
            className="peer min-h-11 w-full min-w-0 rounded-xl bg-[var(--surface)] px-3 text-base" />
          <span aria-hidden="true" className="pointer-events-none absolute inset-y-0 left-0 right-10 hidden items-center rounded-xl bg-[var(--surface)] px-3 text-sm text-[var(--ink-secondary)] peer-invalid:flex peer-focus:!hidden">
            Custom date
          </span>
        </div>
        <button disabled={busy} className="journey-action">{editing ? "Use date" : "Schedule"}</button>
      </form>
      <div className="divide-y divide-[var(--border)]">
        {days.map((day, i) => {
          const { place, details, accent } = activityDayContext(day, cities);
          const color = accent ? getCityTheme(accent).cssVar : "var(--tokyo)";
          return (
            <button key={day.date} type="button" disabled={busy} onClick={() => onPick(day.date)}
              ref={day.date === selected ? current : undefined}
              aria-current={day.date === selected ? "date" : undefined}
              className="flex min-h-12 w-full scroll-mt-28 items-center gap-2.5 py-2.5 text-left active:bg-[var(--surface)] aria-current:bg-[var(--tokyo)]/10">
              <DayStationBadge cityCode="DAY" dayNumber={i + 1} colorVar={color} size={34} />
              <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">
                <span className="sr-only">Day {i + 1}, </span>
                <span className="flex flex-wrap items-baseline justify-between gap-x-2 text-sm font-bold">
                  <span>{formatDateWithWeekday(day.date)} <span className="text-xs font-normal text-[var(--ink-secondary)]">{day.date.slice(0,4)}</span></span>
                  {place && <span style={{ color: "color-mix(in srgb, " + color + " 55%, var(--ink))" }}>{place}</span>}
                </span>
                {details.map((detail, j) => <span className="mt-0.5 block text-xs leading-snug text-[var(--ink-secondary)]" key={j}>{detail}</span>)}
              </span>
              {day.date === selected && <span aria-hidden="true" className="font-bold text-[var(--tokyo)]">✓</span>}
            </button>
          );
        })}
      </div>
    </ModalSheet>
  );
}
