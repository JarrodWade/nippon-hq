"use client";

import { TripInvitations } from "./Friends";
import { DestinationFields } from "./DestinationFields";
import { destination as tripDefaults } from "@/lib/destination";

import Link from "next/link";
import { useEffect, useMemo, useState, type FormEvent } from "react";
import type { Member, UnmatchedMail } from "@/lib/contract";
import type { TripCardSummary } from "@/lib/trips";
import { formatDayClock } from "@/lib/day-items";
import type { TripPreview } from "@/lib/journey-today";
import { useJourneyClock } from "./useJourneyClock";
import { compactDateRange, countdownLabel, isPastTrip, isTripOngoing } from "./trip-dates";
import { tripFlags, countryCodeToFlag } from "@/lib/flags";
import { reconcile } from "../../public/vault.js";
import { apiJson } from "./api";
import { countSpanDays, formatShortDate, monthLabel } from "./city-theme";
import { DateRangeField } from "./DateRangeField";
import { FormGroup, FormInput, FormRow, iosField } from "./FormBits";
import { DarumaIcon, SakuraIcon, SakuraPetal, ShinkansenIcon, ShinkansenProgressBar } from "./icons/JapanUIElements";
import { MemberAvatar } from "./MemberAvatar";
import { PendingMailSheet, type ApprovedMailNotice } from "./PendingMailSheet";
import { profileHref } from "./profile-return";
import { ModalSheet, NipponLogoBadge } from "./StationBadge";
import { sortActiveTrips, sortPastTrips } from "./trip-order";
import { BedIcon, TicketIcon, ChatIcon, PlusIcon, ReceiptIcon } from "./TripIcons";

type TripTab = "mine" | "past" | "shared";

const BG_PETALS = [
  { left: "4%", top: "102px", size: 14, rotate: -22, delay: "0s" },
  { left: "92%", top: "172px", size: 14, rotate: 34, delay: "-2.5s" },
  { left: "31%", top: "162px", size: 12, rotate: 18, delay: "-5s" },
  { left: "78%", top: "76px", size: 12, rotate: -40, delay: "-3.5s" },
  { left: "58%", top: "24px", size: 11, rotate: 52, delay: "-6s" },
];

function tripDayCountLabel(trip: TripCardSummary): string | null {
  if (trip.startDate && trip.endDate) {
    const span = countSpanDays(trip.startDate, trip.endDate);
    if (span && span > 0) return `${span} ${span === 1 ? "Day" : "Days"}`;
  }
  if (trip.dayCount && trip.dayCount > 0) {
    return `${trip.dayCount} ${trip.dayCount === 1 ? "Day" : "Days"}`;
  }
  return null;
}

function formatJstClock(now = new Date()): string {
  return new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Tokyo",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(now);
}

function tripDocPillLabel(trip: TripCardSummary, matchingPendingCount: number): string | null {
  const waiting = trip.waitingDocCount ?? 0;
  const reading = trip.readingDocCount ?? 0;
  const ready = trip.readyDocCount ?? 0;
  if (waiting > 0) {
    if (reading > 0) return `Reading ${reading} of ${waiting} ${waiting === 1 ? "doc" : "docs"}…`;
    const count = ready > 0 ? ready : waiting;
    return `${count} ${count === 1 ? "doc" : "docs"} ready to review`;
  }
  if (matchingPendingCount > 0) {
    return `${matchingPendingCount} ${matchingPendingCount === 1 ? "email matches" : "emails match"} this trip`;
  }
  return null;
}

