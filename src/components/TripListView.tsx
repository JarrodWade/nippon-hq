"use client";

import Link from "next/link";
import { useEffect, useMemo, useState, type FormEvent } from "react";
import type { Member } from "@/lib/contract";
import type { TripCardSummary } from "@/lib/trips";
import { calendarDateInZone, daysBetween } from "@/lib/dates";
import { tripFlags } from "@/lib/flags";
import { apiJson } from "./api";
import { countSpanDays, formatDateRange, getCityTheme, monthLabel } from "./city-theme";
import { DateRangeField } from "./DateRangeField";
import { FormGroup, FormInput, FormRow, iosField } from "./FormBits";
import { DarumaIcon, SakuraIcon, SakuraPetal, ShinkansenIcon, ShinkansenProgressBar } from "./icons/JapanUIElements";
import { MemberAvatar } from "./MemberAvatar";
import { profileHref } from "./profile-return";
import { ModalSheet, NipponLogoBadge } from "./StationBadge";
import { ChatIcon, PlusIcon, ReceiptIcon } from "./TripIcons";

type TripTab = "mine" | "past" | "shared";

const BG_PETALS = [
  { left: "4%", top: "102px", size: 14, rotate: -22, delay: "0s" },
  { left: "92%", top: "172px", size: 14, rotate: 34, delay: "-2.5s" },
  { left: "31%", top: "162px", size: 12, rotate: 18, delay: "-5s" },
  { left: "78%", top: "76px", size: 12, rotate: -40, delay: "-3.5s" },
  { left: "58%", top: "24px", size: 11, rotate: 52, delay: "-6s" },
];

function getTripBucket(trip: TripCardSummary, today: string): TripTab {
  if (trip.endDate && trip.endDate < today) return "past";
  if (trip.role === "member") return "shared";
  return "mine";
}

function isTripOngoing(trip: TripCardSummary, today: string): boolean {
  if (!trip.startDate || !trip.endDate) return false;
  return trip.startDate <= today && today <= trip.endDate;
}

function shortUpperMonth(trip: TripCardSummary): string | null {
  if (trip.startDate) {
    const monthIndex = Number(trip.startDate.slice(5, 7));
    const label = monthLabel(monthIndex);
    if (label) return label.slice(0, 3).toUpperCase();
  }
  const label = monthLabel(trip.month);
  return label ? label.slice(0, 3).toUpperCase() : null;
}

function compactDateRange(trip: TripCardSummary): string | null {
  if (!trip.startDate) return null;
  const formatted = formatDateRange(trip.startDate, trip.endDate ?? trip.startDate);
  return formatted ? formatted.replace("–", " – ") : null;
}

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

function tripMetaLine(trip: TripCardSummary): string {
  const parts: string[] = [];
  const dates = compactDateRange(trip);
  if (dates) parts.push(dates);
  if (trip.cityNames && trip.cityNames.length > 0) {
    parts.push(trip.cityNames.join(", "));
  }
  const days = tripDayCountLabel(trip);
  if (days) parts.push(days);
  if (parts.length > 0) return parts.join(" • ");
  if (trip.month) {
    const m = monthLabel(trip.month);
    if (m) return m;
  }
  return trip.role === "owner" ? "Dates not set yet" : "Shared trip";
}

function TripThumbnail({ cityName }: { cityName?: string }) {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [cityName]);

  const theme = getCityTheme(cityName ?? "");

  return (
    <div className="relative h-[72px] w-[72px] shrink-0 overflow-hidden rounded-[14px] border border-[var(--border)] bg-[var(--surface-elevated)]">
      {cityName && !failed ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={`/api/city-photo?name=${encodeURIComponent(cityName)}`}
          alt=""
          loading="lazy"
          onError={() => setFailed(true)}
          className="h-full w-full object-cover"
        />
      ) : (
        <div
          className="relative flex h-full w-full flex-col items-center justify-start overflow-hidden pt-2.5"
          style={{
            background: "linear-gradient(160deg, #2a2a2c 0%, #1a1a1c 62%, #141414 100%)",
          }}
          aria-hidden="true"
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src="/images/icon-fuji.png"
            alt=""
            className="absolute inset-x-0 bottom-0 h-11 w-full object-cover opacity-50 mix-blend-lighten select-none"
          />
          <span className="relative z-10 text-[12px] font-extrabold tracking-[0.14em] text-white/90 drop-shadow-sm">
            {cityName ? theme.code : "JP"}
          </span>
        </div>
      )}
    </div>
  );
}

