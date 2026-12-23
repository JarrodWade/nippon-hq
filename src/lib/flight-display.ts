const AIRPORT_CITIES: Record<string, string> = {
  CTS: "Sapporo",
  FUK: "Fukuoka",
  HND: "Tokyo",
  ITM: "Osaka",
  KIX: "Osaka",
  NGO: "Nagoya",
  NRT: "Tokyo",
  OKA: "Naha",
  SDJ: "Sendai",
  HIJ: "Hiroshima",
  KOJ: "Kagoshima",
  PHX: "Phoenix",
  LAX: "Los Angeles",
  SFO: "San Francisco",
  SEA: "Seattle",
  DEN: "Denver",
  ORD: "Chicago",
  JFK: "New York",
  EWR: "Newark",
  DFW: "Dallas",
  IAH: "Houston",
  LAS: "Las Vegas",
  SAN: "San Diego",
  PDX: "Portland",
};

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

export function airportCity(code: string): string {
  return AIRPORT_CITIES[code.trim().toUpperCase()] ?? "";
}

/** Split a saved From/To value into an airport code and a city name. */
export function parseFlightPlace(raw: string | null | undefined): FlightPlace {
  const text = (raw ?? "").trim();
  if (!text) return { code: "", city: "" };

  const leading = /^([A-Za-z]{3})(?:[\s,/|-]+(.+))?$/.exec(text);
  if (leading) {
    const code = leading[1]!.toUpperCase();
    const rest = (leading[2] ?? "").trim();
    return { code, city: rest || airportCity(code) };
  }

  const paren = /^(.*?)\s*\(([A-Za-z]{3})\)\s*$/.exec(text);
  if (paren) {
    const code = paren[2]!.toUpperCase();
    const city = paren[1]!.trim();
    return { code, city: city || airportCity(code) };
  }

  const trailing = /^(.*?)\s+([A-Za-z]{3})$/.exec(text);
  if (trailing && airportCity(trailing[2]!.toUpperCase())) {
    const code = trailing[2]!.toUpperCase();
    return { code, city: trailing[1]!.trim() || airportCity(code) };
  }

  return { code: "", city: text };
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
