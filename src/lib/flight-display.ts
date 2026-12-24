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

const CITY_TO_CODE = uniqueCityCodes(AIRPORT_CITIES);

const AIRPORT_TZ: Record<string, string> = {
  CTS: "Asia/Tokyo",
  FUK: "Asia/Tokyo",
  HND: "Asia/Tokyo",
  ITM: "Asia/Tokyo",
  KIX: "Asia/Tokyo",
  NGO: "Asia/Tokyo",
  NRT: "Asia/Tokyo",
  OKA: "Asia/Tokyo",
  SDJ: "Asia/Tokyo",
  HIJ: "Asia/Tokyo",
  KOJ: "Asia/Tokyo",
  PHX: "America/Phoenix",
  LAX: "America/Los_Angeles",
  SFO: "America/Los_Angeles",
  SEA: "America/Los_Angeles",
  DEN: "America/Denver",
  ORD: "America/Chicago",
  JFK: "America/New_York",
  EWR: "America/New_York",
  DFW: "America/Chicago",
  IAH: "America/Chicago",
  LAS: "America/Los_Angeles",
  SAN: "America/Los_Angeles",
  PDX: "America/Los_Angeles",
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

function uniqueCityCodes(airports: Record<string, string>): Record<string, string> {
  const counts = new Map<string, number>();
  for (const city of Object.values(airports)) {
    const key = city.toLowerCase();
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  const unique: Record<string, string> = {};
  for (const [code, city] of Object.entries(airports)) {
    if ((counts.get(city.toLowerCase()) ?? 0) === 1) unique[city.toLowerCase()] = code;
  }
  return unique;
}

export function airportCity(code: string): string {
  return AIRPORT_CITIES[code.trim().toUpperCase()] ?? "";
}

function displayCity(code: string, city: string): string {
  const known = airportCity(code);
  const trimmed = city.replace(/\s+/g, " ").trim();
  if (!trimmed) return known;
  if (!known) return trimmed;
  const lower = trimmed.toLowerCase();
  const knownLower = known.toLowerCase();
  if (lower === knownLower || lower.startsWith(`${knownLower},`) || lower.startsWith(`${knownLower} `)) {
    return known;
  }
  return trimmed;
}

function fromCode(code: string, city: string): FlightPlace {
  const next = code.trim().toUpperCase();
  return { code: next, city: displayCity(next, city) };
}

function recoverFromCityName(text: string): FlightPlace | null {
  const lower = text.toLowerCase();
  const cities = Object.keys(CITY_TO_CODE).sort((a, b) => b.length - a.length);
  for (const city of cities) {
    if (lower === city || lower.startsWith(`${city},`) || lower.startsWith(`${city} `)) {
      return fromCode(CITY_TO_CODE[city]!, text);
    }
  }
  return null;
}

/** Split a saved From/To value into an airport code and a city name. */
export function parseFlightPlace(raw: string | null | undefined): FlightPlace {
  const text = (raw ?? "").trim();
  if (!text) return { code: "", city: "" };

  const paren = /^(.*?)\s*\(([A-Za-z]{3})\)\s*$/.exec(text);
  if (paren) {
    return fromCode(paren[2]!, paren[1]!.trim());
  }

  if (/^[A-Za-z]{3}$/.test(text)) {
    return fromCode(text, "");
  }

  const recovered = recoverFromCityName(text);
  const leading = /^([A-Za-z]{3})(?:[\s,/|-]+(.+))$/.exec(text);
  if (leading) {
    const token = leading[1]!;
    const code = token.toUpperCase();
    const rest = (leading[2] ?? "").trim();
    const known = airportCity(code);
    const restMatchesKnown = Boolean(known) && rest.toLowerCase().startsWith(known.toLowerCase());
    if (known && restMatchesKnown) return fromCode(code, rest);
    if (token === code && known && !recovered) return fromCode(code, rest);
  }

  if (recovered) return recovered;

  const trailing = /^(.*?)\s+([A-Za-z]{3})$/.exec(text);
  if (trailing && airportCity(trailing[2]!.toUpperCase())) {
    return fromCode(trailing[2]!, trailing[1]!.trim());
  }

  if (leading && leading[1] === leading[1]!.toUpperCase()) {
    return fromCode(leading[1]!, (leading[2] ?? "").trim());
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

function zonedLocalToUtcMs(date: string, time: string, timeZone: string): number | null {
  const utcGuess = Date.parse(`${date}T${time}:00Z`);
  if (Number.isNaN(utcGuess)) return null;
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(new Date(utcGuess));
  const read = (type: Intl.DateTimeFormatPartTypes) => Number(parts.find((part) => part.type === type)?.value ?? "0");
  const asIfUtc = Date.UTC(read("year"), read("month") - 1, read("day"), read("hour"), read("minute"), read("second"));
  return utcGuess - (asIfUtc - utcGuess);
}

function flightDepartSortKey(flight: { departAt: string | null; fromPlace?: string }): string {
  const when = parseFlightWhen(flight.departAt);
  const zone = AIRPORT_TZ[parseFlightPlace(flight.fromPlace).code];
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

function normalizeFlightNumber(value: string | null | undefined): string {
  const digits = (value ?? "").replace(/\D/g, "");
  return digits || (value ?? "").replace(/[\s-]+/g, "").toUpperCase();
}

/** Same booked segment, even when From/To were saved in different city-string styles. */
export function sameFlightBooking(
  a: { flightNumber?: string | null; fromPlace: string; toPlace: string; departAt?: string | null; confirmation?: string | null },
  b: { flightNumber?: string | null; fromPlace: string; toPlace: string; departAt?: string | null; confirmation?: string | null },
): boolean {
  const aNum = normalizeFlightNumber(a.flightNumber);
  const bNum = normalizeFlightNumber(b.flightNumber);
  if (aNum && bNum && aNum === bNum) {
    const aDate = parseFlightWhen(a.departAt).date;
    const bDate = parseFlightWhen(b.departAt).date;
    if (aDate && bDate) return aDate === bDate;
    const aConfirm = (a.confirmation ?? "").trim().toUpperCase();
    const bConfirm = (b.confirmation ?? "").trim().toUpperCase();
    if (aConfirm && bConfirm && aConfirm === bConfirm) return true;
  }
  return a.fromPlace === b.fromPlace && a.toPlace === b.toPlace && aNum === bNum;
}
