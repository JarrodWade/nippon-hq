"use client";

import { useEffect, useRef, useState } from "react";
import type { City, WeatherCity } from "@/lib/contract";
import { addDays } from "@/lib/dates";
import { formatTemp, temperatureUnitLabel, type TemperatureUnit } from "@/lib/temperature";
import { averageFor, located, readingFor } from "@/lib/weather/journey";
import { apiJson } from "./api";
import { cityPickerLabel, formatDateWithWeekday, formatShortDate } from "./city-theme";
import { requestRoundedLocation } from "./location";
import { ModalSheet } from "./StationBadge";
import type { JourneyWeather } from "./useJourneyWeather";

function condition(code: number, short = false) {
  if (code === 0) return "Clear";
  if (code === 1 || code === 2) return short ? "Clouds" : "Partly cloudy";
  if (code === 3) return short ? "Clouds" : "Overcast";
  if (code === 45 || code === 48) return "Fog";
  if ((code >= 51 && code <= 67) || (code >= 80 && code <= 82)) return "Rain";
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return "Snow";
  if (code >= 95 && code <= 99) return short ? "Storm" : "Thunderstorm";
  return "";
}

function temps(value: { highC: number; lowC: number }, unit: TemperatureUnit) {
  return formatTemp(value.highC, unit) + "/" + formatTemp(value.lowC, unit);
}

export function DayWeather({ date, weather, now }: { date: string; weather: JourneyWeather; now: number }) {
  const cities = weather.stops.get(date) ?? [];
  const city = cities[0];
  const entry = city && weather.entries?.get(city.id);
  const reading = entry && readingFor(entry, now);
  const day = reading?.days.find(d => d.date === date);
  const avg = entry && reading && averageFor(entry, date, reading.today);
  const value = day ?? avg;
  const detail = day ? (reading?.stale ? "Stale" : condition(day.weatherCode, true)) :
    avg ? avg.monthLabel.slice(0, 3) + " avg" : "";
  const more = cities.length > 1 ? " +" + (cities.length - 1) : "";
  return (
    <button type="button" aria-haspopup="dialog"
      className="flex min-h-11 max-w-[34%] shrink-0 flex-col items-center justify-center rounded-xl bg-[var(--surface)] px-1.5 text-xs font-semibold tabular-nums active:bg-[var(--border)]"
      aria-label={["Weather for " + formatDateWithWeekday(date), cities.map(c => c.name).join(", "),
        day && condition(day.weatherCode), day && reading?.stale && "stale", avg && avg.monthLabel + " historical average",
        value && temps(value, weather.unit) + temperatureUnitLabel(weather.unit).slice(1)].filter(Boolean).join(", ")}
      onClick={() => weather.open(date, city?.id)}>
      {city && <span className="flex max-w-full text-[11px] text-[var(--ink-secondary)]">
        <span className="truncate">{city.name}</span>{more && <span className="shrink-0 whitespace-pre">{more}</span>}
      </span>}
      {value ? <span className="flex flex-wrap justify-center gap-x-1">
        <span>{detail}</span><span>{temps(value, weather.unit)}</span>
      </span> : <span>Weather</span>}
    </button>
  );
}

function Forecast({ entry, date, unit, now, retry }: {
  entry: WeatherCity; date: string | null; unit: TemperatureUnit; now: number; retry: () => void;
}) {
  const { today, days, current, stale } = readingFor(entry, now);
  const avg = date && averageFor(entry, date, today);
  const selected = days.find(d => d.date === date);
  const unavailable = !current && !days.length;
  return (
    <>
      {avg && <div className="mb-3 rounded-2xl border border-[var(--border)] p-3">
        <p className="font-bold">{avg.monthLabel} average · {temps(avg, unit)}</p>
        <p className="mt-1 text-xs text-[var(--ink-secondary)]">Historical highs and lows, {avg.fromYear}–{avg.toYear}. A forecast for {formatShortDate(date)} isn’t available yet.</p>
      </div>}
      {date && !avg && !selected && <p className="mb-3 text-sm">No forecast for {formatShortDate(date)}.</p>}
      <div className="relative overflow-hidden rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-3">
        <img src="/images/icon-fuji.png" alt="" className="dark-asset-blend weather-fuji-art pointer-events-none absolute right-0 bottom-0 w-48" />
        <div className="relative">
          {stale && <p role="status" className="mb-2 font-bold text-[var(--rail-amber)]">Stale · last available reading</p>}
          <p className="text-sm font-bold">{current ? (stale ? "Last reading " : "Now ") + formatTemp(current.tempC, unit) + " " + condition(current.weatherCode) : "Current conditions unavailable"}</p>
          <p className="text-xs text-[var(--ink-secondary)]">{formatDateWithWeekday(today)} · {entry.timeZone}</p>
        </div>
      </div>
      {days.length > 0 && <div className="mt-3 text-sm tabular-nums">
        <div className="flex justify-between px-1 py-2 text-xs text-[var(--ink-secondary)]">
          <span>Next 7 days · local dates</span><span>High / low · Rain</span>
        </div>
        {Array.from({length: 7}, (_, i) => {
          const local = addDays(today, i);
          const day = days.find(d => d.date === local);
          return <div key={local} className={"flex min-h-11 items-center justify-between gap-1 border-t border-[var(--border)] px-1 text-xs min-[390px]:text-sm " +
            (day && local === date ? "bg-[var(--tokyo)]/10 font-bold" : "")}>
            <span>{formatDateWithWeekday(local)}</span>
            {day ? <>
              <span className="min-w-0 flex-1 text-center">{condition(day.weatherCode)}</span>
              <span className="font-semibold">{temps(day, unit)}</span>
              <span className="w-10 text-right">{day.precipitationChance == null ? "—" : day.precipitationChance + "%"}</span>
            </> : <span>Unavailable</span>}
          </div>;
        })}
      </div>}
      {(stale || unavailable || (date && !selected && !avg)) &&
        <button type="button" className="journey-action" onClick={retry}>Refresh weather</button>}
    </>
  );
}

