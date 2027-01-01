"use client";

import type { Mode } from "@/lib/destination";
import { useLayoutEffect, useRef, useState } from "react";
import type { City, Idea, IdeaPatch } from "@/lib/contract";
import { airportTimeZone } from "@/lib/airports";
import { formatDayClock } from "@/lib/day-items";
import { parseFlightPlace, parseFlightWhen, flightDurationMinutes } from "@/lib/flight-display";
import { overnightArriveDate, trainDurationMinutes } from "@/lib/train-display";
import { formatDurationMinutes } from "@/lib/duration";
import { connection, flexible, knownEndpoint, movableRows, type Booking, type JourneyDay, type JourneyItem } from "@/lib/journey";
import { ticketDocuments, myAssignments } from "@/lib/journey-reservations";
import { cityDay, cityCaption } from "@/lib/journey-city-line";
import { tonightAt } from "@/lib/journey-today";
import { activityMapLink, directions, googleMapsLocation, ideaLocation, placeQuery, travelRoute } from "@/lib/journey-places";
import { formatDateWithWeekday, categoryLabel, getCityTheme } from "./city-theme";
import { jumpTo } from "./DateStrip";
import { beginJourneyDrag } from "./journey-drag";
import { DayCheck } from "./JourneyCheck";
import { JourneyTransfer } from "./JourneyTransfer";
import type { JourneyJump } from "./JourneyToday";
import { DocumentThumbs } from "./DocumentAttach";
import { safeHttpUrl } from "./safe-url";
import { BedIcon, CategoryIcon, FlightIcon, LocationIcon, MoreIcon, PlusIcon, TrainIcon } from "./TripIcons";
import { DayStationBadge } from "./StationBadge";
import { RenderObservation } from "./RenderObservation";

export type Actions = {
  memberId?: string;
  ticketIdeas?: Set<string>;
  viewTickets?: (idea: Idea) => void;
  mode?: Mode;
  country?: string;
  cities: City[];
  addStay?: (date: string) => void;
  edit: (value: Booking | Idea) => void;
  schedule: (idea: Idea) => void;
  move: (idea: Idea, patch: IdeaPatch) => void;
  busy: boolean;
  savingOrder: boolean;
  reorder: (day: JourneyDay, id: string, index: number) => void;
};

function endpoint(place: string, date: string | null, time: string | null, air: boolean) {
  const { code, city } = air && knownEndpoint(place) ? parseFlightPlace(place) : { code: "", city: place };
  const zone = code && airportTimeZone(code);
  return (
    <span className="min-w-0 flex-1">
      <strong className="block text-lg leading-tight tracking-tight">{code || city || "Unknown"}</strong>
      {code && <span className="block text-xs text-[var(--ink-secondary)]">{city}</span>}
      <span className="mt-2 block text-sm font-bold tabular-nums">{formatDayClock(time) || "Time TBD"}</span>
      <span className="block text-[11px] text-[var(--ink-muted)]">{formatDateWithWeekday(date) || "Date TBD"}</span>
      {zone && <span className="block text-[10px] text-[var(--ink-muted)]">{zone.replaceAll("_", " ")}</span>}
    </span>
  );
}

