import { passengerIds, proposalService, savedService, serviceMatch, type Service } from "./import-booking";
import type { Bootstrap, ImportItem, TripFolderDocument } from "./contract";
import { daysBetween, isCalendarDate } from "./dates";
import { parseFlightPlace, parseFlightWhen } from "./flight-display";
import { lookupAirport } from "./airports";
import { differentPassenger } from "./import-recommendations";
import { knownEndpoint } from "./journey";
import { cityHint, directions } from "./journey-places";
import { isClockTime, stationCityName } from "./train-display";
import { WAITING_DOCUMENT_MAX } from "./import-itinerary";

// A forwarded booking can contain eight files plus the envelope carrying
// the actual suggestions. Never display just its attachments without it.
export function reviewBatch(waiting: TripFolderDocument[]) {
  const batch: TripFolderDocument[] = [];
  const seen = new Set<string>();
  for (const doc of waiting) {
    if (seen.has(doc.id)) continue;
    const unit = doc.sourceInboundId ? waiting.filter(d => d.sourceInboundId === doc.sourceInboundId) : [doc];
    if (batch.length && batch.length + unit.length > WAITING_DOCUMENT_MAX) break;
    for (const row of unit) {
      batch.push(row);
      seen.add(row.id);
    }
  }
  return batch;
}

export type ReviewEntry = { key: string; docId: string; item: ImportItem };

/** A sibling may have left the waiting folder since this email was extracted. */
export function reviewAttachment(source: TripFolderDocument | undefined, selectedId: string | null | undefined,
  waiting: TripFolderDocument[]) {
  const choices = source?.kind === "email" && source.sourceInboundId
    ? waiting.filter(doc => doc.kind === "file" && doc.status === "waiting" &&
      doc.sourceInboundId === source.sourceInboundId && doc.extractionStatus === "ready")
    : [];
  return { choices, unavailable: Boolean(selectedId && !choices.some(doc => doc.id === selectedId)) };
}

type Context = Partial<Pick<Bootstrap, "trip" | "members">> & Pick<Bootstrap, "flights" | "trains" | "stays" | "ideas" | "cities">;
type Fact = {
  participants?: string[] | null;
  service: Service;
  kind: ImportItem["kind"];
  title: string;
  city?: string | null;
  from?: string | null;
  to?: string | null;
  date?: string | null;
  end?: string | null;
  time?: string | null;
  arrival?: string | null;
  entry?: ReviewEntry;
};

function facts(trip: Context, entries: ReviewEntry[]): Fact[] {
  const roster = (row: { participantIds?: string[] | null; travelers?: string | null }) =>
    row.participantIds === undefined && trip.members && row.travelers && !/^everyone$/i.test(row.travelers)
      ? passengerIds(row.travelers, trip.members) : row.participantIds;
  return [
    ...trip.stays.map(s => ({ service: savedService(s, trip.cities), participants: roster(s),
      kind: "hotel" as const, title: s.name, date: s.checkIn, end: s.checkOut,
      city: trip.cities.find(c => c.id === s.cityId)?.name,
    })),
    ...trip.ideas.map(i => ({ service: savedService(i, trip.cities), participants: roster(i), kind: "idea" as const, title: i.title, city: trip.cities.find(c => c.id === i.cityId)?.name, date: i.scheduledDate, time: i.startTime })),
    ...trip.flights.map(f => ({ service: savedService(f, trip.cities), participants: roster(f),
      kind: "flight" as const, title: f.flightNumber, from: f.fromPlace, to: f.toPlace,
      date: parseFlightWhen(f.departAt).date, time: parseFlightWhen(f.departAt).time,
      end: parseFlightWhen(f.arriveAt).date, arrival: parseFlightWhen(f.arriveAt).time,
    })),
    ...trip.trains.map(t => ({ service: savedService(t, trip.cities), participants: roster(t),
      kind: "train" as const, title: [t.trainName, t.trainNumber].filter(Boolean).join(" "),
      from: t.origin, to: t.destination, date: t.date, time: t.departTime,
      end: t.arriveDate, arrival: t.arriveTime,
    })),
    ...entries.map(entry => {
      const i = entry.item;
      const leg = i.kind === "train" || i.kind === "flight";
      return {
        entry, service: proposalService(i), participants: i.kind === "flight" ? roster(i) : i.participantIds, kind: i.kind, title: i.title, city: i.city, from: i.fromPlace, to: i.toPlace,
        date: leg ? parseFlightWhen(i.departAt).date || (i.kind === "train" ? i.checkIn : null) : i.checkIn,
        end: leg ? parseFlightWhen(i.arriveAt).date : i.checkOut,
        time: leg ? parseFlightWhen(i.departAt).time : i.startTime,
        arrival: leg ? parseFlightWhen(i.arriveAt).time : null,
      };
    }),
  ];
}