function ActivePlans({ tripId, today, zone }: { tripId: string; today: string; zone: string }) {
  const [preview, setPreview] = useState<TripPreview | null>(null);
  useEffect(() => {
    let timer: number;
    let controller: AbortController | undefined;
    const update = async () => {
      window.clearTimeout(timer);
      controller?.abort();
      if (document.hidden) {
        setPreview(null);
        return;
      }
      controller = new AbortController();
      const { signal } = controller;
      const result = await apiJson<TripPreview | null>("/api/journey-summary", {
        headers: { "x-nippon-trip": tripId, "x-time-zone": zone }, signal,
      }).catch(() => null);
      if (signal.aborted) return;
      const remaining = result?.next ? result.next.instant - Date.now() : Infinity;
      setPreview(remaining > 0 ? result : null);
      // Refresh at the scheduled time, on return, or after five minutes of viewing.
      timer = window.setTimeout(update, Math.min(300_000, Math.max(10_000, remaining)));
    };
    void update();
    document.addEventListener("visibilitychange", update);
    const resume = (event: PageTransitionEvent) => { if (event.persisted) void update(); };
    window.addEventListener("pageshow", resume);
    return () => {
      window.clearTimeout(timer);
      controller?.abort();
      document.removeEventListener("visibilitychange", update);
      window.removeEventListener("pageshow", resume);
    };
  }, [tripId, zone, today]);
  if (!preview || preview.today !== today) return null;
  const { next, tonight } = preview;
  const base = "/trips/" + tripId + "?date=";
  return (
    <div className="divide-y divide-[var(--border)] px-4">
      {next && next.instant > Date.now() && (
        <Link href={base + next.date} className="flex min-h-12 items-center gap-3 py-2">
          <TicketIcon className="size-5 shrink-0 text-[var(--osaka)]" />
          <div className="min-w-0 flex-1">
            <p className="text-xs font-semibold text-[var(--ink-secondary)]">
              Up next · {next.date !== today && formatShortDate(next.date) + " · "}{formatDayClock(next.time)}
            </p>
            <p className="truncate text-[15px] font-semibold">{next.name}</p>
          </div>
          <span aria-hidden className="text-[var(--ink-muted)]">›</span>
        </Link>
      )}
      {tonight && (
        <Link href={base + today} className="flex min-h-11 items-center gap-3 py-2">
          <BedIcon className="size-5 shrink-0 text-[var(--kyoto)]" />
          <span className="text-xs font-semibold text-[var(--ink-secondary)]">Tonight</span>
          <span className="min-w-0 flex-1 truncate text-sm font-semibold">{tonight}</span>
          <span aria-hidden className="text-[var(--ink-muted)]">›</span>
        </Link>
      )}
    </div>
  );
}