function Leg({ item, actions }: { item: Extract<JourneyItem, { kind: "train" | "flight" }>; actions: Actions }) {
  const air = item.kind === "flight";
  const booking = air ? item.flight : item.train;
  const assignment = myAssignments(booking, actions.memberId);
  const from = air ? item.flight.fromPlace : item.train.origin;
  const to = air ? item.flight.toPlace : item.train.destination;
  const depart = air ? parseFlightWhen(item.flight.departAt) : { date: item.train.date, time: item.train.departTime };
  const arrive = air ? parseFlightWhen(item.flight.arriveAt) : {
    date: item.train.arriveDate ?? overnightArriveDate(item.train.date, item.train.departTime, item.train.arriveTime),
    time: item.train.arriveTime,
  };
  const duration = air
    ? airportTimeZone(parseFlightPlace(from).code) && airportTimeZone(parseFlightPlace(to).code) && depart.date && arrive.date && flightDurationMinutes(item.flight)
    : trainDurationMinutes(item.train);
  const Icon = air ? FlightIcon : TrainIcon;
  return (
    <article className="journey-card">
      <RenderObservation surface={item.kind} id={booking.id} />
      <button className="block w-full text-left" onClick={() => actions.edit(booking)}>
        <span className="journey-kind">
          <Icon className="size-4" />{item.arrival ? "Arrival" : air ? "Flight" : "Train"} · {item.label}
          <span className="ml-auto text-right text-[var(--ink-muted)]">{item.arrival ? formatDayClock(item.time) || "Time TBD" : "Local times"}</span>
        </span>
        {item.arrival ? (
          <span className="mt-1 block text-sm font-bold">{to} · from {from}{!depart.date && " · Check departure date"}</span>
        ) : (
          <span className="mt-2 flex items-start justify-between gap-1">
            {endpoint(from, depart.date, depart.time, air)}
            <span className="flex w-14 flex-col items-center pt-0.5 text-center text-[10px] font-semibold text-[var(--ink-muted)]">
              <span className="text-lg leading-5" aria-hidden="true">⟶</span>
              {duration ? formatDurationMinutes(duration) : ""}
            </span>
            <span className="flex min-w-0 flex-1 text-right">{endpoint(to, arrive.date, arrive.time, air)}</span>
          </span>
        )}
        {booking.travelers?.trim() && <span className="mt-1 block break-words text-xs font-semibold text-[var(--ink-secondary)]">{booking.travelers}</span>}
        {assignment && <span className="mt-2 block text-sm font-bold">{assignment}</span>}
        {!air && !("reservations" in booking) && [item.train.car, item.train.seat].some(Boolean) && (
          <span className="mt-2 block text-xs text-[var(--ink-secondary)]">
            {[item.train.car && "Car " + item.train.car, item.train.seat && "Seat " + item.train.seat].filter(Boolean).join(" · ")}
          </span>
        )}
      </button>
      {!item.arrival && <DocumentThumbs documents={ticketDocuments(booking)} />}
    </article>
  );
}

function Hotel({ item, actions }: { item: Extract<JourneyItem, { kind: "hotel" }>; actions: Actions }) {
  const { stay, phase, city } = item;
  const caption = { in: "Check-in", out: "Checkout", start: "From hotel", night: "Overnight" }[phase];
  return (
    <article className="journey-card">
      <RenderObservation surface="stay" id={stay.id} />
      <div className="flex items-center gap-1">
        <button onClick={() => actions.edit(stay)} className="min-h-11 min-w-0 flex-1 text-left">
          <span className="journey-kind"><BedIcon className="size-4" />{caption}
            {item.time && <span className="ml-1 text-[var(--ink)]">{formatDayClock(item.time)}</span>}
          </span>
          <strong className="mt-1 block text-[15px] leading-snug">{stay.name}</strong>
          <span className="block text-sm font-bold">{myAssignments(stay, actions.memberId)}</span>
          <span className="block text-xs text-[var(--ink-muted)]">
            {[city, phase === "in" && (stay.checkOut ? "Until " + formatDateWithWeekday(stay.checkOut) : "Checkout TBD")].filter(Boolean).join(" · ")}
          </span>
        </button>
        <a className="journey-action" target="_blank" rel="noopener noreferrer" aria-label={`Open ${stay.name} in Maps`} href={safeHttpUrl(stay.mapUrl) || directions(item.enter, undefined, stay.mapUrl, null, actions.mode)}>Map ↗</a>
      </div>
      {(phase === "in" || phase === "out") && <DocumentThumbs documents={ticketDocuments(stay)} />}
    </article>
  );
}

