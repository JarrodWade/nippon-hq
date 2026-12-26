"use client";

import { RenderObservation } from "./RenderObservation";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useLayoutEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import type { City, Flight, Idea, IdeaCategory, Stay, Train } from "@/lib/contract";
import { flightHopQueries, ideaMapsQuery, shouldShowDayMapsLink, stayMapsQuery, trainHopQueries } from "@/lib/day-hops";
import {
  collapsedDaySummary,
  dayItems,
  flightDayCode,
  flightDayRoute,
  formatDayClock,
  formatDayTrainLeg,
  type DayItem,
} from "@/lib/day-items";
import { clockMinutes, formatDurationMinutes } from "@/lib/duration";
import { flagForAirportPlace } from "@/lib/flags";
import { flightDurationMinutes, parseFlightPlace, parseFlightWhen, selectNextTransit } from "@/lib/flight-display";
import { googleMapsSearchUrl } from "@/lib/places/links";
import { trainDurationMinutes } from "@/lib/train-display";
import { cityForDate, dayDate, nearestCity, stayOnDay, todayForTrip } from "@/lib/trip-day";
import type { VisitJapanPassSummary } from "@/lib/visit-japan-prep";
import { apiJson } from "./api";
import {
  IDEA_CATEGORIES,
  categoryLabel,
  deriveTripDateRange,
  tripDateLabel,
  cityPickerLabel,
  formatCityDateSubtitle,
  formatDateRange,
  formatDayHeading,
  formatStationNumber,
  getCityTheme,
} from "./city-theme";
import { CityEditor, type CityEditorState } from "./CityEditor";
import { CityWeather, dayForecastLabel, useCityForecast } from "./CityWeather";
import { useTemperatureUnit } from "./temperature-unit";
import { DateStrip } from "./DateStrip";
import { requestRoundedLocationWhenPossible } from "./location";
import { IdeaEditor, type IdeaEditorState } from "./IdeaEditor";
import { PlaceSuggest } from "./PlaceSuggest";
import { safeHttpUrl } from "./safe-url";
import { CityPhoto } from "./CityPhoto";
import { DocumentThumbs } from "./DocumentAttach";
import { DocumentsFolder } from "./DocumentsFolder";
import { PendingMailSheet, type PendingMailTripChoice } from "./PendingMailSheet";
import { UnmatchedMailSheet } from "./UnmatchedMailSheet";
import { FlightEditor, type FlightEditorState } from "./FlightEditor";
import { TrainEditor, type TrainEditorState } from "./TrainEditor";
import { MemberAvatar } from "./MemberAvatar";
import { HopLine, MapsDirLink } from "./HopLine";
import { ImportSheet } from "./ImportSheet";
import { JapanStationBadge, ShinkansenProgressBar } from "./icons/JapanUIElements";
import { ModalSheet, SafeLinkedText } from "./StationBadge";
import { BedIcon, CategoryIcon, FlightIcon, PinIcon, PlusIcon, SectionLabel, TrainIcon } from "./TripIcons";
import { StayEditor, type StayEditorState } from "./StayEditor";
import { CategoryBubbles, type CategoryBubbleId } from "./CategoryBubbles";
import { preferredScrollBehavior } from "./scroll-behavior";
import { SafariHomeScreenHint } from "./TripShell";
import { useTrip } from "./TripProvider";

const WHOLE = "whole";

function ideasFor(ideas: Idea[], cityId: string | null): Idea[] {
  return ideas.filter((idea) => idea.cityId === cityId);
}

