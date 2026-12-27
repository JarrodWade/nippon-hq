"use client";

import { useLayoutEffect, useRef, useState } from "react";
import type { JourneyDay } from "@/lib/journey";
import { preferredScrollBehavior } from "./scroll-behavior";
import { formatDateWithWeekday } from "./city-theme";
import { PinIcon } from "./TripIcons";

export function jumpTo(id: string) {
  const target = document.getElementById(id);
  if (!target) return;
  // Match day jumps for keyboard and screen reader users without allowing
  // automatic focus scrolling to bury the destination under the sticky dates.
  if (id === "journey" || id === "backlog") {
    target.querySelector<HTMLElement>(id === "journey" ? "h1" : "h2")?.focus({ preventScroll: true });
  } else if (id === "days-section") {
    target.querySelector<HTMLElement>("[data-trip-day]")?.focus({ preventScroll: true });
  }
  const strip = document.getElementById("date-strip");
  const offset = strip ? parseFloat(getComputedStyle(strip).top) + strip.offsetHeight : 70;
  const top = target.getBoundingClientRect().top + window.scrollY - offset;
  window.scrollTo({ top, behavior: preferredScrollBehavior() });
}

export function DateStrip({ days, today, count, onJump, folded }: {
  days: JourneyDay[];
  today?: string;
  count: number;
  onJump: (target: { date: string }) => void;
  folded: boolean;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState("");
  useLayoutEffect(() => {
    const strip = ref.current;
    const content = document.getElementById("days-section");
    if (!strip || !content) return;
    const sections = Array.from(content.querySelectorAll<HTMLElement>("[data-trip-day]"));
    let frame = 0;
    const measure = () => {
      frame = 0;
      const top = strip.getBoundingClientRect().bottom + 8;
      const bottom = document.getElementById("backlog")!.getBoundingClientRect().top;
      const atEnd = Math.ceil(window.scrollY + window.innerHeight) >= document.documentElement.scrollHeight;
      const active = sections.find(s => s.getBoundingClientRect().bottom > top);
      setVisible(bottom <= top + 25 || (atEnd && bottom < window.innerHeight * .7) ? "backlog" : active?.dataset.tripDay ?? "");
    };
    const schedule = () => { if (!frame) frame = requestAnimationFrame(measure); };
    const observer = new ResizeObserver(schedule);
    observer.observe(content);
    observer.observe(strip);
    window.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", schedule);
    measure();
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      window.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
    };
  }, [days, folded, today]);

  useLayoutEffect(() => {
    const rail = ref.current?.firstElementChild;
    const tab = rail?.querySelector<HTMLElement>('[aria-current="location"]');
    if (!rail || !tab) return;
    const reveal = () => {
      const rect = tab.getBoundingClientRect(), bounds = rail.getBoundingClientRect();
      if (rect.left < bounds.left || rect.right > bounds.right) {
        rail.scrollBy({ left: rect.left - bounds.left - (bounds.width - rect.width) / 2 });
      }
    };
    reveal();
    const observer = new ResizeObserver(reveal);
    observer.observe(rail);
    return () => observer.disconnect();
  }, [visible, days]);

  if (!days.length) return null;
  return (
    <nav ref={ref} id="date-strip" className="trip-date-strip mt-2 flex items-center gap-2 border-y border-[var(--border)] bg-[var(--bg)] py-2" aria-label="Journey dates">
      <div className="flex min-w-0 flex-1 gap-1 overflow-x-auto no-scrollbar">
        {days.map(({ date, items }, index) => {
          const active = date === visible;
          const [weekday, monthDay] = formatDateWithWeekday(date)!.split(", ");
          return (
            <button key={date} aria-current={active ? "location" : undefined}
              aria-label={`Jump to day ${index+1}, ${weekday}, ${monthDay}${date === today ? ", Today" : ""}`}
              onClick={() => onJump({ date })}
              className={`flex h-12 min-w-14 flex-col items-center justify-center rounded-xl tabular-nums ${active ? "bg-[var(--ink)] text-[var(--bg)]" : "bg-[var(--surface)]"}`}>
              <span className="text-[10px] font-bold uppercase tracking-wide opacity-80">{date === today ? "Today" : weekday}</span>
              <span className="text-xs font-extrabold">{monthDay}</span>
              <span className={`mt-1 size-1 rounded-full ${items.length ? "bg-[var(--tokyo)]" : ""}`} />
            </button>
          );
        })}
      </div>
      <button onClick={() => jumpTo("backlog")} aria-current={visible === "backlog" ? "location" : undefined}
        className="flex h-12 flex-col items-center justify-center rounded-xl px-1.5 text-[11px] font-bold aria-current:bg-[var(--surface-elevated)]">
        <span className="mb-0.5 flex items-center gap-1"><PinIcon className="size-4" />{count}</span>Backlog
      </button>
    </nav>
  );
}
