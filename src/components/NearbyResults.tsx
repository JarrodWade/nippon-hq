"use client";

import { useEffect, useMemo, useState } from "react";
import type { Idea } from "@/lib/contract";
import { distanceLabel, nearbyPlace, nextStop, savedPin } from "@/lib/nearby";
import { Activity, type Actions } from "./JourneyCards";
import { categoryLabel } from "./city-theme";
import { CategoryIcon } from "./TripIcons";
import { useTrip } from "./TripProvider";
import { useJourneyClock } from "./useJourneyClock";
import type { useNearMe } from "./useNearMe";

type Near = ReturnType<typeof useNearMe>;

export function NearbyResults({ entries, actions, near }: {
  entries: { idea: Idea; label: string }[];
  actions: Actions;
  near: Near;
}) {
  const { bootstrap, error } = useTrip();
  const { now, zone } = useJourneyClock();
  const [offline, setOffline] = useState(!navigator.onLine);
  useEffect(() => {
    const update = () => setOffline(!navigator.onLine);
    window.addEventListener("online", update);
    window.addEventListener("offline", update);
    return () => {
      window.removeEventListener("online", update);
      window.removeEventListener("offline", update);
    };
  }, []);
  const { fix, limit } = near;
  const [useMiles, setUseMiles] = useState<boolean | null>(null);
  const miles = useMiles ?? bootstrap?.trip.destinationCountry === "US";
  const stale = offline || !!error;
  const next = useMemo(() => bootstrap && now && !stale ? nextStop(bootstrap, now, zone) : null,
    [bootstrap, now, zone, stale]);
  if (!fix) return null;
  const rows = entries.map(({ idea, label }) => ({ idea, label, place: nearbyPlace(idea, fix, next, actions.mode) }));
  const ranked = rows.flatMap(({ idea, label, place }) =>
    place && (!limit || (place.walk && place.walk <= limit)) ? [{ idea, label, place }] : []
  ).sort((a, b) => a.place.metres - b.place.metres);
  const unknown = rows.filter(row => !row.place);
  const hasBudget = ranked.some(row => row.place.spare != null);

  return (
    <div className="space-y-2">
      <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] px-3 pb-3 text-xs leading-relaxed">
        <div className="flex flex-wrap items-center justify-between gap-x-2">
          <strong role="status" className="text-sm">Nearest first · {ranked.length}</strong>
          <button type="button" className="journey-action" aria-label={miles ? "Show kilometres" : "Show miles"} onClick={() => setUseMiles(!miles)}>{miles ? "mi" : "km"}</button>
          <button type="button" className="journey-action" onClick={near.locate}>Update location</button>
        </div>
        <label className="flex items-center justify-between gap-2 font-semibold">
          Walk estimate
          <select className="h-11 rounded-xl bg-[var(--surface-elevated)] px-2 text-base"
            value={limit} onChange={e => near.setLimit(Number(e.target.value))}>
            <option value={0}>Any distance</option>
            {[10, 20, 30].map(n => <option key={n} value={n}>Up to {n} min</option>)}
          </select>
        </label>
        <p className="mt-2 text-[var(--ink-secondary)]">
          Location at {new Date(fix.at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })} · ±{miles ? Math.ceil(fix.accuracy * 3.28084) + " ft" : fix.accuracy + " m"}.
          {" "}Walks use straight-line estimates. Check routes and hours in Maps.
        </p>
        {stale ? <p className="mt-2">Plans may be out of date. Reconnect to check the next stop.</p>
          : next && <p className="mt-2 border-t border-[var(--border)] pt-2 [overflow-wrap:anywhere]">
            <strong>{next.minutes} min until {next.title}.</strong>{" "}
            {hasBudget ? "Stop estimates allow for both walks and a 10 min buffer." : "Allow time to get there."}
          </p>}
      </div>
      {!entries.length ? <p className="text-sm">No matching activities.</p>
        : !ranked.length && <p className="text-sm">{limit ? "No saved pins within that walk estimate." : "No distances available for these activities."}</p>}
      {ranked.map(({ idea, label, place }) => (
        <article className="journey-card" key={idea.id}>
          <button className="min-h-11 w-full text-left" type="button" onClick={() => actions.edit(idea)}>
            <span className="journey-kind">
              <CategoryIcon category={idea.category} className="size-4" />
              {categoryLabel(idea.category)}{idea.isSample && " · Sample"}
              <span className="ml-auto text-xs tabular-nums text-[var(--ink-secondary)]">
                {distanceLabel(place.metres, miles)}{place.walk && ` · ~${place.walk} min walk`}
              </span>
            </span>
            <strong className="mt-1 block text-base">{idea.title}</strong>
            <span className="block text-xs text-[var(--ink-muted)]">{idea.area || label}</span>
          </button>
          {place.spare != null && <p className="mt-1 text-xs font-semibold">
            {place.spare >= 5 ? `~${place.spare} min for a stop` : "Tight timing before your next plan"}
          </p>}
          <div className="mt-1 -mb-2 flex flex-wrap gap-x-5">
            <a className="journey-action" target="_blank" rel="noopener noreferrer"
              href={place.href} aria-label={`${place.walk ? "Walk" : "Directions"} to ${idea.title} in Maps`}>{place.walk ? "Walk" : "Directions"} ↗</a>
            <button type="button" className="journey-action" onClick={() => actions.schedule(idea)}
              aria-label={`Schedule ${idea.title}`}>Schedule</button>
          </div>
        </article>
      ))}
      {limit > 0 && <button className="journey-action" onClick={() => near.setLimit(0)}>
        Show all distances{unknown.length > 0 && ` · ${unknown.length} unknown`}
      </button>}
      {!limit && unknown.length > 0 && <>
        <h3 className="pt-3 text-sm font-bold">Distance unknown · {unknown.length}</h3>
        <p className="text-xs text-[var(--ink-secondary)]">Use Directions by name or edit an activity to add a Maps link with coordinates.</p>
        {unknown.map(({ idea }) => <Activity key={idea.id} idea={idea} actions={actions} backlog
          distance={savedPin(idea.mapUrl) ? "Pin changed · update location" : undefined} />)}
      </>}
    </div>
  );
}