function CollapsePanel({ id, open, children }: { id: string; open: boolean; children: ReactNode }) {
  return (
    <div id={id} inert={!open} className="collapse-panel" data-open={open ? "true" : "false"}>
      <div>{children}</div>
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
  const mapHref =
    safeHttpUrl(idea.mapUrl) ??
    googleMapsSearchUrl(idea.title, [idea.area, city?.name].filter(Boolean).join(" "));
  const linkHref = safeHttpUrl(idea.url);
  const reservationHref = safeHttpUrl(idea.reservationUrl);
  const ticketHref = safeHttpUrl(idea.ticketUrl);
  return (
    <article className="rounded-2xl border border-[var(--border)] bg-[var(--surface-elevated)] p-3">
      <RenderObservation surface="idea" id={idea.id} />
      <button type="button" onClick={onOpen} className="min-h-[44px] w-full text-left">
        <div className="flex items-start justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[var(--ink-muted)]">
              {idea.category === "travel" ? <TrainIcon className="h-3.5 w-3.5" /> : <PinIcon className="h-3.5 w-3.5" />}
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
            <span className="shrink-0 text-xs font-bold tabular-nums text-[var(--ink)]">{formatDayClock(idea.startTime)}</span>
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
  cityName,
  leaving,
  arriving,
  transfer,
  colorVar,
  time,
}: {
  stay: Stay;
  cityName: string;
  leaving: boolean;
  arriving: boolean;
  transfer: boolean;
  colorVar?: string;
  time?: string | null;
}) {
  const mapHref = safeHttpUrl(stay.mapUrl) ?? googleMapsSearchUrl(stay.name, cityName);
  const mapAction = (
    <a
      href={mapHref}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={`Open ${stay.name} in Maps`}
      className="inline-flex min-h-[28px] shrink-0 items-center justify-center rounded-full border border-[var(--border)] bg-[var(--surface-elevated)] px-2.5 text-[11px] font-semibold text-[var(--osaka)]"
    >
      Map
    </a>
  );
  const clock = formatDayClock(time);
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
          <BedIcon className="h-3.5 w-3.5 shrink-0" />
          <span className="min-w-0 flex-1">{stay.name}</span>
          {clock ? <span className="shrink-0 tabular-nums">{clock}</span> : null}
          {mapAction}
        </p>
      </div>
    );
  }
  if (transfer && arriving) {
    return (
      <p className="flex items-center gap-1.5 text-xs font-bold text-[var(--osaka)]">
        <BedIcon className="h-3.5 w-3.5 shrink-0" />
        <span className="min-w-0 flex-1">Checking into {stay.name}</span>
        {clock ? <span className="shrink-0 tabular-nums">{clock}</span> : null}
        {mapAction}
      </p>
    );
  }
  if (arriving) {
    return (
      <p className="flex items-center gap-1.5 text-xs font-bold text-[var(--osaka)]">
        <BedIcon className="h-3.5 w-3.5 shrink-0" />
        <span className="min-w-0 flex-1">Check-in — {stay.name}</span>
        {clock ? <span className="shrink-0 tabular-nums">{clock}</span> : null}
        {mapAction}
      </p>
    );
  }
  return (
    <p className="flex items-center gap-1.5 text-xs font-semibold text-[var(--ink-muted)]">
      <BedIcon className="h-3.5 w-3.5 shrink-0" />
      <span className="min-w-0 flex-1">Staying at {stay.name}</span>
      {mapAction}
    </p>
  );
}

function DayFlightLine({
  flight,
  time,
  colorVar,
  onOpen,
}: {
  flight: Flight;
  departing?: boolean;
  time: string | null;
  colorVar?: string;
  onOpen: () => void;
}) {
  const clock = formatDayClock(time);
  const duration = flightDurationMinutes(flight);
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
      <p className="mt-0.5 flex items-center gap-1.5 text-sm font-extrabold tabular-nums text-[var(--ink)]">
        <FlightIcon className="h-4 w-4" />
        <span className="min-w-0 flex-1">
          {[flightDayCode(flight), flightDayRoute(flight), clock, duration ? formatDurationMinutes(duration) : ""]
            .filter(Boolean)
            .join(" · ")}
        </span>
      </p>
    </button>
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
  const leg = formatDayTrainLeg(train);
  const minutes = trainDurationMinutes(train);
  const detail = [leg.detail, minutes ? formatDurationMinutes(minutes) : ""].filter(Boolean).join(" · ");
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
      <p className="mt-0.5 flex items-start gap-1.5 text-sm font-extrabold text-[var(--ink)]">
        <TrainIcon className="mt-0.5 h-4 w-4 shrink-0" />
        <span className="min-w-0 flex-1">
          <span className="block">{leg.title}</span>
          {detail ? <span className="mt-0.5 block tabular-nums">{detail}</span> : null}
        </span>
      </p>
    </button>
  );
}

function dayStopQueries(item: DayItem, city: City): { arrive: string; leave: string; label: string } {
  if (item.kind === "stay") {
    const query = stayMapsQuery(item.stay, city.name);
    return { arrive: query, leave: query, label: item.stay.name };
  }
  if (item.kind === "idea") {
    const query = ideaMapsQuery(item.idea, city.name);
    return { arrive: query, leave: query, label: item.idea.title };
  }
  if (item.kind === "train") {
    const hop = trainHopQueries(item.train, city);
    return { arrive: hop.arrive, leave: hop.leave, label: hop.arrive };
  }
  const hop = flightHopQueries(item.flight, city);
  return { arrive: hop.arrive, leave: hop.leave, label: hop.arrive };
}

