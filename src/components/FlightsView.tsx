"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import { compareFlightsByDeparture } from "@/lib/flight-display";
import { groupFlightsByPerson } from "@/lib/flight-people";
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
      ) : flights.length === 0 ? (
        <p className="mt-6 text-sm text-[var(--ink-muted)]">No flights yet</p>
      ) : (
        <div className="mt-4 space-y-4">
          {groupFlightsByPerson(flights, members).map((group) => (
            <div key={group.name}>
              <div className="mb-1.5 flex items-center gap-2">
                {group.name === "Everyone" ? null : (
                  <MemberAvatar
                    id={members.find((member) => member.name === group.name)?.id}
                    name={group.name}
                    photoUrl={members.find((member) => member.name === group.name)?.photoUrl}
                    size={22}
                  />
                )}
                <h2 className="text-xs font-bold uppercase tracking-wide text-[var(--ink-muted)]">{group.name}</h2>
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

      <FlightEditor state={flightEditor} onClose={() => setFlightEditor({ open: false })} />
    </main>
  );
}
