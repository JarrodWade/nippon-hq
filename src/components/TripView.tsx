"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from "react";
import type { City, Flight, Idea, IdeaCategory, Member, Stay } from "@/lib/contract";
import { assignedNames, groupFlightsByPerson } from "@/lib/flight-people";
import { googleMapsSearchUrl } from "@/lib/places/links";
import { cityForDate, dayDate, nearestCity, stayOnDay, todayForTrip } from "@/lib/trip-day";
import { apiJson } from "./api";
import {
  IDEA_CATEGORIES,
  categoryLabel,
  deriveTripDateRange,
  formatCityDateSubtitle,
  formatDateRange,
  formatDateWithWeekday,
  formatDayHeading,
  getCityTheme,
} from "./city-theme";
import { CityEditor, type CityEditorState } from "./CityEditor";
import { CityWeather, dayForecastLabel, useCityForecast } from "./CityWeather";
import { DateStrip } from "./DateStrip";
import { locationAlreadyAllowed, requestRoundedLocation } from "./location";
import { IdeaEditor, type IdeaEditorState } from "./IdeaEditor";
import { PlaceSuggest } from "./PlaceSuggest";
import { safeHttpUrl } from "./safe-url";
import { CityPhoto } from "./CityPhoto";
import { FlightEditor, type FlightEditorState } from "./FlightEditor";
import { MemberAvatar } from "./MemberAvatar";
import { HopLine } from "./HopLine";
import { ImportSheet } from "./ImportSheet";
import { DayStationBadge, SafeLinkedText } from "./StationBadge";
import { BedIcon, CategoryIcon, PinIcon, PlaneIcon, SectionLabel } from "./TripIcons";
import { StayEditor, type StayEditorState } from "./StayEditor";
import { SafariHomeScreenHint } from "./TripShell";
import { useTrip } from "./TripProvider";

const WHOLE = "whole";

function ideasFor(ideas: Idea[], cityId: string | null): Idea[] {
  return ideas.filter((idea) => idea.cityId === cityId);
}

function CollapsePanel({ open, children }: { open: boolean; children: ReactNode }) {
  return (
    <div className="collapse-panel" data-open={open ? "true" : "false"}>
      <div>{children}</div>
    </div>
  );
}

function appScroller(): HTMLElement | null {
  return document.getElementById("app-scroll");
}

function stickScrollTop(scroller: HTMLElement, strip: HTMLElement): number {
  return scroller.scrollTop + (strip.getBoundingClientRect().top - scroller.getBoundingClientRect().top);
}

function scrollDayIntoPlace(day: number) {
  const el = document.getElementById(`day-${day}`);
  const scroller = appScroller();
  const strip = document.getElementById("date-strip");
  const pane = document.getElementById("city-itinerary");
  if (!el) return;
  if (!scroller || !strip || !pane) {
    el.scrollIntoView({ behavior: "smooth", block: "start" });
    return;
  }
  const stickAt = Math.max(0, stickScrollTop(scroller, strip));
  scroller.scrollTo({ top: stickAt, behavior: "smooth" });
  const started = performance.now();
  const settle = () => {
    const locked = pane.dataset.locked === "true";
    const stuck = Math.abs(scroller.scrollTop - stickAt) < 2;
    if ((!locked || !stuck) && performance.now() - started < 700) {
      requestAnimationFrame(settle);
      return;
    }
    scroller.scrollTop = stickAt;
    const top = el.getBoundingClientRect().top - pane.getBoundingClientRect().top + pane.scrollTop;
    pane.scrollTo({ top: Math.max(0, top - 8), behavior: "smooth" });
  };
  requestAnimationFrame(settle);
}

function CityItinerary({ children }: { children: ReactNode }) {
  const paneRef = useRef<HTMLDivElement | null>(null);
  const stickAtRef = useRef(0);
  const [locked, setLocked] = useState(false);
  const [paneHeight, setPaneHeight] = useState<number | null>(null);

  useLayoutEffect(() => {
    const scroller = appScroller();
    const strip = document.getElementById("date-strip");
    if (!scroller || !strip) return;

    const measure = () => {
      setPaneHeight(Math.max(180, scroller.clientHeight - strip.offsetHeight));
      if (strip.getBoundingClientRect().top > scroller.getBoundingClientRect().top + 1) {
        stickAtRef.current = Math.max(0, stickScrollTop(scroller, strip));
      }
    };
    const onScroll = () => {
      if (strip.getBoundingClientRect().top <= scroller.getBoundingClientRect().top + 1) {
        setLocked(true);
      }
    };
    measure();
    onScroll();
    scroller.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", measure);
    const observer = new ResizeObserver(measure);
    observer.observe(scroller);
    observer.observe(strip);
    return () => {
      scroller.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", measure);
      observer.disconnect();
    };
  }, []);

  useLayoutEffect(() => {
    const scroller = appScroller();
    const pane = paneRef.current;
    if (!scroller || !pane) return;
    if (!locked) {
      scroller.style.overflowY = "";
      pane.dataset.locked = "false";
      return;
    }

    const strip = document.getElementById("date-strip");
    if (strip && stickAtRef.current <= 0) {
      stickAtRef.current = Math.max(0, stickScrollTop(scroller, strip));
    }
    scroller.scrollTop = stickAtRef.current;
    scroller.style.overflowY = "hidden";
    pane.dataset.locked = "true";
    let lastY = 0;

    const unlockAndScroll = (dy: number) => {
      scroller.style.overflowY = "";
      pane.dataset.locked = "false";
      setLocked(false);
      scroller.scrollTop = Math.max(0, scroller.scrollTop - dy);
    };
    const onWheel = (event: WheelEvent) => {
      if (pane.scrollTop <= 0 && event.deltaY < 0) unlockAndScroll(-event.deltaY);
    };
    const onTouchStart = (event: TouchEvent) => {
      lastY = event.touches[0]?.clientY ?? 0;
    };
    const onTouchMove = (event: TouchEvent) => {
      const y = event.touches[0]?.clientY ?? lastY;
      const dy = y - lastY;
      lastY = y;
      if (pane.scrollTop <= 0 && dy > 0) unlockAndScroll(dy);
    };

    pane.addEventListener("wheel", onWheel, { passive: true });
    pane.addEventListener("touchstart", onTouchStart, { passive: true });
    pane.addEventListener("touchmove", onTouchMove, { passive: true });
    return () => {
      scroller.style.overflowY = "";
      pane.dataset.locked = "false";
      pane.removeEventListener("wheel", onWheel);
      pane.removeEventListener("touchstart", onTouchStart);
      pane.removeEventListener("touchmove", onTouchMove);
    };
  }, [locked]);

  return (
    <div
      id="city-itinerary"
      ref={paneRef}
      data-locked={locked ? "true" : "false"}
      className={locked ? "overscroll-contain pt-2" : undefined}
      style={locked && paneHeight ? { height: paneHeight, overflowY: "auto" } : undefined}
    >
      {children}
    </div>
  );
}

