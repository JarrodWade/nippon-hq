import { participates, type Viewer } from "./flight-people";
import type { City, Flight, Train } from "./contract";
import { airportCity, airportTimeZone, looksLikeCityPlace, lookupAirport } from "./airports";
import { clockMinutes } from "./duration";
import { trainArriveDate } from "./train-display";

export { airportCity };

export type FlightPlace = {
  code: string;
  city: string;
};

export type FlightWhen = {
  date: string;
  time: string;
  dateLabel: string;
  timeLabel: string;
};

function fromListedCode(code: string): FlightPlace | null {
  const airport = lookupAirport(code);
  if (!airport) return null;
  return { code: airport.code, city: airport.city };
}

function cityOnly(text: string): FlightPlace {
  return { code: "", city: text };
}

/** Split a saved From/To value into an airport code and a city name. */
export function parseFlightPlace(raw: string | null | undefined): FlightPlace {
  const text = (raw ?? "").trim();
  if (!text) return { code: "", city: "" };

  const paren = /^(.*?)\s*\(([A-Za-z]{3})\)\s*$/.exec(text);
  if (paren) {
    const listed = fromListedCode(paren[2]!);
    if (listed) return listed;
    const city = paren[1]!.trim();
    return cityOnly(city || text);
  }

  if (/^[A-Za-z]{3}$/.test(text)) {
    return fromListedCode(text) ?? cityOnly(text);
  }

  const trailing = /^(.*?)\s+([A-Z]{3})$/.exec(text);
  if (trailing) {
    const listed = fromListedCode(trailing[2]!);
    if (listed) return listed;
  }

  // City names such as "Los Angeles" or "SAN Francisco" are not confirmation codes.
  if (looksLikeCityPlace(text)) return cityOnly(text);

  const leading = /^([A-Z]{3})(?:[\s,/|-]+(.+))$/.exec(text);
  if (leading) {
    const listed = fromListedCode(leading[1]!);
    if (listed) return listed;
  }

  return cityOnly(text);
}

export function joinFlightPlace(code: string, city: string): string {
  const nextCode = code.trim().toUpperCase();
  const nextCity = city.trim();
  if (nextCode && nextCity) return `${nextCode} ${nextCity}`.slice(0, 80);
  return (nextCode || nextCity).slice(0, 80);
}

function formatDateLabel(isoDate: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate);
  if (!match) return "";
  const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  }).format(date);
}

function formatTimeLabel(hhmm: string): string {
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(hhmm);
  if (!match) return "";
  const hour = Number(match[1]);
  const minute = match[2]!;
  const suffix = hour >= 12 ? "PM" : "AM";
  const hour12 = hour % 12 === 0 ? 12 : hour % 12;
  return `${hour12}:${minute} ${suffix}`;
}

function parseClock(raw: string): string {
  const trimmed = raw.trim();
  const twentyFour = /^([01]?\d|2[0-3]):([0-5]\d)(?::[0-5]\d)?$/.exec(trimmed);
  if (twentyFour) return `${twentyFour[1]!.padStart(2, "0")}:${twentyFour[2]}`;
  const twelve = /^(\d{1,2}):([0-5]\d)\s*([AaPp][Mm])$/.exec(trimmed);
  if (!twelve) return "";
  let hour = Number(twelve[1]);
  const minute = twelve[2]!;
  const pm = twelve[3]!.toLowerCase() === "pm";
  if (hour < 1 || hour > 12) return "";
  if (pm && hour < 12) hour += 12;
  if (!pm && hour === 12) hour = 0;
  return `${String(hour).padStart(2, "0")}:${minute}`;
}

/** Read a saved depart/arrive value into a date, a time, and readable labels. */
export function parseFlightWhen(raw: string | null | undefined): FlightWhen {
  const text = (raw ?? "").trim();
  if (!text) return { date: "", time: "", dateLabel: "", timeLabel: "" };

  const iso = /^(\d{4}-\d{2}-\d{2})(?:[T ](\d{2}:\d{2})(?::\d{2})?)?/.exec(text);
  if (iso) {
    const date = iso[1]!;
    const time = iso[2] ?? "";
    return {
      date,
      time,
      dateLabel: formatDateLabel(date),
      timeLabel: time ? formatTimeLabel(time) : "",
    };
  }

  const time = parseClock(text);
  if (time) {
    return { date: "", time, dateLabel: "", timeLabel: formatTimeLabel(time) };
  }

  return { date: "", time: "", dateLabel: "", timeLabel: text };
}

export function joinFlightWhen(date: string, time: string): string | null {
  const nextDate = date.trim();
  const nextTime = time.trim();
  if (nextDate && nextTime) return `${nextDate}T${nextTime}:00`;
  if (nextDate) return nextDate;
  if (nextTime) return nextTime;
  return null;
}

