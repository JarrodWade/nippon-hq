"use client";

import { RenderObservation } from "./RenderObservation";
import type { Flight, Member } from "@/lib/contract";
import { assignedNames } from "@/lib/flight-people";
import { flagForAirportPlace } from "@/lib/flags";
import { flightRouteTitle, parseFlightPlace, parseFlightWhen } from "@/lib/flight-display";
import { DocumentThumbs } from "./DocumentAttach";
import { MemberAvatar } from "./MemberAvatar";
import { safeHttpUrl } from "./safe-url";
import { FlightIcon } from "./TripIcons";

export function flightCode(flight: Flight): string {
  return [flight.airline, flight.flightNumber].filter(Boolean).join(" ") || "Flight";
}

function PlaceColumn({
  place,
  when,
  align,
}: {
  place: string;
  when: string | null;
  align: "left" | "right";
}) {
  const parsed = parseFlightPlace(place);
  const clock = parseFlightWhen(when);
  const lead = parsed.code || parsed.city || place;
  const flag = flagForAirportPlace(place);
  return (
    <div className={`min-w-0 ${align === "right" ? "text-right" : ""}`}>
      <p className="inline-flex items-center gap-1 text-[22px] font-extrabold tracking-tight text-[var(--ink)]">
        {align === "left" && flag ? <span className="text-[17px]" aria-hidden="true">{flag}</span> : null}
        <span>{lead}</span>
        {align === "right" && flag ? <span className="text-[17px]" aria-hidden="true">{flag}</span> : null}
      </p>
      {parsed.code && parsed.city ? (
        <p className="truncate text-xs font-semibold text-[var(--ink-muted)]">{parsed.city}</p>
      ) : null}
      {clock.dateLabel ? (
        <p className="mt-1 text-xs font-semibold tabular-nums text-[var(--ink)]">{clock.dateLabel}</p>
      ) : null}
      <p className="text-xs font-semibold tabular-nums text-[var(--ink-muted)]">
        {clock.timeLabel || (when ? when : align === "left" ? "Time not set" : "—")}
      </p>
    </div>
  );
}

export function FlightCard({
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
      <RenderObservation surface="flight" id={flight.id} />
      <div className="mb-1.5 flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-[var(--osaka)]">
          <FlightIcon className="h-3.5 w-3.5" />
          <span className="text-[11px] font-bold uppercase tracking-wide">Flight</span>
        </div>
        <p className="truncate text-xs font-semibold text-[var(--ink-muted)]">{flightRouteTitle(flight.fromPlace, flight.toPlace)}</p>
      </div>
      <div className="grid grid-cols-[1fr_auto_1fr] items-start gap-2">
        <PlaceColumn place={flight.fromPlace} when={flight.departAt} align="left" />
        <div className="flex flex-col items-center pt-1">
          <p className="text-[11px] font-bold text-[var(--ink-muted)]">{flightCode(flight)}</p>
          <span className="mt-0.5 text-[var(--osaka)]" aria-hidden="true">
            →
          </span>
        </div>
        <PlaceColumn place={flight.toPlace} when={flight.arriveAt} align="right" />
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
            people.map((name) => {
              const member = members.find((row) => row.name === name);
              return <MemberAvatar key={name} id={member?.id} name={name} photoUrl={member?.photoUrl} size={22} />;
            })
          )}
        </div>
      </div>
      <div className="mt-0.5 flex flex-wrap items-center gap-3">
        <button
          type="button"
          onClick={onEdit}
          className="inline-flex min-h-[44px] min-w-[44px] items-center text-xs font-semibold text-[var(--osaka)]"
        >
          Edit
        </button>
        {confirmHref ? (
          <a
            href={confirmHref}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-h-[44px] min-w-[44px] items-center text-xs font-semibold text-[var(--osaka)]"
          >
            Confirm
          </a>
        ) : null}
      </div>
      <DocumentThumbs documents={flight.documents ?? []} />
    </div>
  );
}
