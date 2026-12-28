"use client";

import { useCallback, useEffect, useId, useState } from "react";
import type { City, WeatherCity, WeatherResponse } from "@/lib/contract";
import { formatTemp, temperatureUnitLabel, type TemperatureUnit } from "@/lib/temperature";
import { nearestCity } from "@/lib/trip-day";
import { apiJson } from "./api";
import { requestRoundedLocationWhenPossible } from "./location";
import { cityCountry } from "@/lib/destination";
import { useTemperatureUnit } from "./temperature-unit";

/** Weather payloads should always include `days`, but a missing array must not take down the trip page. */
export function weatherDays(entry: { days?: WeatherCity["days"] | null } | null | undefined): WeatherCity["days"] {
  return Array.isArray(entry?.days) ? entry.days : [];
}

function withWeatherDays(entry: WeatherCity | null | undefined): WeatherCity | null {
  if (!entry) return null;
  return { ...entry, days: weatherDays(entry) };
}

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

function formatShortDay(isoDate: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(isoDate);
  if (!match) return isoDate;
  const d = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
  if (Number.isNaN(d.getTime())) return isoDate;
  return new Intl.DateTimeFormat("en-US", { weekday: "short", timeZone: "UTC" }).format(d);
}

export function dayForecastLabel(
  entry: WeatherCity | null,
  date: string | null,
  unit: TemperatureUnit = "c",
): string | null {
  if (!entry) return null;
  const days = weatherDays(entry);
  const day = date ? days.find((row) => row.date === date) : days[0];
  if (day) return `${describeWmoCode(day.weatherCode)} · ${formatTemp(day.highC, unit)}/${formatTemp(day.lowC, unit)}`;
  if (entry.typical) {
    return `Typical ${entry.typical.monthLabel}: ${formatTemp(entry.typical.highC, unit)}/${formatTemp(entry.typical.lowC, unit)}`;
  }
  return null;
}