function Chevron({ open }: { open: boolean }) {
  return (
    <svg
      viewBox="0 0 24 24"
      className={`h-4 w-4 shrink-0 text-[var(--ink-muted)] transition-transform ${open ? "rotate-180" : ""}`}
      fill="none"
      stroke="currentColor"
      strokeWidth="2.2"
      strokeLinecap="round"
      aria-hidden="true"
    >
      <path d="M6 9l6 6 6-6" />
    </svg>
  );
}

function flightCode(flight: Flight): string {
  return [flight.airline, flight.flightNumber].filter(Boolean).join(" ") || "Flight";
}

function flightSummary(flight: Flight): string {
  const route = `${flight.fromPlace} → ${flight.toPlace}`;
  return [flightCode(flight), route, flight.departAt].filter(Boolean).join(" · ");
}

function FlightCard({
  flight,
  members,
  onEdit,
}: {
  flight: Flight;
  members: Member[];
  onEdit: () => void;
}) {
  const confirmHref = safeHttpUrl(flight.confirmationUrl);
  const people = assignedNames(flight.travelers, members);
  return (
    <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] px-3.5 py-3">
      <div className="mb-1.5 flex items-center gap-1.5 text-[var(--osaka)]">
        <PlaneIcon className="h-3.5 w-3.5" />
        <span className="text-[11px] font-bold uppercase tracking-wide">Flight</span>
      </div>
      <div className="grid grid-cols-[1fr_auto_1fr] items-end gap-2">
        <div className="min-w-0">
          <p className="truncate text-lg font-extrabold tracking-tight text-[var(--ink)]">{flight.fromPlace}</p>
          <p className="text-xs font-semibold tabular-nums text-[var(--ink-muted)]">{flight.departAt || "Time not set"}</p>
        </div>
        <div className="flex flex-col items-center pb-0.5">
          <p className="text-[11px] font-bold text-[var(--ink-muted)]">{flightCode(flight)}</p>
          <span className="mt-0.5 text-[var(--osaka)]" aria-hidden="true">
            →
          </span>
        </div>
        <div className="min-w-0 text-right">
          <p className="truncate text-lg font-extrabold tracking-tight text-[var(--ink)]">{flight.toPlace}</p>
          <p className="text-xs font-semibold tabular-nums text-[var(--ink-muted)]">{flight.arriveAt || "—"}</p>
        </div>
      </div>
      <div className="mt-1.5 flex items-center justify-between gap-2">
        {flight.confirmation ? (
          <p className="min-w-0 truncate text-xs text-[var(--ink-muted)]">Confirmation {flight.confirmation}</p>
        ) : (
          <span />
        )}
        <div className="flex shrink-0 items-center -space-x-1">
          {people.length === 0 ? (
            <span className="text-[11px] font-semibold text-[var(--ink-muted)]">
              {flight.travelers.trim() || "Everyone"}
            </span>
          ) : (
            people.map((name) => <MemberAvatar key={name} name={name} size={22} />)
          )}
        </div>
      </div>
      <div className="mt-0.5 flex flex-wrap items-center gap-3">
        <button type="button" onClick={onEdit} className="inline-flex min-h-[44px] min-w-[44px] items-center text-xs font-semibold text-[var(--osaka)]">
          Edit
        </button>
        {confirmHref ? (
          <a href={confirmHref} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-[44px] min-w-[44px] items-center text-xs font-semibold text-[var(--osaka)]">
            Confirm
          </a>
        ) : null}
      </div>
    </div>
  );
}

