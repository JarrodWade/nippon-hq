"use client";

import { useParams, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from "react";
import type { City, Flight, Idea, IdeaCategory, Stay, Train } from "@/lib/contract";
import { flightHopQueries, ideaMapsQuery, stayMapsQuery, trainHopQueries } from "@/lib/day-hops";
import { formatDurationMinutes } from "@/lib/duration";
import { flightDurationMinutes, flightRouteTitle, flightsOnDay, parseFlightWhen } from "@/lib/flight-display";
import { googleMapsSearchUrl } from "@/lib/places/links";
import { trainDurationMinutes, trainsOnDay } from "@/lib/train-display";
import { cityForDate, dayDate, nearestCity, stayOnDay, staysOnDay, todayForTrip } from "@/lib/trip-day";
import { apiJson } from "./api";
import {
  IDEA_CATEGORIES,
  categoryLabel,
  deriveTripDateRange,
  cityPickerLabel,
  formatCityDateSubtitle,
  formatDateRange,
  formatDayHeading,
  formatStationNumber,
  getCityTheme,
} from "./city-theme";
import { CityEditor, type CityEditorState } from "./CityEditor";
import { CityWeather, dayForecastLabel, useCityForecast } from "./CityWeather";
import { DateStrip } from "./DateStrip";
import { requestRoundedLocationWhenPossible } from "./location";
import { IdeaEditor, type IdeaEditorState } from "./IdeaEditor";
import { PlaceSuggest } from "./PlaceSuggest";
import { safeHttpUrl } from "./safe-url";
import { CityPhoto } from "./CityPhoto";
import { DocumentThumbs } from "./DocumentAttach";
import { DocumentsFolder } from "./DocumentsFolder";
import { UnmatchedMailSheet } from "./UnmatchedMailSheet";
import { FlightEditor, type FlightEditorState } from "./FlightEditor";
import { TrainEditor, type TrainEditorState } from "./TrainEditor";
import { MemberAvatar } from "./MemberAvatar";
import { HopLine, MapsDirLink } from "./HopLine";
import { ImportSheet } from "./ImportSheet";
import { JapanStationBadge, ShinkansenIcon } from "./icons/JapanUIElements";
import { ModalSheet, SafeLinkedText } from "./StationBadge";
import { BedIcon, CategoryIcon, PinIcon, PlaneIcon, PlusIcon, SectionLabel, TrainIcon } from "./TripIcons";
import { StayEditor, type StayEditorState } from "./StayEditor";
import { CategoryBubbles, type CategoryBubbleId } from "./CategoryBubbles";
import { BackButton } from "./BackButton";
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

function scrollDayIntoPlace(day: number) {
  const el = document.getElementById(`day-${day}`);
  const anchor = document.getElementById("date-strip-anchor");
  if (!el) return;
  const header = document.querySelector("header.app-top-bar");
  const toast = document.querySelector("[role='status']");
  const stickLine = (header?.getBoundingClientRect().bottom ?? 0) + (toast?.getBoundingClientRect().height ?? 0);
  if (anchor) {
    const stickAt = window.scrollY + (anchor.getBoundingClientRect().top - stickLine);
    if (stickAt > window.scrollY) window.scrollTo({ top: stickAt });
  }
  requestAnimationFrame(() => {
    const dayEl = document.getElementById(`day-${day}`);
    if (!dayEl) return;
    const stripH = document.getElementById("date-strip")?.offsetHeight ?? 0;
    const top = dayEl.getBoundingClientRect().top + window.scrollY - stickLine - stripH;
    window.scrollTo({ top: Math.max(0, top), behavior: "smooth" });
  });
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
      showToast(err instanceof Error ? err.message : "Could not move activity.", { tone: "error" });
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
      <button type="button" onClick={onOpen} className="min-h-[44px] w-full text-left">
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
            {idea.needsTypeReview ? (
              <span className="rounded-md border border-[var(--amber-border)] bg-[var(--amber-bg)] px-1.5 py-0.5 text-[10px] font-semibold text-[var(--amber-ink)]">
                Review type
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
      <DocumentThumbs documents={idea.documents ?? []} />
    </article>
  );
}

function DayHotelLine({
  stay,
  leaving,
  arriving,
  transfer,
  colorVar,
}: {
  stay: Stay;
  leaving: boolean;
  arriving: boolean;
  transfer: boolean;
  colorVar?: string;
}) {
  const station = (
    <span aria-hidden="true" className="shrink-0">
      <JapanStationBadge code="G" size={18} />
    </span>
  );
  if (leaving && !arriving) {
    return (
      <div
        className="rounded-xl border px-2.5 py-2"
        style={{
          borderColor: colorVar ?? "var(--rail-amber)",
          background: "color-mix(in srgb, var(--rail-amber) 14%, var(--surface))",
        }}
      >
        <p className="text-[11px] font-extrabold uppercase tracking-wide" style={{ color: colorVar ?? "var(--rail-amber)" }}>
          Checkout
        </p>
        <p className="mt-0.5 flex items-center gap-1.5 text-sm font-extrabold text-[var(--ink)]">
          <BedIcon className="h-3.5 w-3.5" />
          Checking out of {stay.name}
          {station}
        </p>
      </div>
    );
  }
  if (transfer && arriving) {
    return (
      <p className="flex items-center gap-1.5 text-xs font-bold text-[var(--osaka)]">
        <BedIcon className="h-3.5 w-3.5" />
        Checking into {stay.name}
        {station}
      </p>
    );
  }
  return (
    <p className="flex items-center gap-1.5 text-xs font-semibold text-[var(--ink-muted)]">
      <BedIcon className="h-3.5 w-3.5" />
      Staying at {stay.name}
      {station}
    </p>
  );
}

function DayTrainLine({
  train,
  colorVar,
  onOpen,
}: {
  train: Train;
  colorVar?: string;
  onOpen: () => void;
}) {
  const minutes = trainDurationMinutes(train);
  return (
    <button
      type="button"
      onClick={onOpen}
      className="w-full rounded-xl border px-2.5 py-2 text-left"
      style={{
        borderColor: colorVar ?? "var(--rail-teal)",
        background: "color-mix(in srgb, var(--rail-teal) 14%, var(--surface))",
      }}
    >
      <p className="text-[11px] font-extrabold uppercase tracking-wide" style={{ color: colorVar ?? "var(--rail-teal)" }}>
        Train
      </p>
      <p className="mt-0.5 flex items-start gap-1.5 text-sm font-extrabold tabular-nums text-[var(--ink)]">
        <ShinkansenIcon className="mt-0.5 h-4 w-5 shrink-0" />
        <span className="min-w-0">
          <span className="block">{train.origin} to {train.destination}</span>
          <span className="mt-0.5 block text-xs font-semibold text-[var(--ink-muted)]">
            {[
              train.departTime && train.arriveTime ? `${train.departTime} → ${train.arriveTime}` : train.departTime || train.arriveTime || "",
              train.seat.trim() ? `Seat ${train.seat.trim()}` : "",
              minutes ? formatDurationMinutes(minutes) : "",
            ]
              .filter(Boolean)
              .join(" · ")}
          </span>
        </span>
      </p>
    </button>
  );
}

function DayFlightLine({
  flight,
  colorVar,
  onOpen,
}: {
  flight: Flight;
  colorVar?: string;
  onOpen: () => void;
}) {
  const duration = flightDurationMinutes(flight);
  const depart = parseFlightWhen(flight.departAt);
  const arrive = parseFlightWhen(flight.arriveAt);
  const clocks = [depart.timeLabel || depart.time, arrive.timeLabel || arrive.time].filter(Boolean).join(" → ");
  return (
    <button
      type="button"
      onClick={onOpen}
      className="w-full rounded-xl border px-2.5 py-2 text-left"
      style={{
        borderColor: colorVar ?? "var(--osaka)",
        background: "color-mix(in srgb, var(--osaka) 14%, var(--surface))",
      }}
    >
      <p className="text-[11px] font-extrabold uppercase tracking-wide" style={{ color: colorVar ?? "var(--osaka)" }}>
        Flight
      </p>
      <p className="mt-0.5 flex items-start gap-1.5 text-sm font-extrabold tabular-nums text-[var(--ink)]">
        <PlaneIcon className="mt-0.5 h-4 w-4 shrink-0" />
        <span className="min-w-0">
          <span className="block">{flightRouteTitle(flight.fromPlace, flight.toPlace)}</span>
          <span className="mt-0.5 block text-xs font-semibold text-[var(--ink-muted)]">
            {[clocks, duration ? formatDurationMinutes(duration) : ""].filter(Boolean).join(" · ")}
          </span>
        </span>
      </p>
    </button>
  );
}

export function TripView() {
  const params = useParams<{ tripId: string }>();
  const tripId = params.tripId;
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
  const members = bootstrap?.members ?? [];
  const ideas = bootstrap?.ideas ?? [];
  const trains = bootstrap?.trains ?? [];
  const flights = bootstrap?.flights ?? [];
  const documents = bootstrap?.documents ?? [];
  const waitingDocuments = documents.filter((doc) => doc.status === "waiting");
  const unmatchedMail = bootstrap?.unmatchedMail ?? [];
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
      router.replace(`/trips/${tripId}/?city=${encodeURIComponent(cities[0]!.id)}`);
    } else if (cities.length > 1 && !cityParam) {
      const pick = todayCity ?? cities[0]!;
      router.replace(`/trips/${tripId}/?city=${encodeURIComponent(pick.id)}`);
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
  const [trainEditor, setTrainEditor] = useState<TrainEditorState>({ open: false });
  const [reviewOpen, setReviewOpen] = useState(false);
  const [unmatchedOpen, setUnmatchedOpen] = useState(false);
  const reviewPrompted = useRef(false);
  const unmatchedPrompted = useRef(false);
  const [categoryFilter, setCategoryFilter] = useState<"all" | IdeaCategory>("all");
  const [quickTitle, setQuickTitle] = useState("");
  const [quickCategory, setQuickCategory] = useState<IdeaCategory>("food");
  const [adding, setAdding] = useState(false);
  const [addingDay, setAddingDay] = useState(false);
  const [activeDay, setActiveDay] = useState<number | null>(null);
  const [collapsedDays, setCollapsedDays] = useState<Set<number>>(new Set());
  const [addChoiceOpen, setAddChoiceOpen] = useState(false);
  const locatedRef = useRef(false);
  const jump = searchParams.get("jump");

  useEffect(() => {
    if (!bootstrap || unmatchedPrompted.current || unmatchedMail.length === 0) return;
    unmatchedPrompted.current = true;
    setUnmatchedOpen(true);
  }, [bootstrap, unmatchedMail.length]);

  useEffect(() => {
    if (!bootstrap || reviewPrompted.current || unmatchedMail.length > 0 || waitingDocuments.length === 0) return;
    reviewPrompted.current = true;
    setReviewOpen(true);
  }, [bootstrap, unmatchedMail.length, waitingDocuments.length]);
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
    void requestRoundedLocationWhenPossible()
      .then((coords) => {
        const near = nearestCity(cities, coords);
        if (near) router.replace(`/trips/${tripId}/?city=${encodeURIComponent(near.id)}`);
      })
      .catch(() => {
        // Keep the city already chosen from today's dates.
      });
  }, [bootstrap, cities, cityParam, router]);

  const selectCity = (key: string) => {
    router.push(`/trips/${tripId}/?city=${encodeURIComponent(key)}`);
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
      showToast(err instanceof Error ? err.message : "Could not add activity.", { tone: "error" });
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
  const tonightStay = selectedCity
    ? stayOnDay(cityStays, selectedCity.id, today && cityForDate(cities, today)?.id === selectedCity.id ? today : selectedCity.startDate)
    : null;

  useEffect(() => {
    if (!jump || !bootstrap) return;
    const target = jump === "places" ? "backlog" : jump === "days" ? "days-section" : null;
    if (!target) return;
    const timer = window.setTimeout(() => {
      document.getElementById(target)?.scrollIntoView({ behavior: "smooth", block: "start" });
    }, 80);
    return () => window.clearTimeout(timer);
  }, [jump, bootstrap, selectedKey]);

  const pickBubble = (id: CategoryBubbleId) => {
    if (id === "flights") {
      router.push(`/trips/${tripId}/flights`);
      return;
    }
    if (id === "stays") {
      router.push(`/trips/${tripId}/stays`);
      return;
    }
    if (id === "places") {
      document.getElementById("backlog")?.scrollIntoView({ behavior: "smooth", block: "start" });
      return;
    }
    if (id === "days") {
      if (!selectedCity && cities[0]) {
        router.push(`/trips/${tripId}/?city=${encodeURIComponent(cities[0].id)}&jump=days`);
        return;
      }
      document.getElementById("days-section")?.scrollIntoView({ behavior: "smooth", block: "start" });
      return;
    }
    setAddChoiceOpen(true);
  };

  const backlogSection =
    selectedCity || wholeTrip ? (
      <section id="backlog" className="mt-5 scroll-mt-32">
        <div className="flex items-center justify-between gap-2">
          <h2>
            <SectionLabel icon={<PinIcon />}>Backlog</SectionLabel>
          </h2>
        </div>

        <form onSubmit={(e) => void quickAdd(e)} className="mt-2">
          <label htmlFor="quick-idea" className="block text-sm font-semibold text-[var(--ink)]">
            Add an activity
          </label>
          <p className="mt-0.5 text-xs text-[var(--ink-muted)]">Search a place or type a title, then save it.</p>
          <div className="mt-1.5 flex gap-2">
            <input
              id="quick-idea"
              type="text"
              value={quickTitle}
              onChange={(e) => setQuickTitle(e.target.value)}
              placeholder="Search a place or add an activity"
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
          <div className="mt-2 flex flex-wrap gap-1.5" role="group" aria-label="Category for the new activity">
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
            {backlog.length === 0 ? "Nothing in the backlog yet." : "No activities in this category."}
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
      <div className="mb-3">
        <BackButton href="/" label="My Trips" />
      </div>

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
                const active = selectedKey === city.id;
                const dates = formatDateRange(city.startDate, city.endDate);
                return (
                  <button
                    key={city.id}
                    type="button"
                    onClick={() => selectCity(city.id)}
                    className={`inline-flex min-h-[44px] shrink-0 items-center gap-2 rounded-2xl border px-2.5 py-1.5 text-left ${
                      active ? "border-[#FF453A]/40 bg-[#FF453A]/15 text-white" : "border-white/[0.08] bg-[#1C1C1E] text-[var(--ink)]"
                    }`}
                  >
                    <CityPhoto name={city.name} size={32} />
                    <span className="flex flex-col">
                    <span className="text-sm font-bold tracking-tight">{city.name}</span>
                    <span className={`text-[11px] tabular-nums ${active ? "text-white/85" : "text-[var(--ink-muted)]"}`}>
                      {dates ?? cityPickerLabel(city, cities)}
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
                className="group inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-white/[0.09] bg-[#1C1C1E] px-3.5 text-sm font-bold tracking-tight text-white transition-colors hover:bg-[#2C2C2E]"
              >
                <PlusIcon className="h-4 w-4 text-white/85" />
                Add city
              </button>
              <button
                type="button"
                onClick={() => router.push(`/trips/${tripId}/trains`)}
                className="group inline-flex min-h-[44px] items-center gap-2 rounded-full border border-white/[0.09] bg-[#1C1C1E] px-3.5 text-sm font-bold tracking-tight text-white transition-colors hover:bg-[#2C2C2E]"
              >
                <img src="/images/icon-trains.png" alt="Trains" className="w-14 h-8 object-contain mix-blend-lighten group-hover:translate-x-0.5 transition-transform select-none pointer-events-none" />
                Trains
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
              {tripRange ? <p className="truncate text-xs font-semibold tabular-nums text-[var(--ink-muted)]">{tripRange}</p> : null}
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

          <div className="mt-4">
            <CategoryBubbles onPick={pickBubble} />
          </div>

          <DocumentsFolder documents={documents} onReview={() => setReviewOpen(true)} />

          {selectedCity ? (
          <section className="mt-4 scroll-mt-32">
            <div className="flex items-start justify-between gap-2">
              <div className="flex min-w-0 items-start gap-3">
                <CityPhoto key={selectedCity.id} name={selectedCity.name} size={52} credit />
                  <div className="min-w-0">
                    <h1 className="text-2xl font-extrabold tracking-tight text-[var(--ink)]">{selectedCity.name}</h1>
                    <p className="mt-0.5 text-sm tabular-nums text-[var(--ink-muted)]">{formatCityDateSubtitle(selectedCity)}</p>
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

              {tonightStay ? (
                <p className="mt-3 flex items-center gap-1.5 text-sm font-semibold text-[var(--ink)]">
                  <BedIcon className="h-4 w-4 text-[var(--ink-muted)]" />
                  Tonight: {tonightStay.name}
                </p>
              ) : null}

              <div id="days-section" className="mt-5 scroll-mt-32">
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
                      const hotels = staysOnDay(cityStays, selectedCity.id, date);
                      const dayTrains = trainsOnDay(trains, selectedCity, date, cities);
                      const dayFlights = flightsOnDay(flights, selectedCity, date, cities);
                      const transfer = hotels.some((entry) => entry.leaving) && hotels.some((entry) => entry.arriving);
                      const firstAfterHotel = dayFlights[0]
                        ? { query: flightHopQueries(dayFlights[0], selectedCity).arrive, label: flightHopQueries(dayFlights[0], selectedCity).arrive }
                        : dayTrains[0]
                          ? { query: trainHopQueries(dayTrains[0], selectedCity).arrive, label: trainHopQueries(dayTrains[0], selectedCity).arrive }
                          : dayIdeas[0]
                            ? { query: ideaMapsQuery(dayIdeas[0], selectedCity.name), label: dayIdeas[0].title }
                            : null;
                      const firstAfterFlight = dayTrains[0]
                        ? { query: trainHopQueries(dayTrains[0], selectedCity).arrive, label: trainHopQueries(dayTrains[0], selectedCity).arrive }
                        : dayIdeas[0]
                          ? { query: ideaMapsQuery(dayIdeas[0], selectedCity.name), label: dayIdeas[0].title }
                          : null;
                      const firstAfterTrain = dayIdeas[0]
                        ? { query: ideaMapsQuery(dayIdeas[0], selectedCity.name), label: dayIdeas[0].title }
                        : null;
                      const weatherLine = dayForecastLabel(forecast, date);
                      const open = !collapsedDays.has(n);
                      return (
                        <div
                          key={n}
                          id={`day-${n}`}
                          data-snap-start=""
                          className={`scroll-mt-3 rounded-2xl border border-white/[0.09] bg-[#1C1C1E] p-4 transition-transform active:scale-[0.99] [--ink:#fff] [--ink-muted:#b9b9c0] [--surface:#1c1c1e] [--surface-elevated:#2c2c2e] [--bg:#1c1c1e] [--border:#ffffff14] [--osaka:#64b5ff] ${
                            activeDay === n || date === today ? "ring-1 ring-[var(--tokyo)]" : ""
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
                            className="flex min-h-[44px] w-full items-center gap-2.5 text-left tabular-nums"
                          >
                            {theme ? (
                              <span aria-hidden="true" className="shrink-0">
                                <JapanStationBadge
                                  code={theme.code}
                                  number={formatStationNumber(n)}
                                  color={selectedCity.id === cities[0]?.id ? "#E60012" : theme.cssVar}
                                />
                              </span>
                            ) : null}
                            <div className="min-w-0 flex-1">
                              <p className="text-sm font-bold text-[var(--ink)]">{heading.primary}</p>
                              {heading.dateLabel ? (
                                <p className="text-xs text-[var(--ink-muted)]">{heading.dateLabel}</p>
                              ) : null}
                              {!open ? (
                                <p className="text-xs text-[var(--ink-muted)]">
                                  {dayTrains.length > 0
                                    ? dayTrains.map((train) => `${train.origin} to ${train.destination}`).join(" · ")
                                    : dayIdeas.length === 0
                                      ? "No stops"
                                      : `${dayIdeas.length} ${dayIdeas.length === 1 ? "stop" : "stops"}`}
                                </p>
                              ) : null}
                            </div>
                            {weatherLine ? (
                              <p className="shrink-0 text-right text-[11px] font-semibold text-[var(--ink-muted)]">{weatherLine}</p>
                            ) : null}
                            <Chevron open={open} />
                          </button>
                          <CollapsePanel open={open}>
                            {hotels.length > 0 ? (
                              <div className="mt-3 space-y-1.5 border-t border-white/[0.06] pt-2.5">
                                {hotels.map((entry, index) => {
                                  const nextHotel = hotels[index + 1];
                                  return (
                                    <div key={entry.stay.id}>
                                      <DayHotelLine
                                        stay={entry.stay}
                                        leaving={entry.leaving}
                                        arriving={entry.arriving}
                                        transfer={transfer}
                                        colorVar={theme?.cssVar}
                                      />
                                      {nextHotel ? (
                                        <MapsDirLink
                                          from={stayMapsQuery(entry.stay, selectedCity.name)}
                                          to={stayMapsQuery(nextHotel.stay, selectedCity.name)}
                                          toLabel={nextHotel.stay.name}
                                        />
                                      ) : firstAfterHotel ? (
                                        <MapsDirLink
                                          from={stayMapsQuery(entry.stay, selectedCity.name)}
                                          to={firstAfterHotel.query}
                                          toLabel={firstAfterHotel.label}
                                        />
                                      ) : null}
                                    </div>
                                  );
                                })}
                              </div>
                            ) : null}
                            {dayFlights.length > 0 ? (
                              <div className="mt-2 space-y-1.5">
                                {dayFlights.map((flight, index) => {
                                  const nextFlight = dayFlights[index + 1];
                                  return (
                                    <div key={flight.id}>
                                      <DayFlightLine
                                        flight={flight}
                                        colorVar={theme?.cssVar}
                                        onOpen={() => {
                                          if (!requireMember()) return;
                                          setFlightEditor({ open: true, flight });
                                        }}
                                      />
                                      {nextFlight ? (
                                        <MapsDirLink
                                          from={flightHopQueries(flight, selectedCity).leave}
                                          to={flightHopQueries(nextFlight, selectedCity).arrive}
                                          toLabel={flightHopQueries(nextFlight, selectedCity).arrive}
                                        />
                                      ) : firstAfterFlight ? (
                                        <MapsDirLink
                                          from={flightHopQueries(flight, selectedCity).leave}
                                          to={firstAfterFlight.query}
                                          toLabel={firstAfterFlight.label}
                                        />
                                      ) : null}
                                    </div>
                                  );
                                })}
                              </div>
                            ) : null}
                            {dayTrains.length > 0 ? (
                              <div className="mt-2 space-y-1.5">
                                {dayTrains.map((train, index) => {
                                  const nextTrain = dayTrains[index + 1];
                                  return (
                                    <div key={train.id}>
                                      <DayTrainLine
                                        train={train}
                                        colorVar={theme?.cssVar}
                                        onOpen={() => {
                                          if (!requireMember()) return;
                                          setTrainEditor({ open: true, train });
                                        }}
                                      />
                                      {nextTrain ? (
                                        <MapsDirLink
                                          from={trainHopQueries(train, selectedCity).leave}
                                          to={trainHopQueries(nextTrain, selectedCity).arrive}
                                          toLabel={trainHopQueries(nextTrain, selectedCity).arrive}
                                        />
                                      ) : firstAfterTrain ? (
                                        <MapsDirLink
                                          from={trainHopQueries(train, selectedCity).leave}
                                          to={firstAfterTrain.query}
                                          toLabel={firstAfterTrain.label}
                                        />
                                      ) : null}
                                    </div>
                                  );
                                })}
                              </div>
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
                                          from={ideaMapsQuery(idea, selectedCity.name)}
                                          to={ideaMapsQuery(next, selectedCity.name)}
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
            </section>
          ) : null}

          {wholeTrip ? (
            <section className="mt-4">
              <h1 className="text-2xl font-extrabold tracking-tight text-[var(--ink)]">Whole trip</h1>
              {tripRange ? <p className="mt-0.5 text-sm tabular-nums text-[var(--ink-muted)]">{tripRange}</p> : null}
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
                        <span className="block text-xs tabular-nums text-[var(--ink-muted)]">{formatCityDateSubtitle(city)}</span>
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
      <TrainEditor state={trainEditor} onClose={() => setTrainEditor({ open: false })} />
      <UnmatchedMailSheet
        open={unmatchedOpen}
        mail={unmatchedMail}
        currentTripId={tripId}
        onClose={() => setUnmatchedOpen(false)}
        onAssigned={() => {
          if (unmatchedMail.length <= 1) {
            setUnmatchedOpen(false);
            reviewPrompted.current = false;
          }
        }}
      />
      <ImportSheet
        open={reviewOpen}
        cities={cities}
        waitingDocuments={waitingDocuments}
        onClose={() => setReviewOpen(false)}
      />
      <ModalSheet
        open={addChoiceOpen}
        title="Add"
        icon={<PlusIcon className="h-5 w-5 text-[var(--ink)]" />}
        onClose={() => setAddChoiceOpen(false)}
      >
        <div className="grid gap-2">
          <button
            type="button"
            onClick={() => {
              if (!requireMember()) return;
              setAddChoiceOpen(false);
              setFlightEditor({ open: true });
            }}
            className="flex min-h-[48px] items-center gap-3 rounded-2xl bg-[var(--surface)] px-4 text-left text-sm font-semibold text-[var(--ink)]"
          >
            <PlaneIcon className="h-4 w-4" />
            Flight
          </button>
          <button
            type="button"
            onClick={() => {
              if (!requireMember()) return;
              setAddChoiceOpen(false);
              setTrainEditor({ open: true });
            }}
            className="flex min-h-[48px] items-center gap-3 rounded-2xl bg-[var(--surface)] px-4 text-left text-sm font-semibold text-[var(--ink)]"
          >
            <TrainIcon className="h-4 w-4" />
            Train
          </button>
          <button
            type="button"
            onClick={() => {
              if (!requireMember()) return;
              setAddChoiceOpen(false);
              setStayEditor({ open: true, mode: "create", city: selectedCity });
            }}
            className="flex min-h-[48px] items-center gap-3 rounded-2xl bg-[var(--surface)] px-4 text-left text-sm font-semibold text-[var(--ink)]"
          >
            <BedIcon className="h-4 w-4" />
            Hotel
          </button>
          <button
            type="button"
            onClick={() => {
              if (!requireMember()) return;
              setAddChoiceOpen(false);
              setIdeaEditor({ open: true, create: true, cityId: wholeTrip ? null : selectedCity?.id ?? null });
            }}
            className="flex min-h-[48px] items-center gap-3 rounded-2xl bg-[var(--surface)] px-4 text-left text-sm font-semibold text-[var(--ink)]"
          >
            <PinIcon className="h-4 w-4" />
            Activity
          </button>
        </div>
      </ModalSheet>
    </main>
  );
}