export function CityWeather({ weather, cities, now }: { weather: JourneyWeather; cities: City[]; now: number }) {
  const [here, setHere] = useState<WeatherCity>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);

  async function locate() {
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    setError("");
    try {
      const coords = await requestRoundedLocation();
      if (controller.signal.aborted) return;
      const data = await apiJson<{ here: WeatherCity }>("/api/weather/here", {
        method: "POST", body: JSON.stringify(coords), signal: controller.signal,
      });
      if (!controller.signal.aborted) {
        if (data.here.current || data.here.days.length) setHere(data.here);
        else setError("Weather unavailable here. Try again later.");
      }
    } catch {
      if (!controller.signal.aborted) setError("Couldn’t get local weather. Check location permission or choose a city.");
    } finally {
      if (!controller.signal.aborted) setBusy(false);
    }
  }

  const { selected, selection, unit } = weather;
  const date = selection?.date ?? null;
  const entry = here ?? (selected && weather.entries?.get(selected.id));
  const choices = [...new Set([...(date ? weather.stops.get(date) ?? [] : []), ...cities])];
  return (
    <ModalSheet open title="Weather" subtitle={date ? formatDateWithWeekday(date) ?? undefined : undefined} onClose={weather.close}>
      <div className="space-y-3 px-4 pb-4">
        <div className="flex gap-2">
          <select aria-label="Weather city" value={here ? "here" : selected?.id ?? ""} disabled={busy || !cities.length}
            onChange={e => { setHere(undefined); setError(""); weather.open(date, e.target.value); }}
            className="min-h-11 min-w-0 flex-1 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-2 text-base font-semibold">
            {here ? <option value="here">Current location</option> : <option disabled value="">Choose a city</option>}
            {choices.map(c => <option key={c.id} value={c.id}>{cityPickerLabel(c, cities)}</option>)}
          </select>
          <button type="button" onClick={weather.toggle} aria-label={unit === "c" ? "Show Fahrenheit" : "Show Celsius"}
            className="min-h-11 min-w-11 rounded-xl bg-[var(--surface)] text-sm font-bold">{temperatureUnitLabel(unit)}</button>
        </div>
        <div aria-live="polite">
          {entry ? <Forecast entry={entry} date={date} unit={unit} now={now} retry={here ? locate : weather.refresh} /> :
           !selected || !located(selected) ? <p className="text-sm">{selected ? "Choose the matching result in Settings → Cities → Edit for this city’s weather." :
             cities.length ? "Select a city to see its weather." : "Add a city in Settings → Cities or use your location below."}</p> :
           weather.loading ? <p>Checking weather…</p> :
           <button type="button" className="journey-action" onClick={weather.refresh}>Weather unavailable · Retry</button>}
          {error && <p role="alert" className="mt-2 text-sm">{error}</p>}
        </div>
        <div>
          <button type="button" className="journey-action" disabled={busy} onClick={locate}>
            {busy ? "Checking location…" : "Use my location for weather"}
          </button>
          <p className="text-xs text-[var(--ink-secondary)]">Sends a rounded location to Open-Meteo for this lookup only.</p>
        </div>
      </div>
    </ModalSheet>
  );
}