export function flightRouteTitle(fromPlace: string, toPlace: string): string {
  const from = parseFlightPlace(fromPlace);
  const to = parseFlightPlace(toPlace);
  const left = from.city || from.code || fromPlace;
  const right = to.city || to.code || toPlace;
  return `${left} to ${right}`;
}

/** Booked flight length from saved local clocks and airport time zones. */
export function flightDurationMinutes(
  flight: Pick<Flight, "fromPlace" | "toPlace" | "departAt" | "arriveAt">,
): number | null {
  const depart = parseFlightWhen(flight.departAt);
  const arrive = parseFlightWhen(flight.arriveAt);
  if (!depart.time || !arrive.time) return null;

  const fromZone = airportTimeZone(parseFlightPlace(flight.fromPlace).code);
  const toZone = airportTimeZone(parseFlightPlace(flight.toPlace).code);
  if (depart.date && arrive.date && fromZone && toZone) {
    const start = zonedLocalToUtcMs(depart.date, depart.time, fromZone);
    const end = zonedLocalToUtcMs(arrive.date, arrive.time, toZone);
    if (start == null || end == null) return null;
    const minutes = Math.round((end - start) / 60_000);
    return minutes > 0 ? minutes : null;
  }

  const start = clockMinutes(depart.time);
  const end = clockMinutes(arrive.time);
  if (start == null || end == null) return null;
  if (depart.date && arrive.date) {
    const startMs = Date.parse(`${depart.date}T${depart.time}:00Z`);
    const endMs = Date.parse(`${arrive.date}T${arrive.time}:00Z`);
    if (Number.isNaN(startMs) || Number.isNaN(endMs)) return null;
    const minutes = Math.round((endMs - startMs) / 60_000);
    return minutes > 0 ? minutes : null;
  }
  const minutes = end >= start ? end - start : end + 24 * 60 - start;
  return minutes > 0 ? minutes : null;
}

export function cityHitsFlightPlace(city: City, place: string): boolean {
  const cityName = city.name.trim().toLowerCase();
  if (!cityName) return false;
  const parsed = parseFlightPlace(place);
  const airport = parsed.code ? lookupAirport(parsed.code) : null;
  const names = [parsed.city, airport?.city ?? "", parsed.code, place]
    .map((value) => value.trim().toLowerCase())
    .filter(Boolean);
  return names.some((name) => name === cityName || name.includes(cityName) || cityName.includes(name));
}

function flightHitsTripCity(cities: City[], place: string): boolean {
  return cities.some((city) => cityHitsFlightPlace(city, place));
}

function cityCoversDate(city: City, date: string): boolean {
  if (!city.startDate) return false;
  const end = city.endDate ?? city.startDate;
  return city.startDate <= date && date <= end;
}

/**
 * Flights for one city day. A flight shows on the leaving city and the arriving city
 * when that city's calendar includes the matching date.
 */
export function flightsOnDay(flights: Flight[], city: City, date: string | null, cities: City[] = []): Flight[] {
  if (!date) return [];
  const tripCities = cities.length > 0 ? cities : [city];
  return flights
    .filter((flight) => {
      const departDay = parseFlightWhen(flight.departAt).date;
      const arriveDay = parseFlightWhen(flight.arriveAt).date || departDay;
      const originHit = Boolean(departDay) && cityHitsFlightPlace(city, flight.fromPlace) && departDay === date;
      const destHit = Boolean(arriveDay) && cityHitsFlightPlace(city, flight.toPlace) && arriveDay === date;
      if (originHit || destHit) return true;
      const unmatched = !flightHitsTripCity(tripCities, flight.fromPlace) && !flightHitsTripCity(tripCities, flight.toPlace);
      return unmatched && cityCoversDate(city, date) && (departDay === date || arriveDay === date);
    })
    .sort(compareFlightsByDeparture);
}

export function zonedLocalToUtcMs(date: string, time: string, timeZone: string): number | null {
  const utcGuess = Date.parse(`${date}T${time}:00Z`);
  if (Number.isNaN(utcGuess)) return null;
  const fmt = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
  const offsetAt = (ms: number) => {
    const parts = fmt.formatToParts(new Date(ms));
    const read = (type: Intl.DateTimeFormatPartTypes) => Number(parts.find((part) => part.type === type)?.value ?? "0");
    const asIfUtc = Date.UTC(read("year"), read("month") - 1, read("day"), read("hour"), read("minute"), read("second"));
    return asIfUtc - ms;
  };
  const first = utcGuess - offsetAt(utcGuess);
  return utcGuess - offsetAt(first);
}