export function Activity({ idea, actions, backlog = false, distance, compact = false, orderControls }: {
  idea: Idea; actions: Actions; backlog?: boolean; distance?: string; compact?: boolean; orderControls?: React.ReactNode;
}) {
  const [expanded, setExpanded] = useState(false);
  const toggle = useRef<HTMLButtonElement>(null);
  const { label } = ideaLocation(idea, actions.cities);
  const subtitle = [idea.area, label && !idea.area.includes(label) && label].filter(Boolean).join(" · ");
  const query = placeQuery(idea.title, idea.area, label, idea.mapUrl);
  const route = travelRoute(idea);
  const destination = route?.to ?? query;
  const mapLink = activityMapLink(idea, label);
  const location = compact ? googleMapsLocation(destination, mapLink) : null;
  const links = idea.category === "travel" ? [] : [["Link", idea.url], ["Reserve", idea.reservationUrl], ["Ticket", idea.ticketUrl]];
  if (mapLink && mapLink.trim() !== location) links.unshift([compact && route ? "Route" : "Map", mapLink]);
  const navigation = knownEndpoint(destination) && (
    <a className={compact ? "journey-shortcut" : "journey-action"} target="_blank" rel="noopener noreferrer"
      aria-label={compact ? "Open " + (route?.to || idea.title) + " in Google Maps" : undefined}
      title={compact ? "Open in Google Maps" : undefined}
      href={location ?? ((route && safeHttpUrl(idea.mapUrl)) || directions(destination, undefined, idea.mapUrl, null, actions.mode))}>
      {compact ? <LocationIcon className="size-5" /> : "Directions ↗"}
    </a>
  );
  return (
    <article className="journey-card" onKeyDown={event => {
      if (expanded && event.key === "Escape") {
        event.stopPropagation();
        setExpanded(false);
        toggle.current?.focus({ preventScroll: true });
      }
    }}>
      <RenderObservation surface="idea" id={idea.id} />
      <div className={compact ? "flex items-center" : undefined}>
        <button className="min-h-11 w-full min-w-0 text-left" onClick={() => actions.edit(idea)}>
          <span className="journey-kind">
            <CategoryIcon category={idea.category} className="size-4" />{categoryLabel(idea.category)}
            {idea.isSample && " · Sample"}{idea.needsTypeReview && " · Review type"}
            <span className={compact ? "font-medium text-[var(--ink-secondary)]" : "ml-auto text-[var(--ink-secondary)]"}>
              {compact && "· "}{formatDayClock(idea.startTime) || (!backlog && "Flexible")}
            </span>
          </span>
          <strong className={compact ? "block text-[15px] leading-snug" : "mt-1 block text-[15px] leading-snug"}>{idea.title}</strong>
          {route?.from && route.to && <span className="block break-words text-sm">{route.from} → {route.to}</span>}
          <span className="block text-xs text-[var(--ink-muted)]">{[subtitle, distance, backlog && idea.day && `Legacy day ${idea.day}`].filter(Boolean).join(" · ")}</span>
        </button>
        {compact && <>
          {navigation}
          <button ref={toggle} type="button" className="journey-shortcut aria-expanded:bg-[var(--surface-elevated)]"
            aria-label={"More actions for " + idea.title} title="More actions" aria-expanded={expanded}
            onClick={() => setExpanded(!expanded)}>
            <MoreIcon className="size-5 text-[var(--ink-secondary)]" />
          </button>
        </>}
      </div>
      {(!compact || expanded) && (
        <div className={compact ? "journey-extra" : "mt-1 -mb-2 flex flex-wrap items-center gap-x-3 text-xs font-semibold"}>
          {orderControls}
          {backlog ? <button className="journey-action" onClick={() => actions.schedule(idea)}>Schedule</button>
            : <button disabled={actions.busy || actions.savingOrder} className="journey-action" onClick={() => actions.move(idea, { scheduledDate: null })}>To backlog</button>}
          {!compact && navigation}
          {links.map(([label, url]) => {
            const href = safeHttpUrl(url);
            return href && <a key={label} className="journey-action" target="_blank" rel="noopener noreferrer" href={href}>{label}</a>;
          })}
        </div>
      )}
      {actions.ticketIdeas?.has(idea.id) && <button className="journey-action text-sm" onClick={() => actions.viewTickets?.(idea)}>
        View tickets
      </button>}
      {idea.category === "travel" && <span className="block text-sm font-bold">{myAssignments(idea, actions.memberId)}</span>}
      <DocumentThumbs documents={idea.category === "travel" ? ticketDocuments(idea) : idea.documents.filter(d => !d.original)} />
    </article>
  );
}

function daySummary(day: JourneyDay, rows: JourneyItem[]) {
  const legs = rows.filter(item => item.kind === "train" || item.kind === "flight");
  const activities = rows.filter(item => item.kind === "idea").length;
  const stay = tonightAt(day);
  const leave = rows.find(item => item.kind === "hotel" && item.phase === "out");
  const leg = legs[0];
  return [
    legs.length > 1 ? legs.length + " legs" : leg && (leg.arrival ? "Arrive " : "") + leg.label,
    activities > 0 && (activities === 1 ? "1 activity" : activities + " activities"),
    stay ? "Night at " + stay.label :
      leave?.kind === "hotel" && "Checkout · " + leave.label,
  ].filter(Boolean).join(" · ");
}