function TripCard({ trip, today, zone, clock, featured, matchingPendingCount }: {
  trip: TripCardSummary;
  today: string;
  zone: string;
  clock: string;
  featured: boolean;
  matchingPendingCount: number;
}) {
  const ongoing = isTripOngoing(trip, today);
  const past = isPastTrip(trip, today);
  const hero = featured && ongoing;
  const cities = trip.cityNames ?? [];
  const [failed, setFailed] = useState<string>();
  const image = cities[0] && failed !== cities[0] ? "/api/city-photo?name=" + encodeURIComponent(cities[0]) : null;
  const dates = compactDateRange(trip) ?? monthLabel(trip.month) ?? "Dates open";
  const badge = past ? "Past · " + trip.endDate?.slice(0, 4) : countdownLabel(trip, today) ?? "Planning";
  const doc = tripDocPillLabel(trip, matchingPendingCount);
  const members = trip.members ?? [];
  const count = trip.memberCount ?? members.length;
  const shared = count > 1 || trip.role === "member";
  const href = "/trips/" + trip.id;
  const duration = !ongoing && tripDayCountLabel(trip);
  return (
    <article className="overflow-hidden rounded-[22px] border border-[var(--border)] bg-[var(--surface)] shadow-sm">
      <Link href={href} className={`relative isolate flex flex-col justify-between gap-6 bg-zinc-900 p-4 text-white active:opacity-90 ${hero ? "min-h-[204px] sm:min-h-[246px]" : "min-h-[146px]"}`}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img alt="" loading={featured ? "eager" : "lazy"} src={image ?? "/images/icon-fuji.png"}
          onError={() => setFailed(cities[0])} className="absolute inset-0 -z-20 size-full object-cover" />
        <span aria-hidden className="absolute inset-0 -z-10 bg-[linear-gradient(180deg,#0004,transparent_20%,#000a_62%,#000e)]" />
        <div className="flex items-center justify-between gap-2">
          <span className={`inline-flex min-h-6 items-center gap-1.5 rounded-full px-2.5 text-xs font-bold ${ongoing ? "bg-[#ff7965] text-[#190b08]" : "bg-black/70"}`}>
            {ongoing && <span aria-hidden className="size-1.5 rounded-full bg-current" />}{badge}
          </span>
          {trip.destinationCountry && trip.destinationCountry !== "JP" ? <span aria-label={trip.destinationCountry}>{countryCodeToFlag(trip.destinationCountry)}</span> : featured && !past ? (
            <span className="rounded-full bg-black/70 px-2.5 py-1 text-xs font-semibold tabular-nums">🇯🇵 {clock} JST</span>
          ) : cities.length > 0 && <span aria-hidden>{tripFlags(cities).join(" ")}</span>}
        </div>
        <div>
          {doc && <p className="mb-1 w-fit rounded-lg bg-[var(--amber-bg)] px-2 py-1 text-xs font-bold text-[var(--amber-ink)]">{doc}</p>}
          <div className="flex items-center gap-2">
            <h2 className={`min-w-0 flex-1 font-extrabold leading-tight [overflow-wrap:anywhere] ${hero ? "text-[26px]" : "text-[20px]"}`}>{trip.name}</h2>
            <span aria-hidden className="text-xl">›</span>
          </div>
          <p className="mt-1 text-[13px] font-semibold">{dates}{duration && " · " + duration}</p>
          {cities.length > 0 && <p className="mt-0.5 truncate text-[13px] text-white/95">{cities.join(" → ")}</p>}
          {trip.windowNote.trim() && <p className="mt-1 line-clamp-2 text-[13px] [overflow-wrap:anywhere]">{trip.windowNote}</p>}
        </div>
      </Link>
      {hero && <ActivePlans key={today + zone} tripId={trip.id} today={today} zone={zone} />}
      {(hero || shared || !!trip.backlogCount) && (
        <div className="flex min-h-11 flex-wrap items-center gap-x-2 border-t border-[var(--border)] px-3 text-xs min-[360px]:text-[13px]">
          {hero && <Link href={href + "?date=" + today} className="flex min-h-11 items-center gap-1.5 font-bold">
            <ShinkansenIcon className="hidden h-4 w-6 min-[360px]:block" />Today’s Journey
          </Link>}
          {shared && <div className="flex min-h-11 min-w-0 items-center gap-2 text-xs text-[var(--ink-secondary)]">
            <span className="flex -space-x-1.5">
              {members.slice(0, 2).map(m => <MemberAvatar key={m.id} id={m.id} name={m.name} photoUrl={m.photoUrl} size={21} />)}
            </span>
            {hero && count > 2 && <span aria-hidden>+{count - 2}</span>}
            <span className={hero ? "sr-only" : "truncate"}>{trip.role === "owner" ? "Owner" : trip.ownerName ? "By " + trip.ownerName : "Shared"}{count > 1 && " · " + count + " members"}</span>
          </div>}
          {!!trip.backlogCount && (
            <Link className="ml-auto flex min-h-11 items-center font-semibold text-[var(--ink-secondary)]" href={href + "?jump=backlog"}>
              Backlog · {trip.backlogCount} →
            </Link>
          )}
        </div>
      )}
    </article>
  );
}

function TripsTabIcon({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      className={className ?? "h-5 w-5"}
      fill="none"
      stroke="currentColor"
      strokeWidth="1.9"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <rect x="4" y="7" width="16" height="13" rx="3" />
      <path d="M9 7V5a2 2 0 0 1 2-2h2a2 2 0 0 1 2 2v2" />
      <path d="M12 11v5m-3-3h6" />
    </svg>
  );
}