function together(...facts: Pick<Fact, "participants">[]) {
  const sets = facts.flatMap(f => f.participants ? [f.participants] : []);
  return !sets.length || sets[0]!.some(id => sets.every(set => set.includes(id)));
}

export type CheckoutSuggestion = { date: string; hotel?: string; reason: string; reviewOnly?: boolean };

function travelCity(leg: Fact, place?: string | null) {
  if (!place || !knownEndpoint(place)) return "";
  return stationCityName(leg.kind === "flight" ? parseFlightPlace(place).city : place);
}

// Ordinary same-day travel may be a day trip. Only an earlier international
// departure with no return contradicts a later hotel check-in on its own.
function departureEvidence(trip: Context, stay: Fact, legs: Fact[], usable: (leg: Fact) => boolean, next?: string) {
  const home = stationCityName(stay.city?.replace(/\s*\(\d+\)$/, "") || cityHint(stay.title, trip.cities));
  if (!home || !knownEndpoint(home)) return;
  const end = trip.trip?.endDate;
  const candidates = legs.filter(f => {
    if (!f.date || !isCalendarDate(f.date) || f.date <= stay.date! || (end && f.date > end) ||
      (next && (f.date >= next || f.kind !== "flight")) ||
      !usable(f) || (f.time && !isClockTime(f.time)) || travelCity(f, f.from) !== home) return false;
    const to = travelCity(f, f.to);
    if (!to || to === home) return false;
    const overnight = f.end && isCalendarDate(f.end) && daysBetween(f.date, f.end) === 1;
    if (f.kind === "flight") {
      if (f.entry && trip.members && differentPassenger(f.entry.item, trip.members)) return false;
      const fromAirport = lookupAirport(parseFlightPlace(f.from).code);
      const toAirport = lookupAirport(parseFlightPlace(f.to).code);
      const international = fromAirport && toAirport && fromAirport.country !== toAirport.country;
      return international || (!next && (f.date === end || overnight));
    }
    // Unrecognized stations can be local stops within the same city.
    const stop = trip.cities.some(c => stationCityName(c.name) === to && c.startDate === (f.end || f.date));
    const intercity = /^(?:tokyo|kyoto|osaka|hakone|fukuoka|hiroshima|sapporo|nagoya|kobe|nara|kanazawa|sendai)$/;
    return stop || ((overnight || f.date === end) && intercity.test(to));
  });
  if (!next && candidates.length !== 1) return;
  return candidates.find(leg => !legs.some(f => {
    const arrival = f.end || f.date;
    return arrival && arrival >= leg.date! && (!next || arrival <= next) &&
      usable(f) && travelCity(f, f.to) === home;
  }));
}