function DayItemRow({
  item,
  next,
  city,
  transfer,
  colorVar,
  requireMember,
  onFlight,
  onTrain,
  onIdea,
}: {
  item: DayItem;
  next: DayItem | undefined;
  city: City;
  transfer: boolean;
  colorVar?: string;
  requireMember: () => boolean;
  onFlight: (flight: Flight) => void;
  onTrain: (train: Train) => void;
  onIdea: (idea: Idea) => void;
}) {
  if (item.kind === "stay") {
    return (
      <DayHotelLine
        stay={item.stay}
        cityName={city.name}
        leaving={item.leaving}
        arriving={item.arriving}
        transfer={transfer}
        colorVar={colorVar}
        time={item.time}
      />
    );
  }
  if (item.kind === "flight") {
    return (
      <DayFlightLine
        flight={item.flight}
        departing={item.departing}
        time={item.time}
        colorVar={colorVar}
        onOpen={() => {
          if (!requireMember()) return;
          onFlight(item.flight);
        }}
      />
    );
  }
  if (item.kind === "train") {
    return (
      <DayTrainLine
        train={item.train}
        colorVar={colorVar}
        onOpen={() => {
          if (!requireMember()) return;
          onTrain(item.train);
        }}
      />
    );
  }
  const nextIdea = next?.kind === "idea" ? next.idea : null;
  return (
    <div>
      <IdeaRow
        idea={item.idea}
        city={city}
        onOpen={() => {
          if (!requireMember()) return;
          onIdea(item.idea);
        }}
      />
      {nextIdea ? (
        <HopLine
          from={ideaMapsQuery(item.idea, city.name)}
          to={ideaMapsQuery(nextIdea, city.name)}
          toLabel={nextIdea.title}
        />
      ) : null}
    </div>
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
    setNamePickerOpen,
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
  const pendingMail = bootstrap?.pendingMail ?? [];
  const cityParam = searchParams.get("city");

  const today = todayForTrip(cities);
  const todayCity = cityForDate(cities, today);

  const [locationCityId, setLocationCityId] = useState<string | null>(null);
  const [hasEntryQr, setHasEntryQr] = useState(false);

  useEffect(() => {
    let active = true;
    apiJson<VisitJapanPassSummary>("/api/visit-japan")
      .then((summary) => {
        if (active) setHasEntryQr(Boolean(summary.hasEntryQr));
      })
      .catch(() => {
        // Non-blocking background check
      });
    return () => {
      active = false;
    };
  }, [tripId]);
  const locationRequestRef = useRef<AbortController | null>(null);
  const hasChosenCityRef = useRef(false);
  const latestCitiesRef = useRef(cities);
  const canLocateCity = cityParam === null && cities.length > 1;
  const selectedKey = cityParam === WHOLE
    ? WHOLE
    : cities.find((city) => city.id === cityParam)?.id
      ?? (cityParam === null ? cities.find((city) => city.id === locationCityId)?.id : null)
      ?? todayCity?.id
      ?? cities[0]?.id
      ?? null;

  useLayoutEffect(() => {
    latestCitiesRef.current = cities;
  }, [cities]);

  useLayoutEffect(() => {
    if (!canLocateCity || hasChosenCityRef.current) return;
    const request = new AbortController();
    locationRequestRef.current = request;

    void requestRoundedLocationWhenPossible({ signal: request.signal })
      .then((coords) => {
        if (request.signal.aborted) return;
        const near = nearestCity(latestCitiesRef.current, coords);
        if (near) setLocationCityId(near.id);
      })
      .catch(() => {
        // The itinerary dates provide the default city.
      });

    return () => request.abort();
  }, [canLocateCity]);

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
  const [pendingOpen, setPendingOpen] = useState(false);
  const [tripChoices, setTripChoices] = useState<PendingMailTripChoice[]>([]);
  const reviewPrompted = useRef(false);
  const unmatchedPrompted = useRef(false);
  const extractionKickRef = useRef<string>("");
  const [categoryFilter, setCategoryFilter] = useState<"all" | IdeaCategory>("all");
  const [quickTitle, setQuickTitle] = useState("");
  const [quickCategory, setQuickCategory] = useState<IdeaCategory>("food");
  const [adding, setAdding] = useState(false);
  const [addingDay, setAddingDay] = useState(false);
  const [visibleDay, setVisibleDay] = useState<number | null>(null);
  const [collapsedDays, setCollapsedDays] = useState<Set<number>>(new Set());
  const [addChoiceOpen, setAddChoiceOpen] = useState(false);
  const dayJumpFrame = useRef<number | null>(null);
  const dayCount = selectedCity?.dayCount ?? 0;
  const daysRef = useRef<HTMLDivElement | null>(null);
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

  // Recover any queued/idle waiting documents in the background when opening the trip.
  useEffect(() => {
    if (!bootstrap) return;
    const queuedIds = waitingDocuments
      .filter((doc) => {
        const s = doc.extractionStatus ?? "idle";
        return s === "idle" || s === "queued";
      })
      .map((doc) => doc.id);
    if (queuedIds.length === 0) return;
    const sig = queuedIds.join(",");
    if (extractionKickRef.current === sig) return;
    extractionKickRef.current = sig;
    void apiJson("/api/documents/extract", {
      method: "POST",
      body: JSON.stringify({ documentIds: queuedIds, background: true }),
    }).catch(() => {
      // Recovery will retry when opening Review.
    });
  }, [bootstrap, waitingDocuments]);

  useEffect(() => {
    if (!pendingOpen) return;
    void apiJson<{ trips: PendingMailTripChoice[] }>("/api/trips")
      .then((data) => setTripChoices(data.trips))
      .catch(() => setTripChoices(bootstrap?.trip ? [{ id: tripId, name: bootstrap.trip.name }] : []));
  }, [pendingOpen, tripId, bootstrap?.trip]);
  const { entry: forecast } = useCityForecast(selectedCity?.id ?? "");
  const { unit: temperatureUnit } = useTemperatureUnit();

  useEffect(() => {
    setCategoryFilter("all");
    setCollapsedDays(new Set());
    // Only reset when the selected city changes, not on every poll.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedKey]);

  useLayoutEffect(() => {
    const days = daysRef.current;
    const strip = document.getElementById("date-strip");
    if (!days || !strip || dayCount === 0) {
      setVisibleDay(null);
      return;
    }
    const cards = Array.from(days.querySelectorAll<HTMLElement>("[data-trip-day]"));
    const tabs = document.querySelector(".trip-bottom-tabs");
    let frame = 0;

    const syncVisibleDay = () => {
      frame = 0;
      const stripRect = strip.getBoundingClientRect();
      const daysEnd = days.getBoundingClientRect().bottom;
      const top = Math.min(stripRect.bottom, daysEnd) + 8;
      const viewportBottom = window.visualViewport
        ? window.visualViewport.offsetTop + window.visualViewport.height
        : window.innerHeight;
      const bottom = Math.min(tabs?.getBoundingClientRect().top ?? viewportBottom, viewportBottom);
      const visible = cards.find((card) => {
        const rect = card.getBoundingClientRect();
        return rect.bottom > top && rect.top < bottom;
      });
      setVisibleDay(visible ? Number(visible.dataset.tripDay) : null);
    };

    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(syncVisibleDay);
    };
    const observer = new ResizeObserver(schedule);
    observer.observe(days);
    observer.observe(strip);
    const header = document.querySelector(".trip-shell .app-top-bar");
    if (header) observer.observe(header);

    syncVisibleDay();
    window.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", schedule);
    window.visualViewport?.addEventListener("resize", schedule);
    return () => {
      cancelAnimationFrame(frame);
      if (dayJumpFrame.current !== null) cancelAnimationFrame(dayJumpFrame.current);
      dayJumpFrame.current = null;
      observer.disconnect();
      window.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
      window.visualViewport?.removeEventListener("resize", schedule);
    };
  }, [selectedKey, dayCount]);

  const selectCity = (key: string, jumpToDays = false) => {
    hasChosenCityRef.current = true;
    locationRequestRef.current?.abort();
    router.push(`/trips/${tripId}/?city=${encodeURIComponent(key)}${jumpToDays ? "&jump=days" : ""}`);
  };

  const pickDay = (day: number) => {
    setCollapsedDays((prev) => {
      if (!prev.has(day)) return prev;
      const next = new Set(prev);
      next.delete(day);
      return next;
    });
    if (dayJumpFrame.current !== null) cancelAnimationFrame(dayJumpFrame.current);
    dayJumpFrame.current = requestAnimationFrame(() => {
      dayJumpFrame.current = null;
      const card = document.getElementById(`day-${day}`);
      if (!card) return;
      const strip = document.getElementById("date-strip");
      const stickyTop = strip ? parseFloat(getComputedStyle(strip).top) || 0 : 0;
      const top = card.getBoundingClientRect().top + window.scrollY - stickyTop - (strip?.offsetHeight ?? 0) - 8;
      window.scrollTo({ top, behavior: preferredScrollBehavior() });
    });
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
  const tripRange = tripDateLabel(bootstrap?.trip) ?? deriveTripDateRange(cities);
  const tonightStay = selectedCity
    ? stayOnDay(cityStays, selectedCity.id, today && cityForDate(cities, today)?.id === selectedCity.id ? today : selectedCity.startDate)
    : null;
  const quickStay = tonightStay ?? cityStays[0] ?? null;
  const nextTransit = selectedCity ? selectNextTransit({ flights, trains }) : null;

  const readyToJump = Boolean(bootstrap);
  useEffect(() => {
    if (!jump || !readyToJump) return;
    const target = jump === "places" ? "backlog" : jump === "days" ? "days-section" : null;
    if (!target) return;
    const timer = window.setTimeout(() => {
      document.getElementById(target)?.scrollIntoView({ behavior: preferredScrollBehavior(), block: "start" });
    }, 80);
    return () => window.clearTimeout(timer);
  }, [jump, readyToJump, selectedKey]);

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
      document.getElementById("backlog")?.scrollIntoView({ behavior: preferredScrollBehavior(), block: "start" });
      return;
    }
    if (id === "days") {
      if (!selectedCity && cities[0]) {
        selectCity(cities[0].id, true);
        return;
      }
      document.getElementById("days-section")?.scrollIntoView({ behavior: preferredScrollBehavior(), block: "start" });
      return;
    }
    setAddChoiceOpen(true);
  };

  const backlogSection =
    selectedCity || wholeTrip ? (
      <section id="backlog" className="mt-5 scroll-mt-2">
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
    <main className="relative flex-1 safe-x pt-4 pb-10 overflow-x-clip">
      {/* Ambient city-color glow wash */}
      {theme && !wholeTrip ? (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 top-0 h-56"
          style={{
            background: `radial-gradient(ellipse 85% 75% at 50% 0%, color-mix(in srgb, ${theme.cssVar} 14%, transparent) 0%, transparent 72%)`,
          }}
        />
      ) : null}
      <div className="relative">
      <SafariHomeScreenHint />

      {loading && !bootstrap ? (
        <div className="space-y-3" aria-busy="true">
          <ShinkansenProgressBar label="Loading itinerary…" className="py-1" />
          <div className="h-11 animate-pulse rounded-full bg-[var(--surface)]" />
          <div className="h-40 animate-pulse rounded-3xl border border-[var(--border)] bg-[var(--surface)]" />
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
                    aria-pressed={active}
                    className={`inline-flex min-h-[44px] shrink-0 items-center gap-2 rounded-2xl border px-2.5 py-1.5 text-left ${
                      active ? "border-[var(--tokyo)]/45 bg-[var(--tokyo)]/15 text-[var(--ink)]" : "border-[var(--border)] bg-[var(--surface)] text-[var(--ink)]"
                    }`}
                  >
                    <CityPhoto name={city.name} size={32} />
                    <span className="flex flex-col">
                    <span className="text-sm font-bold tracking-tight">{city.name}</span>
                    <span className={`text-[11px] tabular-nums ${active ? "text-[var(--ink-secondary)]" : "text-[var(--ink-muted)]"}`}>
                      {dates ?? cityPickerLabel(city, cities)}
                    </span>
                    </span>
                  </button>
                );
              })}
            </div>
            <div className="flex items-center gap-2 overflow-x-auto no-scrollbar">
              <button
                type="button"
                onClick={() => {
                  if (!requireMember()) return;
                  setCityEditor({ open: true, mode: "create" });
                }}
                className="group inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-full border border-[var(--border)] bg-[var(--surface)] px-3.5 text-sm font-bold tracking-tight text-[var(--ink)] transition-colors hover:bg-[var(--surface-elevated)]"
              >
                <PlusIcon className="h-4 w-4 text-[var(--ink-secondary)]" />
                Add city
              </button>
              <button
                type="button"
                onClick={() => router.push(`/trips/${tripId}/trains`)}
                className="group inline-flex min-h-[44px] shrink-0 items-center gap-2 rounded-full border border-[var(--border)] bg-[var(--surface)] px-3.5 text-sm font-bold tracking-tight text-[var(--ink)] transition-colors hover:bg-[var(--surface-elevated)]"
              >
                <img src="/images/icon-trains.png" alt="Trains" className="dark-asset-blend pointer-events-none h-8 w-14 select-none object-contain transition-transform group-hover:translate-x-0.5" />
                Trains
              </button>
              <button
                type="button"
                onClick={() => router.push(`/trips/${tripId}/entry`)}
                className="group inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-full border border-[var(--border)] bg-[var(--surface)] px-3.5 text-sm font-bold tracking-tight text-[var(--ink)] transition-colors hover:bg-[var(--surface-elevated)]"
              >
                <svg
                  viewBox="0 0 24 24"
                  className="h-4 w-4 shrink-0 text-[var(--ink-secondary)]"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <rect x="3" y="3" width="7" height="7" rx="1" />
                  <rect x="14" y="3" width="7" height="7" rx="1" />
                  <rect x="3" y="14" width="7" height="7" rx="1" />
                  <path d="M14 14h3v3h-3z" fill="currentColor" stroke="none" />
                  <path d="M19 14h2v2h-2zM14 19h2v2h-2zM18 18h3v3h-3z" fill="currentColor" stroke="none" />
                </svg>
                <span>Entry QR</span>
                {hasEntryQr ? (
                  <span
                    className="h-2 w-2 shrink-0 rounded-full bg-[var(--rail-green)]"
                    aria-hidden="true"
                  />
                ) : null}
              </button>
            </div>
          </div>
          <div className="mt-1 flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => selectCity(WHOLE)}
              aria-pressed={wholeTrip}
              className={`inline-flex min-h-[44px] items-center text-sm font-semibold ${
                wholeTrip ? "text-[var(--ink)]" : "text-[var(--ink-muted)]"
              }`}
            >
              Whole trip
            </button>
            <div className="flex min-w-0 items-center gap-2">
              {tripRange ? <p className="truncate text-xs font-semibold tabular-nums text-[var(--ink-muted)]">{tripRange}</p> : null}
              <button
                type="button"
                onClick={() => setNamePickerOpen(true)}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-full border border-[var(--border)] px-2.5"
                aria-label="Trip members"
              >
                {members.length > 0 ? (
                  <span className="flex items-center -space-x-1.5">
                    {members.map((member) => (
                      <MemberAvatar key={member.id} id={member.id} name={member.name} photoUrl={member.photoUrl} size={22} />
                    ))}
                  </span>
                ) : null}
                <span className="text-xs font-semibold text-[var(--ink-muted)]">Members</span>
              </button>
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

          <DocumentsFolder
            documents={documents}
            tripId={tripId}
            onReview={() => setReviewOpen(true)}
            onOpenPendingMail={() => setPendingOpen(true)}
          />

          {selectedCity ? (
          <section className="mt-4" key={selectedCity.id}>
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

              <CityWeather cityId={selectedCity.id} cities={cities} accentVar={theme?.cssVar} />
              <DateStrip
                dayCount={dayCount}
                startDate={selectedCity.startDate}
                cityName={selectedCity.name}
                plannedDays={new Set(cityIdeas.filter((idea) => idea.day !== null).map((idea) => idea.day!))}
                today={today}
                visibleDay={visibleDay}
                onPick={pickDay}
              />

              {/* Quick-Glance Check-in / Next Departure Strip */}
              {quickStay || nextTransit ? (
                <div className="mt-3 grid gap-2 sm:grid-cols-2">
                  {quickStay ? (
                    <div className="flex items-center justify-between gap-2 rounded-2xl border border-[var(--border)] bg-[var(--surface)] px-3.5 py-2.5">
                      <div className="min-w-0">
                        <p className="flex items-center gap-1 text-[10.5px] font-bold uppercase tracking-[0.06em] text-[var(--ink-muted)]">
                          <BedIcon className="h-3 w-3" />
                          <span>{tonightStay ? "Tonight" : "Stay"}</span>
                        </p>
                        <p className="mt-0.5 truncate text-sm font-bold text-[var(--ink)]">{quickStay.name}</p>
                        {quickStay.checkInTime ? (
                          <p className="text-[11px] tabular-nums text-[var(--ink-muted)]">
                            Check-in {formatDayClock(quickStay.checkInTime)}
                          </p>
                        ) : null}
                      </div>
                      <a
                        href={safeHttpUrl(quickStay.mapUrl) ?? googleMapsSearchUrl(quickStay.name, selectedCity.name)}
                        target="_blank"
                        rel="noopener noreferrer"
                        aria-label={`Open ${quickStay.name} in Maps`}
                        className="inline-flex min-h-[36px] shrink-0 items-center justify-center rounded-full border border-[var(--border-strong)] bg-[var(--surface-elevated)] px-3.5 text-xs font-bold text-[var(--osaka)] active:scale-95"
                      >
                        Map
                      </a>
                    </div>
                  ) : null}

                  {nextTransit ? (
                    <div className="flex items-center justify-between gap-2 rounded-2xl border border-[var(--border)] bg-[var(--surface)] px-3.5 py-2.5">
                      <div className="min-w-0">
                        <p className="flex items-center gap-1 text-[10.5px] font-bold uppercase tracking-[0.06em] text-[var(--ink-muted)]">
                          {nextTransit.kind === "flight" ? <FlightIcon className="h-3 w-3" /> : <TrainIcon className="h-3.5 w-3.5" />}
                          <span>{nextTransit.label}</span>
                        </p>
                        {nextTransit.kind === "flight" ? (
                          <>
                            <p className="mt-0.5 truncate text-sm font-bold text-[var(--ink)]">
                              {flagForAirportPlace(nextTransit.flight.fromPlace) ?? ""}{" "}
                              {parseFlightPlace(nextTransit.flight.fromPlace).code || nextTransit.flight.fromPlace} →{" "}
                              {parseFlightPlace(nextTransit.flight.toPlace).code || nextTransit.flight.toPlace}{" "}
                              {flagForAirportPlace(nextTransit.flight.toPlace) ?? ""}
                            </p>
                            <p className="truncate text-[11px] tabular-nums text-[var(--ink-muted)]">
                              {[
                                flightDayCode(nextTransit.flight),
                                parseFlightWhen(nextTransit.flight.departAt).dateLabel.replace(/,\s*\d{4}$/, ""),
                                parseFlightWhen(nextTransit.flight.departAt).timeLabel,
                              ]
                                .filter(Boolean)
                                .join(" · ")}
                            </p>
                            {nextTransit.connectingFlight ? (
                              <p className="truncate text-[11px] font-medium text-[var(--ink-secondary)]">
                                Then {flightDayRoute(nextTransit.connectingFlight)}
                              </p>
                            ) : null}
                          </>
                        ) : (
                          <>
                            <p className="mt-0.5 truncate text-sm font-bold text-[var(--ink)]">
                              {nextTransit.train.origin} → {nextTransit.train.destination}
                            </p>
                            <p className="text-[11px] tabular-nums text-[var(--ink-muted)]">
                              {[nextTransit.train.trainName, nextTransit.train.departTime].filter(Boolean).join(" · ") || "Transit"}
                            </p>
                          </>
                        )}
                      </div>
                      {(nextTransit.kind === "flight" ? nextTransit.flight.confirmation : nextTransit.train.confirmation) ? (
                        <button
                          type="button"
                          onClick={() => {
                            const code =
                              nextTransit.kind === "flight"
                                ? nextTransit.flight.confirmation
                                : nextTransit.train.confirmation;
                            void navigator.clipboard
                              ?.writeText(code)
                              .then(() => showToast(`Copied ${code}`))
                              .catch(() => showToast("Could not copy confirmation", { tone: "error" }));
                          }}
                          className="min-h-[36px] shrink-0 rounded-full border border-[var(--border-strong)] bg-[var(--surface-elevated)] px-2.5 font-mono text-[11px] font-bold text-[var(--ink)] active:scale-95"
                        >
                          {nextTransit.kind === "flight"
                            ? nextTransit.flight.confirmation
                            : nextTransit.train.confirmation}
                        </button>
                      ) : null}
                    </div>
                  ) : null}
                </div>
              ) : null}

              <div id="days-section" ref={daysRef} className="mt-5">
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
                      const items = dayItems({
                        stays: cityStays,
                        flights,
                        trains,
                        ideas: dayIdeas,
                        city: selectedCity,
                        date,
                        cities,
                      });
                      const transfer =
                        items.some((item) => item.kind === "stay" && item.leaving) &&
                        items.some((item) => item.kind === "stay" && item.arriving);
                      const weatherLine = dayForecastLabel(forecast, date, temperatureUnit);
                      const open = !collapsedDays.has(n);
                      return (
                        <div
                          key={n}
                          id={`day-${n}`}
                          data-trip-day={n}
                          className={`rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4 transition-transform active:scale-[0.99] ${
                            visibleDay === n || date === today ? "ring-1 ring-[var(--tokyo)]" : ""
                          }`}
                        >
                          <button
                            type="button"
                            aria-expanded={open}
                            aria-controls={`day-panel-${n}`}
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
                                <p className="text-xs text-[var(--ink-muted)]">{collapsedDaySummary(items)}</p>
                              ) : null}
                            </div>
                            {weatherLine ? (
                              <p className="shrink-0 text-right text-[11px] font-semibold text-[var(--ink-muted)]">{weatherLine}</p>
                            ) : null}
                            <Chevron open={open} />
                          </button>
                          <CollapsePanel id={`day-panel-${n}`} open={open}>
                            {items.length > 0 ? (
                              <div className="relative mt-3 border-t border-[var(--border)] pt-3">
                                <div
                                  aria-hidden="true"
                                  className="pointer-events-none absolute bottom-4 left-[7px] top-5 w-[2px] rounded-full"
                                  style={{
                                    background: theme
                                      ? `color-mix(in srgb, ${theme.cssVar} 35%, var(--border-strong))`
                                      : "var(--border-strong)",
                                  }}
                                />
                                <div className="space-y-2.5">
                                {items.map((item, index) => {
                                  const next = items[index + 1];
                                  const showMaps = shouldShowDayMapsLink(item, next, selectedCity);
                                  const from = dayStopQueries(item, selectedCity);
                                  const to = next ? dayStopQueries(next, selectedCity) : null;
                                  const curMin = item.time ? clockMinutes(item.time) : null;
                                  const nextMin = next?.time ? clockMinutes(next.time) : null;
                                  const gapMinutes =
                                    curMin !== null && nextMin !== null && nextMin > curMin
                                      ? nextMin - curMin
                                      : null;
                                  const showBuffer = gapMinutes !== null && gapMinutes >= 15 && gapMinutes <= 360;
                                  const nodeColor =
                                    item.kind === "flight"
                                      ? "var(--osaka)"
                                      : item.kind === "train"
                                        ? "var(--rail-teal)"
                                        : item.kind === "stay"
                                          ? "var(--rail-amber)"
                                          : theme?.cssVar ?? "var(--tokyo)";
                                  return (
                                    <div key={item.id} className="relative pl-6">
                                      <span
                                        aria-hidden="true"
                                        className="absolute left-[3px] top-4 h-2.5 w-2.5 rounded-full ring-2 ring-[var(--surface)]"
                                        style={{ background: nodeColor }}
                                      />
                                      {item.kind === "train" && <RenderObservation surface="train" id={item.train.id} />}
                                      {item.kind === "flight" && <RenderObservation surface="flight" id={item.flight.id} />}
                                      {item.kind === "stay" && <RenderObservation surface="stay" id={item.stay.id} />}
                                      <DayItemRow
                                        item={item}
                                        next={next}
                                        city={selectedCity}
                                        transfer={transfer}
                                        colorVar={theme?.cssVar}
                                        requireMember={requireMember}
                                        onFlight={(flight) => setFlightEditor({ open: true, flight })}
                                        onTrain={(train) => setTrainEditor({ open: true, train })}
                                        onIdea={(idea) => setIdeaEditor({ open: true, idea })}
                                      />
                                      {showBuffer || (showMaps && to) ? (
                                        <div className="mt-1 flex flex-wrap items-center gap-2">
                                          {showBuffer && gapMinutes !== null ? (
                                            <span className="inline-flex items-center rounded-full border border-[var(--border)] bg-[var(--surface-input)] px-2 py-0.5 text-[10.5px] font-semibold tabular-nums text-[var(--ink-muted)]">
                                              {formatDurationMinutes(gapMinutes)} window
                                            </span>
                                          ) : null}
                                          {showMaps && to ? <MapsDirLink from={from.leave} to={to.arrive} toLabel={to.label} /> : null}
                                        </div>
                                      ) : null}
                                    </div>
                                  );
                                })}
                                </div>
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

          {backlogSection}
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
      <PendingMailSheet
        open={pendingOpen}
        pendingMail={pendingMail}
        trips={tripChoices}
        defaultTripId={tripId}
        onClose={() => setPendingOpen(false)}
        onChanged={async () => {
          await refresh();
          reviewPrompted.current = false;
        }}
        onApproved={(notice) => {
          showToast(
            `Reading ${notice.count} ${notice.count === 1 ? "document" : "documents"} in the background…`,
          );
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
            <span className="inline-flex h-6 w-11 shrink-0 items-center justify-center">
              <FlightIcon className="h-6 w-6" />
            </span>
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
            <span className="inline-flex h-6 w-11 shrink-0 items-center justify-center">
              <TrainIcon className="h-5 w-5" />
            </span>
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
            <span className="inline-flex h-6 w-11 shrink-0 items-center justify-center">
              <BedIcon className="h-6 w-6" />
            </span>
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
            <span className="inline-flex h-6 w-11 shrink-0 items-center justify-center">
              <PinIcon className="h-6 w-6" />
            </span>
            Activity
          </button>
        </div>
      </ModalSheet>
      </div>
    </main>
  );
}
