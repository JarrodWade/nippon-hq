"use client";

import { useCallback, useEffect, useState } from "react";
import type { City, WeatherCity, WeatherResponse } from "@/lib/contract";
import { nearestCity } from "@/lib/trip-day";
import { apiJson } from "./api";
import { locationAlreadyAllowed, locationErrorMessage, requestRoundedLocation } from "./location";

export function describeWmoCode(code: number): string {
  if (code === 0) return "Clear";
  if (code === 1 || code === 2) return "Partly cloudy";
  if (code === 3) return "Overcast";
  if (code === 45 || code === 48) return "Fog";
  if ((code >= 51 && code <= 67) || (code >= 80 && code <= 82)) return "Rain";
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return "Snow";
  if (code >= 95) return "Thunderstorm";
  return "Cloudy";
}

function formatTemp(c: number): string {
  return `${Math.round(c)}°`;
}

function formatShortDay(isoDate: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(isoDate);
  if (!match) return isoDate;
  const d = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
  if (Number.isNaN(d.getTime())) return isoDate;
  return new Intl.DateTimeFormat("en-US", { weekday: "short", timeZone: "UTC" }).format(d);
}

export function dayForecastLabel(entry: WeatherCity | null, date: string | null): string | null {
  if (!entry) return null;
  const day = date ? entry.days.find((row) => row.date === date) : entry.days[0];
  if (day) return `${describeWmoCode(day.weatherCode)} · ${formatTemp(day.highC)}/${formatTemp(day.lowC)}`;
  if (entry.typical) {
    return `Typical ${entry.typical.monthLabel}: ${formatTemp(entry.typical.highC)}/${formatTemp(entry.typical.lowC)}`;
  }
  return null;
}

export function useCityForecast(cityId: string) {
  const [entry, setEntry] = useState<WeatherCity | null>(null);
  const [ready, setReady] = useState(false);

  const load = useCallback(async () => {
    try {
      const data = await apiJson<WeatherResponse>("/api/weather");
      setEntry(data.cities.find((city) => city.cityId === cityId) ?? null);
    } catch {
      setEntry((prev) => prev);
    } finally {
      setReady(true);
    }
  }, [cityId]);

  useEffect(() => {
    setEntry(null);
    setReady(false);
    void load();
  }, [load]);

  return { entry, ready };
}