function flightDepartSortKey(flight: { departAt: string | null; fromPlace?: string }): string {
  const when = parseFlightWhen(flight.departAt);
  const zone = airportTimeZone(parseFlightPlace(flight.fromPlace ?? "").code);
  if (when.date && when.time && zone) {
    const utc = zonedLocalToUtcMs(when.date, when.time, zone);
    if (utc !== null) return new Date(utc).toISOString();
  }
  if (when.date && when.time) return `${when.date}T${when.time}`;
  if (when.date) return `${when.date}T99:99`;
  if (when.time) return `9999-99-99T${when.time}`;
  const raw = (flight.departAt ?? "").trim();
  return raw ? `9999-99-99T99:99:${raw}` : "9999-99-99T99:99";
}

export function compareFlightsByDeparture(
  a: { departAt: string | null; id: string; fromPlace?: string },
  b: { departAt: string | null; id: string; fromPlace?: string },
): number {
  return flightDepartSortKey(a).localeCompare(flightDepartSortKey(b)) || a.id.localeCompare(b.id);
}

type FlightIdentity = Pick<Flight, "fromPlace" | "toPlace"> &
  Partial<Pick<Flight, "airline" | "flightNumber" | "departAt" | "arriveAt" | "confirmation">>;

/** A shared confirmation or flight number alone cannot identify a leg. */
export function sameFlightBooking(a: FlightIdentity, b: FlightIdentity): boolean {
  const key = (s?: string | null) => (s ?? "").replace(/[\s-]+/g, "").toUpperCase();
  const endpoint = (s: string) => parseFlightPlace(s).code || key(s);
  if (endpoint(a.fromPlace) !== endpoint(b.fromPlace) || endpoint(a.toPlace) !== endpoint(b.toPlace)) return false;
  if (a.confirmation && b.confirmation && key(a.confirmation) !== key(b.confirmation)) return false;
  if (a.airline && b.airline && key(a.airline) !== key(b.airline)) return false;
  if (key(a.flightNumber) !== key(b.flightNumber)) return false;
  for (const field of ["departAt", "arriveAt"] as const) {
    const left = parseFlightWhen(a[field]), right = parseFlightWhen(b[field]);
    if (left.date !== right.date || left.time !== right.time) return false;
  }
  return Boolean(a.flightNumber || (a.confirmation && b.confirmation) || parseFlightWhen(a.departAt).date);
}

export type NextTransitSelection =
  | {
      kind: "flight";
      flight: Flight;
      status: "in_flight" | "upcoming" | "undated";
      label: "In Flight" | "Next Flight" | "Flight";
      connectingFlight: Flight | null;
    }
  | {
      kind: "train";
      train: Train;
      status: "in_transit" | "upcoming" | "undated";
      label: "In Transit" | "Next Train" | "Train";
    };

const DEFAULT_FALLBACK_DURATION_MS = 2 * 60 * 60 * 1000;
const CONNECTION_WINDOW_MS = 12 * 60 * 60 * 1000;

export function flightUtcBounds(flight: Pick<Flight, "fromPlace" | "toPlace" | "departAt" | "arriveAt">): {
  departUtcMs: number | null;
  arriveUtcMs: number | null;
} {
  const depart = parseFlightWhen(flight.departAt);
  const arrive = parseFlightWhen(flight.arriveAt);
  const fromZone = airportTimeZone(parseFlightPlace(flight.fromPlace).code) || "UTC";
  const toZone = airportTimeZone(parseFlightPlace(flight.toPlace).code) || fromZone;

  let departUtcMs: number | null = null;
  if (depart.date) {
    departUtcMs = zonedLocalToUtcMs(depart.date, depart.time || "00:00", fromZone);
  }

  let arriveUtcMs: number | null = null;
  if (arrive.date && arrive.time) {
    arriveUtcMs = zonedLocalToUtcMs(arrive.date, arrive.time, toZone);
  } else if (depart.date && arrive.time) {
    const sameDay = zonedLocalToUtcMs(depart.date, arrive.time, toZone);
    if (sameDay !== null && departUtcMs !== null) {
      arriveUtcMs = sameDay >= departUtcMs ? sameDay : sameDay + 24 * 60 * 60 * 1000;
    }
  }
  if (arriveUtcMs === null && departUtcMs !== null) {
    arriveUtcMs = departUtcMs + DEFAULT_FALLBACK_DURATION_MS;
  }

  return { departUtcMs, arriveUtcMs };
}

