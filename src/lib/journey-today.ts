import { airportTimeZone } from "./airports";
import type { City } from "./contract";
import { calendarDateInZone, resolveTimeZone } from "./dates";
import { parseFlightPlace, parseFlightWhen, zonedLocalToUtcMs } from "./flight-display";
import type { JourneyDay, JourneyItem } from "./journey";

function eventClock(item: JourneyItem, cities: City[], localZone: string) {
  if (item.kind === "flight") {
    const place = item.arrival ? item.flight.toPlace : item.flight.fromPlace;
    const when = item.arrival ? item.flight.arriveAt : item.flight.departAt;
    const zone = airportTimeZone(parseFlightPlace(place).code);
    return { time: zone ? parseFlightWhen(when).time : null, zone };
  }
  if (item.kind === "train") {
    return { time: item.arrival ? item.train.arriveTime : item.train.departTime, zone: "Asia/Tokyo" };
  }
  const cityId = item.kind === "idea" ? item.idea.cityId : item.stay.cityId;
  const cityZone = cities.find(city => city.id === cityId)?.timeZone;
  return { time: item.time, zone: cityZone ? resolveTimeZone(cityZone) : localZone };
}

export function journeyToday(days: JourneyDay[], cities: City[], now: Date, localZone: string) {
  const today = calendarDateInZone(localZone, now);
  if (!days.some(day => day.date === today)) return null;

  let earliest = Infinity;
  let next: { date: string; item: JourneyItem; time: string } | null = null;
  for (const day of days) {
    for (const item of day.items) {
      const { time, zone } = eventClock(item, cities, localZone);
      if (!time) continue;
      const begins = zonedLocalToUtcMs(day.date, time, zone);
      if (begins === null || begins < now.getTime() || begins >= earliest) continue;
      earliest = begins;
      next = { date: day.date, item, time };
    }
  }
  return { today, next };
}
