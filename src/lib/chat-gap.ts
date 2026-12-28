import { traveling, type Viewer } from "./flight-people";
import { airportTimeZone, lookupAirport } from "./airports";
import type { City, Idea } from "./contract";
import { addDays, calendarDateInZone, resolveTimeZone } from "./dates";
import { parseFlightPlace, parseFlightWhen, zonedLocalToUtcMs } from "./flight-display";
import { buildJourney, knownEndpoint, type JourneyDay } from "./journey";
import { cityHint, ideaLocation } from "./journey-places";
import { cityMatchesStation, isClockTime, overnightArriveDate, stationCityName } from "./train-display";

type GapOptions = Parameters<typeof buildJourney>[0] & {
  text: string;
  now: Date;
  timeZone?: string;
  facts: readonly { fact: string }[];
  backlog?: readonly Idea[];
  days?: readonly JourneyDay[];
  hasLocation?: boolean;
  viewer?: Viewer;
};

type Stop = {
  kind: "train" | "flight" | "activity" | "checkout" | "checkin";
  label: string;
  date: string;
  time: string;
  zone: string;
  city: string;
  assumed: boolean;
  instant: number;
};

// Limit this additional context to requests for a window, never a routine
// departure lookup, a translation or an instruction to change the plan.
function gapIntent(text: string) {
  if (/^\s*(?:translate|add|save|change|update|remove|delete|schedule|move)\b/i.test(text)) return false;
  return /\b(?:before|until|till|ahead of|while (?:we )?wait\w* for)\b.{0,55}\b(?:train|shinkansen|flight|departure|check[ -]?(?:in|out)|reservation|booking|appointment|activity|event)\b/i.test(text) ||
    /\b(?:time to kill|free time|spare time|time (?:do we have|is left) (?:between|before)|fit in before|gap in (?:our|my|the) (?:day|plan|schedule))\b/i.test(text) ||
    /(?:電車|列車|新幹線|飛行機|出発|予約).{0,12}(?:まで|前に)|空き時間/.test(text);
}

function clean(value: string) {
  return value.replace(/\s+/g, " ").trim().slice(0, 72);
}

function localInstant(date: string, time: string | null, zone: string) {
  if (!time || !isClockTime(time)) return null;
  try {
    const ms = zonedLocalToUtcMs(date, time, zone);
    if (ms == null) return null;
    // Do not invent an exact gap for a missing or repeated DST clock.
    const before = zonedLocalToUtcMs(addDays(date, -1), time, zone);
    const after = zonedLocalToUtcMs(addDays(date, 1), time, zone);
    if (before == null || after == null || after - before !== 2 * 86_400_000) return null;
    return ms;
  } catch {
    return null;
  }
}

