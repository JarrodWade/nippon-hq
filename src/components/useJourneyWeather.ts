"use client";

import { useEffect, useMemo, useState } from "react";
import type { Bootstrap, City, WeatherCity, WeatherResponse } from "@/lib/contract";
import { addDays, calendarDateInZone } from "@/lib/dates";
import type { JourneyDay } from "@/lib/journey";
import { FRESH_MS, MAX_MONTHS, MAX_STOPS } from "@/lib/weather/limits";
import { located, weatherStops } from "@/lib/weather/journey";
import { apiJson } from "./api";
import { useTemperatureUnit } from "./temperature-unit";

type Selection = { date: string | null; id: string };
type Snapshot = { key: string; entries: Map<string, WeatherCity> };

export function useJourneyWeather(tripId: string, trip: Bootstrap | null, days: JourneyDay[], now?: number) {
  const scope = JSON.stringify([tripId, trip?.me?.id]);
  const enabled = !!trip?.me && trip.weather?.enabled !== false;
  const units = useTemperatureUnit(trip?.me?.id ?? "", trip?.weather?.unit, trip?.trip.destinationCountry === "US");
  const stops = useMemo(() => new Map(days.map(day => [
    day.date, trip ? weatherStops(day, trip.cities, trip) : [],
  ])), [days, trip]);
  const [target, setTarget] = useState<(Selection & { scope: string }) | null>(null);
  const selection = target?.scope === scope ? target : null;
  const selected = trip?.cities.find(city => city.id === selection?.id);
  const batch = useMemo(() => {
    if (!trip?.me || !now) return null;
    const instant = new Date(now);
    const requested = new Map<string, Set<number>>();
    const zones = new Map<string, string>();
    function include(city: City, date: string | null) {
      if (!located(city)) return;
      const zone = city.timeZone;
      if (!zones.has(zone)) zones.set(zone, calendarDateInZone(zone, instant));
      const today = zones.get(zone)!;
      if (date && date < today && city.id !== selected?.id) return;
      if (!requested.has(city.id)) {
        if (requested.size === MAX_STOPS) return;
        requested.set(city.id, new Set());
      }
      const months = requested.get(city.id)!;
      if (date && date > addDays(today, 6) && months.size < MAX_MONTHS) months.add(Number(date.slice(5, 7)));
    }
    if (selected) include(selected, selection?.date ?? selected.startDate);
    if (enabled) for (const [date, choices] of stops) {
      for (const city of choices) include(city, date);
    }
    if (!requested.size) return null;
    const places = trip.cities.filter(c => requested.has(c.id));
    const body = JSON.stringify(places.map(c => ({ id: c.id, months: [...requested.get(c.id)!].sort() })));
    const key = JSON.stringify([scope, body, places.map(c => [c.latitude, c.longitude, c.timeZone])]);
    return { body, key };
  }, [scope, trip, enabled, stops, selection, selected, now]);

  const [snapshot, setSnapshot] = useState<Snapshot>();
  const [retry, setRetry] = useState(0);
  const key = batch?.key;
  const body = batch?.body;
  useEffect(() => {
    if (!key || !body) return;
    const controller = new AbortController();
    let timer: number;
    let last = 0;
    let busy = false;
    async function load() {
      window.clearTimeout(timer);
      if (!key || !body || document.hidden || busy) return;
      const remaining = last + FRESH_MS - Date.now();
      if (remaining > 0) {
        timer = window.setTimeout(load, remaining);
        return;
      }
      busy = true;
      try {
        const { cities } = await apiJson<WeatherResponse>("/api/weather", {
          method: "POST", body, signal: controller.signal, headers: { "x-nippon-trip": tripId },
        });
        const entries = new Map<string, WeatherCity>();
        for (const city of cities) if (city.cityId) entries.set(city.cityId, city);
        if (!controller.signal.aborted) setSnapshot({ key, entries });
      } catch {
        if (!controller.signal.aborted) setSnapshot({ key, entries: new Map() });
      } finally {
        busy = false;
        last = Date.now();
        if (!controller.signal.aborted) timer = window.setTimeout(load, FRESH_MS);
      }
    }
    void load();
    document.addEventListener("visibilitychange", load);
    window.addEventListener("pageshow", load);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
      document.removeEventListener("visibilitychange", load);
      window.removeEventListener("pageshow", load);
    };
  }, [tripId, key, body, retry]);

  const data = key && snapshot?.key === key ? snapshot : null;
  return {
    ...units, scope, enabled, stops, selection, selected,
    entries: data?.entries, loading: !!key && !data,
    open(date: string | null, id = "") { setTarget({scope, date, id}); },
    close() { setTarget(null); },
    refresh() { setSnapshot(undefined); setRetry(n => n + 1); },
  };
}

export type JourneyWeather = ReturnType<typeof useJourneyWeather>;
