"use client";

import { useEffect, useMemo, useState } from "react";
import type { City } from "@/lib/contract";
import { formatDayClock } from "@/lib/day-items";
import { knownEndpoint, type JourneyDay, type JourneyItem } from "@/lib/journey";
import { directions } from "@/lib/journey-places";
import { journeyToday } from "@/lib/journey-today";
import { formatShortDate } from "./city-theme";
import { DocumentViewer, tripDocToViewable, type ViewableDocument } from "./DocumentViewer";
import { BedIcon, FolderIcon, TicketIcon } from "./TripIcons";
import { safeHttpUrl } from "./safe-url";

export type JourneyJump = { date: string; itemKey?: string };
type Summary = NonNullable<ReturnType<typeof journeyToday>>;

export function useJourneyToday(days: JourneyDay[], cities: City[]) {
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
    window.addEventListener("pageshow", tick);
    window.addEventListener("focus", tick);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", tick);
      window.removeEventListener("pageshow", tick);
      window.removeEventListener("focus", tick);
    };
  }, []);

  return useMemo(() => now
    ? journeyToday(days, cities, now, Intl.DateTimeFormat().resolvedOptions().timeZone)
    : undefined, [now, days, cities]);
}

function planName(item: JourneyItem, arrival: boolean) {
  if (item.kind === "idea") return item.label;
  if (item.kind === "hotel") return (item.phase === "out" ? "Checkout · " : item.phase === "in" ? "Check-in · " : "") + item.label;
  const place = item.kind === "flight"
    ? arrival ? item.flight.toPlace : item.flight.fromPlace
    : arrival ? item.train.destination : item.train.origin;
  return (arrival ? "Arrive " : "Depart ") + place + " · " + item.label;
}

function Shortcuts({ item, arrival = false, open }: {
  item: JourneyItem;
  arrival?: boolean;
  open: (documents: ViewableDocument[], opener: HTMLElement) => void;
}) {
  const plan = item.kind === "idea" ? item.idea : item.kind === "hotel" ? item.stay :
    item.kind === "flight" ? item.flight : item.train;
  const href = safeHttpUrl("ticketUrl" in plan ? plan.ticketUrl : plan.confirmationUrl);
  const target = arrival ? item.exit : item.enter;
  const label = item.label;
  return (
    <>
      {href && <a className="journey-shortcut" title={"ticketUrl" in plan ? "Ticket" : "Confirmation"} aria-label={("ticketUrl" in plan ? "Ticket for " : "Confirmation for ") + label}
        target="_blank" rel="noopener noreferrer" href={href}><TicketIcon className="size-5" /></a>}
      {!!plan.documents.length && <button type="button" className="journey-shortcut" title="Documents" aria-label={"Documents for " + label}
        onClick={event => open(plan.documents.map(tripDocToViewable), event.currentTarget)}><FolderIcon className="size-5" /></button>}
      {knownEndpoint(target) && <a className="journey-shortcut" title="Directions" aria-label={"Directions to " + target}
        target="_blank" rel="noopener noreferrer" href={directions(target, undefined, "mapUrl" in plan ? plan.mapUrl : null)}>
        <svg viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" aria-hidden>
          <path d="M21 3 14 21 11 13 3 10Z" />
        </svg>
      </a>}
    </>
  );
}

export function JourneyToday({ summary, onJump }: {
  summary: Summary | null | undefined;
  onJump: (target: JourneyJump) => void;
}) {
  // Keep the opened files stable even if the next plan changes while viewing a ticket.
  const [viewer, setViewer] = useState<{ documents: ViewableDocument[]; opener: HTMLElement } | null>(null);
  function open(documents: ViewableDocument[], opener: HTMLElement) {
    setViewer({ documents, opener });
  }
  const { today, next, tonight } = summary ?? {};
  const checkingIn = tonight && next?.item.kind === "hotel" && next.item.phase === "in" &&
    next.item.stay.id === tonight.stay.id;
  return (
    <>
      {today && <section aria-label="Today’s journey" className="mt-2 flex gap-2 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-1.5 text-xs">
        <button type="button" onClick={() => onJump({ date: today })}
          className="min-h-12 shrink-0 rounded-xl bg-[var(--tokyo)]/10 px-2 font-bold">
          <span className="block text-[color-mix(in_srgb,var(--tokyo)_75%,var(--ink))]">Today ↓</span>
          <span className="mt-0.5 block text-sm">{formatShortDate(today)}</span>
        </button>
        <div className="min-w-0 flex-1 divide-y divide-[var(--border)]">
          <div className="flex min-h-12 items-center">
            {next ? <>
              <button type="button" onClick={() => onJump({ date: next.date, itemKey: next.item.key })}
                className="min-h-12 min-w-0 flex-1 py-1 text-left">
                <span className="block font-bold text-[color-mix(in_srgb,var(--osaka)_70%,var(--ink))]">
                  Up next · {next.date !== today && formatShortDate(next.date) + " · "}{formatDayClock(next.time)}
                </span>
                <span className="line-clamp-2 text-sm font-semibold [overflow-wrap:anywhere]">{checkingIn ? "Tonight · " : ""}{planName(next.item, next.arrival)}</span>
              </button>
              <Shortcuts item={next.item} arrival={next.arrival} open={open} />
            </> : <span className="text-[var(--ink-secondary)]">No upcoming timed plans</span>}
          </div>
          {tonight && !checkingIn && <div className="flex items-center">
            <button type="button" className="flex min-h-11 min-w-0 flex-1 flex-wrap items-center gap-x-1 py-1 text-left"
              onClick={() => onJump({ date: today, itemKey: tonight.key })}>
              <BedIcon className="size-4 shrink-0 text-[var(--rail-amber)]" />
              <span className="text-[var(--ink-secondary)]">Tonight</span>
              <strong className="line-clamp-2 [overflow-wrap:anywhere]">{tonight.label}</strong>
            </button>
            <Shortcuts item={tonight} open={open} />
          </div>}
        </div>
      </section>}
      {viewer && <DocumentViewer {...viewer} initialIndex={0} onClose={() => setViewer(null)} />}
    </>
  );
}