// Derive at review time so changing travelers, removing the next stop or
// correcting a date recalculates the suggestion without rewriting the source.
export function suggestedCheckouts(trip: Context, entries: ReviewEntry[], excluded = new Set<string>(),
  omitted: Record<string, boolean> = {}) {
  const all = facts(trip, entries);
  const hotels = all.filter(f => f.kind === "hotel");
  const stays = hotels.filter(f => f.date && isCalendarDate(f.date))
    .sort((a, b) => a.date!.localeCompare(b.date!));
  const legs = all.filter(f => f.kind === "flight" || f.kind === "train");
  const suggestions = new Map<string, CheckoutSuggestion>();
  const eligible = (f: Fact) => {
    const row = f.entry;
    return (f.kind !== "hotel" || !!f.title.trim()) && f.participants?.length !== 0 &&
      (!row || (!!row.docId && !excluded.has(row.key) && !row.item.yearRequired &&
        !row.item.optionalPlan && !row.item.notes.startsWith("Check original:"))) &&
      (!f.end || (isCalendarDate(f.end) && (f.kind === "hotel" ? f.end > f.date! : f.end >= f.date!)));
  };
  const roster = (f: Fact) => [...(f.participants ?? trip.members?.map(m => m.id) ?? [])].sort().join("|");
  const names = (f: Fact) => f.entry?.item.travelers?.trim().toLowerCase().split(/[,;&\n]|\band\b/)
    .map(name => name.trim()).sort().join("|");
  const sameTravelers = (a: Fact, b: Fact) => roster(a) === roster(b) &&
    (!names(a) || !names(b) || names(a) === names(b));
  const samePlan = (a: Fact, b: Fact) => a === b || (a.entry?.item.proposedStay && b.entry?.item.proposedStay &&
    !a.entry.item.confirmation && !b.entry.item.confirmation && similar(a, b) &&
    a.service.time === b.service.time && a.service.arrival === b.service.arrival &&
    normalized(a.city ?? "") === normalized(b.city ?? "") && roster(a) === roster(b) && names(a) === names(b));
  for (const stay of stays) {
    if (!stay.entry || stay.end || !eligible(stay)) continue;
    const start = stay.date!;
    const usable = (f: Fact) => eligible(f) && !(f.entry && omitted[f.entry.key]) && sameTravelers(stay, f);
    const saved = stay.entry.item.targetId === "new" ? undefined : stays.find(f => !f.entry &&
      f.date === start && f.end && usable(f) && serviceMatch({ ...stay.service, end: f.end }, f.service) === "same");
    if (saved?.end) {
      if (!stays.some(f => f !== saved && !samePlan(f, stay) && f.date === start && together(f, stay))) {
        suggestions.set(stay.entry.key, { date: saved.end, hotel: saved.title,
          reason: `Checkout matches the saved stay at ${saved.title}.` });
      }
      continue;
    }
    // Don't jump past an uncertain, omitted or different group's booking.
    const first = stays.find(f => f.date! > start && together(f, stay));
    const next = first && stays.find(f => samePlan(first, f) && usable(f));
    if (first && (!next || (trip.trip?.endDate && first.date! > trip.trip.endDate))) continue;
    const departure = departureEvidence(trip, stay, legs, usable, next?.date ?? undefined);
    if (next && departure) continue;
    const end = next?.date || departure?.date;
    if (!end || daysBetween(start, end) > 14) continue;
    if (hotels.some(f => (!f.date || !isCalendarDate(f.date)) && f.end && f.end > start &&
      f.end <= end && together(f, stay))) continue;
    if (stays.some(f => !samePlan(f, stay) && (!next || !samePlan(f, next)) && together(f, stay) &&
      (f.date === start || f.date === end || (f.date! < start && f.end && f.end > start)))) continue;
    if (legs.some(f => together(f, stay) &&
      f.date && f.end && f.end > f.date && f.date < end && f.end > start)) continue;
    if (next) suggestions.set(stay.entry.key, { date: end, hotel: next.title,
      reason: `Checkout inferred from check-in at ${next.title}.` });
    else if (departure) suggestions.set(stay.entry.key, { date: end, reviewOnly: true,
      reason: `Check the suggested checkout against the ${departure.kind} from ${departure.from} to ${departure.to}.` });
  }
  return suggestions;
}

