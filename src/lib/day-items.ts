import { lookupAirport } from "./airports";
import type { City, Flight, Idea, Stay, Train } from "./contract";
import { parseFlightPlace, parseFlightWhen } from "./flight-display";
import { cityMatchesStation, trainArriveDate, trainsOnDay } from "./train-display";
import { staysOnDay, type DayStay } from "./trip-day";

const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

export type DayStayItem = {
  kind: "stay";
  id: string;
  time: string | null;
  stay: Stay;
  leaving: boolean;
  arriving: boolean;
};

export type DayFlightItem = {
  kind: "flight";
  id: string;
  time: string | null;
  flight: Flight;
  departing: boolean;
};

export type DayTrainItem = {
  kind: "train";
  id: string;
  time: string | null;
  train: Train;
};

export type DayIdeaItem = {
  kind: "idea";
  id: string;
  time: string | null;
  idea: Idea;
};

export type DayItem = DayStayItem | DayFlightItem | DayTrainItem | DayIdeaItem;

function key(value: string): string {
  return value
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .trim()
    .replace(/\s+/g, " ")
    .toLowerCase();
}

function clockOrNull(value: string | null | undefined): string | null {
  const text = (value ?? "").trim();
  return TIME_RE.test(text) ? text : null;
}

/** 15:00 → 3 PM, 18:45 → 6:45 PM. */
export function formatDayClock(value: string | null | undefined): string {
  const time = clockOrNull(value);
  if (!time) return "";
  const hour = Number(time.slice(0, 2));
  const minute = time.slice(3);
  const suffix = hour >= 12 ? "PM" : "AM";
  const hour12 = hour % 12 === 0 ? 12 : hour % 12;
  return minute === "00" ? `${hour12} ${suffix}` : `${hour12}:${minute} ${suffix}`;
}

export function cityMatchesFlightPlace(city: City, place: string): boolean {
  const cityKey = key(city.name);
  if (!cityKey) return false;
  const parsed = parseFlightPlace(place);
  const names = [parsed.city, parsed.code, place].map(key).filter(Boolean);
  if (names.some((name) => name === cityKey || name.includes(cityKey) || cityKey.includes(name))) return true;
  if (!parsed.code) return false;
  const airport = lookupAirport(parsed.code);
  if (!airport) return false;
  const airportCity = key(airport.city);
  const municipality = key(airport.municipality);
  return airportCity === cityKey || municipality === cityKey || airportCity.includes(cityKey) || cityKey.includes(airportCity);
}

function cityCoversDate(city: City, date: string): boolean {
  if (!city.startDate) return false;
  const end = city.endDate ?? city.startDate;
  return city.startDate <= date && date <= end;
}

function flightHitsTripCity(cities: City[], flight: Flight): boolean {
  return cities.some(
    (city) => cityMatchesFlightPlace(city, flight.fromPlace) || cityMatchesFlightPlace(city, flight.toPlace),
  );
}

/** Flights for one city day: departures from that city, arrivals into it, or unmatched flights on a covered date. */
export function flightsOnDay(flights: Flight[], city: City, date: string | null, cities: City[] = []): Flight[] {
  if (!date) return [];
  const tripCities = cities.length > 0 ? cities : [city];
  return flights.filter((flight) => {
    const departDay = parseFlightWhen(flight.departAt).date;
    const arriveDay = parseFlightWhen(flight.arriveAt).date;
    const originHit = cityMatchesFlightPlace(city, flight.fromPlace) && departDay === date;
    const destHit = cityMatchesFlightPlace(city, flight.toPlace) && arriveDay === date;
    if (originHit || destHit) return true;
    const unmatched = !flightHitsTripCity(tripCities, flight);
    return unmatched && cityCoversDate(city, date) && (departDay === date || arriveDay === date);
  });
}

function stayDayTime(entry: DayStay): string | null {
  if (entry.leaving && !entry.arriving) return clockOrNull(entry.stay.checkOutTime);
  if (entry.arriving) return clockOrNull(entry.stay.checkInTime);
  return null;
}

function flightDayTime(flight: Flight, city: City, date: string): string | null {
  const depart = parseFlightWhen(flight.departAt);
  const arrive = parseFlightWhen(flight.arriveAt);
  if (cityMatchesFlightPlace(city, flight.fromPlace) && depart.date === date) return clockOrNull(depart.time);
  if (cityMatchesFlightPlace(city, flight.toPlace) && arrive.date === date) return clockOrNull(arrive.time);
  return clockOrNull(depart.time) ?? clockOrNull(arrive.time);
}