export function TripListView() {
  const [trips, setTrips] = useState<TripCardSummary[]>([]);
  const [me, setMe] = useState<Member | null>(null);
  const [pendingMail, setPendingMail] = useState<UnmatchedMail[]>([]);
  const [pendingSheetOpen, setPendingSheetOpen] = useState(false);
  const [approvedNotice, setApprovedNotice] = useState<ApprovedMailNotice | null>(null);
  const [tab, setTab] = useState<TripTab>("mine");
  const [sheetOpen, setSheetOpen] = useState(false);
  const [sheetSubtitle, setSheetSubtitle] = useState("New itinerary");
  const [name, setName] = useState("");
  const [settings, setSettings] = useState(() => tripDefaults());
  const [windowNote, setWindowNote] = useState("");
  const [dates, setDates] = useState({ start: "", end: "" });
  const [error, setError] = useState<string | null>(null);
  const [createError, setCreateError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);

  const { now, today, zone } = useJourneyClock();
  const [destination, setDestination] = useState<"Chat" | "Expenses" | null>(null);

  const refresh = async () => {
    const data = await apiJson<{ trips: TripCardSummary[]; me: Member; pendingMail?: UnmatchedMail[] }>("/api/trips");
    setTrips(data.trips);
    setMe(data.me);
    void reconcile(data.me.id).catch(() => {});
    setPendingMail(data.pendingMail ?? []);
  };

  useEffect(() => {
    void refresh()
      .catch((err) => setError(err instanceof Error ? err.message : "Could not load trips."))
      .finally(() => setLoading(false));
    // Initial trip list load runs once on mount.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const { mine, past, shared } = useMemo(() => {
    const active: TripCardSummary[] = [];
    const ended: TripCardSummary[] = [];
    const collab: TripCardSummary[] = [];
    for (const trip of trips) {
      if (isPastTrip(trip, today)) {
        ended.push(trip);
      } else {
        active.push(trip);
        if (trip.role === "member" || (trip.memberCount ?? 1) > 1) {
          collab.push(trip);
        }
      }
    }
    return {
      mine: sortActiveTrips(active, today),
      past: sortPastTrips(ended),
      shared: sortActiveTrips(collab, today),
    };
  }, [trips, today]);

  const visibleTrips = tab === "mine" ? mine : tab === "past" ? past : shared;
  const choices = [...mine, ...past];
  const jstClock = now ? formatJstClock(now) : "";

  const openCreateSheet = (subtitle = "New itinerary") => {
    setCreateError(null);
    setSheetSubtitle(subtitle);
    setSheetOpen(true);
  };

  const create = async (e: FormEvent) => {
    e.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) {
      setCreateError("Enter a trip name.");
      return;
    }
    setCreating(true);
    setCreateError(null);
    try {
      const res = await apiJson<{ trip: TripCardSummary }>("/api/trips", {
        method: "POST",
        body: JSON.stringify({
          name: trimmed,
          ...settings,
          windowNote: windowNote.trim() || undefined,
          startDate: dates.start || null,
          endDate: dates.end || dates.start || null,
        }),
      });
      window.location.assign(`/trips/${res.trip.id}`);
    } catch (err) {
      setCreateError(err instanceof Error ? err.message : "Could not create the trip.");
      setCreating(false);
    }
  };

  return (
    <div className="relative flex min-h-dvh w-full flex-col overflow-x-clip bg-[var(--bg)] text-[var(--ink)]">
      {/* Subtle drifting sakura petals */}
      <div className="pointer-events-none fixed inset-0 overflow-hidden" aria-hidden="true">
        {BG_PETALS.map((petal) => (
          <span
            key={petal.left + petal.top}
            className="petal-drift absolute opacity-45"
            style={{
              left: petal.left,
              top: petal.top,
              animationDelay: petal.delay,
              transform: `rotate(${petal.rotate}deg)`,
            }}
          >
            <SakuraPetal className={petal.size >= 15 ? "h-4 w-4" : "h-3 w-3"} />
          </span>
        ))}
      </div>

      {/* Top header tuned for iOS status bar safe area */}
      <header
        className="sticky top-0 z-30 w-full bg-[var(--header-bg)] backdrop-blur-md"
        style={{
          paddingTop: "max(14px, var(--app-safe-top))",
        }}
      >
        <div
          className="mx-auto flex w-full max-w-xl items-center justify-between gap-2 py-2"
          style={{
            paddingLeft: "max(16px, env(safe-area-inset-left, 0px))",
            paddingRight: "max(16px, env(safe-area-inset-right, 0px))",
          }}
        >
          <div className="flex min-w-0 items-center gap-2 min-[390px]:gap-3">
            <span className="shrink-0 max-[359px]:hidden"><NipponLogoBadge size={42} /></span>
            <div className="min-w-0">
              <h1 className="truncate text-[19px] min-[390px]:text-[22px] font-extrabold leading-tight tracking-tight text-[var(--ink)]">
                Nippon HQ
              </h1>
              <p className="mt-0.5 flex items-center gap-1.5 text-[12.5px] font-medium uppercase tracking-[0.06em] text-[var(--ink-muted)]">
                <span className="truncate">{me ? me.name : "Your trips"}</span>
                <SakuraIcon className="h-3.5 w-3.5 shrink-0" />
              </p>
            </div>
          </div>

          <button type="button" onClick={() => openCreateSheet()}
            className="ml-auto inline-flex min-h-11 shrink-0 items-center justify-center gap-1 rounded-full bg-[var(--tokyo)] px-2.5 text-sm font-bold text-black active:scale-95">
            <PlusIcon className="size-4" />
            New Trip
          </button>
          <Link
            href={profileHref("/")}
            aria-label={pendingMail.length > 0 ? `My profile (${pendingMail.length} pending emails)` : "My profile"}
            className="relative grid h-11 w-11 shrink-0 place-items-center rounded-full active:scale-95"
          >
            <span className="inline-flex rounded-full ring-1 ring-[var(--border-strong)]">
              <MemberAvatar id={me?.id} name={me?.name} photoUrl={me?.photoUrl} size={38} />
            </span>
            {pendingMail.length > 0 ? (
              <span className="absolute right-0 top-0 inline-flex min-h-4 min-w-4 items-center justify-center rounded-full bg-[var(--tokyo)] px-1 text-[10px] font-bold leading-none tabular-nums text-black">
                {pendingMail.length}
                <span className="sr-only"> pending emails</span>
              </span>
            ) : null}
          </Link>
        </div>
      </header>

      {/* Main content area */}
      <main
        className="relative z-10 mx-auto flex w-full max-w-xl flex-1 flex-col pt-2"
        style={{
          paddingLeft: "max(16px, env(safe-area-inset-left, 0px))",
          paddingRight: "max(16px, env(safe-area-inset-right, 0px))",
          paddingBottom: "calc(94px + env(safe-area-inset-bottom, 0px))",
        }}
      >
        <div className="flex flex-wrap items-center justify-between gap-x-2">
          <a href="/offline.html" className="journey-action">
            <span lang="ja" className="text-[var(--tokyo)]">旅</span> Offline essentials
          </a>
          <a href="/field-guide.html" className="journey-action">
            <span lang="ja" className="text-[var(--tokyo)]">案内</span> Field Guide
          </a>
        </div>
        {me && <TripInvitations key={me.id} />}
        {/* Segmented control: My Trips / Past / Shared */}
        <div
          role="tablist"
          aria-label="Trip categories"
          className="mb-4 grid grid-cols-3 items-center rounded-[12px] border border-[var(--border)] bg-[var(--surface)] p-1"
        >
          {(
            [
              { id: "mine", label: `My Trips (${mine.length})` },
              { id: "past", label: past.length > 0 ? `Past (${past.length})` : "Past" },
              { id: "shared", label: shared.length > 0 ? `Shared (${shared.length})` : "Shared" },
            ] as const
          ).map((item, idx) => {
            const active = tab === item.id;
            const showDividerBefore = idx > 0 && !active && (
              (idx === 1 && tab !== "mine") || (idx === 2 && tab !== "past")
            );
            return (
              <div key={item.id} className="relative flex items-center">
                {showDividerBefore ? (
                  <span
                    className="pointer-events-none absolute left-0 h-4 w-px bg-[var(--border-strong)]"
                    aria-hidden="true"
                  />
                ) : null}
                <button
                  type="button"
                  role="tab"
                  aria-selected={active}
                  tabIndex={active ? 0 : -1}
                  onKeyDown={e => {
                    const tabs = e.currentTarget.closest('[role="tablist"]')?.querySelectorAll<HTMLButtonElement>('[role="tab"]');
                    if (!tabs) return;
                    const index = { ArrowRight: (idx + 1) % 3, ArrowLeft: (idx + 2) % 3, Home: 0, End: 2 }[e.key];
                    if (typeof index !== "number") return;
                    e.preventDefault();
                    tabs[index].focus();
                    tabs[index].click();
                  }}
                  onClick={() => setTab(item.id)}
                  className={`min-h-11 w-full rounded-[9px] px-1 text-[13px] leading-none transition-colors ${
                    active
                      ? "bg-[var(--surface-pill)] ring-1 ring-[var(--border-strong)] font-semibold text-[var(--ink)] shadow-xs"
                      : "font-medium text-[var(--ink-secondary)] hover:text-[var(--ink)]"
                  }`}
                >
                  {item.label}
                </button>
              </div>
            );
          })}
        </div>

        {pendingMail.length > 0 ? (
          <div className="mb-4 flex items-center justify-between gap-3 rounded-2xl border border-[var(--tokyo)]/35 bg-[var(--tokyo)]/10 px-4 py-3">
            <div className="min-w-0">
              <p className="text-[14px] font-bold text-[var(--ink)]">
                {pendingMail.length} forwarded {pendingMail.length === 1 ? "email" : "emails"} waiting for approval
              </p>
              <p className="mt-0.5 text-[12px] text-[var(--ink-muted)]">
                Approve onto a trip to start reading them in the background.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setPendingSheetOpen(true)}
              className="min-h-11 shrink-0 rounded-xl bg-[var(--tokyo)] px-3.5 text-[13px] font-bold text-black active:scale-95"
            >
              Review
            </button>
          </div>
        ) : null}

        {approvedNotice ? (
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[var(--border-strong)] bg-[var(--surface)] px-4 py-3">
            <div className="min-w-0">
              <p className="text-[13.5px] font-semibold text-[var(--ink)]">
                Reading {approvedNotice.count} {approvedNotice.count === 1 ? "document" : "documents"} in the background…
              </p>
              <p className="mt-0.5 text-[12px] text-[var(--ink-muted)]">
                Open {approvedNotice.tripName} to review before saving.
              </p>
            </div>
            <Link
              href={`/trips/${approvedNotice.tripId}`}
              className="inline-flex min-h-11 shrink-0 items-center rounded-xl bg-[var(--tokyo)] px-3 text-[12.5px] font-bold text-black"
            >
              Open {approvedNotice.tripName} →
            </Link>
          </div>
        ) : null}

        {error ? (
          <div
            role="alert"
            className="mb-4 rounded-2xl border border-[var(--danger)]/35 bg-[var(--danger-bg)] px-4 py-3 text-sm text-[var(--danger)]"
          >
            {error}
          </div>
        ) : null}

        {loading ? (
          <div className="space-y-4" aria-busy="true" aria-label="Loading trips">
            <ShinkansenProgressBar label="Loading your trips…" className="py-1" />
            {[0, 1].map((i) => (
              <div
                key={i}
                className="h-[172px] animate-pulse rounded-[20px] border border-[var(--border)] bg-[var(--surface)]"
              />
            ))}
          </div>
        ) : null}

        {!loading && visibleTrips.length > 0 ? (
          <ul className="space-y-4">
            {visibleTrips.map((trip, index) => {
              const matchingPendingCount = pendingMail.filter((mail) => mail.suggestedTripId === trip.id).length;
              return (
                <li key={trip.id}>
                  <TripCard trip={trip} today={today} zone={zone} featured={index === 0}
                    clock={jstClock} matchingPendingCount={matchingPendingCount} />
                </li>
              );
            })}
          </ul>
        ) : null}

        {!loading && visibleTrips.length === 0 ? (
          <div className="rounded-[20px] border border-dashed border-[var(--border-strong)] bg-[var(--surface)] px-5 py-10 text-center">
            <div className="mb-3 flex items-center justify-center gap-3" aria-hidden>
              <span className="h-1 w-14 border-y border-[var(--track-line)]" />
              <DarumaIcon size={40} eyes={tab === "past" ? 2 : 1} />
              <span className="h-1 w-14 border-y border-[var(--track-line)]" />
            </div>
            <p className="text-[16px] font-bold text-[var(--ink)]">
              {tab === "mine"
                ? "No trips yet"
                : tab === "past"
                  ? "No past trips yet"
                  : "No shared trips yet"}
            </p>
            <p className="mt-1.5 text-[13.5px] text-[var(--ink-muted)]">
              {tab === "mine"
                ? "Tap + New Trip to start planning."
                : tab === "past"
                  ? "Past trips appear after their end date."
                  : "Shared trips show up here."}
            </p>
            {tab === "mine" ? (
              <button
                type="button"
                onClick={() => openCreateSheet()}
                className="mt-5 inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-full bg-[var(--tokyo)] px-5 text-[14px] font-bold text-black active:scale-95"
              >
                <PlusIcon className="h-4 w-4" />
                <span>Create a trip</span>
              </button>
            ) : null}
          </div>
        ) : null}
      </main>

      <ModalSheet open={!!destination} title={"Choose a trip for " + destination} onClose={() => setDestination(null)}>
        <ul className="divide-y divide-[var(--border)]">
          {choices.map(trip => (
            <li key={trip.id}>
              <Link className="flex min-h-14 items-center justify-between gap-4 py-2"
                href={"/trips/" + trip.id + "/" + destination?.toLowerCase()}>
                <div className="min-w-0">
                  <p className="font-bold [overflow-wrap:anywhere]">{trip.name}</p>
                  <p className="text-sm text-[var(--ink-secondary)]">
                    {isPastTrip(trip, today) ? "Past · " : isTripOngoing(trip, today) ? "In progress · " : ""}
                    {compactDateRange(trip, true) ?? monthLabel(trip.month) ?? "Dates open"}
                  </p>
                </div>
                <span aria-hidden>›</span>
              </Link>
            </li>
          ))}
        </ul>
      </ModalSheet>

      {/* Bottom Tab Navigation tuned for iOS Home Indicator */}
      <nav
        aria-label="Primary"
        className="fixed inset-x-0 bottom-0 z-30 border-t border-[var(--border)] bg-[var(--nav-bg)] backdrop-blur-md"
        style={{
          paddingBottom: "max(8px, env(safe-area-inset-bottom, 0px))",
          paddingLeft: "max(8px, env(safe-area-inset-left, 0px))",
          paddingRight: "max(8px, env(safe-area-inset-right, 0px))",
        }}
      >
        <div className="mx-auto grid max-w-xl grid-cols-3 gap-1 pt-1.5">
          <Link
            href="/"
            aria-current="page"
            className="flex min-h-[50px] flex-col items-center justify-center gap-1 rounded-xl text-xs font-semibold text-[color-mix(in_srgb,var(--tokyo)_72%,var(--ink))]"
          >
            <TripsTabIcon className="h-5 w-5" />
            <span>Trips</span>
          </Link>

          {(["Chat", "Expenses"] as const).map(label => {
            const Icon = label === "Chat" ? ChatIcon : ReceiptIcon;
            const style = "flex min-h-[50px] min-w-0 flex-col items-center justify-center gap-1 rounded-xl text-xs font-medium text-[var(--ink-secondary)]";
            if (choices.length === 1) return (
              <Link key={label} href={"/trips/" + choices[0].id + "/" + label.toLowerCase()}
                aria-label={label + " for " + choices[0].name} className={style}>
                <Icon className="size-5" />
                <span className="max-w-full truncate">{label} · {choices[0].name}</span>
              </Link>
            );
            return (
              <button key={label} type="button" aria-haspopup="dialog" className={style} disabled={loading}
                aria-label={choices.length ? label + " — choose a trip" : "Create a trip to open " + label}
                onClick={() => choices.length ? setDestination(label) : openCreateSheet("Create a trip first to use " + label)}>
                <Icon className="size-5" />
                <span>{label}{choices.length > 0 && <span aria-hidden> ▾</span>}</span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* iOS-style slide-up Create Trip sheet */}
      <ModalSheet
        open={sheetOpen}
        title="Create a trip"
        subtitle={sheetSubtitle}
        icon={<NipponLogoBadge size={28} />}
        onClose={() => {
          if (!creating) setSheetOpen(false);
        }}
        dismissible={!creating}
      >
        <form onSubmit={(e) => void create(e)} className="space-y-4">
          {createError ? (
            <div
              role="alert"
              className="rounded-xl border border-[var(--danger)]/35 bg-[var(--danger-bg)] px-3.5 py-2.5 text-sm text-[var(--danger)]"
            >
              {createError}
            </div>
          ) : null}

          <FormGroup>
            <FormRow label="Trip name" htmlFor="new-trip-name">
              <FormInput
                id="new-trip-name"
                {...iosField.words}
                maxLength={80}
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Nippon V4"
              />
            </FormRow>
            <DestinationFields value={settings} onChange={setSettings} />
            <DateRangeField id="new-trip-dates" label="Dates" {...dates} onChange={setDates} />
            <FormRow label="Note" htmlFor="new-trip-note">
              <FormInput
                id="new-trip-note"
                {...iosField.sentences}
                maxLength={120}
                value={windowNote}
                onChange={(e) => setWindowNote(e.target.value)}
                placeholder="e.g. JR Shinkansen"
              />
            </FormRow>
          </FormGroup>

          <button
            type="submit"
            disabled={creating || !name.trim()}
            className="flex min-h-[50px] w-full items-center justify-center rounded-[16px] bg-[var(--tokyo)] px-4 text-[16px] font-bold text-black shadow-[0_8px_24px_rgba(240,90,70,0.28)] active:scale-[0.99] disabled:opacity-50"
          >
            {creating ? "Creating…" : "Create trip"}
          </button>
        </form>
      </ModalSheet>

      <PendingMailSheet
        open={pendingSheetOpen}
        pendingMail={pendingMail}
        trips={trips.map((t) => ({ id: t.id, name: t.name }))}
        onClose={() => setPendingSheetOpen(false)}
        onChanged={refresh}
        onApproved={(notice) => setApprovedNotice(notice)}
      />
    </div>
  );
}