function routePoint(place: string | null | undefined, kind: Fact["kind"]) {
  if (!place || !knownEndpoint(place)) return "";
  return (kind === "flight" && parseFlightPlace(place).code) || stationCityName(place);
}

function normalized(value: string) {
  return value.normalize("NFKC").toLowerCase().replace(/[\p{P}\s]+/gu, " ").trim();
}

function similar(a: Fact, b: Fact) {
  if (a.kind === "idea" && b.kind === "idea") {
    if (a.city && b.city && normalized(a.city) !== normalized(b.city)) return false;
    return (!a.date || !b.date || a.date === b.date) && (!a.time || !b.time || a.time === b.time) &&
      !!normalized(a.title) && normalized(a.title) === normalized(b.title);
  }
  if (!a.date || a.date !== b.date || a.kind !== b.kind) return false;
  if (a.kind === "hotel") return normalized(a.title) === normalized(b.title) && a.end === b.end;
  return !!a.from && !!a.to && (!a.time || !b.time || a.time === b.time) &&
    routePoint(a.from, a.kind) === routePoint(b.from, b.kind) &&
    routePoint(a.to, a.kind) === routePoint(b.to, b.kind);
}

export function reviewWarnings(trip: Context, entries: ReviewEntry[]) {
  const all = facts(trip, entries);
  const warnings = new Map<string, string[]>();
  for (const [index, fact] of all.entries()) {
    if (!fact.entry) continue;
    const { item, key, docId } = fact.entry;
    const issues: string[] = [];
    if (item.notes.startsWith("Check original:") &&
        !(item.kind === "flight" && item.notes.startsWith("Check original: confirm passengers"))) issues.push(item.notes);
    if (!docId) issues.push("Choose the original source before saving.");
    const duplicate = all.slice(0, index).find(other => similar(fact, other));
    if (duplicate) {
      if (fact.kind !== "idea" && serviceMatch(fact.service, duplicate.service) === "same" && item.targetId !== "new") {
        issues.push(duplicate.entry ? "Same service in this review. Select both to keep separate bookings together." :
          "Already on this trip. Check the match and travelers before adding another booking.");
      } else issues.push(duplicate.entry ? "Possible duplicate in this review." : "Similar plan already on Journey.");
    }
    if (fact.kind === "hotel") {
      if (!fact.date || !fact.end || fact.end <= fact.date) issues.push("Check both stay dates.");
      else if (all.some(other => other !== fact && together(fact, other) && other.kind === "hotel" && other.date && other.end &&
        other.date < fact.end! && other.end > fact.date! && !similar(fact, other))) {
        issues.push("Another stay covers the same night. Check before saving.");
      }
    }
    if (fact.kind === "flight" || fact.kind === "train") {
      if (fact.date && fact.time && all.some(other => other !== fact && together(fact, other) &&
        (other.kind === "flight" || other.kind === "train") && other.date === fact.date && other.time === fact.time &&
        routePoint(fact.from, fact.kind) === routePoint(other.from, other.kind) && !similar(fact, other))) {
        issues.push("Another departure at this time for the same traveler. Check the route.");
      }
      if (!routePoint(fact.from, fact.kind) || !routePoint(fact.to, fact.kind)) issues.push("Check the missing endpoint.");
      if (!fact.date || !fact.time || !fact.arrival || (fact.kind === "flight" && !fact.end)) {
        issues.push("Check missing local dates or times.");
      }
      if (fact.kind === "train" && !item.trainName && !item.trainNumber && !item.car) {
        issues.push("Confirm this is a rail booking, not an event or directions.");
      }
    }
    if ([fact.date, fact.end].some(d => d && !isCalendarDate(d)) ||
        [fact.time, fact.arrival, item.checkInTime, item.checkOutTime].some(t => t && !isClockTime(t))) {
      issues.push("Check invalid dates or times.");
    }
    if (issues.length) warnings.set(key, issues);
  }
  for (const group of reviewConnections(trip, entries)) {
    if (!group.warning) continue;
    const entry = group.steps.find(step => step.entry?.item.kind === "train")?.entry ??
      group.steps.find(step => step.entry?.item.kind === "flight")?.entry;
    if (entry) warnings.set(entry.key, [...(warnings.get(entry.key) ?? []), group.warning]);
  }
  return warnings;
}

