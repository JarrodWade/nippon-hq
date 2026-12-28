import type { Mode } from "@/lib/destination";
import type { Bootstrap, City, Flight, Idea, Stay, Train } from "./contract";
import { addDays, daysBetween, isCalendarDate } from "./dates";
import { participates, type Viewer } from "./flight-people";
import { flightDayCode } from "./day-items";
import { stationMapsQuery } from "./day-hops";
import { parseFlightPlace, parseFlightWhen } from "./flight-display";
import { cityHint, directions, ideaLocation, mapText, placeId, placeQuery, travelRoute } from "./journey-places";
import { overnightArriveDate } from "./train-display";

type Source = Pick<Bootstrap, "trip" | "cities" | "stays" | "ideas" | "flights" | "trains">;
export type Booking = Flight | Train | Stay;
export type JourneyItem = {
  key: string;
  time: string | null;
  enter: string;
  exit: string;
  label: string;
} & (
  | { kind: "flight"; flight: Flight; arrival: boolean }
  | { kind: "train"; train: Train; arrival: boolean }
  | { kind: "hotel"; stay: Stay; phase: "in" | "out" | "start" | "night"; city: string }
  | { kind: "idea"; idea: Idea }
);
export type JourneyDay = { date: string; items: JourneyItem[] };

export function flexible(item: JourneyItem): item is JourneyItem & { kind: "idea"; time: null } {
  return item.kind === "idea" && !item.time;
}

export function knownEndpoint(place: string) {
  return !/^(?:tbd|unknown|tba|\?+)?$/i.test(place.trim());
}

function transportPoint(place: string, air: boolean) {
  if (!knownEndpoint(place)) return "";
  if (!air) return stationMapsQuery(place);
  const { code } = parseFlightPlace(place);
  return code ? code + " Airport" : place.trim();
}

function hotel(stay: Stay, phase: "in" | "out" | "start" | "night", cities: City[]): JourneyItem {
  const city = cities.find(c => c.id === stay.cityId)?.name || cityHint(mapText(stay.mapUrl) + " " + stay.name, cities);
  const query = placeQuery(stay.name, "", city, stay.mapUrl);
  return {
    kind: "hotel", stay, phase, city, key: `stay:${stay.id}:${phase}`, label: stay.name,
    time: phase === "out" ? stay.checkOutTime : phase === "in" ? stay.checkInTime : null,
    enter: query, exit: query,
  };
}

function sortKey(item: JourneyItem) {
  if (item.time) return item.time;
  if (item.kind === "hotel") return item.phase === "out" ? "" : "z";
  return "x";
}

// A slot starts after a real, stable item, never at a synthetic clock time.
function arrange(items: JourneyItem[]) {
  const anchors = items.filter(i => !flexible(i)).sort((a, b) =>
    sortKey(a).localeCompare(sortKey(b)) || a.key.localeCompare(b.key));
  const keys = new Set(anchors.map(a => a.key));
  const groups = new Map<string, JourneyItem[]>();
  for (const item of items.filter(flexible).sort((a,b) =>
    a.idea.sortOrder - b.idea.sortOrder || a.key.localeCompare(b.key))) {
    const after = item.idea.afterKey;
    const slot = after && (after === "start" || keys.has(after)) ? after : anchors.at(-1)?.key ?? "start";
    const group = groups.get(slot) ?? [];
    group.push(item);
    groups.set(slot, group);
  }
  return [...(groups.get("start") ?? []), ...anchors.flatMap(a => [a, ...(groups.get(a.key) ?? [])])];
}

export function personalSchedule<T extends Pick<Source, "stays" | "ideas" | "flights" | "trains">>(source: T, viewer?: Viewer) {
  if (!viewer) return source;
  const mine = (row: Booking | Idea) => participates(row, viewer);
  return { ...source, stays: source.stays.filter(mine), ideas: source.ideas.filter(mine),
    flights: source.flights.filter(mine), trains: source.trains.filter(mine) };
}

export function onJourney(item: JourneyItem, viewer?: Viewer) {
  return participates(item.kind === "hotel" ? item.stay : item.kind === "flight" ? item.flight :
    item.kind === "train" ? item.train : item.idea, viewer);
}

