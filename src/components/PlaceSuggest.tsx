"use client";

import { useEffect, useState } from "react";
import type { PlaceSuggestHit, PlaceSuggestResponse } from "@/lib/contract";
import { useTrip } from "./TripProvider";
import { cityCountry } from "@/lib/destination";
import { apiJson } from "./api";

export function PlaceSuggest({
  query,
  city,
  onPick,
}: {
  query: string;
  city?: string | null;
  onPick: (hit: PlaceSuggestHit) => void;
}) {
  const { bootstrap } = useTrip();
  const country = cityCountry(bootstrap?.cities.find(c => c.name === city)) ?? bootstrap?.trip.destinationCountry ?? "JP";
  const [results, setResults] = useState<PlaceSuggestHit[]>([]);
  const [source, setSource] = useState<PlaceSuggestResponse["source"] | null>(null);
  const [picked, setPicked] = useState<string | null>(null);

  useEffect(() => {
    const q = query.trim();
    if (picked && q === picked) {
      setResults([]);
      setSource(null);
      return;
    }
    if (picked && q !== picked) setPicked(null);
    if (q.length < 2) {
      setResults([]);
      setSource(null);
      return;
    }
    let active = true;
    const timer = setTimeout(() => {
      const params = new URLSearchParams({ q, country });
      if (city) params.set("city", city);
      void apiJson<PlaceSuggestResponse>(`/api/places/suggest?${params.toString()}`)
        .then((data) => {
          if (!active) return;
          setResults(data.results);
          setSource(data.source);
        })
        .catch(() => {
          if (!active) return;
          setResults([]);
          setSource(null);
        });
    }, 280);
    return () => { active = false; clearTimeout(timer); };
  }, [query, city, picked, country]);

  if (results.length === 0) return null;

  return (
    <div className="mt-1.5 overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--bg)]">
      <ul>
        {results.map((hit) => (
          <li key={`${hit.name}-${hit.area}-${hit.mapsUrl}`}>
            <button
              type="button"
              onClick={() => {
                setPicked(hit.name);
                setResults([]);
                onPick(hit);
              }}
              className="flex min-h-[44px] w-full flex-col items-start justify-center px-3 py-2 text-left"
            >
              <span className="text-sm font-semibold text-[var(--ink)]">{hit.name}</span>
              {hit.area ? <span className="text-xs text-[var(--ink-muted)]">{hit.area}</span> : null}
            </button>
          </li>
        ))}
      </ul>
      <p className="border-t border-[var(--border)] px-3 py-1.5 text-[11px] text-[var(--ink-muted)]">
        {source === "google" ? "Google Maps" : "Japan places from OpenStreetMap, opened in Google Maps"}
      </p>
    </div>
  );
}