function SmallStationMark({ code }: { code: string }) {
  return (
    <span
      className="inline-flex h-[26px] w-[26px] shrink-0 flex-col items-center justify-center rounded-full bg-white text-[#141416] select-none"
      style={{ border: "2.5px solid #de6394", lineHeight: 1 }}
      aria-hidden="true"
    >
      <span className="text-[6.5px] font-extrabold tracking-tight">{code}</span>
      <span className="text-[8px] font-black tabular-nums">01</span>
    </span>
  );
}

function formatJstClock(now = new Date()): string {
  return new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Tokyo",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(now);
}

function countdownLabel(trip: TripCardSummary, today: string): string | null {
  if (!trip.startDate) return null;
  if (isTripOngoing(trip, today) && trip.endDate) {
    const dayIndex = daysBetween(trip.startDate, today) + 1;
    const total = daysBetween(trip.startDate, trip.endDate) + 1;
    return `Day ${dayIndex} of ${total}`;
  }
  if (trip.startDate > today) {
    const until = daysBetween(today, trip.startDate);
    if (until === 0) return "Starts today";
    if (until === 1) return "Tomorrow";
    return `In ${until} days`;
  }
  return null;
}

function NextTripHeroCard({
  trip,
  today,
  jstClock,
  fallbackMember,
}: {
  trip: TripCardSummary;
  today: string;
  jstClock: string;
  fallbackMember: Member | null;
}) {
  const [imgFailed, setImgFailed] = useState(false);
  const firstCity = trip.cityNames?.[0];
  useEffect(() => {
    setImgFailed(false);
  }, [firstCity]);

  const ongoing = isTripOngoing(trip, today);
  const flags = tripFlags(trip.cityNames);
  const countdown = countdownLabel(trip, today);
  const monthShort = shortUpperMonth(trip);
  const members = trip.members && trip.members.length > 0
    ? trip.members
    : fallbackMember
      ? [{ id: fallbackMember.id, name: fallbackMember.name, photoUrl: fallbackMember.photoUrl ?? null, role: trip.role }]
      : [];
  const memberCount = trip.memberCount ?? members.length;
  const ownerName = (trip.ownerName ?? (trip.role === "owner" ? fallbackMember?.name : undefined))?.toUpperCase();
  const visibleMembers = members.slice(0, 3);
  const extraMembers = Math.max(0, memberCount - visibleMembers.length);
  const footerTop = [
    ownerName || null,
    memberCount > 0 ? `${memberCount} ${memberCount === 1 ? "member" : "members"}` : null,
  ]
    .filter(Boolean)
    .join(" • ");
  const footerBottom =
    trip.windowNote.trim() ||
    (trip.cityNames && trip.cityNames.length > 1
      ? trip.cityNames.join(" → ")
      : "Japan itinerary");

  return (
    <Link
      href={`/trips/${trip.id}`}
      className="block overflow-hidden rounded-[22px] border border-[var(--border)] bg-[var(--surface)] shadow-sm transition-transform active:scale-[0.99] hover:border-[var(--border-strong)]"
    >
      {/* Full-width cover banner with dark gradient scrim for crisp white text in both themes */}
      <div
        className="relative flex h-[168px] w-full flex-col justify-between overflow-hidden p-4"
        style={{
          background: "linear-gradient(155deg, #27272a 0%, #161618 58%, #0c0c0e 100%)",
        }}
      >
        {firstCity && !imgFailed ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={`/api/city-photo?name=${encodeURIComponent(firstCity)}`}
            alt=""
            onError={() => setImgFailed(true)}
            className="absolute inset-0 h-full w-full object-cover"
          />
        ) : (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src="/images/icon-fuji.png"
            alt=""
            className="pointer-events-none absolute inset-x-0 bottom-0 h-28 w-full object-cover opacity-45 mix-blend-lighten select-none"
          />
        )}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0"
          style={{
            background: "linear-gradient(180deg, rgba(0,0,0,0.48) 0%, rgba(0,0,0,0.16) 44%, rgba(0,0,0,0.82) 100%)",
          }}
        />

        {/* Top overlay row: Countdown + Live JST clock */}
        <div className="relative z-10 flex items-center justify-between gap-2">
          <span
            className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[11px] font-bold uppercase tracking-[0.06em] text-white ${
              ongoing ? "bg-[var(--tokyo)]" : "bg-black/60 backdrop-blur-md"
            }`}
          >
            {ongoing ? <span className="h-1.5 w-1.5 rounded-full bg-white animate-pulse" aria-hidden="true" /> : null}
            <span>{countdown ?? (monthShort ? `Upcoming • ${monthShort}` : "Upcoming")}</span>
          </span>
          <span className="inline-flex items-center gap-1 rounded-full bg-black/60 px-2.5 py-1 text-[11px] font-semibold tabular-nums text-white backdrop-blur-md">
            <span aria-hidden="true">🇯🇵</span>
            <span>{jstClock} JST</span>
          </span>
        </div>

        {/* Bottom overlay row: Flags + Title + Meta + Chevron */}
        <div className="relative z-10 flex items-end justify-between gap-3">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5">
              <span className="text-[18px] leading-none" aria-hidden="true">
                {flags.join(" ")}
              </span>
              <h2 className="truncate text-[22px] font-extrabold leading-tight tracking-tight text-white drop-shadow-xs">
                {trip.name}
              </h2>
            </div>
            <p className="mt-0.5 line-clamp-1 text-[13.5px] font-medium text-white/85 tabular-nums">
              {tripMetaLine(trip)}
            </p>
          </div>
          <svg
            viewBox="0 0 24 24"
            className="h-5 w-5 shrink-0 text-white/80"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.3"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="m9 6 6 6-6 6" />
          </svg>
        </div>
      </div>

      {/* Footer row */}
      <div className="flex items-center justify-between gap-3 px-4 py-3">
        <div className="flex min-w-0 items-center gap-2.5">
          {visibleMembers.length > 0 ? (
            <div className="flex shrink-0 -space-x-2">
              {visibleMembers.map((member) => (
                <span key={member.id} className="inline-flex rounded-full ring-2 ring-[var(--surface)]">
                  <MemberAvatar id={member.id} name={member.name} photoUrl={member.photoUrl} size={26} />
                </span>
              ))}
              {extraMembers > 0 ? (
                <span className="inline-flex h-[26px] w-[26px] items-center justify-center rounded-full bg-[var(--surface-elevated)] text-[10px] font-bold text-[var(--ink-secondary)] ring-2 ring-[var(--surface)]">
                  +{extraMembers}
                </span>
              ) : null}
            </div>
          ) : null}
          <div className="min-w-0">
            {footerTop ? <p className="truncate text-[12.5px] leading-tight text-[var(--ink-muted)]">{footerTop}</p> : null}
            <p className="mt-0.5 truncate text-[12.5px] leading-tight text-[var(--ink-secondary)]">{footerBottom}</p>
          </div>
        </div>
        <span className="shrink-0 text-[11.5px] font-semibold uppercase tracking-[0.06em] text-[var(--ink-secondary)]">
          {trip.role}
        </span>
      </div>
    </Link>
  );
}

function TripCard({
  trip,
  today,
  fallbackMember,
}: {
  trip: TripCardSummary;
  today: string;
  fallbackMember: Member | null;
}) {
  const ongoing = isTripOngoing(trip, today);
  const past = Boolean(trip.endDate && trip.endDate < today);
  const monthShort = shortUpperMonth(trip);
  const flags = tripFlags(trip.cityNames);
  const firstCity = trip.cityNames?.[0];
  const cityTheme = firstCity ? getCityTheme(firstCity) : null;
  const members = trip.members && trip.members.length > 0
    ? trip.members
    : fallbackMember
      ? [{ id: fallbackMember.id, name: fallbackMember.name, photoUrl: fallbackMember.photoUrl ?? null, role: trip.role }]
      : [];
  const memberCount = trip.memberCount ?? members.length;
  const ownerName = (trip.ownerName ?? (trip.role === "owner" ? fallbackMember?.name : undefined))?.toUpperCase();
  const visibleMembers = members.slice(0, 3);
  const extraMembers = Math.max(0, memberCount - visibleMembers.length);

  const footerTop = [
    ownerName || null,
    memberCount > 0 ? `${memberCount} ${memberCount === 1 ? "member" : "members"}` : null,
  ]
    .filter(Boolean)
    .join(" • ");

  const footerBottom =
    trip.windowNote.trim() ||
    (trip.cityNames && trip.cityNames.length > 1
      ? trip.cityNames.join(" → ")
      : trip.role === "owner"
        ? "Japan itinerary"
        : "Shared with you");

  return (
    <Link
      href={`/trips/${trip.id}`}
      className="block overflow-hidden rounded-[20px] border border-[var(--border)] bg-[var(--surface)] transition-transform active:scale-[0.99] hover:border-[var(--border-strong)]"
    >
      <div className="px-4 pt-3.5 pb-3">
        {/* Status badge row */}
        <div className="mb-3 flex items-center gap-2">
          {ongoing ? (
            <>
              <span className="inline-flex items-center rounded-full bg-[var(--tokyo)] px-3 py-1 text-[11px] font-bold uppercase tracking-[0.06em] text-white">
                Ongoing
              </span>
              {cityTheme ? <SmallStationMark code={cityTheme.code} /> : null}
            </>
          ) : past ? (
            <span className="inline-flex items-center rounded-full bg-[var(--surface-elevated)] px-3 py-1 text-[11px] font-semibold uppercase tracking-[0.06em] text-[var(--ink-muted)]">
              {monthShort ? `Past • ${monthShort}` : "Past"}
            </span>
          ) : (
            <span className="inline-flex items-center rounded-full bg-[var(--surface-elevated)] px-3 py-1 text-[11px] font-semibold uppercase tracking-[0.06em] text-[var(--ink-secondary)]">
              {monthShort ? `Upcoming • ${monthShort}` : "Upcoming"}
            </span>
          )}
          <span className="ml-auto text-[15px] leading-none" aria-hidden="true">
            {flags.join(" ")}
          </span>
        </div>

        {/* Main Tripsy-style row */}
        <div className="flex items-center gap-3.5">
          <TripThumbnail cityName={firstCity} />
          <div className="min-w-0 flex-1">
            <h2 className="truncate text-[19px] font-bold leading-snug tracking-tight text-[var(--ink)]">
              {trip.name}
            </h2>
            <p className="mt-0.5 line-clamp-2 text-[13.5px] leading-[1.38] text-[var(--ink-muted)] tabular-nums">
              {tripMetaLine(trip)}
            </p>
          </div>
          <svg
            viewBox="0 0 24 24"
            className="h-5 w-5 shrink-0 text-[var(--ink-muted)]"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.2"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="m9 6 6 6-6 6" />
          </svg>
        </div>
      </div>

      {/* Hairline divider + Footer */}
      <div className="mx-4 border-t border-[var(--border)]" />
      <div className="flex items-center justify-between gap-3 px-4 py-3">
        <div className="flex min-w-0 items-center gap-2.5">
          {visibleMembers.length > 0 ? (
            <div className="flex shrink-0 -space-x-2">
              {visibleMembers.map((member) => (
                <span key={member.id} className="inline-flex rounded-full ring-2 ring-[var(--surface)]">
                  <MemberAvatar
                    id={member.id}
                    name={member.name}
                    photoUrl={member.photoUrl}
                    size={26}
                  />
                </span>
              ))}
              {extraMembers > 0 ? (
                <span className="inline-flex h-[26px] w-[26px] items-center justify-center rounded-full bg-[var(--surface-elevated)] text-[10px] font-bold text-[var(--ink-secondary)] ring-2 ring-[var(--surface)]">
                  +{extraMembers}
                </span>
              ) : null}
            </div>
          ) : null}
          <div className="min-w-0">
            {footerTop ? (
              <p className="truncate text-[12.5px] leading-tight text-[var(--ink-muted)]">{footerTop}</p>
            ) : null}
            <p className="mt-0.5 truncate text-[12.5px] leading-tight text-[var(--ink-secondary)]">
              {footerBottom}
            </p>
          </div>
        </div>
        <span className="shrink-0 text-[11.5px] font-semibold uppercase tracking-[0.06em] text-[var(--ink-secondary)]">
          {trip.role}
        </span>
      </div>
    </Link>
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

function MoreDotsIcon({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      className={className ?? "h-5 w-5"}
      fill="currentColor"
      aria-hidden="true"
    >
      <circle cx="6" cy="12" r="1.8" />
      <circle cx="12" cy="12" r="1.8" />
      <circle cx="18" cy="12" r="1.8" />
    </svg>
  );
}

function RailwayTrackDecor() {
  return (
    <div
      className="pointer-events-none absolute inset-x-0 top-1/2 -translate-y-1/2"
      aria-hidden="true"
    >
      <div className="mx-auto max-w-lg safe-x">
        <div className="relative flex items-center justify-between px-1">
          <div className="absolute inset-x-1 top-1/2 h-[2px] -translate-y-1/2 bg-[var(--track-line)]" />
          <div className="relative flex items-center gap-6">
            <span className="flex flex-col items-center">
              <span className="flex h-7 w-7 flex-col items-center justify-center rounded-full border-2 border-[var(--border-strong)] bg-[var(--bg)] text-[7px] font-bold leading-none text-[var(--ink-muted)]">
                <span>HQ</span>
                <span className="tabular-nums">01</span>
              </span>
            </span>
            <span className="flex flex-col items-center">
              <span className="flex h-7 w-7 flex-col items-center justify-center rounded-full border-2 border-[var(--border-strong)] bg-[var(--bg)] text-[7px] font-bold leading-none text-[var(--ink-muted)]">
                <span>TY</span>
                <span className="tabular-nums">02</span>
              </span>
            </span>
          </div>
          <div className="relative flex items-center gap-6 pr-2">
            <span className="flex h-7 w-7 flex-col items-center justify-center rounded-full border-2 border-[var(--border-strong)] bg-[var(--bg)] text-[7px] font-bold leading-none text-[var(--ink-muted)]">
              <span>HK</span>
              <span className="tabular-nums">03</span>
            </span>
          </div>
        </div>
        <div className="mt-1 flex items-center justify-between px-1 text-[9.5px] tracking-wide text-[var(--ink-muted)] opacity-60">
          <span className="pl-12">改札口</span>
          <span className="pr-1">次の駅</span>
        </div>
      </div>
    </div>
  );
}

export function TripListView() {
  const [trips, setTrips] = useState<TripCardSummary[]>([]);
  const [me, setMe] = useState<Member | null>(null);
  const [tab, setTab] = useState<TripTab>("mine");
  const [sheetOpen, setSheetOpen] = useState(false);
  const [sheetSubtitle, setSheetSubtitle] = useState("Plan a new itinerary in Nippon HQ");
  const [moreOpen, setMoreOpen] = useState(false);
  const [name, setName] = useState("");
  const [windowNote, setWindowNote] = useState("");
  const [dates, setDates] = useState({ start: "", end: "" });
  const [error, setError] = useState<string | null>(null);
  const [createError, setCreateError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);

  const today = useMemo(() => calendarDateInZone("Asia/Tokyo"), []);
  const [jstClock, setJstClock] = useState(() => formatJstClock());

  useEffect(() => {
    const timer = window.setInterval(() => setJstClock(formatJstClock()), 60_000);
    return () => window.clearInterval(timer);
  }, []);

  const refresh = async () => {
    const data = await apiJson<{ trips: TripCardSummary[]; me: Member }>("/api/trips");
    setTrips(data.trips);
    setMe(data.me);
    const hasMine = data.trips.some((t) => getTripBucket(t, today) === "mine");
    const hasShared = data.trips.some((t) => getTripBucket(t, today) === "shared");
    if (!hasMine && hasShared) {
      setTab("shared");
    }
  };

  useEffect(() => {
    void refresh()
      .catch((err) => setError(err instanceof Error ? err.message : "Could not load trips."))
      .finally(() => setLoading(false));
    // Initial trip list load runs once on mount.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const { mine, past, shared } = useMemo(() => {
    const grouped: Record<TripTab, TripCardSummary[]> = { mine: [], past: [], shared: [] };
    for (const trip of trips) {
      grouped[getTripBucket(trip, today)].push(trip);
    }
    return grouped;
  }, [trips, today]);

  const visibleTrips = tab === "mine" ? mine : tab === "past" ? past : shared;
  const primaryTripId = mine[0]?.id ?? shared[0]?.id ?? past[0]?.id ?? null;

  const openCreateSheet = (subtitle = "Plan a new itinerary in Nippon HQ") => {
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
          className="mx-auto flex w-full max-w-lg items-center justify-between gap-3 py-3"
          style={{
            paddingLeft: "max(16px, env(safe-area-inset-left, 0px))",
            paddingRight: "max(16px, env(safe-area-inset-right, 0px))",
          }}
        >
          <div className="flex min-w-0 items-center gap-3">
            <NipponLogoBadge size={42} />
            <div className="min-w-0">
              <h1 className="truncate text-[22px] font-extrabold leading-tight tracking-tight text-[var(--ink)]">
                Nippon HQ
              </h1>
              <p className="mt-0.5 flex items-center gap-1.5 text-[12.5px] font-medium uppercase tracking-[0.06em] text-[var(--ink-muted)]">
                <span className="truncate">{me ? me.name : "Your trips"}</span>
                <SakuraIcon className="h-3.5 w-3.5 shrink-0" />
              </p>
            </div>
          </div>

          <Link
            href={profileHref("/")}
            aria-label="My profile"
            className="relative grid h-11 w-11 shrink-0 place-items-center rounded-full active:scale-95"
          >
            <span className="inline-flex rounded-full ring-1 ring-[var(--border-strong)]">
              <MemberAvatar id={me?.id} name={me?.name} photoUrl={me?.photoUrl} size={38} />
            </span>
          </Link>
        </div>
      </header>

      {/* Main content area */}
      <main
        className="relative z-10 mx-auto flex w-full max-w-lg flex-1 flex-col pt-2"
        style={{
          paddingLeft: "max(16px, env(safe-area-inset-left, 0px))",
          paddingRight: "max(16px, env(safe-area-inset-right, 0px))",
          paddingBottom: "calc(168px + env(safe-area-inset-bottom, 0px))",
        }}
      >
        {/* Segmented control: My Trips / Past / Shared */}
        <div
          role="tablist"
          aria-label="Trip categories"
          className="mb-5 grid grid-cols-3 items-center rounded-[12px] border border-[var(--border)] bg-[var(--surface)] p-1"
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
                  onClick={() => setTab(item.id)}
                  className={`min-h-[34px] w-full rounded-[9px] px-2 text-[13.5px] leading-none transition-colors ${
                    active
                      ? "bg-[var(--surface-pill)] font-semibold text-[var(--ink)] shadow-xs"
                      : "font-medium text-[var(--ink-secondary)] hover:text-[var(--ink)]"
                  }`}
                >
                  {item.label}
                </button>
              </div>
            );
          })}
        </div>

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
            {visibleTrips.map((trip, index) => (
              <li key={trip.id}>
                {tab === "mine" && index === 0 ? (
                  <NextTripHeroCard
                    trip={trip}
                    today={today}
                    jstClock={jstClock}
                    fallbackMember={me}
                  />
                ) : (
                  <TripCard trip={trip} today={today} fallbackMember={me} />
                )}
              </li>
            ))}
          </ul>
        ) : null}

        {!loading && visibleTrips.length === 0 ? (
          <div className="rounded-[20px] border border-dashed border-[var(--border-strong)] bg-[var(--surface)] px-5 py-10 text-center">
            <div className="mb-3 flex justify-center">
              <DarumaIcon size={40} eyes={tab === "past" ? 2 : 1} />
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
                ? "Tap + New Trip below to start planning your next Japan adventure."
                : tab === "past"
                  ? "Completed trips will appear here after their end date."
                  : "Trips someone invites you to will show up here."}
            </p>
            {tab === "mine" ? (
              <button
                type="button"
                onClick={() => openCreateSheet()}
                className="mt-5 inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-full bg-[var(--tokyo)] px-5 text-[14px] font-bold text-white active:scale-95"
              >
                <PlusIcon className="h-4 w-4" />
                <span>Create a trip</span>
              </button>
            ) : null}
          </div>
        ) : null}
      </main>

      {/* Railway track motif + Floating + New Trip button */}
      <div
        className="pointer-events-none fixed inset-x-0 z-20 flex items-center justify-center py-2"
        style={{
          bottom: "calc(62px + max(8px, env(safe-area-inset-bottom, 0px)) + 8px)",
        }}
      >
        <div
          aria-hidden="true"
          className="absolute inset-x-0 -top-6 bottom-0"
          style={{
            background: "linear-gradient(180deg, transparent 0%, color-mix(in srgb, var(--bg) 82%, transparent) 55%, var(--bg) 100%)",
          }}
        />
        <RailwayTrackDecor />
        <button
          type="button"
          onClick={() => openCreateSheet()}
          className="pointer-events-auto relative z-10 inline-flex min-h-[50px] items-center justify-center gap-2 rounded-full bg-[var(--tokyo)] px-7 text-[16px] font-bold text-white shadow-[0_6px_20px_rgba(240,90,70,0.34)] transition-transform active:scale-[0.97]"
        >
          <PlusIcon className="h-5 w-5" />
          <span>New Trip</span>
          <ShinkansenIcon className="ml-0.5 h-4 w-6 text-white/95" />
        </button>
      </div>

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
        <div className="mx-auto grid max-w-lg grid-cols-4 gap-1 pt-1.5">
          <Link
            href="/"
            aria-current="page"
            className="flex min-h-[50px] flex-col items-center justify-center gap-1 rounded-xl text-[11px] font-semibold text-[var(--tokyo)]"
          >
            <TripsTabIcon className="h-5 w-5" />
            <span>Trips</span>
          </Link>

          {primaryTripId ? (
            <Link
              href={`/trips/${primaryTripId}/chat`}
              className="flex min-h-[50px] flex-col items-center justify-center gap-1 rounded-xl text-[11px] font-medium text-[var(--ink-muted)] hover:text-[var(--ink)]"
            >
              <ChatIcon className="h-5 w-5" />
              <span>Chat</span>
            </Link>
          ) : (
            <button
              type="button"
              aria-label="Create a trip to open Chat"
              onClick={() => openCreateSheet("Create a trip first to use Chat")}
              className="flex min-h-[50px] flex-col items-center justify-center gap-1 rounded-xl text-[11px] font-medium text-[#71717a]"
            >
              <ChatIcon className="h-5 w-5" />
              <span>Chat</span>
            </button>
          )}

          {primaryTripId ? (
            <Link
              href={`/trips/${primaryTripId}/expenses`}
              className="flex min-h-[50px] flex-col items-center justify-center gap-1 rounded-xl text-[11px] font-medium text-[var(--ink-muted)] hover:text-[var(--ink)]"
            >
              <ReceiptIcon className="h-5 w-5" />
              <span>Expenses</span>
            </Link>
          ) : (
            <button
              type="button"
              aria-label="Create a trip to open Expenses"
              onClick={() => openCreateSheet("Create a trip first to track Expenses")}
              className="flex min-h-[50px] flex-col items-center justify-center gap-1 rounded-xl text-[11px] font-medium text-[#71717a]"
            >
              <ReceiptIcon className="h-5 w-5" />
              <span>Expenses</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => setMoreOpen(true)}
            className="flex min-h-[50px] flex-col items-center justify-center gap-1 rounded-xl text-[11px] font-medium text-[var(--ink-muted)] hover:text-[var(--ink)]"
          >
            <MoreDotsIcon className="h-5 w-5" />
            <span>More</span>
          </button>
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
            className="flex min-h-[50px] w-full items-center justify-center rounded-[16px] bg-[var(--tokyo)] px-4 text-[16px] font-bold text-white shadow-[0_8px_24px_rgba(240,90,70,0.28)] active:scale-[0.99] disabled:opacity-50"
          >
            {creating ? "Creating…" : "Create trip"}
          </button>
        </form>
      </ModalSheet>

      {/* More slide-up sheet */}
      <ModalSheet open={moreOpen} title="More" onClose={() => setMoreOpen(false)}>
        <div className="divide-y divide-[var(--border)] overflow-hidden rounded-[18px] border border-[var(--border)] bg-[var(--surface)]">
          <button
            type="button"
            onClick={() => {
              setMoreOpen(false);
              openCreateSheet();
            }}
            className="flex min-h-[52px] w-full items-center justify-between px-4 text-left text-[15px] font-medium text-[var(--ink)] active:bg-[var(--surface-elevated)]"
          >
            <span>New trip</span>
            <PlusIcon className="h-4 w-4 text-[var(--tokyo)]" />
          </button>
          <Link
            href={profileHref("/")}
            onClick={() => setMoreOpen(false)}
            className="flex min-h-[52px] items-center justify-between px-4 text-[15px] font-medium text-[var(--ink)] active:bg-[var(--surface-elevated)]"
          >
            <span>My profile</span>
            <span className="text-[13px] text-[var(--ink-muted)]">{me?.name ?? ""}</span>
          </Link>
          <Link
            href="/sign-out"
            onClick={() => setMoreOpen(false)}
            className="flex min-h-[52px] items-center justify-between px-4 text-[15px] font-medium text-[var(--danger)] active:bg-[var(--surface-elevated)]"
          >
            <span>Sign out</span>
          </Link>
        </div>
      </ModalSheet>
    </div>
  );
}
