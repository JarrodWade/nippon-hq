import type { Mode } from "@/lib/destination";
import { airportTimeZone } from "./airports";
import type { City } from "./contract";
import { addDays, isCalendarDate } from "./dates";
import { parseFlightPlace, parseFlightWhen, zonedLocalToUtcMs } from "./flight-display";
import type { JourneyItem } from "./journey";
import { cityHint, ideaLocation, travelRoute } from "./journey-places";
import { cityMatchesStation, isClockTime } from "./train-display";

function zoneAt(item: JourneyItem, entering: boolean, cities: City[]) {
  if (item.kind === "flight") {
    return airportTimeZone(parseFlightPlace(entering ? item.flight.fromPlace : item.flight.toPlace).code);
  }
  if (item.kind === "train") {
    const station = entering ? item.train.origin : item.train.destination;
    return cities.find(city => cityMatchesStation(city, station))?.timeZone;
  }
  if (item.kind === "idea") {
    const route = travelRoute(item.idea);
    if (route) {
      // Departure time belongs to the origin. No arrival time can be inferred from it.
      if (!entering) return null;
      const label = cityHint(route.from, cities);
      return cities.find(c => c.name === label)?.timeZone;
    }
    const saved = cities.find(c => c.id === item.idea.cityId);
    if (saved) return saved.timeZone;
  }
  const name = item.kind === "hotel" ? item.city : ideaLocation(item.idea, cities).label;
  return cities.find(city => city.name === name)?.timeZone;
}

export function japanTransfer(from: JourneyItem, to: JourneyItem, cities: City[], mode: Mode = "transit", country = "JP") {
  const zones = [zoneAt(from, false, cities), zoneAt(to, true, cities)];
  return mode === "transit" && (country === "JP" || zones.includes("Asia/Tokyo")) &&
    zones.every(zone => !zone || zone === "Asia/Tokyo");
}

export function arrivalBound(from: JourneyItem) {
  const earliest = from.kind === "flight" ? parseFlightWhen(from.flight.arriveAt).time :
    from.kind === "train" ? from.train.arriveTime : from.kind === "idea" ? from.idea.startTime : null;
  return earliest && isClockTime(earliest) ? earliest : null;
}

// Use actual endpoint clocks. A card's sort time can be an arrival fallback,
// and a hotel's check-in time is not an arrival deadline.
export function transferWindow(from: JourneyItem, to: JourneyItem, date: string, tomorrow: boolean, cities: City[], mode: Mode = "transit") {
  if (to.kind === "hotel" || ((to.kind === "train" || to.kind === "flight") && to.arrival)) return null;
  const target = to.kind === "flight" ? parseFlightWhen(to.flight.departAt).time :
    to.kind === "train" ? to.train.departTime : to.idea.startTime;
  if (!target || !isClockTime(target)) return null;

  if (from.kind === "idea" && travelRoute(from.idea) && mode === "driving") return null;
  const earliest = arrivalBound(from);
  if ((from.kind === "flight" || from.kind === "train") && !isClockTime(earliest)) return null;
  const startZone = zoneAt(from, false, cities), endZone = zoneAt(to, true, cities);
  const crossing = startZone && endZone && startZone !== endZone;
  // Do not offer through-ticket calculations for unrelated flights in different airports.
  if (crossing && mode !== "driving") return null;
  if (from.kind === "flight" && startZone && journeyInstant(date, earliest, startZone, from.flight.arriveAt) == null) return null;
  if (to.kind === "flight" && endZone && journeyInstant(tomorrow ? addDays(date, 1) : date, target, endZone, to.flight.departAt) == null) return null;
  return {
    date, targetDate: tomorrow ? addDays(date, 1) : date, target,
    earliest,
    ...(crossing ? { originZone: startZone } : {}),
    zone: endZone || startZone, confirmClock: !startZone || !endZone,
  };
}

export type TransferWindow = NonNullable<ReturnType<typeof transferWindow>>;

