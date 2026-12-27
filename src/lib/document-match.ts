import type { City, Flight, Idea, Stay, Train, Trip } from "./contract";
import { mentionedCity } from "./city-match";
import { extractImportDates, tripDateContext } from "./dates";
import { overnightArriveDate } from "./train-display";
import { dayDate } from "./trip-day";

export type DocumentMatchKind = "stay" | "flight" | "train" | "idea" | "city" | "day";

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
  trains?: Train[];
  trip?: Trip;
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

function matchTrain(text: string, trains: Train[]): Train | null {
  const words = wordsOf(text);
  return uniqueById(trains.filter(train => {
    const code = compact(train.confirmation);
    // A four-digit JR reservation number can also be a price or a year.
    if (/^\d{4,6}$/.test(code)) {
      const label = "(?:(?:reservation|booking|confirmation)(?: number| no| code| id)? |予約番号 ?|受付番号 ?)";
      if (new RegExp(` ${label}${code} `).test(words)) return true;
    } else if (code.length >= 4 &&
      (words.includes(` ${code} `) || words.includes(` ${wordsOf(train.confirmation).trim()} `))) {
      return true;
    }
    const service = wordsOf(train.trainName + " " + train.trainNumber).trim();
    const station = (name: string) => {
      const stop = key(name).replace(/駅$/, "");
      return mentionsName(text, name) || (/^[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]{2,}$/u.test(stop)
        && (words.includes(` ${stop} `) || words.includes(` ${stop}駅 `)));
    };
    return Boolean(train.trainNumber && train.trainName &&
      [service, compact(service)].some(s => words.includes(` ${s} `) || words.includes(` ${s}号 `))
      && (station(train.origin) || station(train.destination)));
  }));
}

/** Attach only when exactly one existing trip item is a clear match. */
export function matchTripDocument(text: string, trip: DocumentMatchTrip): DocumentMatch | null {
  const haystack = text.trim();
  if (!haystack) return null;

  const dates = extractImportDates(haystack, tripDateContext({
    cities: trip.cities, tripMonth: trip.trip?.month ?? null,
    tripStartDate: trip.trip?.startDate, tripEndDate: trip.trip?.endDate,
  })).sort();
  const compatible = (...values: (string | null | undefined)[]) =>
    !dates.length || !values.some(Boolean) || values.some(v => v && dates.includes(v.slice(0, 10)));
  const flight = matchFlights(haystack, trip.flights.filter(f => compatible(f.departAt, f.arriveAt)));
  const stay = matchStays(haystack, trip.stays.filter(s => compatible(s.checkIn, s.checkOut)));
  const idea = matchIdeas(haystack, trip.ideas.filter(i => compatible(i.scheduledDate)));
  const train = matchTrain(haystack, (trip.trains ?? []).filter(t =>
    compatible(t.date, t.arriveDate ?? overnightArriveDate(t.date, t.departTime, t.arriveTime))));
  const specific: DocumentMatch[] = [];
  if (train) specific.push({ kind: "train", id: train.id, label: `${train.origin} → ${train.destination}` });
  if (flight) specific.push({ kind: "flight", id: flight.id, label: flightLabel(flight) });
  if (stay) specific.push({ kind: "stay", id: stay.id, label: stay.name });
  if (idea) specific.push({ kind: "idea", id: idea.id, label: idea.title });
  if (specific.length === 1) return specific[0]!;
  if (specific.length > 1) return null;

  // Calendar dates identify days across all cities and repeated stops.
  if (dates.length === 1) return { kind: "day", id: dates[0], label: dates[0] };
  if (dates.length > 1) return null;
  const city = mentionedCity(trip.cities, haystack);
  if (!city) return null;
  const sameName = trip.cities.filter((entry) => key(entry.name) === key(city.name));
  if (sameName.length !== 1) return null;
  const legacyDay = Number(haystack.match(/\bday\s+(\d{1,2})\b/i)?.[1]);
  if (city.startDate && legacyDay >= 1 && legacyDay <= city.dayCount) {
    const date = dayDate(city.startDate, legacyDay);
    if (date) return { kind: "day", id: date, label: date };
  }
  return { kind: "city", id: city.id, label: city.name };
}

function flightLabel(flight: Flight): string {
  const code = `${flight.airline} ${flight.flightNumber}`.trim();
  const route = [flight.fromPlace, flight.toPlace].filter(Boolean).join(" to ");
  return [code, route].filter(Boolean).join(" · ") || "Flight";
}

export function isItemMatch(match: DocumentMatch | null): match is DocumentMatch & { kind: "stay" | "flight" | "train" | "idea" } {
  return match?.kind === "train" || match?.kind === "stay" || match?.kind === "flight" || match?.kind === "idea";
}