export function CityWeather({ cityId, cities }: { cityId: string; cities: City[] }) {
  const { entry, ready } = useCityForecast(cityId);
  const [here, setHere] = useState<WeatherCity | null>(null);
  const [hereLabel, setHereLabel] = useState<string | null>(null);
  const [openDays, setOpenDays] = useState(false);
  const [locating, setLocating] = useState(false);
  const [hereError, setHereError] = useState<string | null>(null);

  useEffect(() => {
    setHere(null);
    setHereLabel(null);
    setHereError(null);
    setOpenDays(false);
  }, [cityId]);

  const loadHere = useCallback(
    async (mode: "auto" | "tap") => {
      setHereError(null);
      setLocating(true);
      try {
        const coords = await requestRoundedLocation();
        const near = nearestCity(cities, coords);
        if (mode === "auto" && near?.id !== cityId) return;
        const data = await apiJson<{ here: WeatherCity }>("/api/weather/here", {
          method: "POST",
          body: JSON.stringify(coords),
        });
        setHere(data.here);
        setHereLabel(mode === "tap" ? "Where you are" : near?.name ?? "Near you");
      } catch (err) {
        if (mode === "tap") {
          setHere(null);
          setHereLabel(null);
          setHereError(locationErrorMessage(err));
        }
      } finally {
        setLocating(false);
      }
    },
    [cities, cityId],
  );

  useEffect(() => {
    let cancelled = false;
    void locationAlreadyAllowed().then((allowed) => {
      if (!cancelled && allowed) void loadHere("auto");
    });
    return () => {
      cancelled = true;
    };
  }, [loadHere]);

  const shown = here ?? entry;
  const today = shown?.days[0] ?? null;
  const place = here ? hereLabel : cities.find((city) => city.id === cityId)?.name ?? null;

  return (
    <section aria-label="Weather" className="mt-3">
      {!ready && !shown ? (
        <div className="h-11 animate-pulse rounded-xl bg-[var(--surface)]" aria-busy="true" />
      ) : shown ? (
        <div className="flex items-center justify-between gap-2">
          <p className="min-w-0 text-sm text-[var(--ink)]">
            {place ? <span className="font-semibold">{place} · </span> : null}
            {shown.current ? (
              <span className="font-semibold tabular-nums">{formatTemp(shown.current.tempC)}</span>
            ) : (
              <span className="text-[var(--ink-muted)]">No live reading</span>
            )}
            {shown.current ? (
              <span className="text-[var(--ink-muted)]"> {describeWmoCode(shown.current.weatherCode)}</span>
            ) : null}
            {today ? (
              <span className="text-[var(--ink-muted)]">
                {" "}
                · {formatTemp(today.highC)}/{formatTemp(today.lowC)}
              </span>
            ) : null}
            {shown.isStale ? (
              <span className="ml-1.5 inline-flex items-center rounded-full border border-[var(--amber-border)] bg-[var(--amber-bg)] px-2 py-0.5 align-middle text-[11px] font-semibold text-[var(--amber-ink)]">
                Stale
              </span>
            ) : null}
          </p>
          <button
            type="button"
            onClick={() => setOpenDays((v) => !v)}
            className="inline-flex min-h-[44px] shrink-0 items-center text-xs font-semibold text-[var(--ink-muted)]"
          >
            {openDays ? "Hide" : "Next days"}
          </button>
        </div>
      ) : !here ? (
        <p className="text-sm text-[var(--ink-muted)]">Weather unavailable</p>
      ) : null}

      {shown ? (
        <div className="collapse-panel" data-open={openDays ? "true" : "false"}>
          <div className="mt-1 space-y-2">
            {shown.days.length > 0 ? (
              <div className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1 no-scrollbar">
                {shown.days.slice(0, 7).map((day) => (
                  <div
                    key={day.date}
                    className="flex min-w-[64px] shrink-0 flex-col items-center rounded-2xl border border-[var(--border)] bg-[var(--surface)] px-2 py-2 text-center"
                  >
                    <span className="text-[11px] font-semibold text-[var(--ink-muted)]">{formatShortDay(day.date)}</span>
                    <span className="mt-1 text-xs font-bold tabular-nums text-[var(--ink)]">
                      {formatTemp(day.highC)}
                      <span className="font-normal text-[var(--ink-muted)]">/{formatTemp(day.lowC)}</span>
                    </span>
                    <span className="mt-0.5 text-[10px] text-[var(--ink-muted)]">{describeWmoCode(day.weatherCode)}</span>
                  </div>
                ))}
              </div>
            ) : null}
            {shown.typical ? (
              <p className="text-xs text-[var(--ink-muted)]">
                Average for {shown.typical.monthLabel}: {formatTemp(shown.typical.highC)} / {formatTemp(shown.typical.lowC)}
                {shown.typical.precipitationMm ? ` · ${Math.round(shown.typical.precipitationMm)} mm rain` : ""}
              </p>
            ) : null}
          </div>
        </div>
      ) : null}

      {shown?.typical && !openDays ? (
        <p className="text-xs text-[var(--ink-muted)]">
          Average for {shown.typical.monthLabel}: {formatTemp(shown.typical.highC)} / {formatTemp(shown.typical.lowC)}
        </p>
      ) : null}

      <div className="mt-1 flex flex-wrap items-center gap-2">
        <button
          type="button"
          disabled={locating}
          onClick={() => void loadHere("tap")}
          className="inline-flex min-h-[44px] items-center rounded-full border border-[var(--border)] px-3 text-xs font-semibold text-[var(--ink)] disabled:opacity-50"
        >
          {locating ? "Finding..." : "Where I am"}
        </button>
        <p className="text-[11px] leading-snug text-[var(--ink-muted)]">
          Location isn&apos;t saved.
        </p>
      </div>
      {hereError ? (
        <p role="alert" className="mt-1 text-xs text-[var(--danger)]">
          {hereError}
        </p>
      ) : null}
    </section>
  );
}