function trainDayTime(train: Train, city: City, date: string): string | null {
  if (cityMatchesStation(city, train.origin) && train.date === date) return clockOrNull(train.departTime);
  if (cityMatchesStation(city, train.destination) && trainArriveDate(train) === date) {
    return clockOrNull(train.arriveTime) ?? clockOrNull(train.departTime);
  }
  return clockOrNull(train.departTime) ?? clockOrNull(train.arriveTime);
}

function kindOrder(item: DayItem): number {
  if (item.kind === "stay" && item.leaving && !item.arriving) return 0;
  if (item.kind === "stay" && item.arriving) return 1;
  if (item.kind === "flight") return 2;
  if (item.kind === "train") return 3;
  if (item.kind === "idea") return 4;
  return 5;
}

function ideaOrder(item: DayItem): number {
  return item.kind === "idea" ? item.idea.sortOrder : 0;
}

export function sortDayItems(items: DayItem[]): DayItem[] {
  return [...items].sort((a, b) => {
    if (a.time && b.time && a.time !== b.time) return a.time.localeCompare(b.time);
    if (a.time && !b.time) return -1;
    if (!a.time && b.time) return 1;
    return kindOrder(a) - kindOrder(b) || ideaOrder(a) - ideaOrder(b) || a.id.localeCompare(b.id);
  });
}

export function dayItems(input: {
  stays: Stay[];
  flights: Flight[];
  trains: Train[];
  ideas: Idea[];
  city: City;
  date: string | null;
  cities?: City[];
}): DayItem[] {
  const cities = input.cities ?? [input.city];
  const items: DayItem[] = [];

  for (const entry of staysOnDay(input.stays, input.city.id, input.date)) {
    items.push({
      kind: "stay",
      id: `stay:${entry.stay.id}:${entry.leaving ? "out" : entry.arriving ? "in" : "stay"}`,
      time: stayDayTime(entry),
      stay: entry.stay,
      leaving: entry.leaving,
      arriving: entry.arriving,
    });
  }

  if (input.date) {
    for (const flight of flightsOnDay(input.flights, input.city, input.date, cities)) {
      const departing =
        cityMatchesFlightPlace(input.city, flight.fromPlace) && parseFlightWhen(flight.departAt).date === input.date;
      items.push({
        kind: "flight",
        id: `flight:${flight.id}`,
        time: flightDayTime(flight, input.city, input.date),
        flight,
        departing,
      });
    }

    for (const train of trainsOnDay(input.trains, input.city, input.date, cities)) {
      items.push({
        kind: "train",
        id: `train:${train.id}`,
        time: trainDayTime(train, input.city, input.date),
        train,
      });
    }
  }

  for (const idea of input.ideas) {
    items.push({
      kind: "idea",
      id: `idea:${idea.id}`,
      time: clockOrNull(idea.startTime),
      idea,
    });
  }

  return sortDayItems(items);
}

export function formatDayTrainLeg(
  train: Pick<Train, "origin" | "destination" | "departTime" | "arriveTime" | "seat" | "trainName" | "trainNumber">,
): { title: string; detail: string } {
  const name = [train.trainName, train.trainNumber].filter((part) => part.trim()).join(" ");
  const route = `${train.origin} to ${train.destination}`;
  const depart = formatDayClock(train.departTime);
  const arrive = formatDayClock(train.arriveTime);
  const times = depart && arrive ? `${depart} → ${arrive}` : depart || arrive;
  const seat = train.seat.trim() ? `Seat ${train.seat.trim()}` : "";
  return {
    title: [name, route].filter(Boolean).join(" · "),
    detail: [times, seat].filter(Boolean).join(" · "),
  };
}

export function flightDayAirport(flight: Flight, departing: boolean): string {
  const place = parseFlightPlace(departing ? flight.fromPlace : flight.toPlace);
  return place.code || place.city || (departing ? flight.fromPlace : flight.toPlace);
}

export function flightDayCode(flight: Flight): string {
  return [flight.airline, flight.flightNumber].filter(Boolean).join(" ") || "Flight";
}

export function collapsedDaySummary(items: DayItem[]): string {
  const hops = items.filter((item) => item.kind === "flight" || item.kind === "train");
  if (hops.length > 0) {
    return hops
      .map((item) =>
        item.kind === "flight"
          ? `${flightDayCode(item.flight)} ${flightDayAirport(item.flight, item.departing)}`
          : `${item.train.origin} to ${item.train.destination}`,
      )
      .join(" · ");
  }
  const stops = items.filter((item) => item.kind === "idea").length;
  if (stops === 0) return "No stops";
  return `${stops} ${stops === 1 ? "stop" : "stops"}`;
}
