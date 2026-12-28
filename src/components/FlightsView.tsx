"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useId, useState } from "react";
import { compareFlightsByDeparture } from "@/lib/flight-display";
import type { Flight, Member } from "@/lib/contract";
import { groupFlightsByPerson, type FlightGroup } from "@/lib/flight-people";
import type { VisitJapanPassSummary } from "@/lib/visit-japan-prep";
import { apiJson } from "./api";
import { BackButton } from "./BackButton";
import { FlightCard } from "./FlightCard";
import { FlightEditor, type FlightEditorState } from "./FlightEditor";
import { ShinkansenProgressBar } from "./icons/JapanUIElements";
import { MemberAvatar } from "./MemberAvatar";
import { PlusIcon } from "./TripIcons";
import { useTrip } from "./TripProvider";

export function FlightsView() {
  const tripId = useParams<{ tripId: string }>().tripId;
  const { bootstrap, loading, error, refresh, requireMember } = useTrip();
  const flights = [...(bootstrap?.flights ?? [])].sort(compareFlightsByDeparture);
  const members = bootstrap?.members ?? [];
  const groups = groupFlightsByPerson(flights, members, bootstrap?.me?.id);
  const mine = groups.find(group => group.member && group.member.id === bootstrap?.me?.id);
  const initial = mine?.flights.length ? mine : groups.find(group => group.flights.length);
  const [flightEditor, setFlightEditor] = useState<FlightEditorState>({ open: false });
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

  return (
    <main className="flex-1 safe-x pt-4 pb-10">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <BackButton href={`/trips/${tripId}/`} label="Trip" />
          <h1 className="mt-2 text-2xl font-extrabold tracking-tight text-[var(--ink)]">Flights</h1>
        </div>
        <button
          type="button"
          aria-label="Add flight"
          onClick={() => {
            if (!requireMember()) return;
            setFlightEditor({ open: true });
          }}
          className="inline-flex h-12 w-12 items-center justify-center rounded-full bg-[var(--tokyo)] text-white"
        >
          <PlusIcon className="h-6 w-6" />
        </button>
      </div>

      <Link
        href={`/trips/${tripId}/entry`}
        className="mt-3 flex min-h-[44px] items-center justify-between gap-2 rounded-2xl border border-[var(--border)] bg-[var(--surface)] px-3.5 py-2 text-xs transition-colors hover:border-[var(--border-strong)]"
      >
        <span className="inline-flex items-center gap-2 font-bold text-[var(--ink)]">
          {hasEntryQr ? (
            <span className="h-2 w-2 shrink-0 rounded-full bg-[var(--rail-green)]" aria-hidden="true" />
          ) : null}
          <span>Visit Japan Web</span>
        </span>
        <span className="truncate font-semibold text-[var(--ink-muted)]">
          {hasEntryQr ? "Entry QR ready · Tap to show" : "Fill out arrival form & save QR →"}
        </span>
      </Link>

      {loading && !bootstrap ? (
        <div className="mt-4 space-y-3" aria-busy="true">
          <ShinkansenProgressBar label="Loading flights…" />
          <div className="h-36 animate-pulse rounded-3xl border border-[var(--border)] bg-[var(--surface)]" />
        </div>
      ) : error && !bootstrap ? (
        <div role="alert" className="mt-4 rounded-2xl border border-[var(--danger)]/30 bg-[var(--danger-bg)] p-4 text-sm text-[var(--danger)]">
          <p className="font-semibold">Could not load flights</p>
          <p className="mt-1 text-xs">{error}</p>
          <button type="button" onClick={() => void refresh()} className="mt-3 min-h-[44px] rounded-xl border border-[var(--danger)]/40 px-4 text-xs font-semibold">
            Retry
          </button>
        </div>
      ) : (
        <div className="mt-4 space-y-2">
          {!flights.length && <p className="text-sm text-[var(--ink-muted)]">No flights yet. Tap + to add a flight.</p>}
          {groups.map(group => (
            <TravelerFlights
              key={tripId + ":" + group.key + ":" + (group.flights.length > 0)}
              group={group}
              members={members}
              mine={group === mine}
              initiallyOpen={group === initial}
              onEdit={flight => {
                if (requireMember()) setFlightEditor({ open: true, flight });
              }}
            />
          ))}
        </div>
      )}

      <FlightEditor state={flightEditor} onClose={() => setFlightEditor({ open: false })} />
    </main>
  );
}

function TravelerFlights({ group, members, mine, initiallyOpen, onEdit }: {
  group: FlightGroup;
  members: Member[];
  mine: boolean;
  initiallyOpen: boolean;
  onEdit: (flight: Flight) => void;
}) {
  const [expanded, setExpanded] = useState(initiallyOpen);
  const region = useId();
  const { member, flights } = group;
  const count = flights.length;
  const label = <>
    {member && <span aria-hidden="true"><MemberAvatar id={member.id} name={member.name} photoUrl={member.photoUrl} size={28} /></span>}
    <span className="min-w-0 flex-1 break-words font-bold">
      {group.name}{mine && <span className="ml-1.5 text-xs text-[var(--ink-secondary)]">(you)</span>}
    </span>
    <span className="text-xs font-medium tabular-nums text-[var(--ink-secondary)]">
      {count ? count + (count === 1 ? " flight" : " flights") : "No named flights"}
    </span>
  </>;
  const row = "flex min-h-14 w-full items-center gap-2 rounded-2xl bg-[var(--surface)] px-3 py-2 text-left text-sm text-[var(--ink)]";
  if (!count) return <h2 className={row}>{label}</h2>;
  return (
    <section>
      <h2>
        <button type="button" className={row} aria-expanded={expanded} aria-controls={region} onClick={() => setExpanded(!expanded)}>
          {label}
          <svg className={expanded ? "rotate-180" : ""} width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
            <path d="M3 6l5 5 5-5" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" />
          </svg>
        </button>
      </h2>
      <div id={region} hidden={!expanded} className="mt-2 space-y-2 pb-2">
        {expanded && <>
          {!member && <p className="px-2 text-xs text-[var(--ink-secondary)]">
            {group.key === "everyone" ? "These flights apply to everyone and are shown here once." :
              "We couldn’t match the ticket names. Edit a flight to check who’s flying."}
          </p>}
          {flights.map(flight => <FlightCard key={flight.id} flight={flight} members={members}
            checkTravelers={group.key === "review"} onEdit={() => onEdit(flight)} />)}
        </>}
      </div>
    </section>
  );
}
