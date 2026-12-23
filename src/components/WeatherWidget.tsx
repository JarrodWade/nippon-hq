"use client";

import { useCallback, useEffect, useState } from "react";
import {
  weatherResponseSchema,
  type WeatherCity,
  type WeatherCityName,
} from "@/lib/contract";
import { getCityTheme } from "./city-theme";

const CITY_ORDER: WeatherCityName[] = ["Tokyo", "Kyoto", "Osaka"];

function describeWmoCode(code: number): { label: string; kind: "sun" | "partly" | "cloud" | "rain" | "storm" | "snow" | "fog" } {
  if (code === 0) return { label: "Clear", kind: "sun" };
  if (code === 1 || code === 2) return { label: "Partly cloudy", kind: "partly" };
  if (code === 3) return { label: "Overcast", kind: "cloud" };
  if (code === 45 || code === 48) return { label: "Fog", kind: "fog" };
  if ((code >= 51 && code <= 67) || (code >= 80 && code <= 82)) return { label: "Rain", kind: "rain" };
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return { label: "Snow", kind: "snow" };
  if (code >= 95) return { label: "Thunderstorm", kind: "storm" };
  return { label: "Cloudy", kind: "cloud" };
}

function WeatherIcon({ code, className = "h-5 w-5" }: { code: number; className?: string }) {
  const { kind } = describeWmoCode(code);
  switch (kind) {
    case "sun":
      return (
        <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
          <circle cx="12" cy="12" r="4" />
          <path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M4.93 19.07l1.41-1.41M17.66 6.34l1.41-1.41" />
        </svg>
      );
    case "partly":
      return (
        <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M12 3v1.5M5.6 5.6l1.1 1.1M3 12h1.5" />
          <path d="M8.5 11.5a3.5 3.5 0 0 1 6.4-1.8" />
          <path d="M8 19h9a3.5 3.5 0 0 0 .5-6.96A4.5 4.5 0 0 0 8.8 11 3.5 3.5 0 0 0 8 19Z" />
        </svg>
      );
    case "rain":
      return (
        <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M7 15h10a3.5 3.5 0 0 0 .4-6.98A4.8 4.8 0 0 0 8.1 7 3.8 3.8 0 0 0 7 15Z" />
          <path d="M9 18l-1 3M13 18l-1 3M17 18l-1 3" />
        </svg>
      );
    case "storm":
      return (
        <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M7 14h10a3.5 3.5 0 0 0 .4-6.98A4.8 4.8 0 0 0 8.1 6 3.8 3.8 0 0 0 7 14Z" />
          <path d="M13 14l-2 4h3l-2 4" />
        </svg>
      );
    case "snow":
      return (
        <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M7 15h10a3.5 3.5 0 0 0 .4-6.98A4.8 4.8 0 0 0 8.1 7 3.8 3.8 0 0 0 7 15Z" />
          <circle cx="9" cy="19" r="0.8" fill="currentColor" />
          <circle cx="13" cy="20" r="0.8" fill="currentColor" />
          <circle cx="16.5" cy="18.5" r="0.8" fill="currentColor" />
        </svg>
      );
    case "fog":
      return (
        <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
          <path d="M5 10h14M3 14h18M6 18h12" />
        </svg>
      );
    default:
      return (
        <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M7 17h10a3.5 3.5 0 0 0 .4-6.98A4.8 4.8 0 0 0 8.1 9 3.8 3.8 0 0 0 7 17Z" />
        </svg>
      );
  }
}

function formatTemp(c: number, unit: "C" | "F"): string {
  const val = unit === "F" ? (c * 9) / 5 + 32 : c;
  return `${Math.round(val)}°`;
}

function formatShortDay(isoDate: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(isoDate);
  if (!match) return isoDate;
  const d = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
  if (Number.isNaN(d.getTime())) return isoDate;
  return new Intl.DateTimeFormat("en-US", { weekday: "short", timeZone: "UTC" }).format(d);
}

function formatFetchedTime(iso: string | null): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).format(d);
}