function savedOptions(backlog: readonly Idea[], cities: City[], city: string, facts: GapOptions["facts"]) {
  if (!city) return [];
  // A preference match is a ranking hint, not proof of fit, availability
  // or dietary safety. Do not rank a negative preference as a positive.
  const words = (s: string) => s.toLowerCase().normalize("NFKD").replace(/\p{M}/gu, "")
    .replace(/\b(?:cafes?|espresso)\b/g, "coffee").match(/[\p{L}\p{N}]{3,}/gu) ?? [];
  const positive = new Set<string>(), negative = new Set<string>();
  for (const { fact } of facts) {
    const target = /\b(?:avoid|no|not|never|dislike|skip|without|don't|allerg\w*)\b/i.test(fact) ? negative : positive;
    for (const word of words(fact)) target.add(word);
  }
  return backlog.flatMap(idea => {
    if (idea.category === "travel" || idea.needsTypeReview || idea.isSample) return [];
    const area = ideaLocation(idea, cities).label;
    if (stationCityName(area) !== stationCityName(city)) return [];
    const keywords = words(idea.title + " " + idea.category);
    if (keywords.some(word => negative.has(word))) return [];
    const match = keywords.some(word => positive.has(word));
    return [{ label: clean(idea.title) + (idea.area ? " (" + clean(idea.area) + ")" : ""), match, score: idea.score }];
  }).sort((a, b) => Number(b.match) - Number(a.match) || b.score - a.score).slice(0, 3).map(row => row.label);
}

export function gapContext(opts: GapOptions): string {
  const { text, now, cities } = opts;
  if (!gapIntent(text) || !Number.isFinite(now.getTime())) return "";
  const { days, backlog } = opts.days && opts.backlog ? { days: opts.days, backlog: opts.backlog } : buildJourney(opts);
  const device = resolveTimeZone(opts.timeZone);
  const trainFallback = (opts.trip.destinationCountry ?? "JP") === "JP" ? "Asia/Tokyo" : device;
  const today = calendarDateInZone(device, now);
  const stops: Stop[] = [];
  const unknown: { kind: Stop["kind"]; date: string }[] = [];
  const past = addDays(today, -2);
  let arrival = 0;
  const zoneFor = (city: string) => cities.find(c => c.name === city)?.timeZone;
  for (const { date, items } of days) {
    // Include either side of the date line. No past ride becomes a new
    // departure merely because its arrival appears in today's journey.
    if (date < past) continue;
    for (const item of items) {
      function stop(kind: Stop["kind"], label: string, time: string | null, city: string, zone?: string) {
        const local = zone || (kind === "train" ? trainFallback : device);
        const instant = localInstant(date, time, local);
        if (instant == null || !time) {
          if (date >= today) unknown.push({ kind, date });
          return;
        }
        if (instant > now.getTime()) stops.push({ kind, label: clean(label), date, time, zone: local, city, assumed: !zone, instant });
        return instant;
      }
      if (item.kind === "train" || item.kind === "flight") {
        if (item.arrival || !traveling(item.kind === "train" ? item.train.travelers : item.flight.travelers, opts.viewer)) continue;
        const [from, to, leave, end] = item.kind === "train"
          ? [item.train.origin, item.train.destination, item.train.departTime, {
              date: item.train.arriveDate ?? overnightArriveDate(item.train.date, item.train.departTime, item.train.arriveTime),
              time: item.train.arriveTime,
            }] as const
          : [item.flight.fromPlace, item.flight.toPlace, parseFlightWhen(item.flight.departAt).time,
              parseFlightWhen(item.flight.arriveAt)] as const;
        const cityAt = (place: string) => {
          if (item.kind === "train") return cities.find(c => cityMatchesStation(c, place))?.name || stationCityName(place);
          const { city, code } = parseFlightPlace(place);
          return cityHint(city, cities) || lookupAirport(code)?.city || "";
        };
        const zoneAt = (place: string) => (item.kind === "flight" && airportTimeZone(parseFlightPlace(place).code)) || zoneFor(cityAt(place));
        const departed = stop(item.kind, item.label + " from " + from, knownEndpoint(from) ? leave : null, cityAt(from), zoneAt(from));
        if (departed == null || departed > now.getTime()) continue;
        const at = end.date && localInstant(end.date, end.time, zoneAt(to) || (item.kind === "train" ? trainFallback : device));
        if (at && at > now.getTime()) arrival = Math.max(arrival, at);
      } else if (item.kind === "hotel" && (item.phase === "out" || item.phase === "in")) {
        stop(item.phase === "out" ? "checkout" : "checkin", item.label, item.time, item.city, zoneFor(item.city));
      } else if (item.kind === "idea" && item.time) {
        const city = cities.find(c => c.id === item.idea.cityId)?.name || ideaLocation(item.idea, cities).label;
        stop("activity", item.label, item.time, city, zoneFor(city));
      }
    }
  }

  stops.sort((a, b) => a.instant - b.instant);
  const wanted = /\b(?:train|shinkansen)\b|電車|列車|新幹線/i.test(text) ? "train" :
    /\bflight\b|飛行機/i.test(text) ? "flight" : /check[ -]?out/i.test(text) ? "checkout" :
    /check[ -]?in/i.test(text) ? "checkin" : null;
  const target = stops.find(s => wanted ? s.kind === wanted : s.kind !== "checkin");
  if (!target || unknown.some(u => u.kind === target.kind && u.date <= target.date)) {
    return "No unambiguous upcoming " + (wanted || "fixed stop") + " time. Confirm the local date, clock and place before estimating a gap.";
  }
  const describe = (s: Stop) => s.kind + " " + s.label + " " + s.date + " " + s.time + " " + s.zone + (s.assumed ? " (assumed, verify)" : "");
  const lines = ["Next " + describe(target) + "."];
  const first = stops.find(s => s.instant < target.instant && s.kind !== "checkin") || target;
  if (unknown.some(u => u.date <= first.date && u.kind !== "checkin")) lines.push("Other booking times are missing. Confirm before making plans.");
  if (first !== target) lines.push("Earlier commitment: " + describe(first) + ".");
  if (target.kind === "checkin") lines.push("Check-in may be an opening time, not a deadline.");
  const start = Math.max(now.getTime(), arrival);
  if (arrival) lines.push("In transit per schedule. Count only from the scheduled arrival.");
  const minutes = Math.floor((first.instant - start) / 60000);
  if (minutes <= 0 || stops.some(s => s !== first && s.instant === first.instant && s.kind !== "checkin")) return lines.join(" ") + " No reliable free interval. Check the conflict.";
  if (minutes > 1440) return lines.join(" ") + " More than a day away. Clarify the intended starting time.";
  lines.push(minutes + " min maximum before transit and buffer. Confirm travel both ways, boarding margin and opening hours. Feasibility unknown.");
  if (minutes < 30) lines.push("Avoid a detour.");
  else {
    const options = savedOptions(backlog, cities, first.city, opts.facts);
    if (options.length) lines.push("Saved in the same city, check Trip Preferences: " + options.join(" / ") + ".");
  }
  if (!opts.hasLocation) lines.push("Starting point unknown.");
  if (/\b(?:rain\w*|weather|forecast|outdoors?|snow\w*)\b|雨|天気/i.test(text)) lines.push("Check read_weather if conditions affect the choice.");
  return lines.join(" ");
}
