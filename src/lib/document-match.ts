import type { City, Flight, Idea, Stay } from "./contract";
import { mentionedCity } from "./city-match";
import { isCalendarDate } from "./dates";
import { cityForDate, dayDate } from "./trip-day";

export type DocumentMatchKind = "stay" | "flight" | "idea" | "city" | "day";

export type DocumentMatch = {
  kind: DocumentMatchKind;
  id: string;
  label: string;
};

export type DocumentMatchTrip = {
  cities: City[];
  stays: Stay[];
  flights: Flight[];
  ideas: Idea[];
};

function key(value: string): string {
  return value.normalize("NFKD").replace(/\p{M}/gu, "").trim().replace(/\s+/g, " ").toLowerCase();
}

function wordsOf(value: string): string {
  return ` ${key(value).replace(/[^\p{L}\p{N}]+/gu, " ")} `;
}

function mentionsName(text: string, name: string): boolean {
  const needle = key(name).replace(/[^\p{L}\p{N}]+/gu, " ").trim();
  if (needle.length < 4) return false;
  return wordsOf(text).includes(` ${needle} `);
}

function compact(value: string): string {
  return key(value).replace(/[^\p{L}\p{N}]+/gu, "");
}

function airportCode(place: string): string | null {
  const match = place.trim().toUpperCase().match(/\b([A-Z]{3})\b/);
  return match?.[1] ?? null;
}

function flightCode(flight: Flight): string {
  return compact(`${flight.airline}${flight.flightNumber}`);
}

function uniqueById<T extends { id: string }>(rows: T[]): T | null {
  return rows.length === 1 ? rows[0]! : null;
}

function matchFlights(text: string, flights: Flight[]): Flight | null {
  const confirmationHits = flights.filter((flight) => {
    const confirmation = compact(flight.confirmation);
    return confirmation.length >= 5 && compact(text).includes(confirmation);
  });
  const byConfirmation = uniqueById(confirmationHits);
  if (byConfirmation) return byConfirmation;
  if (confirmationHits.length > 1) return null;

  const numberHits = flights.filter((flight) => {
    const code = flightCode(flight);
    if (code.length >= 3 && compact(text).includes(code)) return true;
    const number = compact(flight.flightNumber);
    return number.length >= 2 && wordsOf(text).includes(` ${number} `) && mentionsName(text, flight.airline);
  });
  const byNumber = uniqueById(numberHits);
  if (byNumber) return byNumber;
  if (numberHits.length > 1) return null;

  const routeHits = flights.filter((flight) => {
    const from = airportCode(flight.fromPlace);
    const to = airportCode(flight.toPlace);
    if (!from || !to) return false;
    const words = wordsOf(text).toUpperCase();
    return words.includes(` ${from} `) && words.includes(` ${to} `);
  });
  return uniqueById(routeHits);
}

function matchStays(text: string, stays: Stay[]): Stay | null {
  return uniqueById(stays.filter((stay) => mentionsName(text, stay.name)));
}

function matchIdeas(text: string, ideas: Idea[]): Idea | null {
  return uniqueById(ideas.filter((idea) => mentionsName(text, idea.title)));
}

function datesIn(text: string): string[] {
  return [...text.matchAll(/\b(20\d{2}-\d{2}-\d{2})\b/g)]
    .map((match) => match[1]!)
    .filter((value) => isCalendarDate(value));
}

function matchDay(text: string, cities: City[]): DocumentMatch | null {
  const hits: { city: City; day: number }[] = [];
  for (const date of datesIn(text)) {
    const city = cityForDate(cities, date);
    if (!city?.startDate) continue;
    const day = citiesDayNumber(city, date);
    if (day) hits.push({ city, day });
  }
  const dayLabel = text.match(/\bday\s+(\d{1,2})\b/i);
  if (dayLabel) {
    const day = Number(dayLabel[1]);
    const city = mentionedCity(cities, text);
    if (city && day >= 1 && day <= city.dayCount) hits.push({ city, day });
  }
  if (hits.length === 0) return null;
  const first = hits[0]!;
  if (hits.some((hit) => hit.city.id !== first.city.id || hit.day !== first.day)) return null;
  return {
    kind: "day",
    id: `${first.city.id}:${first.day}`,
    label: `${first.city.name} Day ${first.day}`,
  };
}

function citiesDayNumber(city: City, date: string): number | null {
  if (!city.startDate) return null;
  for (let day = 1; day <= city.dayCount; day += 1) {
    if (dayDate(city.startDate, day) === date) return day;
  }
  return null;
}

/** Attach only when exactly one existing trip item is a clear match. */
export function matchTripDocument(text: string, trip: DocumentMatchTrip): DocumentMatch | null {
  const haystack = text.trim();
  if (!haystack) return null;

  const flight = matchFlights(haystack, trip.flights);
  const stay = matchStays(haystack, trip.stays);
  const idea = matchIdeas(haystack, trip.ideas);
  const specific: DocumentMatch[] = [];
  if (flight) specific.push({ kind: "flight", id: flight.id, label: flightLabel(flight) });
  if (stay) specific.push({ kind: "stay", id: stay.id, label: stay.name });
  if (idea) specific.push({ kind: "idea", id: idea.id, label: idea.title });
  if (specific.length === 1) return specific[0]!;
  if (specific.length > 1) return null;

  const day = matchDay(haystack, trip.cities);
  if (day) return day;

  const city = mentionedCity(trip.cities, haystack);
  if (!city) return null;
  const sameName = trip.cities.filter((entry) => key(entry.name) === key(city.name));
  if (sameName.length !== 1) return null;
  return { kind: "city", id: city.id, label: city.name };
}

function flightLabel(flight: Flight): string {
  const code = `${flight.airline} ${flight.flightNumber}`.trim();
  const route = [flight.fromPlace, flight.toPlace].filter(Boolean).join(" to ");
  return [code, route].filter(Boolean).join(" · ") || "Flight";
}

export function isItemMatch(match: DocumentMatch | null): match is DocumentMatch & { kind: "stay" | "flight" | "idea" } {
  return match?.kind === "stay" || match?.kind === "flight" || match?.kind === "idea";
}