export function WeatherWidget() {
  const [cities, setCities] = useState<WeatherCity[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [unavailable, setUnavailable] = useState(false);
  const [selectedCity, setSelectedCity] = useState<WeatherCityName>("Tokyo");
  const [unit, setUnit] = useState<"C" | "F">("C");
  const [showTypical, setShowTypical] = useState(true);

  const loadWeather = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/weather", { credentials: "same-origin" });
      if (!res.ok) {
        setCities(null);
        setUnavailable(true);
        return;
      }
      const raw = (await res.json()) as unknown;
      const parsed = weatherResponseSchema.safeParse(raw);
      if (!parsed.success || parsed.data.cities.length === 0) {
        setCities(null);
        setUnavailable(true);
        return;
      }
      setCities(parsed.data.cities);
      setUnavailable(false);
    } catch {
      setCities(null);
      setUnavailable(true);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadWeather();
  }, [loadWeather]);

  const activeCity =
    cities?.find((c) => c.city === selectedCity) ?? cities?.[0] ?? null;
  const theme = getCityTheme(activeCity?.city ?? selectedCity);

  return (
    <section
      aria-label="Japan weather"
      className="rounded-3xl border border-[var(--border)] bg-[var(--surface)] p-4"
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
          {CITY_ORDER.map((city) => {
            const cTheme = getCityTheme(city);
            const active = (activeCity?.city ?? selectedCity) === city;
            return (
              <button
                key={city}
                type="button"
                onClick={() => setSelectedCity(city)}
                className={`inline-flex min-h-[38px] shrink-0 items-center gap-1.5 rounded-full border px-3 text-xs font-bold transition active:scale-95 ${
                  active
                    ? "border-transparent text-white shadow-xs"
                    : "border-[var(--border)] bg-[var(--bg)] text-[var(--ink-muted)]"
                }`}
                style={active ? { background: cTheme.cssVar } : undefined}
              >
                <span
                  className="h-2 w-2 rounded-full"
                  style={{ background: active ? "#fff" : cTheme.cssVar }}
                />
                <span>{city}</span>
              </button>
            );
          })}
        </div>

        <button
          type="button"
          onClick={() => setUnit((u) => (u === "C" ? "F" : "C"))}
          aria-label={`Switch temperature unit to degrees ${unit === "C" ? "Fahrenheit" : "Celsius"}`}
          className="inline-flex h-9 min-w-[44px] shrink-0 items-center justify-center rounded-full border border-[var(--border)] bg-[var(--bg)] px-2.5 text-xs font-bold tabular-nums text-[var(--ink)]"
        >
          °{unit}
        </button>
      </div>

      {loading ? (
        <div className="mt-3.5 space-y-2.5" aria-busy="true">
          <div className="h-10 w-36 animate-pulse rounded-xl bg-[var(--border)]" />
          <div className="grid grid-cols-5 gap-2">
            {Array.from({ length: 5 }).map((_, i) => (
              <div key={i} className="h-14 animate-pulse rounded-xl bg-[var(--border)]" />
            ))}
          </div>
        </div>
      ) : unavailable || !activeCity ? (
        <div className="mt-3 flex items-center justify-between gap-3 rounded-2xl border border-[var(--border)] bg-[var(--bg)] px-3.5 py-3">
          <div>
            <p className="text-sm font-semibold text-[var(--ink)]">Weather unavailable</p>
            <p className="mt-0.5 text-xs text-[var(--ink-muted)]">
              Live conditions for Tokyo, Kyoto, and Osaka could not be reached.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void loadWeather()}
            className="min-h-[44px] shrink-0 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 text-xs font-semibold text-[var(--ink)] active:scale-95"
          >
            Retry
          </button>
        </div>
      ) : (
        <div className="mt-3.5 space-y-3">
          {activeCity.current ? (
            <>
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div
                    className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl text-white"
                    style={{ background: theme.cssVar }}
                  >
                    <WeatherIcon code={activeCity.current.weatherCode} className="h-6 w-6" />
                  </div>
                  <div>
                    <div className="flex items-baseline gap-2">
                      <span className="text-3xl font-extrabold tracking-tight tabular-nums text-[var(--ink)]">
                        {formatTemp(activeCity.current.tempC, unit)}
                      </span>
                      <span className="text-sm font-semibold text-[var(--ink-muted)]">
                        {describeWmoCode(activeCity.current.weatherCode).label}
                      </span>
                    </div>
                    <p className="mt-0.5 text-xs tabular-nums text-[var(--ink-muted)]">
                      Wind {Math.round(activeCity.current.windKph)} km/h · Precip {activeCity.current.precipitationMm.toFixed(1)} mm
                    </p>
                  </div>
                </div>

                {activeCity.isStale ? (
                  <span className="shrink-0 rounded-full border border-[var(--amber-border)] bg-[var(--amber-bg)] px-2.5 py-1 text-[11px] font-semibold text-[var(--amber-ink)]">
                    Cached{formatFetchedTime(activeCity.fetchedAt) ? ` · ${formatFetchedTime(activeCity.fetchedAt)}` : ""}
                  </span>
                ) : null}
              </div>

              {activeCity.days.length > 0 ? (
                <div className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-0.5 no-scrollbar">
                  {activeCity.days.slice(0, 7).map((day) => (
                    <div
                      key={day.date}
                      className="flex min-w-[66px] shrink-0 flex-col items-center rounded-2xl border border-[var(--border)] bg-[var(--bg)] px-2 py-2 text-center"
                    >
                      <span className="text-[11px] font-semibold text-[var(--ink-muted)]">
                        {formatShortDay(day.date)}
                      </span>
                      <WeatherIcon
                        code={day.weatherCode}
                        className="my-1 h-4 w-4 text-[var(--ink)]"
                      />
                      <span className="text-xs font-bold tabular-nums text-[var(--ink)]">
                        {formatTemp(day.highC, unit)}
                        <span className="font-normal text-[var(--ink-muted)]">
                          /{formatTemp(day.lowC, unit)}
                        </span>
                      </span>
                      {day.precipitationChance !== null ? (
                        <span className="mt-0.5 text-[10px] font-medium tabular-nums text-[var(--osaka)]">
                          {Math.round(day.precipitationChance)}%
                        </span>
                      ) : null}
                    </div>
                  ))}
                </div>
              ) : null}
            </>
          ) : (
            <div className="flex items-center justify-between gap-3 rounded-2xl border border-[var(--border)] bg-[var(--bg)] px-3.5 py-3">
              <div>
                <p className="text-sm font-semibold text-[var(--ink)]">Weather unavailable</p>
                <p className="mt-0.5 text-xs text-[var(--ink-muted)]">
                  Live {activeCity.city} forecast is down. Typical May &amp; July weather is below.
                </p>
              </div>
              <button
                type="button"
                onClick={() => void loadWeather()}
                className="min-h-[44px] shrink-0 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 text-xs font-semibold text-[var(--ink)]"
              >
                Retry
              </button>
            </div>
          )}

          {activeCity.typical.length > 0 ? (
            <div className="border-t border-[var(--border)] pt-2.5">
              <button
                type="button"
                onClick={() => setShowTypical((v) => !v)}
                className="flex min-h-[36px] w-full items-center justify-between text-left"
              >
                <span className="text-[11px] font-bold uppercase tracking-wider text-[var(--ink-muted)]">
                  Typical May &amp; July ({activeCity.typical[0].fromYear}–{activeCity.typical[0].toYear})
                </span>
                <span className="text-xs font-semibold text-[var(--ink-muted)]">
                  {showTypical ? "Hide" : "Show"}
                </span>
              </button>
              {showTypical ? (
                <div className="mt-1.5 grid grid-cols-2 gap-2">
                  {activeCity.typical.map((t) => (
                    <div
                      key={t.month}
                      className="rounded-2xl border border-[var(--border)] bg-[var(--bg)] px-3 py-2"
                    >
                      <div className="flex items-baseline justify-between">
                        <span className="text-xs font-bold text-[var(--ink)]">{t.month}</span>
                        <span className="text-xs font-bold tabular-nums text-[var(--ink)]">
                          {formatTemp(t.highC, unit)}{" "}
                          <span className="font-normal text-[var(--ink-muted)]">
                            / {formatTemp(t.lowC, unit)}
                          </span>
                        </span>
                      </div>
                      <p className="mt-0.5 text-[11px] tabular-nums text-[var(--ink-muted)]">
                        Avg rain {Math.round(t.rainfallMm)} mm/mo
                      </p>
                    </div>
                  ))}
                </div>
              ) : null}
            </div>
          ) : null}
        </div>
      )}
    </section>
  );
}