// Wall-clock subtraction is safe only across an unchanged local clock.
// Avoid ambiguous or missing times near daylight-saving transitions.
function stableClock(date: string, zone: string) {
  if (zone === "Asia/Tokyo") return true;
  try {
    const noon = (offset: number) => zonedLocalToUtcMs(addDays(date, offset), "12:00", zone);
    const before = noon(-2), after = noon(1);
    return before != null && after != null && after - before === 3 * 86_400_000;
  } catch {
    return false;
  }
}

export function journeyInstant(date: string | null, time: string | null, zone?: string, raw?: string | null) {
  if (!date || !time || !zone || !isCalendarDate(date) || !isClockTime(time)) return null;
  if (zone !== "Asia/Tokyo" && !stableClock(date, zone)) return null;
  const ms = zone === "Asia/Tokyo" ? Date.parse(date + "T" + time + ":00+09:00") : zonedLocalToUtcMs(date, time, zone);
  // A saved offset contradicting the displayed airport clock is not a reliable anchor.
  if (ms !== null && raw && /(?:Z|[+-]\d\d:?\d\d)$/i.test(raw) && Math.floor(Date.parse(raw) / 60000) !== ms / 60000) return null;
  return ms;
}

export function transferMinutes(plan: TransferWindow, confirmed: boolean) {
  if (!plan.earliest || (plan.confirmClock && !confirmed) || (plan.zone && !stableClock(plan.targetDate, plan.zone))) return null;
  if (plan.originZone && plan.zone) {
    const start = journeyInstant(plan.date, plan.earliest, plan.originZone);
    const end = journeyInstant(plan.targetDate, plan.target, plan.zone);
    return start == null || end == null ? null : (end - start) / 60000;
  }
  const start = Date.parse(plan.date + "T" + plan.earliest + ":00Z");
  const end = Date.parse(plan.targetDate + "T" + plan.target + ":00Z");
  return (end - start) / 60000;
}

export function leaveBy(plan: TransferWindow, travel: string, buffer: string, confirmed: boolean) {
  if (plan.confirmClock && !confirmed) return null;
  if (!/^\d{1,4}$/.test(travel) || !/^\d{1,4}$/.test(buffer) || !Number(travel) ||
      Number(travel) + Number(buffer) > 1440) return null;
  if (plan.zone && !stableClock(plan.targetDate, plan.zone)) return "clock";
  if (plan.originZone && plan.zone) {
    const end = journeyInstant(plan.targetDate, plan.target, plan.zone);
    const start = plan.earliest && journeyInstant(plan.date, plan.earliest, plan.originZone);
    if (end == null || (plan.earliest && start == null)) return "clock";
    const leave = end - (Number(travel) + Number(buffer)) * 60000;
    if (typeof start === "number" && leave < start) return "conflict";
    const parts = new Intl.DateTimeFormat("sv-SE", { timeZone: plan.originZone, year:"numeric", month:"2-digit",
      day:"2-digit", hour:"2-digit", minute:"2-digit", hourCycle:"h23" }).formatToParts(leave);
    const get = (key: string) => parts.find(part => part.type === key)!.value;
    const date = [get("year"),get("month"),get("day")].join("-");
    const time = get("hour") + ":" + get("minute");
    return journeyInstant(date, time, plan.originZone) === leave ? { date, time } : "clock";
  }
  // UTC here is just a calendar scale, independent of the viewer's device.
  const deadline = Date.parse(plan.targetDate + "T" + plan.target + ":00Z");
  const leave = new Date(deadline - (Number(travel) + Number(buffer)) * 60_000).toISOString();
  if (plan.earliest && leave.slice(0, 16) < plan.date + "T" + plan.earliest) return "conflict";
  return { date: leave.slice(0, 10), time: leave.slice(11, 16) };
}

// Use the exact adjacent pair, local clocks and Maps endpoints. The database
// retains only a digest, so an old estimate cannot follow a moved stop.
export function transferSignature(from: JourneyItem, to: JourneyItem, date: string, tomorrow: boolean,
  link: string, plan: TransferWindow | null) {
  return JSON.stringify([date, from.key, to.key, tomorrow, link, from.time, arrivalBound(from), to.time, plan]);
}