// Apply the viewer before creating dates, review rows, day anchors and transfers.
// Shared consumers (e.g. trip-wide research) can still build the complete plan.
export function buildJourney(source: Source, viewer?: Viewer) {
  const { trip, cities, stays, ideas, flights, trains } = personalSchedule(source, viewer);
  const dates = new Map<string, JourneyItem[]>();
  const review: Booking[] = [];
  const backlog: Idea[] = [];
  function add(date?: string | null, item?: JourneyItem) {
    if (!date || !isCalendarDate(date)) return;
    if (!dates.has(date)) dates.set(date, []);
    if (item) dates.get(date)!.push(item);
  }
  add(trip.startDate);
  add(trip.endDate);
  if (!trip.startDate) for (const city of cities) {
    add(city.startDate);
    add(city.endDate);
  }
  for (const stay of stays) {
    if (!stay.checkIn || !stay.checkOut) review.push(stay);
    add(stay.checkIn, hotel(stay, "in", cities));
    add(stay.checkOut, hotel(stay, "out", cities));
  }
  // Render a booked leg once. Across midnight the second day gets an arrival
  // marker, with no routable endpoints between departure and arrival.
  for (const leg of [...flights, ...trains]) {
    const flight = "departAt" in leg;
    const depart = flight ? parseFlightWhen(leg.departAt) : { date: leg.date, time: leg.departTime };
    const arrive = flight ? parseFlightWhen(leg.arriveAt) : {
      date: leg.arriveDate ?? overnightArriveDate(leg.date, leg.departTime, leg.arriveTime), time: leg.arriveTime,
    };
    const from = transportPoint(flight ? leg.fromPlace : leg.origin, flight);
    const to = transportPoint(flight ? leg.toPlace : leg.destination, flight);
    const label = flight ? flightDayCode(leg) : [leg.trainName, leg.trainNumber].filter(Boolean).join(" ") || "Train";
    const base = flight ? { kind: "flight" as const, flight: leg } : { kind: "train" as const, train: leg };
    const key = base.kind + ":" + leg.id;
    const sameDay = depart.date === arrive.date;
    if (!from || !to || !isCalendarDate(depart.date ?? "") || !isCalendarDate(arrive.date ?? "")) review.push(leg);
    add(depart.date, { ...base, label, key, arrival: false, time: depart.time || (sameDay && arrive.time) || null,
      enter: from, exit: sameDay ? to : "" });
    if (!sameDay) add(arrive.date, { ...base, label, key: key + ":arrival", arrival: true, time: arrive.time || null,
      enter: "", exit: to });
  }
  for (const idea of ideas) {
    const city = cities.find(c => c.id === idea.cityId);
    const date = idea.scheduledDate ?? (idea.day && city?.startDate ? addDays(city.startDate, idea.day - 1) : null);
    if (!date || !isCalendarDate(date)) {
      backlog.push(idea);
      continue;
    }
    const route = travelRoute(idea);
    const query = placeQuery(idea.title, idea.area, ideaLocation(idea, cities).label, idea.mapUrl);
    add(date, { kind: "idea", idea, key: "idea:" + idea.id, time: idea.startTime, label: idea.title,
      enter: route?.from ?? query, exit: route?.to ?? query });
  }
  const boundaries = [...dates.keys()].sort();
  // A mistyped year must not allocate millions of empty sections.
  for (let i = 1; i < boundaries.length; i++) {
    const gap = daysBetween(boundaries[i-1], boundaries[i]);
    if (gap <= 730) for (let n = 1; n < gap; n++) add(addDays(boundaries[i-1], n));
  }
  const days = [...dates.keys()].sort().map(date => {
    const items = arrange(dates.get(date)!);
    for (const stay of stays) {
      if (!stay.checkIn || !stay.checkOut || stay.checkIn > date || date >= stay.checkOut) continue;
      if (stay.checkIn < date && items.length) items.unshift(hotel(stay, "start", cities));
      const last = items.at(-1);
      if (last?.kind !== "hotel" || last.stay.id !== stay.id) items.push(hotel(stay, "night", cities));
    }
    return { date, items };
  });
  return { days, backlog, review };
}

export function movableRows(day: JourneyDay) {
  return day.items.filter(i => i.kind !== "hotel" || (i.phase !== "start" && i.phase !== "night"));
}

export function placement(day: JourneyDay, id: string, index: number) {
  return planPlacement(day, id, index)?.patch ?? null;
}

// The optimistic rows and persisted ranks come from exactly the same move.
export function planPlacement(day: JourneyDay, id: string, index: number) {
  const rows = movableRows(day);
  const source = rows.findIndex(i => flexible(i) && i.idea.id === id);
  if (source < 0 || index < 0 || index >= rows.length || source === index) return null;
  rows.splice(index, 0, ...rows.splice(source, 1));
  let first = index, last = index;
  while (first && flexible(rows[first - 1])) first--;
  while (last + 1 < rows.length && flexible(rows[last + 1])) last++;
  const patch = {
    scheduledDate: day.date, afterKey: rows[first - 1]?.key ?? "start",
    slotOrder: rows.slice(first, last + 1).filter(flexible).map(i => i.idea.id),
    expectedOrder: day.items.filter(flexible).map(({ idea }) => ({
      id: idea.id, sortOrder: idea.sortOrder, afterKey: idea.afterKey ?? null,
    })),
  };
  // Queue the next move against the same ranks the server will commit.
  for (let i = first; i <= last; i++) {
    const row = rows[i];
    if (!flexible(row)) continue;
    const afterKey = row.idea.id === id ? patch.afterKey : row.idea.afterKey;
    rows[i] = { ...row, idea: { ...row.idea, sortOrder: i - first + 1, afterKey } };
  }
  return { patch, rows };
}

function savedMap(item: JourneyItem) {
  return item.kind === "idea" ? item.idea.mapUrl : item.kind === "hotel" ? item.stay.mapUrl : null;
}

export function connectionLabel(item: JourneyItem, side: "enter" | "exit") {
  if (item.kind === "hotel" || (item.kind === "idea" && !travelRoute(item.idea))) return item.label;
  return item[side];
}

export function connection(a: JourneyItem, b: JourneyItem, mode?: Mode) {
  if (!knownEndpoint(a.exit) || !knownEndpoint(b.enter)) return null;
  const from = savedMap(a), to = savedMap(b);
  const start = placeId(from, a.exit), end = placeId(to, b.enter);
  if (start && end ? start === end : a.exit.trim().toLowerCase() === b.enter.trim().toLowerCase()) return null;
  return directions(b.enter, a.exit, to, from, mode);
}
