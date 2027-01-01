import type { City } from "./contract";
import type { JourneyDay, JourneyItem } from "./journey";

type Hotel = Extract<JourneyItem, { kind: "hotel" }>;

// Journey has already mapped each booking to local calendar dates. A single
// stay may occur more than once on a day (morning, check-in and night).
export function dayHotels(day: JourneyDay) {
  const stays = new Map<string, Hotel>();
  for (const item of day.items) {
    if (item.kind === "hotel") stays.set(item.stay.id, item);
  }
  return [...stays.values()];
}

export function activityDayContext(day: JourneyDay, cities: City[]) {
  const events = dayHotels(day).flatMap(({ stay, city }) => {
    const { checkIn, checkOut } = stay;
    if (checkIn && checkOut && checkOut < checkIn) return [];
    const leaving = checkOut === day.date;
    const arriving = checkIn === day.date;
    const night = checkIn && checkOut && checkIn <= day.date && day.date < checkOut;
    if (!leaving && !arriving && !night) return [];
    const action = leaving ? (arriving ? "Check in/out" : "Check out") : arriving ? "Check in" : "Night";
    return [{ action, city, name: stay.name }];
  });

  const out = events.find(e => e.action === "Check out");
  const into = events.find(e => e.action === "Check in");
  const transfer = events.length === 2 && out && into;
  const multiple = events.length > 1 && !transfer;
  const places = new Set(events.map(e => e.city));
  let place = places.size === 1 ? events[0].city : "";
  if (transfer && out.city && into.city && out.city !== into.city) place = out.city + " → " + into.city;
  if (!events.length) {
    const covering = cities.filter(c => c.startDate && c.endDate && c.startDate <= day.date && day.date <= c.endDate);
    if (covering.length === 1) place = covering[0].name;
  }

  return {
    place: multiple ? "Multiple stays" : place,
    accent: multiple ? "" : into?.city || place,
    details: (transfer ? [out, into] : events).map(e =>
      [e.action, (multiple || !place) && e.city, e.name].filter(Boolean).join(" · ")),
  };
}