export function useCityForecast(cityId: string) {
  const [entry, setEntry] = useState<WeatherCity | null>(null);
  const [ready, setReady] = useState(false);

  const load = useCallback(async () => {
    try {
      const data = await apiJson<WeatherResponse>("/api/weather");
      const match = Array.isArray(data.cities) ? data.cities.find((city) => city.cityId === cityId) : undefined;
      setEntry(withWeatherDays(match ?? null));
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

export function CityWeather({
  cityId,
  cities,
  accentVar,
}: {
  cityId: string;
  cities: City[];
  accentVar?: string;
}) {
  const { entry, ready } = useCityForecast(cityId);
  const { unit, toggle } = useTemperatureUnit(cityCountry(cities.find(c => c.id === cityId)) === "US");
  const [local, setLocal] = useState(false);
  const [here, setHere] = useState<WeatherCity | null>(null);
  const [hereLabel, setHereLabel] = useState<string | null>(null);
  const [openDays, setOpenDays] = useState(false);
  const forecastId = useId();

  useEffect(() => {
    setHere(null);
    setHereLabel(null);
    setOpenDays(false);
  }, [cityId]);

  useEffect(() => {
    if (!local) return;
    const request = new AbortController();
    void (async () => {
      try {
        const coords = await requestRoundedLocationWhenPossible({ signal: request.signal });
        if (request.signal.aborted) return;
        const near = nearestCity(cities, coords);
        if (near?.id !== cityId) return;
        const data = await apiJson<{ here: WeatherCity }>("/api/weather/here", {
          method: "POST",
          body: JSON.stringify(coords),
        });
        if (request.signal.aborted) return;
        setHere(withWeatherDays(data.here));
        setHereLabel(near.name);
      } catch {
        // Keep the selected city's forecast when location is off or unavailable.
      }
    })();
    return () => request.abort();
  }, [cities, cityId, local]);

  const shown = here ?? entry;
  const days = weatherDays(shown);
  const today = days[0] ?? null;
  const place = here ? hereLabel : cities.find((city) => city.id === cityId)?.name ?? null;

  return (
    <section
      aria-label="Weather"
      className="relative mt-3 min-h-20 overflow-hidden rounded-2xl border border-[var(--border)] bg-[var(--surface)] px-3 py-2 tabular-nums"
      style={
        accentVar
          ? {
              borderTopWidth: 2,
              borderTopColor: `color-mix(in srgb, ${accentVar} 70%, transparent)`,
            }
          : undefined
      }
    >
      <img
        src="/images/icon-fuji.png"
        alt="Mount Fuji"
        className="dark-asset-blend weather-fuji-art pointer-events-none absolute right-0 bottom-0 h-auto w-48 select-none"
      />
      {!ready && !shown ? (
        <div className="relative h-11 animate-pulse rounded-xl bg-[var(--surface)]" aria-busy="true" />
      ) : shown ? (
        <div className="relative flex items-center justify-between gap-2">
          <p className="min-w-0 text-sm text-[var(--ink)]">
            {place ? <span className="font-semibold">{place} · </span> : null}
            {shown.current ? (
              <span className="font-semibold tabular-nums">{formatTemp(shown.current.tempC, unit)}</span>
            ) : (
              <span className="text-[var(--ink-muted)]">No live reading</span>
            )}
            {shown.current ? (
              <span className="text-[var(--ink-muted)]"> {describeWmoCode(shown.current.weatherCode)}</span>
            ) : null}
            {today ? (
              <span className="text-[var(--ink-muted)]">
                {" "}
                · {formatTemp(today.highC, unit)}/{formatTemp(today.lowC, unit)}
              </span>
            ) : null}
            {shown.isStale ? (
              <span className="ml-1.5 inline-flex items-center rounded-full border border-[var(--amber-border)] bg-[var(--amber-bg)] px-2 py-0.5 align-middle text-[11px] font-semibold text-[var(--amber-ink)]">
                Stale
              </span>
            ) : null}
          </p>
          <span className="flex shrink-0 items-center gap-1">
            <button
              type="button"
              onClick={toggle}
              aria-label={unit === "c" ? "Show Fahrenheit" : "Show Celsius"}
              className="inline-flex min-h-[44px] items-center"
            >
              <span className="inline-flex items-center rounded-full border border-[var(--border)] bg-[var(--surface)]/85 px-2 py-1 text-xs font-semibold text-[var(--ink)] backdrop-blur-[2px] transition hover:bg-[var(--surface-elevated)]">
                {temperatureUnitLabel(unit)}
              </span>
            </button>
            <button
              type="button"
              aria-expanded={openDays}
              aria-controls={forecastId}
              onClick={() => setOpenDays((v) => !v)}
              className="inline-flex min-h-[44px] items-center"
            >
              <span className="inline-flex items-center rounded-full border border-[var(--border)] bg-[var(--surface)]/85 px-2.5 py-1 text-xs font-semibold text-[var(--ink)] backdrop-blur-[2px] transition hover:bg-[var(--surface-elevated)]">
                {openDays ? "Hide" : "Next days"}
              </span>
            </button>
          </span>
        </div>
      ) : !here ? (
        <p className="relative py-5 text-sm text-[var(--ink-muted)]">Weather unavailable</p>
      ) : null}

      {!local && <button className="journey-action relative" onClick={() => setLocal(true)}>Use my location for weather</button>}
      {shown ? (
        <div id={forecastId} inert={!openDays} className="collapse-panel relative" data-open={openDays ? "true" : "false"}>
          <div>
            <div className="pt-1 space-y-2">
              {days.length > 0 ? (
                <div className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1 no-scrollbar">
                  {days.slice(0, 7).map((day) => (
                    <div
                      key={day.date}
                      className="flex min-w-[64px] shrink-0 flex-col items-center rounded-2xl border border-[var(--border)] bg-[var(--surface)] px-2 py-2 text-center"
                    >
                      <span className="text-[11px] font-semibold text-[var(--ink-muted)]">{formatShortDay(day.date)}</span>
                      <span className="mt-1 text-xs font-bold tabular-nums text-[var(--ink)]">
                        {formatTemp(day.highC, unit)}
                        <span className="font-normal text-[var(--ink-muted)]">/{formatTemp(day.lowC, unit)}</span>
                      </span>
                      <span className="mt-0.5 text-[10px] text-[var(--ink-muted)]">{describeWmoCode(day.weatherCode)}</span>
                    </div>
                  ))}
                </div>
              ) : null}
              {shown.typical ? (
                <p className="text-xs text-[var(--ink-muted)]">
                  Average for {shown.typical.monthLabel}: {formatTemp(shown.typical.highC, unit)} / {formatTemp(shown.typical.lowC, unit)}
                  {shown.typical.precipitationMm ? ` · ${Math.round(shown.typical.precipitationMm)} mm rain` : ""}
                </p>
              ) : null}
            </div>
          </div>
        </div>
      ) : null}

      {shown?.typical && !openDays ? (
        <p className="relative text-xs text-[var(--ink-muted)]">
          Average for {shown.typical.monthLabel}: {formatTemp(shown.typical.highC, unit)} / {formatTemp(shown.typical.lowC, unit)}
        </p>
      ) : null}
    </section>
  );
}
