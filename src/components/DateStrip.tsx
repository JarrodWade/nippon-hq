"use client";

import { useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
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
  const stripRef = useRef<HTMLDivElement | null>(null);
  const anchorRef = useRef<HTMLDivElement | null>(null);
  const [docked, setDocked] = useState(false);
  const [stripHeight, setStripHeight] = useState(0);
  const [dockNode, setDockNode] = useState<HTMLElement | null>(null);

  useLayoutEffect(() => {
    setDockNode(document.getElementById("date-strip-dock"));
  }, []);

  useLayoutEffect(() => {
    const anchor = anchorRef.current;
    if (!anchor || dayCount <= 0) return;

    const stickLine = () => {
      const header = document.querySelector("header.app-top-bar");
      const toast = document.querySelector("[role='status']");
      return (header?.getBoundingClientRect().bottom ?? 0) + (toast?.getBoundingClientRect().height ?? 0);
    };

    const measure = () => {
      const height = stripRef.current?.offsetHeight ?? 0;
      if (height > 0) setStripHeight(height);
      document.documentElement.style.setProperty("--app-strip-h", `${height}px`);
    };

    const syncDock = () => {
      const anchorTop = anchor.getBoundingClientRect().top;
      const line = stickLine();
      setDocked((wasDocked) => {
        if (!wasDocked && anchorTop <= line + 1) return true;
        if (wasDocked && anchorTop > line + 1) return false;
        return wasDocked;
      });
    };

    measure();
    syncDock();
    window.addEventListener("scroll", syncDock, { passive: true });
    window.addEventListener("resize", measure);
    const observer = new ResizeObserver(() => {
      measure();
      syncDock();
    });
    if (stripRef.current) observer.observe(stripRef.current);
    observer.observe(document.documentElement);
    return () => {
      window.removeEventListener("scroll", syncDock);
      window.removeEventListener("resize", measure);
      observer.disconnect();
      document.documentElement.style.setProperty("--app-strip-h", "0px");
    };
  }, [dayCount, docked]);

  if (dayCount <= 0) return null;
  const theme = getCityTheme(cityName);

  const strip = (
    <div
      ref={stripRef}
      id="date-strip"
      data-docked={docked ? "true" : "false"}
      className={`z-20 flex gap-1.5 overflow-x-auto border-b border-[var(--border)] bg-[var(--bg)] py-1.5 no-scrollbar ${
        docked ? "px-0 pb-2" : "-mx-4 mt-3 px-4"
      }`}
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

  return (
    <>
      <div
        ref={anchorRef}
        id="date-strip-anchor"
        aria-hidden="true"
        style={{ height: docked ? stripHeight : 0 }}
      />
      {docked && dockNode ? createPortal(strip, dockNode) : strip}
    </>
  );
}