export type ConnectionReview = {
  date: string;
  destination: string;
  steps: { label: string; entry?: ReviewEntry }[];
  warning?: string;
  option?: { label: string; href: string };
};

function destination(stay: Fact) {
  const city = stay.city?.replace(/\s*\(\d+\)$/, "").trim();
  if (/京都|\bky[oō]to\b/i.test(city || stay.title)) return "Kyoto";
  return city || stay.title;
}

const kansai = /\bKIX\b|Kansai(?: International)? Airport|関西(?:国際)?空港|関空|關西機場/i;

// Local review only. Relate explicit facts without feeding private trip data back to the model.
// A possible route is a link, never an item in the save payload.
export function reviewConnections(trip: Context, selected: ReviewEntry[], pending = selected): ConnectionReview[] {
  const all = facts(trip, selected);
  const groups: ConnectionReview[] = [];
  for (const flight of all.filter(f => f.kind === "flight" && f.end && f.to && knownEndpoint(f.to))) {
    const date = flight.end!;
    const hotels = all.filter(s => together(flight, s) && s.kind === "hotel" && s.date === date && s.end && s.end > date);
    if (hotels.length !== 1 || !isCalendarDate(date)) continue;
    const hotel = hotels[0]!;
    const city = destination(hotel);
    const airport = parseFlightPlace(flight.to).code;
    const kix = airport === "KIX" || kansai.test(flight.to!);
    const trains = all.filter(t => together(flight, hotel, t) && t.kind === "train" && t.date === date);
    const rail = trains.filter(t => t.from && t.to &&
      (kix ? kansai.test(t.from) : airport && t.from.toUpperCase().split(/\W+/).includes(airport)) &&
      (stationCityName(t.to) === stationCityName(city) || (city === "Kyoto" && /京都/.test(t.to))));
    // Connecting flights and competing arrivals are not evidence for a specific transfer.
    if (all.some(f => f !== flight && together(flight, hotel, f) && f.kind === "flight" &&
      (f.end === date || (f.date === date && airport && parseFlightPlace(f.from).code === airport)))) continue;
    if (rail.length > 1 || (trains.length && !rail.length)) continue;
    const train = rail[0];
    if (!flight.entry && !hotel.entry && !train?.entry) continue;
    const steps: ConnectionReview["steps"] = [
      { label: [flight.from, flight.to].filter(Boolean).join(" → "), entry: flight.entry },
    ];
    const group: ConnectionReview = { date, destination: city, steps };
    if (train) {
      steps.push({ label: train.title + " · " + train.from + " → " + train.to, entry: train.entry });
      if (flight.arrival && train.time && train.time <= flight.arrival) {
        group.warning = "Rail departure is at or before landing. Check both local times.";
      }
    } else if (!all.some(t => together(flight, hotel, t) && t.kind === "train" && !t.date && kansai.test(t.from ?? "")) &&
        !pending.some(({ item }) => together(flight, hotel, { participants: item.participantIds }) && item.kind === "train" && (!item.departAt || item.departAt.startsWith(date)))) {
      group.option = {
        label: trip.trip?.transportMode === "driving" ? "Driving directions" : trip.trip?.transportMode === "walking" ? "Walking directions" : kix && city === "Kyoto" ? "Explore Haruka to Kyoto" : "Explore onward transit",
        href: directions(hotel.city && !hotel.title.includes(hotel.city) ? hotel.title + " " + hotel.city : hotel.title, airport ? airport + " Airport" : flight.to!, null, null, trip.trip?.transportMode),
      };
    }
    steps.push({ label: hotel.title, entry: hotel.entry });
    groups.push(group);
  }
  return groups.sort((a, b) => a.date.localeCompare(b.date));
}