function trainUtcBounds(train: Pick<Train, "date" | "departTime" | "arriveTime" | "arriveDate">): {
  departUtcMs: number | null;
  arriveUtcMs: number | null;
} {
  if (!train.date) return { departUtcMs: null, arriveUtcMs: null };
  const departUtcMs = zonedLocalToUtcMs(train.date, train.departTime || "00:00", "Asia/Tokyo");
  const arriveDay = trainArriveDate(train) ?? train.date;
  let arriveUtcMs = train.arriveTime
    ? zonedLocalToUtcMs(arriveDay, train.arriveTime, "Asia/Tokyo")
    : null;
  if (arriveUtcMs === null && departUtcMs !== null) {
    arriveUtcMs = departUtcMs + DEFAULT_FALLBACK_DURATION_MS;
  }
  return { departUtcMs, arriveUtcMs };
}

/**
 * Pick the next chronological flight or train across the entire trip by UTC timestamp,
 * independent of which city tab is currently selected.
 */
export function selectNextTransit(input: {
  viewer?: Viewer;
  flights: Flight[];
  trains?: Train[];
  now?: Date | number | string;
}): NextTransitSelection | null {
  const nowMs =
    input.now instanceof Date
      ? input.now.getTime()
      : typeof input.now === "number"
        ? input.now
        : typeof input.now === "string"
          ? Date.parse(input.now)
          : Date.now();

  const sortedFlights = input.flights.filter(row => participates(row, input.viewer)).sort(compareFlightsByDeparture);
  const flightEntries = sortedFlights.map((flight) => ({
    flight,
    ...flightUtcBounds(flight),
  }));

  const findConnecting = (index: number): Flight | null => {
    const cur = flightEntries[index];
    const next = flightEntries[index + 1];
    if (!cur || !next) return null;
    const curConf = cur.flight.confirmation.trim().toUpperCase();
    const nextConf = next.flight.confirmation.trim().toUpperCase();
    if (!curConf || curConf !== nextConf) return null;
    const refMs = cur.arriveUtcMs ?? cur.departUtcMs;
    if (refMs === null || next.departUtcMs === null) return null;
    const layover = next.departUtcMs - refMs;
    return layover >= -60 * 60 * 1000 && layover <= CONNECTION_WINDOW_MS ? next.flight : null;
  };

  type Candidate = {
    sortMs: number;
    selection: NextTransitSelection;
  };

  const candidates: Candidate[] = [];

  for (let i = 0; i < flightEntries.length; i += 1) {
    const entry = flightEntries[i]!;
    if (entry.departUtcMs === null) continue;
    const endMs = entry.arriveUtcMs ?? entry.departUtcMs;
    if (entry.departUtcMs <= nowMs && nowMs < endMs) {
      candidates.push({
        sortMs: entry.departUtcMs,
        selection: {
          kind: "flight",
          flight: entry.flight,
          status: "in_flight",
          label: "In Flight",
          connectingFlight: findConnecting(i),
        },
      });
      break;
    }
    if (entry.departUtcMs >= nowMs) {
      candidates.push({
        sortMs: entry.departUtcMs,
        selection: {
          kind: "flight",
          flight: entry.flight,
          status: "upcoming",
          label: "Next Flight",
          connectingFlight: findConnecting(i),
        },
      });
      break;
    }
  }

  const trains = (input.trains ?? []).filter(row => participates(row, input.viewer)).sort((a, b) => {
    const aKey = `${a.date ?? "9999-99-99"}T${a.departTime ?? "99:99"}`;
    const bKey = `${b.date ?? "9999-99-99"}T${b.departTime ?? "99:99"}`;
    return aKey.localeCompare(bKey) || a.id.localeCompare(b.id);
  });

  for (const train of trains) {
    const { departUtcMs, arriveUtcMs } = trainUtcBounds(train);
    if (departUtcMs === null) continue;
    const endMs = arriveUtcMs ?? departUtcMs;
    if (departUtcMs <= nowMs && nowMs < endMs) {
      candidates.push({
        sortMs: departUtcMs,
        selection: { kind: "train", train, status: "in_transit", label: "In Transit" },
      });
      break;
    }
    if (departUtcMs >= nowMs) {
      candidates.push({
        sortMs: departUtcMs,
        selection: { kind: "train", train, status: "upcoming", label: "Next Train" },
      });
      break;
    }
  }

  if (candidates.length > 0) {
    candidates.sort((a, b) => a.sortMs - b.sortMs);
    return candidates[0]!.selection;
  }

  // Fallback for undated legs only (never mislabel past flights as "Next Flight").
  const undatedFlight = flightEntries.find((entry) => entry.departUtcMs === null)?.flight;
  if (undatedFlight) {
    return {
      kind: "flight",
      flight: undatedFlight,
      status: "undated",
      label: "Flight",
      connectingFlight: null,
    };
  }
  const undatedTrain = trains.find((train) => !train.date);
  if (undatedTrain) {
    return { kind: "train", train: undatedTrain, status: "undated", label: "Train" };
  }
  return null;
}