function CompactVotes({ idea }: { idea: Idea }) {
  const { requireMember, upsertIdeaLocal, showToast } = useTrip();
  const [busy, setBusy] = useState(false);

  const vote = async (clicked: -1 | 1) => {
    if (!requireMember() || busy) return;
    const next: -1 | 0 | 1 = idea.myVote === clicked ? 0 : clicked;
    const optimistic: Idea = { ...idea, myVote: next, score: idea.score - idea.myVote + next };
    upsertIdeaLocal(optimistic);
    setBusy(true);
    try {
      const res = await apiJson<{ idea: Idea }>(`/api/ideas/${encodeURIComponent(idea.id)}/vote`, {
        method: "PUT",
        body: JSON.stringify({ vote: next }),
      });
      upsertIdeaLocal(res.idea);
    } catch (err) {
      upsertIdeaLocal(idea);
      showToast(err instanceof Error ? err.message : "Could not save vote.", { tone: "error" });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex shrink-0 items-center gap-0.5">
      <button
        type="button"
        disabled={busy}
        onClick={() => void vote(1)}
        aria-label={`Vote for ${idea.title}`}
        aria-pressed={idea.myVote === 1}
        className={`inline-flex h-11 w-11 items-center justify-center rounded-xl ${
          idea.myVote === 1 ? "bg-[var(--tokyo)] text-white" : "text-[var(--ink-muted)]"
        }`}
      >
        <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round">
          <path d="M18 15l-6-6-6 6" />
        </svg>
      </button>
      <span className="min-w-[1.25rem] text-center text-xs font-bold tabular-nums text-[var(--ink)]">
        {idea.score > 0 ? `+${idea.score}` : idea.score}
      </span>
      <button
        type="button"
        disabled={busy}
        onClick={() => void vote(-1)}
        aria-label={`Vote against ${idea.title}`}
        aria-pressed={idea.myVote === -1}
        className={`inline-flex h-11 w-11 items-center justify-center rounded-xl ${
          idea.myVote === -1 ? "bg-[var(--ink)] text-[var(--bg)]" : "text-[var(--ink-muted)]"
        }`}
      >
        <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round">
          <path d="M6 9l6 6 6-6" />
        </svg>
      </button>
    </div>
  );
}

function PlaceControl({
  idea,
  city,
}: {
  idea: Idea;
  city: City | null;
}) {
  const { requireMember, upsertIdeaLocal, toastUndo, refresh, showToast } = useTrip();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  if (!city || city.dayCount < 1) return null;

  const move = async (day: number | null) => {
    if (!requireMember() || busy) return;
    setBusy(true);
    try {
      const res = await apiJson<{ idea: Idea; changeId: number | null }>(
        `/api/ideas/${encodeURIComponent(idea.id)}`,
        { method: "PATCH", body: JSON.stringify({ day }) },
      );
      upsertIdeaLocal(res.idea);
      toastUndo(day === null ? "Moved to backlog" : `Placed on day ${day}`, res.changeId);
      setOpen(false);
      void refresh();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Could not move idea.", { tone: "error" });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="relative">
      <button
        type="button"
        aria-expanded={open}
        aria-haspopup="listbox"
        onClick={() => setOpen((v) => !v)}
        className="inline-flex min-h-[44px] items-center rounded-full border border-[var(--border)] px-3 text-xs font-semibold text-[var(--ink)]"
      >
        {idea.day ? `Day ${idea.day}` : "Place"}
      </button>
      {open ? (
        <div
          role="listbox"
          aria-label={`Place ${idea.title}`}
          className="absolute left-0 z-20 mt-1 w-56 max-w-[calc(100vw-3rem)] rounded-2xl border border-[var(--border)] bg-[var(--bg)] p-1 shadow-lg"
        >
          {Array.from({ length: city.dayCount }, (_, i) => i + 1).map((n) => {
            const heading = formatDayHeading(n, city.startDate);
            return (
              <button
                key={n}
                type="button"
                role="option"
                aria-selected={idea.day === n}
                disabled={busy}
                onClick={() => void move(n)}
                className="flex min-h-[44px] w-full items-center rounded-xl px-3 text-left text-sm text-[var(--ink)]"
              >
                {heading.dateLabel ? `${heading.primary} · ${heading.dateLabel}` : heading.primary}
              </button>
            );
          })}
          {idea.day !== null ? (
            <button
              type="button"
              role="option"
              aria-selected={false}
              disabled={busy}
              onClick={() => void move(null)}
              className="flex min-h-[44px] w-full items-center rounded-xl px-3 text-left text-sm text-[var(--ink)]"
            >
              Backlog
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

function IdeaRow({
  idea,
  city,
  onOpen,
}: {
  idea: Idea;
  city: City | null;
  onOpen: () => void;
}) {
  const mapHref = safeHttpUrl(idea.mapUrl);
  const linkHref = safeHttpUrl(idea.url);
  const reservationHref = safeHttpUrl(idea.reservationUrl);
  const ticketHref = safeHttpUrl(idea.ticketUrl);
  return (
    <article className="rounded-2xl border border-[var(--border)] bg-[var(--surface-elevated)] p-3">
      <div className="flex items-start gap-2">
        <button type="button" onClick={onOpen} className="min-h-[44px] min-w-0 flex-1 text-left">
          <div className="flex items-start justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
            <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[var(--ink-muted)]">
              <CategoryIcon category={idea.category} className="h-3.5 w-3.5" />
              {categoryLabel(idea.category)}
            </span>
            {idea.isSample ? (
              <span className="rounded-md border border-[var(--amber-border)] bg-[var(--amber-bg)] px-1.5 py-0.5 text-[10px] font-semibold text-[var(--amber-ink)]">
                Sample
              </span>
            ) : null}
            </div>
            {idea.startTime ? (
              <span className="shrink-0 text-xs font-bold tabular-nums text-[var(--ink)]">{idea.startTime}</span>
            ) : null}
          </div>
          <h3 className="mt-0.5 text-[15px] font-bold leading-snug text-[var(--ink)]">{idea.title}</h3>
          {idea.area ? <p className="mt-0.5 text-xs text-[var(--ink-muted)]">{idea.area}</p> : null}
        </button>
        <CompactVotes idea={idea} />
      </div>
      <div className="mt-1 flex flex-wrap items-center gap-2">
        <PlaceControl idea={idea} city={city} />
        {mapHref ? (
          <a href={mapHref} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-[44px] min-w-[44px] items-center text-xs font-semibold text-[var(--osaka)]">
            Map
          </a>
        ) : null}
        {linkHref ? (
          <a href={linkHref} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-[44px] min-w-[44px] items-center text-xs font-semibold text-[var(--osaka)]">
            Link
          </a>
        ) : null}
        {reservationHref ? (
          <a href={reservationHref} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-[44px] min-w-[44px] items-center text-xs font-semibold text-[var(--osaka)]">
            Reserve
          </a>
        ) : null}
        {ticketHref ? (
          <a href={ticketHref} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-[44px] min-w-[44px] items-center text-xs font-semibold text-[var(--osaka)]">
            Ticket
          </a>
        ) : null}
      </div>
      {idea.confirmationImageId ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={`/api/images/${encodeURIComponent(idea.confirmationImageId)}`} alt="" className="mt-2 max-h-40 max-w-full rounded-xl object-contain" />
      ) : null}
    </article>
  );
}

function StayBlock({ stay, onEdit }: { stay: Stay; onEdit: () => void }) {
  const href = safeHttpUrl(stay.url);
  const confirmHref = safeHttpUrl(stay.confirmationUrl);
  const mapsHref = safeHttpUrl(stay.mapUrl) ?? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(stay.name)}`;
  const checkIn = formatDateWithWeekday(stay.checkIn);
  const checkOut = formatDateWithWeekday(stay.checkOut);
  return (
    <button
      type="button"
      onClick={onEdit}
      className="flex min-h-[44px] w-full flex-col gap-2 rounded-2xl border border-[var(--border)] bg-[var(--surface)] px-3.5 py-2.5 text-left transition active:scale-[0.99]"
    >
      <span className="flex w-full items-start justify-between gap-2">
        <span className="flex min-w-0 items-start gap-2">
          <span className="mt-0.5 text-[var(--ink-muted)]">
            <BedIcon className="h-4 w-4" />
          </span>
          <span className="block truncate text-sm font-semibold text-[var(--ink)]">{stay.name}</span>
        </span>
        <span className="flex shrink-0 items-center gap-1">
          <a
            href={mapsHref}
            target="_blank"
            rel="noopener noreferrer"
            onClick={(e) => e.stopPropagation()}
            className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center text-xs font-semibold text-[var(--osaka)]"
          >
            Map
          </a>
          {href ? (
            <a
              href={href}
              target="_blank"
              rel="noopener noreferrer"
              onClick={(e) => e.stopPropagation()}
              className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center text-xs font-semibold text-[var(--osaka)]"
            >
              Link
            </a>
          ) : null}
          {confirmHref ? (
            <a
              href={confirmHref}
              target="_blank"
              rel="noopener noreferrer"
              onClick={(e) => e.stopPropagation()}
              className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center text-xs font-semibold text-[var(--osaka)]"
            >
              Confirm
            </a>
          ) : !href ? (
            <span className="text-xs font-semibold text-[var(--ink-muted)]">Edit</span>
          ) : null}
        </span>
      </span>
      {checkIn || checkOut ? (
        <span className="grid w-full grid-cols-2 gap-2">
          <span>
            <span className="block text-[11px] font-semibold uppercase tracking-wide text-[var(--ink-muted)]">Check-in</span>
            <span className="block text-xs font-semibold text-[var(--ink)]">{checkIn ?? "Not set"}</span>
          </span>
          <span className="text-right">
            <span className="block text-[11px] font-semibold uppercase tracking-wide text-[var(--ink-muted)]">Check-out</span>
            <span className="block text-xs font-semibold text-[var(--ink)]">{checkOut ?? "Not set"}</span>
          </span>
        </span>
      ) : (
        <span className="text-xs text-[var(--ink-muted)]">Stay dates not set</span>
      )}
      {stay.confirmationImageId ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={`/api/images/${encodeURIComponent(stay.confirmationImageId)}`}
          alt=""
          className="max-h-40 max-w-full rounded-xl object-contain"
        />
      ) : null}
    </button>
  );
}

export function TripView() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const {
    bootstrap,
    loading,
    error,
    refresh,
    requireMember,
    upsertIdeaLocal,
    upsertCityLocal,
    toastUndo,
    showToast,
  } = useTrip();

  const cities = bootstrap?.cities ?? [];
  const stays = bootstrap?.stays ?? [];
  const flights = bootstrap?.flights ?? [];
  const members = bootstrap?.members ?? [];
  const ideas = bootstrap?.ideas ?? [];
  const cityParam = searchParams.get("city");

  const today = todayForTrip(cities);
  const todayCity = cityForDate(cities, today);

  const selectedKey = useMemo(() => {
    if (cityParam === WHOLE) return WHOLE;
    if (cityParam && cities.some((c) => c.id === cityParam)) return cityParam;
    if (cities.length === 1) return cities[0]!.id;
    if (todayCity) return todayCity.id;
    if (cities.length > 1) return cities[0]!.id;
    return null;
  }, [cityParam, cities, todayCity]);

  useEffect(() => {
    if (!bootstrap) return;
    if (cities.length === 1 && cityParam !== cities[0]!.id && cityParam !== WHOLE) {
      router.replace(`/?city=${encodeURIComponent(cities[0]!.id)}`);
    } else if (cities.length > 1 && !cityParam) {
      const pick = todayCity ?? cities[0]!;
      router.replace(`/?city=${encodeURIComponent(pick.id)}`);
    }
  }, [bootstrap, cities, cityParam, router, todayCity?.id]);

  const selectedCity = selectedKey && selectedKey !== WHOLE ? cities.find((c) => c.id === selectedKey) ?? null : null;
  const wholeTrip = selectedKey === WHOLE;
  const cityIdeas = ideasFor(ideas, wholeTrip ? null : selectedCity?.id ?? null);
  const backlog = cityIdeas.filter((idea) => idea.day === null);
  const placedCount = cityIdeas.filter((idea) => idea.day !== null).length;
  const cityStays = selectedCity ? stays.filter((s) => s.cityId === selectedCity.id) : [];

  const [cityEditor, setCityEditor] = useState<CityEditorState>({ open: false });
  const [stayEditor, setStayEditor] = useState<StayEditorState>({ open: false });
  const [ideaEditor, setIdeaEditor] = useState<IdeaEditorState>({ open: false });
  const [flightEditor, setFlightEditor] = useState<FlightEditorState>({ open: false });
  const [importOpen, setImportOpen] = useState(false);
  const [categoryFilter, setCategoryFilter] = useState<"all" | IdeaCategory>("all");
  const [quickTitle, setQuickTitle] = useState("");
  const [quickCategory, setQuickCategory] = useState<IdeaCategory>("food");
  const [adding, setAdding] = useState(false);
  const [addingDay, setAddingDay] = useState(false);
  const [activeDay, setActiveDay] = useState<number | null>(null);
  const [collapsedDays, setCollapsedDays] = useState<Set<number>>(new Set());
  const [flightsOpen, setFlightsOpen] = useState(false);
  const locatedRef = useRef(false);
  const { entry: forecast } = useCityForecast(selectedCity?.id ?? "");

  useEffect(() => {
    setCategoryFilter("all");
    setActiveDay(null);
    setCollapsedDays(new Set());
    // Only reset when the selected city changes, not on every poll.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedKey]);

  useEffect(() => {
    if (!bootstrap || cityParam || locatedRef.current || cities.length === 0) return;
    locatedRef.current = true;
    void locationAlreadyAllowed().then(async (allowed) => {
      if (!allowed) return;
      try {
        const coords = await requestRoundedLocation();
        const near = nearestCity(cities, coords);
        if (near) router.replace(`/?city=${encodeURIComponent(near.id)}`);
      } catch {
        // Keep the city already chosen from today's dates.
      }
    });
  }, [bootstrap, cities, cityParam, router]);

  const selectCity = (key: string) => {
    router.push(`/?city=${encodeURIComponent(key)}`);
  };

  const filteredBacklog = categoryFilter === "all" ? backlog : backlog.filter((idea) => idea.category === categoryFilter);

  const quickAdd = async (e: FormEvent, picked?: { title: string; area: string; mapUrl: string }) => {
    e.preventDefault();
    if (!requireMember()) return;
    const title = (picked?.title ?? quickTitle).trim();
    if (!title) return;
    setAdding(true);
    try {
      const res = await apiJson<{ idea: Idea; changeId: number | null }>("/api/ideas", {
        method: "POST",
        body: JSON.stringify({
          cityId: wholeTrip ? null : selectedCity?.id ?? null,
          category: quickCategory,
          title,
          area: picked?.area ?? "",
          mapUrl: picked?.mapUrl ?? googleMapsSearchUrl(title, selectedCity?.name ?? ""),
        }),
      });
      upsertIdeaLocal(res.idea);
      setQuickTitle("");
      toastUndo(`Added ${res.idea.title}`, res.changeId);
      void refresh();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Could not add idea.", { tone: "error" });
    } finally {
      setAdding(false);
    }
  };

  const addDay = async () => {
    if (!selectedCity || !requireMember() || addingDay) return;
    setAddingDay(true);
    try {
      const res = await apiJson<{ city: City; changeId: number | null }>(
        `/api/cities/${encodeURIComponent(selectedCity.id)}`,
        { method: "PATCH", body: JSON.stringify({ dayCount: selectedCity.dayCount + 1 }) },
      );
      upsertCityLocal(res.city);
      toastUndo("Added a day", res.changeId);
      void refresh();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Could not add a day.", { tone: "error" });
    } finally {
      setAddingDay(false);
    }
  };

  const theme = selectedCity ? getCityTheme(selectedCity.name) : null;
  const tripRange = deriveTripDateRange(cities);
  const nextFlight = flights.find((flight) => flight.departAt) ?? flights[0] ?? null;
  const backlogSection =
    selectedCity || wholeTrip ? (
      <section className="mt-5">
        <div className="flex items-center justify-between gap-2">
          <h2>
            <SectionLabel icon={<PinIcon />}>Backlog</SectionLabel>
          </h2>
        </div>

        <form onSubmit={(e) => void quickAdd(e)} className="mt-2">
          <label htmlFor="quick-idea" className="block text-sm font-semibold text-[var(--ink)]">
            Add an idea
          </label>
          <p className="mt-0.5 text-xs text-[var(--ink-muted)]">Search a place or type a title, then save it.</p>
          <div className="mt-1.5 flex gap-2">
            <input
              id="quick-idea"
              type="text"
              value={quickTitle}
              onChange={(e) => setQuickTitle(e.target.value)}
              placeholder="Search a place or add an idea"
              autoComplete="off"
              className="min-h-[46px] min-w-0 flex-1 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3.5 text-base text-[var(--ink)]"
            />
            <button
              type="submit"
              disabled={adding || !quickTitle.trim()}
              className="min-h-[46px] shrink-0 rounded-xl bg-[var(--ink)] px-3.5 text-sm font-semibold text-[var(--bg)] disabled:opacity-40"
            >
              Add
            </button>
          </div>
          <PlaceSuggest
            query={quickTitle}
            city={wholeTrip ? null : selectedCity?.name}
            onPick={(hit) => {
              setQuickTitle(hit.name);
              void quickAdd({ preventDefault() {} } as FormEvent, {
                title: hit.name,
                area: hit.area,
                mapUrl: hit.mapsUrl,
              });
            }}
          />
          <div className="mt-2 flex flex-wrap gap-1.5" role="group" aria-label="Category for the new idea">
            {IDEA_CATEGORIES.map((cat) => (
              <button
                key={cat.value}
                type="button"
                aria-pressed={quickCategory === cat.value}
                onClick={() => setQuickCategory(cat.value)}
                className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-full border px-3 text-xs font-semibold ${
                  quickCategory === cat.value
                    ? "border-transparent bg-[var(--ink)] text-[var(--bg)]"
                    : "border-[var(--border)] bg-[var(--surface)] text-[var(--ink)]"
                }`}
              >
                <CategoryIcon category={cat.value} className="h-3.5 w-3.5" />
                {cat.label}
              </button>
            ))}
          </div>
        </form>

        {backlog.length > 0 ? (
          <div className="mt-3 flex items-center gap-2">
            <label htmlFor="backlog-filter" className="text-sm text-[var(--ink-muted)]">
              Show
            </label>
            <select
              id="backlog-filter"
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value as "all" | IdeaCategory)}
              className="min-h-[44px] w-full max-w-[12rem] rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 text-sm text-[var(--ink)]"
            >
              <option value="all">All</option>
              {IDEA_CATEGORIES.map((cat) => (
                <option key={cat.value} value={cat.value}>
                  {cat.label}
                </option>
              ))}
            </select>
          </div>
        ) : null}

        {filteredBacklog.length === 0 ? (
          <p className="mt-3 text-sm text-[var(--ink-muted)]">
            {backlog.length === 0 ? "Nothing in the backlog yet." : "No ideas in this category."}
          </p>
        ) : (
          <div className="mt-3 space-y-2">
            {filteredBacklog.map((idea) => (
              <IdeaRow
                key={idea.id}
                idea={idea}
                city={selectedCity}
                onOpen={() => {
                  if (!requireMember()) return;
                  setIdeaEditor({ open: true, idea });
                }}
              />
            ))}
          </div>
        )}
      </section>
    ) : null;

  return (
    <main className="flex-1 safe-x pt-4 pb-10">
      <SafariHomeScreenHint />

      {loading && !bootstrap ? (
        <div className="space-y-3" aria-busy="true">
          <div className="h-11 animate-pulse rounded-full bg-[var(--surface)]" />
          <div className="h-40 animate-pulse rounded-3xl bg-[var(--surface)]" />
        </div>
      ) : error && !bootstrap ? (
        <div role="alert" className="rounded-2xl border border-[var(--danger)]/30 bg-[var(--danger-bg)] p-4 text-sm text-[var(--danger)]">
          <p className="font-semibold">Could not load the trip</p>
          <p className="mt-1 text-xs">{error}</p>
          <button type="button" onClick={() => void refresh()} className="mt-3 min-h-[44px] rounded-xl border border-[var(--danger)]/40 px-4 text-xs font-semibold">
            Retry
          </button>
        </div>
      ) : (
        <>
          <div className="space-y-2">
            <div className="flex items-center gap-1.5 overflow-x-auto pb-1 no-scrollbar">
              {cities.map((city) => {
                const t = getCityTheme(city.name);
                const active = selectedKey === city.id;
                const dates = formatDateRange(city.startDate, city.endDate);
                return (
                  <button
                    key={city.id}
                    type="button"
                    onClick={() => selectCity(city.id)}
                    className={`inline-flex min-h-[44px] shrink-0 items-center gap-2 rounded-2xl border px-2.5 py-1.5 text-left ${
                      active ? "border-transparent text-white" : "border-[var(--border)] bg-[var(--surface)] text-[var(--ink)]"
                    }`}
                    style={active ? { background: t.cssVar } : undefined}
                  >
                    <CityPhoto name={city.name} size={32} />
                    <span className="flex flex-col">
                    <span className="text-sm font-bold">{city.name}</span>
                    <span className={`text-[11px] ${active ? "text-white/85" : "text-[var(--ink-muted)]"}`}>
                      {dates ?? "Dates not set"}
                    </span>
                    </span>
                  </button>
                );
              })}
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  if (!requireMember()) return;
                  setCityEditor({ open: true, mode: "create" });
                }}
                className="inline-flex min-h-[44px] items-center rounded-full bg-[var(--ink)] px-3.5 text-sm font-bold text-[var(--bg)]"
              >
                Add city
              </button>
              <button
                type="button"
                onClick={() => {
                  if (!requireMember()) return;
                  setImportOpen(true);
                }}
                className="inline-flex min-h-[44px] items-center rounded-full border border-[var(--border)] px-3 text-sm font-bold text-[var(--ink)]"
              >
                Import
              </button>
            </div>
          </div>
          <div className="mt-1 flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => selectCity(WHOLE)}
              className={`inline-flex min-h-[44px] items-center text-sm font-semibold ${
                wholeTrip ? "text-[var(--ink)]" : "text-[var(--ink-muted)]"
              }`}
            >
              Whole trip
            </button>
            <div className="flex min-w-0 items-center gap-2">
              {tripRange ? <p className="truncate text-xs font-semibold text-[var(--ink-muted)]">{tripRange}</p> : null}
              {members.length > 0 ? (
                <div className="flex items-center -space-x-1.5" aria-label="Trip members">
                  {members.map((member) => (
                    <MemberAvatar key={member.id} name={member.name} size={22} />
                  ))}
                </div>
              ) : null}
            </div>
          </div>

          {cities.length === 0 && !wholeTrip ? (
            <div className="mt-6 rounded-3xl border border-dashed border-[var(--border-strong)] bg-[var(--surface)] px-5 py-8 text-center">
              <p className="text-base font-bold text-[var(--ink)]">No cities yet</p>
              <button
                type="button"
                onClick={() => {
                  if (!requireMember()) return;
                  setCityEditor({ open: true, mode: "create" });
                }}
                className="mt-4 min-h-[44px] rounded-xl bg-[var(--tokyo)] px-4 text-sm font-bold text-white"
              >
                Add city
              </button>
            </div>
          ) : null}

          <section className="mt-4">
            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                aria-expanded={flightsOpen}
                onClick={() => setFlightsOpen((open) => !open)}
                className="flex min-h-[44px] min-w-0 flex-1 items-center justify-between gap-2 text-left"
              >
                <SectionLabel icon={<PlaneIcon />}>Flights</SectionLabel>
                <span className="flex items-center gap-2">
                  <span className="text-xs font-semibold text-[var(--ink-muted)]">
                    {flights.length === 0 ? "None yet" : `${flights.length} ${flights.length === 1 ? "flight" : "flights"}`}
                  </span>
                  <Chevron open={flightsOpen} />
                </span>
              </button>
              <button
                type="button"
                onClick={() => {
                  if (!requireMember()) return;
                  setFlightEditor({ open: true });
                }}
                className="inline-flex min-h-[44px] items-center text-sm font-semibold text-[var(--osaka)]"
              >
                Add flight
              </button>
            </div>
            {!flightsOpen && nextFlight ? (
              <p className="flex items-center gap-1.5 text-sm text-[var(--ink-muted)]">
                <PlaneIcon className="h-3.5 w-3.5" />
                {flightSummary(nextFlight)}
              </p>
            ) : null}
            <CollapsePanel open={flightsOpen}>
              {flights.length === 0 ? (
                <p className="text-sm text-[var(--ink-muted)]">No flights yet</p>
              ) : (
                <div className="mt-1.5 space-y-3">
                  {groupFlightsByPerson(flights, members).map((group) => (
                    <div key={group.name}>
                      <div className="mb-1.5 flex items-center gap-2">
                        {group.name === "Everyone" ? null : <MemberAvatar name={group.name} size={22} />}
                        <h3 className="text-xs font-bold uppercase tracking-wide text-[var(--ink-muted)]">{group.name}</h3>
                      </div>
                      <div className="space-y-2">
                        {group.flights.map((flight) => (
                          <FlightCard
                            key={`${group.name}-${flight.id}`}
                            flight={flight}
                            members={members}
                            onEdit={() => {
                              if (!requireMember()) return;
                              setFlightEditor({ open: true, flight });
                            }}
                          />
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </CollapsePanel>
          </section>

          {selectedCity ? (
          <section className="mt-4 scroll-mt-32">
            <div className="flex items-start justify-between gap-2">
              <div className="flex min-w-0 items-start gap-3">
                <CityPhoto key={selectedCity.id} name={selectedCity.name} size={52} credit />
                  <div className="min-w-0">
                    <h1 className="text-2xl font-extrabold tracking-tight text-[var(--ink)]">{selectedCity.name}</h1>
                    <p className="mt-0.5 text-sm text-[var(--ink-muted)]">{formatCityDateSubtitle(selectedCity)}</p>
                    {selectedCity.region ? <p className="text-xs text-[var(--ink-muted)]">{selectedCity.region}</p> : null}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    if (!requireMember()) return;
                    setCityEditor({ open: true, mode: "edit", city: selectedCity });
                  }}
                  className="inline-flex min-h-[44px] items-center rounded-full border border-[var(--border)] px-3 text-sm font-semibold"
                >
                  Edit
                </button>
              </div>

              {selectedCity.notes ? (
                <p className="mt-2 text-sm text-[var(--ink-muted)] whitespace-pre-wrap">
                  <SafeLinkedText text={selectedCity.notes} />
                </p>
              ) : null}

              <CityWeather cityId={selectedCity.id} cities={cities} />
              <DateStrip
                dayCount={selectedCity.dayCount}
                startDate={selectedCity.startDate}
                cityName={selectedCity.name}
                plannedDays={new Set(cityIdeas.filter((idea) => idea.day !== null).map((idea) => idea.day!))}
                today={today}
                activeDay={activeDay}
                onPick={(day) => {
                  setCollapsedDays((prev) => {
                    const next = new Set(prev);
                    next.delete(day);
                    return next;
                  });
                  setActiveDay(day);
                  requestAnimationFrame(() => {
                    scrollDayIntoPlace(day);
                  });
                }}
              />

              <CityItinerary key={selectedCity.id}>
              <div className="mt-4">
                <div className="flex items-center justify-between gap-2">
                  <h2>
                    <SectionLabel icon={<BedIcon />}>Hotel</SectionLabel>
                  </h2>
                  <button
                    type="button"
                    onClick={() => {
                      if (!requireMember()) return;
                      setStayEditor({ open: true, mode: "create", city: selectedCity });
                    }}
                    className="inline-flex min-h-[44px] items-center text-sm font-semibold text-[var(--osaka)]"
                  >
                    Add hotel
                  </button>
                </div>
                {cityStays.length === 0 ? (
                  <p className="text-sm text-[var(--ink-muted)]">No hotel yet</p>
                ) : (
                  <div className="mt-1.5 space-y-2">
                    {cityStays.map((stay) => (
                      <StayBlock
                        key={stay.id}
                        stay={stay}
                        onEdit={() => {
                          if (!requireMember()) return;
                          setStayEditor({ open: true, mode: "edit", city: selectedCity, stay });
                        }}
                      />
                    ))}
                  </div>
                )}
              </div>

              <div className="mt-5">
                <div className="flex min-h-[44px] items-center justify-between">
                  <h2 className="text-sm font-bold text-[var(--ink)]">Days</h2>
                  {placedCount > 0 ? <span className="text-xs font-semibold text-[var(--ink-muted)]">{placedCount} placed</span> : null}
                </div>
                {selectedCity.dayCount === 0 ? (
                  <button
                    type="button"
                    disabled={addingDay}
                    onClick={() => void addDay()}
                    className="mt-1 min-h-[44px] text-sm font-semibold text-[var(--osaka)]"
                  >
                    Add a day
                  </button>
                ) : (
                  <div className="mt-2 space-y-3">
                    {Array.from({ length: selectedCity.dayCount }, (_, i) => i + 1).map((n) => {
                      const heading = formatDayHeading(n, selectedCity.startDate);
                      const dayIdeas = cityIdeas.filter((idea) => idea.day === n);
                      const date = dayDate(selectedCity.startDate, n);
                      const hotel = stayOnDay(cityStays, selectedCity.id, date);
                      const weatherLine = dayForecastLabel(forecast, date);
                      const open = !collapsedDays.has(n);
                      return (
                        <div
                          key={n}
                          id={`day-${n}`}
                          className={`scroll-mt-2 rounded-2xl border bg-[var(--surface)] p-3 ${
                            activeDay === n || date === today ? "border-[var(--tokyo)]" : "border-[var(--border)]"
                          }`}
                        >
                          <button
                            type="button"
                            aria-expanded={open}
                            onClick={() =>
                              setCollapsedDays((prev) => {
                                const next = new Set(prev);
                                if (next.has(n)) next.delete(n);
                                else next.add(n);
                                return next;
                              })
                            }
                            className="flex min-h-[44px] w-full items-center gap-2.5 text-left"
                          >
                            {theme ? (
                              <DayStationBadge dayNumber={n} cityCode={theme.code} colorVar={theme.cssVar} />
                            ) : null}
                            <div className="min-w-0 flex-1">
                              <p className="text-sm font-bold text-[var(--ink)]">{heading.primary}</p>
                              {heading.dateLabel ? (
                                <p className="text-xs text-[var(--ink-muted)]">{heading.dateLabel}</p>
                              ) : null}
                              {!open ? (
                                <p className="text-xs text-[var(--ink-muted)]">
                                  {dayIdeas.length === 0 ? "No stops" : `${dayIdeas.length} ${dayIdeas.length === 1 ? "stop" : "stops"}`}
                                </p>
                              ) : null}
                            </div>
                            {weatherLine ? (
                              <p className="shrink-0 text-right text-[11px] font-semibold text-[var(--ink-muted)]">{weatherLine}</p>
                            ) : null}
                            <Chevron open={open} />
                          </button>
                          <CollapsePanel open={open}>
                            {hotel ? (
                              <p className="mt-2 flex items-center gap-1.5 text-xs font-semibold text-[var(--ink-muted)]">
                                <BedIcon className="h-3.5 w-3.5" />
                                Staying at {hotel.name}
                              </p>
                            ) : null}
                            {dayIdeas.length > 0 ? (
                              <div className="mt-2 space-y-2">
                                {dayIdeas.map((idea, index) => {
                                  const next = dayIdeas[index + 1];
                                  return (
                                    <div key={idea.id}>
                                      <IdeaRow
                                        idea={idea}
                                        city={selectedCity}
                                        onOpen={() => {
                                          if (!requireMember()) return;
                                          setIdeaEditor({ open: true, idea });
                                        }}
                                      />
                                      {next ? (
                                        <HopLine
                                          from={[idea.title, idea.area, selectedCity.name].filter(Boolean).join(" ")}
                                          to={[next.title, next.area, selectedCity.name].filter(Boolean).join(" ")}
                                          toLabel={next.title}
                                        />
                                      ) : null}
                                    </div>
                                  );
                                })}
                              </div>
                            ) : null}
                          </CollapsePanel>
                        </div>
                      );
                    })}
                    <button
                      type="button"
                      disabled={addingDay}
                      onClick={() => void addDay()}
                      className="min-h-[44px] w-full rounded-xl border border-[var(--border)] text-sm font-semibold text-[var(--ink)] disabled:opacity-50"
                    >
                      {addingDay ? "Adding..." : "Add a day"}
                    </button>
                  </div>
                )}
              </div>
              {backlogSection}
              </CityItinerary>
            </section>
          ) : null}

          {wholeTrip ? (
            <section className="mt-4">
              <h1 className="text-2xl font-extrabold tracking-tight text-[var(--ink)]">Whole trip</h1>
              {tripRange ? <p className="mt-0.5 text-sm text-[var(--ink-muted)]">{tripRange}</p> : null}
              {cities.length > 0 ? (
                <div className="mt-3 space-y-2">
                  {cities.map((city) => (
                    <button
                      key={city.id}
                      type="button"
                      onClick={() => selectCity(city.id)}
                      className="flex min-h-[56px] w-full items-center gap-3 rounded-2xl border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-left"
                    >
                      <CityPhoto name={city.name} size={40} />
                      <span className="min-w-0 flex-1">
                        <span className="block text-sm font-bold text-[var(--ink)]">{city.name}</span>
                        <span className="block text-xs text-[var(--ink-muted)]">{formatCityDateSubtitle(city)}</span>
                      </span>
                    </button>
                  ))}
                </div>
              ) : null}
            </section>
          ) : null}

          {wholeTrip ? backlogSection : null}
        </>
      )}

      <CityEditor
        state={cityEditor}
        onClose={() => setCityEditor({ open: false })}
        onSaved={(city) => selectCity(city.id)}
      />
      <StayEditor state={stayEditor} onClose={() => setStayEditor({ open: false })} />
      <IdeaEditor state={ideaEditor} cities={cities} onClose={() => setIdeaEditor({ open: false })} />
      <FlightEditor state={flightEditor} onClose={() => setFlightEditor({ open: false })} />
      <ImportSheet open={importOpen} cities={cities} onClose={() => setImportOpen(false)} />
    </main>
  );
}
