import type { City, WeatherCity } from "../contract";
import { addDays, calendarDateInZone } from "../dates";
import { parseFlightPlace } from "../flight-display";
import { traveling, type Viewer } from "../flight-people";
import type { JourneyDay } from "../journey";
import { cityHint, ideaLocation, travelRoute } from "../journey-places";
import { cityMatchesStation } from "../train-display";

import { FRESH_MS, STALE_MS } from "./limits";

export function located(city: City) {
  return city.latitude != null && city.longitude != null;
}

function covers(city: City, date: string) {
  return city.startDate && city.endDate && city.startDate <= date && date <= city.endDate;
}

// Day items already split overnight legs at the endpoints' local calendar dates.
// Lead with the overnight destination, retain other places for transfer days.
export function weatherStops(day: JourneyDay, cities: City[], viewer?: Viewer) {
  const chosen = new Map<City, number>();
  function include(city: City | undefined, rank: number) {
    if (city) chosen.set(city, Math.min(chosen.get(city) ?? rank, rank));
  }
  function match(name: string, rank: number, station = false) {
    if (!name) return;
    const hint = cityHint(name, cities);
    const matches = cities.filter(c => hint ? c.name === hint : station && cityMatchesStation(c, name));
    const dated = matches.filter(c => covers(c, day.date));
    const options = dated.length ? dated : matches;
    const first = options[0];
    if (first && options.every(c => c.name === first.name && c.latitude === first.latitude && c.longitude === first.longitude)) {
      include(first, rank);
    }
  }
  for (const item of day.items) {
    if (item.kind === "hotel") {
      const rank = item.phase === "out" ? 3 : 0;
      const city = cities.find(c => c.id === item.stay.cityId);
      if (city) include(city, rank);
      else match(item.city, rank);
    } else if (item.kind === "idea") {
      const route = travelRoute(item.idea);
      if (route) {
        match(route.from, 3);
        match(route.to, 1);
      } else match(ideaLocation(item.idea, cities).label, 2);
    } else if (item.kind === "flight") {
      if (!traveling(item.flight.travelers, viewer)) continue;
      if (item.enter) match(parseFlightPlace(item.flight.fromPlace).city, 3);
      if (item.exit) match(parseFlightPlace(item.flight.toPlace).city, 1);
    } else if (traveling(item.train.travelers, viewer)) {
      if (item.enter) match(item.train.origin, 3, true);
      if (item.exit) match(item.train.destination, 1, true);
    }
  }
  if (!chosen.size) {
    for (const city of cities) if (covers(city, day.date)) include(city, city.startDate === day.date ? 0 : 1);
    if (!chosen.size && cities.length === 1 && !cities[0].startDate && !day.items.length) include(cities[0], 1);
  }
  const seen = new Set<string>();
  return [...chosen].sort((a,b) => a[1] - b[1]).flatMap(([city]) => {
    const place = JSON.stringify([city.name, city.latitude, city.longitude]);
    if (seen.has(place)) return [];
    seen.add(place);
    return [city];
  });
}

export function readingFor(entry: WeatherCity, now: number) {
  const age = now - Date.parse(entry.fetchedAt ?? "");
  const today = calendarDateInZone(entry.timeZone, new Date(now));
  const valid = Number.isFinite(age) && age < STALE_MS && age >= -5 * 60_000;
  return {
    today,
    current: valid ? entry.current : null,
    days: valid && Array.isArray(entry.days) ? entry.days.filter(d => d.date >= today && d.date <= addDays(today, 6)) : [],
    stale: valid && (entry.isStale || age >= FRESH_MS),
  };
}

export function averageFor(entry: WeatherCity, date: string, today: string) {
  if (date <= addDays(today, 6)) return null;
  const label = new Intl.DateTimeFormat("en-US", {month:"long", timeZone:"UTC"}).format(new Date(date + "T00:00:00Z"));
  return [...(entry.averages ?? []), entry.typical].find(avg => avg?.monthLabel === label) ?? null;
}