export function DaySection({ day, number, actions, add, nextMorning, jump, weather, showTransit }: {
  showTransit: boolean;
  weather?: React.ReactNode;
  jump: JourneyJump | null;
  nextMorning?: JourneyItem;
  day: JourneyDay; number: number; actions: Actions; add: () => void;
}) {
  const [collapsed, setCollapsed] = useState(false);
  const [drag, setDrag] = useState<number | null>(null);
  const cancelDrag = useRef<(() => void) | null>(null);
  const list = useRef<HTMLDivElement>(null);
  const lastJump = useRef<JourneyJump | null>(null);
  const dayId = "day-" + day.date;
  useLayoutEffect(() => {
    if (!jump || lastJump.current === jump) return;
    if (collapsed) {
      setCollapsed(false);
      return;
    }
    const targetId = jump.itemKey ? dayId + "-" + jump.itemKey : dayId;
    const target = document.getElementById(targetId);
    if (!target) return;
    lastJump.current = jump;
    target.focus({ preventScroll: true });
    jumpTo(targetId);
  }, [jump, collapsed, dayId]);
  const rows = movableRows(day);
  const summary = daySummary(day, rows);
  const stop = cityDay(day);
  const caption = cityCaption(stop);
  const city = stop.night || stop.from;
  const accent = city ? getCityTheme(city).cssVar : "var(--tokyo)";
  const order = JSON.stringify(rows.map(row => [row.key, flexible(row)]));
  const before = useRef<{ tops: Map<HTMLElement, number>; focus: HTMLButtonElement | null } | null>(null);
  const animations = useRef<Animation[]>([]);
  function stopAnimations() {
    animations.current.forEach(animation => animation.cancel());
    animations.current = [];
  }
  function reorder(idea: Idea, index: number) {
    if (!list.current || !rows[index]) return;
    const tops = new Map<HTMLElement, number>();
    if (!window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      for (const row of list.current.querySelectorAll<HTMLElement>("[data-position]")) {
        tops.set(row, row.getBoundingClientRect().top);
      }
    }
    const active = document.activeElement;
    before.current = { tops, focus: active instanceof HTMLButtonElement && list.current.contains(active) ? active : null };
    actions.reorder(day, idea.id, index);
  }
  useLayoutEffect(() => {
    const snapshot = before.current;
    before.current = null;
    if (!snapshot) return;
    // React can detach the focused button when a keyed row changes position.
    const { focus, tops } = snapshot;
    if (focus?.isConnected) {
      const target = focus.disabled ? focus.closest(".journey-stop")?.querySelector<HTMLButtonElement>(".journey-handle") : focus;
      target?.focus({ preventScroll: true });
    }
    for (const [row, top] of tops) {
      if (!row.isConnected || !row.animate) continue;
      // Limit travel for long drops so the destination is immediately visible.
      const delta = Math.max(-48, Math.min(48, top - row.getBoundingClientRect().top));
      if (delta) animations.current.push(row.animate(
        [{ transform: `translateY(${delta}px)` }, { transform: "translateY(0)" }],
        { duration: 160, easing: "ease-out" },
      ));
    }
    return stopAnimations;
  }, [order]);
  useLayoutEffect(() => () => {
    cancelDrag.current?.();
    cancelDrag.current = null;
  }, [order, day.date, collapsed, actions.busy]);
  return (
    <section id={dayId} tabIndex={-1} data-trip-day={day.date} className="pt-2">
      <div className="mb-2 flex items-center gap-2">
        <button className="flex min-h-11 min-w-0 flex-1 items-center gap-2.5 text-left" aria-expanded={!collapsed} onClick={() => setCollapsed(!collapsed)}>
          <DayStationBadge dayNumber={number} cityCode="DAY" colorVar={accent} size={36} />
          <span className="min-w-0">
            <span className="sr-only">Day {number}, </span>
            <span className={weather ? "block text-sm font-extrabold tracking-tight min-[375px]:text-base sm:text-lg" : "block text-lg font-extrabold tracking-tight"}>{formatDateWithWeekday(day.date)}</span>
            {caption && <span className="block break-words text-xs font-semibold"
              style={{ color: city ? "color-mix(in srgb, " + accent + " 55%, var(--ink))" : "var(--ink-secondary)" }}>
              {caption}
            </span>}
            {summary && <span className="line-clamp-2 text-xs text-[var(--ink-secondary)]">{summary}</span>}
          </span>
          <span aria-hidden className="text-xs text-[var(--ink-muted)]">{collapsed ? "▸" : "▾"}</span>
        </button>
        {weather}
        <button className="journey-action min-w-11 justify-center" aria-label={"Add activity on " + day.date} onClick={add}>
          <PlusIcon className="size-4" /><span className={weather ? "hidden min-[375px]:inline" : undefined}>Activity</span>
        </button>
      </div>
      {!collapsed && <DayCheck date={day.date} actions={actions} />}
      {!collapsed && (
        <div ref={list} className="journey-track">
          {!day.items.length && <button onClick={add} className="min-h-11 w-full rounded-xl border border-dashed border-[var(--border-strong)] text-sm text-[var(--ink-muted)]">Open day · Add an activity</button>}
          {day.items.map((item, i) => {
            const next = day.items[i + 1] ?? nextMorning;
            const link = showTransit && next && connection(item, next, actions.mode);
            const pos = rows.indexOf(item);
            const color = { flight: "var(--osaka)", train: "var(--rail-teal)", idea: "var(--kyoto)", hotel: "var(--rail-amber)" }[item.kind];
            return (
              <div key={item.key} id={dayId + "-" + item.key} tabIndex={-1} data-position={pos >= 0 ? pos : undefined} className="journey-stop"
                style={{ "--line-color": color } as React.CSSProperties}
                data-plan={flexible(item) ? "flexible" : item.kind === "idea" ? "timed" : "booking"}
                data-drop={drag === pos || undefined}>
                {item.kind === "hotel" ? <Hotel actions={actions} item={item} /> : item.kind === "idea"
                  ? <Activity idea={item.idea} actions={actions} compact={flexible(item)}
                      orderControls={flexible(item) && rows.length > 1 && <>
                        <button type="button" className="journey-action" aria-label={"Move " + item.label + " up"}
                          disabled={actions.busy || pos === 0} onClick={() => reorder(item.idea, pos - 1)}>↑ Up</button>
                        <button type="button" className="journey-action" aria-label={"Move " + item.label + " down"}
                          disabled={actions.busy || pos === rows.length - 1} onClick={() => reorder(item.idea, pos + 1)}>↓ Down</button>
                      </>} /> : <Leg actions={actions} item={item} />}
                {flexible(item) && rows.length > 1 && (
                  <div className="journey-order" role="group" aria-label={"Order " + item.label}>
                    <button className="journey-handle" disabled={actions.busy}
                      aria-label={"Drag " + item.label + " or use arrow keys"}
                      onKeyDown={e => {
                        if (["ArrowUp", "ArrowDown"].includes(e.key)) {
                          e.preventDefault();
                          reorder(item.idea, pos + (e.key === "ArrowUp" ? -1 : 1));
                        }
                      }}
                      onPointerDown={e => {
                        if (!e.isPrimary || e.button !== 0 || !list.current) return;
                        cancelDrag.current?.();
                        stopAnimations();
                        cancelDrag.current = beginJourneyDrag(e.nativeEvent, e.currentTarget, list.current, pos, setDrag,
                          index => reorder(item.idea, index));
                      }}>
                      <svg width="16" height="20" viewBox="0 0 16 20" fill="currentColor" aria-hidden="true">
                        <circle cx="5" cy="4" r="1.5" /><circle cx="11" cy="4" r="1.5" />
                        <circle cx="5" cy="10" r="1.5" /><circle cx="11" cy="10" r="1.5" />
                        <circle cx="5" cy="16" r="1.5" /><circle cx="11" cy="16" r="1.5" />
                      </svg>
                    </button>
                  </div>
                )}
                {next && link && <JourneyTransfer mode={actions.mode} country={actions.country} link={link} from={item} to={next} date={day.date} tomorrow={!day.items[i + 1]} cities={actions.cities} />}
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
