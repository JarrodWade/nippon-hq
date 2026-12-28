import { isJapaneseAirportCity, looksLikeCityPlace, lookupAirport } from "./airports";
import type { City, Flight, Member, Stay } from "./contract";
import { daysBetween, isCalendarDate } from "./dates";
import { parseFlightPlace } from "./flight-display";
import { participates } from "./flight-people";

export const VISIT_JAPAN_WEB_URL = "https://services.digital.go.jp/en/visit-japan-web/";
export const VISIT_JAPAN_PORTAL_URL = "https://vjw-lp.digital.go.jp/en/";
export const VISIT_JAPAN_LIVE_URL = "https://www.vjw.digital.go.jp/";

export type VisitJapanQrKind = "entry" | "taxfree";

export type VisitJapanPassSummary = {
  hasEntryQr: boolean;
  hasTaxFreeQr: boolean;
  updatedAt: string | null;
};

export type VisitJapanPrep = {
  arrivalFlight: {
    airline: string;
    carrierCode: string | null;
    flightNumber: string;
    flightNumberDigits: string;
    route: string;
    arrivalDate: string | null;
    arrivalDateDisplay: string | null;
    isCodeshare: boolean;
    arrivalAirport: string;
    embarkationPoint: string;
    embarkationCode: string | null;
  } | null;
  firstStay: {
    cityId: string | null;
    name: string;
    nameUpper: string;
    cityName: string | null;
    checkIn: string | null;
    notes: string;
    postalCode: string | null;
    address: string | null;
    phone: string | null;
  } | null;
  arrivals: { id: string; label: string }[];
  arrivalId: string | null;
  period: { arrival: string; departure: string; nights: number; calendarDays: number } | null;
  tripDays: number | null;
};

const JAPAN_AIRPORT_CODES = [
  "HND",
  "NRT",
  "KIX",
  "ITM",
  "CTS",
  "FUK",
  "NGO",
  "OKA",
  "KMQ",
  "KOJ",
  "SDJ",
  "HIJ",
  "KIJ",
  "HKD",
  "UKB",
  "NGS",
  "MYJ",
  "TAK",
  "KMJ",
  "OIT",
  "ISG",
  "FSZ",
  "AOJ",
] as const;

const JAPAN_CITY_KEYWORDS = [
  "TOKYO",
  "HANEDA",
  "NARITA",
  "OSAKA",
  "KANSAI",
  "KYOTO",
  "KOBE",
  "SAPPORO",
  "CHITOSE",
  "FUKUOKA",
  "NAGOYA",
  "OKINAWA",
  "NAHA",
  "HIROSHIMA",
  "SENDAI",
  "NAGASAKI",
  "KAGOSHIMA",
  "MATSUYAMA",
  "TAKAMATSU",
  "NIIGATA",
  "HAKODATE",
  "KUMAMOTO",
] as const;

const JAPAN_CODE_REGEX = new RegExp(`\\b(?:${JAPAN_AIRPORT_CODES.join("|")})\\b`, "i");
const JAPAN_CITY_REGEX = new RegExp(`\\b(?:${JAPAN_CITY_KEYWORDS.join("|")})\\b`, "i");

const STRICT_POSTAL_REGEX = /^\s*〒?\s*(\d{3})[-\s]?(\d{4})\s*$/;
const EXPLICIT_POSTAL_SYMBOL_REGEX = /〒\s*(\d{3})[-−ー\s]?(\d{4})(?![\dA-Za-z]|[-−ー]\d)/;
const LABELED_POSTAL_REGEX =
  /(?:postal\s*code|postcode|zip(?:\s*code)?|郵便番号)\s*[:：#\-]?\s*〒?\s*(\d{3})[-−ー\s]?(\d{4})(?![\dA-Za-z]|[-−ー]\d)/i;
const HYPHEN_POSTAL_REGEX = /(?<![\dA-Za-z#\-+])(\d{3})[-−ー](\d{4})(?![\dA-Za-z]|[-−ー]\d)/;
const SKIP_POSTAL_LINE_REGEX =
  /^(?:phone|tel|telephone|fax|call|mobile|conf(?:irmation)?|booking|reservation|ref(?:erence)?|pin|price|total|amount|rate)\b/i;

const LABELED_ADDRESS_REGEX = /(?:^|\n)\s*(?:address|所在地|住所)\s*[:：\-]\s*(.+)/i;
const STREET_ADDRESS_LINE_REGEX =
  /(?:-ku\b|\bch[oō]me\b|\b(?:minato|shinjuku|shibuya|chiyoda|chuo|taito|bunkyo|sumida|koto|shinagawa|meguro|ota|setagaya|nakano|suginami|toshima|kita|arakawa|itabashi|nerima|adachi|katsushika|edogawa)\s+city\b|丁目|〒\s*\d{3}[-−ー]\d{4}|\b\d{3}[-−ー]\d{4}\b)/i;

const SKIP_PHONE_LINE_REGEX =
  /^(?:fax|booking|conf(?:irmation)?|reservation|ref(?:erence)?|order|pin|confirmation\s*#)\b/i;
const LABELED_PHONE_REGEX =
  /(?:phone|tel|telephone|call|連絡先|電話)\s*[:：\-]?\s*(\+?[\d\s\-()]{9,18})/gi;
const JAPAN_PHONE_REGEX =
  /(?:\+81[\s-]?(?:\(0\d{0,3}\)[\s-]?|\d{1,4}[\s-])\d{1,4}[\s-]?\d{3,4}|\b81[-\s]\d{1,4}[-\s]\d{2,4}[-\s]\d{3,4}\b|\(0\d{1,3}\)[\s-]?\d{2,4}[-\s]\d{3,4}|\b0\d{1,3}[-\s]\d{2,4}[-\s]\d{3,4}\b)/g;
const INTL_PHONE_REGEX =
  /\+\d{1,3}[\s-]?(?:\(0\)[\s-]?)?\d{1,4}[\s-]?\d{1,4}[\s-]?\d{3,4}/g;

/** Normalizes text to half-width printable ASCII for Visit Japan Web form fields. */
export function sanitizeVjwAscii(
  raw: string | null | undefined,
  opts?: { uppercase?: boolean },
): string {
  if (!raw) return "";
  let text = raw
    .normalize("NFKC")
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .replace(/[−–—―ー‐‑]/g, "-")
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/\u3012/g, "")
    .replace(/[^\x20-\x7E]/g, "");
  text = text
    .replace(/\s*,\s*/g, ", ")
    .replace(/(?:,\s*){2,}/g, ", ")
    .replace(/\s+/g, " ")
    .replace(/^[\s,-]+|[\s,-]+$/g, "")
    .trim();
  return opts?.uppercase ? text.toUpperCase() : text;
}

function flightRegion(place: string): "Japan" | "abroad" | null {
  const text = place.trim();
  // TBD is itself an airport code, but in a partial booking it is a placeholder.
  if (!text || /^(?:TBD|TBA|unknown|N\/A|\?+)$/i.test(text)) return null;
  const code = text.match(/\(([A-Za-z]{3})\)/)?.[1] ?? parseFlightPlace(text).code;
  const airport = lookupAirport(code);
  if (airport) return airport.country === "JP" ? "Japan" : "abroad";
  if (isJapaneseAirportCity(text) || JAPAN_CODE_REGEX.test(text) || JAPAN_CITY_REGEX.test(text) ||
      /\bJapan\b|日本|成田|羽田|東京|関西|大阪|札幌|新千歳/i.test(text)) return "Japan";
  return looksLikeCityPlace(text) ? "abroad" : null;
}

function compareNullableAsc(a: string | null, b: string | null): number {
  if (a === b) return 0;
  if (a === null) return 1;
  if (b === null) return -1;
  return a.localeCompare(b);
}

// Only call for the Japan endpoint. A floating time is already local.
// Explicit offsets must be converted before comparing days or same-day legs.
function japanTime(raw: string | null): string | null {
  const value = raw?.trim() ?? "";
  if (!isCalendarDate(value.slice(0, 10))) return null;
  if (value.length === 10) return value;
  if (!/^\d{4}-\d{2}-\d{2}[T ](?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?$/i.test(value)) return null;
  const iso = value.replace(" ", "T");
  if (!/(?:Z|[+-]\d{2}:?\d{2})$/i.test(iso)) return iso.slice(0, 16);
  const instant = Date.parse(iso);
  if (!Number.isFinite(instant)) return null;
  // JST is UTC+09 year-round for contemporary Japanese itineraries.
  return new Date(instant + 9 * 3600_000).toISOString().slice(0, 16);
}

function japanVisits(flights: Flight[], me: Member | null, members: Member[]) {
  const crossings = flights.flatMap(flight => {
    if (me && !participates(flight, { me, members: members.length ? members : [me] })) return [];
    const from = flightRegion(flight.fromPlace);
    const to = flightRegion(flight.toPlace);
    if (!from || !to || from === to) return [];
    const entry = to === "Japan";
    const local = japanTime(entry ? flight.arriveAt : flight.departAt);
    // A date-only exit may follow a timed arrival on the same day. Sort
    // after that day's timestamps without assigning a time to the flight.
    const order = local?.length === 10 && !entry ? local + "Z" : local;
    return [{ flight, entry, local, order }];
  }).sort((a, b) => compareNullableAsc(a.order, b.order) || Number(b.entry) - Number(a.entry));
  const incomplete = crossings.some(c => !c.local);
  return crossings.flatMap(({ entry, flight, local }, i) => {
    if (!entry) return [];
    const arrival = local?.slice(0, 10) ?? null;
    const next = crossings[i + 1];
    const departure = next && !next.entry ? next.local?.slice(0, 10) : null;
    // Never bridge a second entry or choose between incompatible exits.
    let ambiguous = incomplete;
    for (const other of crossings.slice(i + 2)) {
      if (other.entry) break;
      if (other.local?.slice(0, 10) !== departure) ambiguous = true;
    }
    const nights = arrival && departure ? daysBetween(arrival, departure) : null;
    const period = !ambiguous && arrival && departure && nights !== null && nights >= 0
      ? { arrival, departure, nights, calendarDays: nights + 1 } : null;
    return [{ flight, arrival, period }];
  });
}

/** Formats an already-isolated Japanese 7-digit postal code with no hyphen (e.g. "〒107-0052" -> "1070052"). */
export function formatVjwPostalCode(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const normalized = raw.normalize("NFKC").replace(/[−–—―ー]/g, "-");
  const match = normalized.match(STRICT_POSTAL_REGEX);
  if (!match) return null;
  if (match[1] === "000") return null;
  return `${match[1]}${match[2]}`;
}

/** Extracts a Japanese 7-digit postal code from unstructured stay notes without matching phones or confirmations. */
export function extractPostalCodeFromNotes(notes: string | null | undefined): string | null {
  if (!notes) return null;
  const normalized = notes.normalize("NFKC");

  const symbolMatch = normalized.match(EXPLICIT_POSTAL_SYMBOL_REGEX);
  if (symbolMatch) {
    const formatted = formatVjwPostalCode(`${symbolMatch[1]}-${symbolMatch[2]}`);
    if (formatted) return formatted;
  }

  const labeledMatch = normalized.match(LABELED_POSTAL_REGEX);
  if (labeledMatch) {
    const formatted = formatVjwPostalCode(`${labeledMatch[1]}-${labeledMatch[2]}`);
    if (formatted) return formatted;
  }

  for (const rawLine of normalized.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || SKIP_POSTAL_LINE_REGEX.test(line)) continue;
    const scrubbed = line
      .replace(
        /(?:\+\d{1,3}[\s-]?)?(?:\(0?\d{1,3}\)[\s-]?|\b0\d{1,3}[-\s])\d{2,4}[-\s]\d{3,4}\b/g,
        " ",
      )
      .replace(/(?:\+|(?<!\d))81[\s-]?\d{1,3}[-\s]\d{3,4}[-\s]\d{3,4}\b/g, " ")
      .replace(/\b\d{3}-\d{3,4}-\d{4}\b/g, " ");
    const match = scrubbed.match(HYPHEN_POSTAL_REGEX);
    if (match) {
      const formatted = formatVjwPostalCode(`${match[1]}-${match[2]}`);
      if (formatted) return formatted;
    }
  }

  return null;
}

/** Formats a phone number as hyphen-free digits for Visit Japan Web (e.g. "03-3401-7111" -> "81334017111"). */
export function formatVjwPhone(raw: string | null | undefined): string | null {
  if (!raw) return null;
  let digits = raw.replace(/\D/g, "");
  if (!digits) return null;
  if (digits.startsWith("810") && digits.length >= 11 && digits.length <= 13) {
    digits = `81${digits.slice(3)}`;
  } else if (digits.startsWith("0") && digits.length >= 9 && digits.length <= 11) {
    digits = `81${digits.slice(1)}`;
  }
  if (digits.length < 8 || digits.length > 15) return null;
  return digits;
}

/** Parses carrier prefix and primary digits-only flight number (handling alphanumeric carriers & codeshares). */
export function parseVjwFlightNumber(
  raw: string | null | undefined,
): { carrierCode: string | null; digits: string } {
  if (!raw) return { carrierCode: null, digits: "" };
  const primary = raw.trim().split(/\s*[/|,]\s*/)[0]?.trim() ?? "";
  if (!primary) return { carrierCode: null, digits: "" };

  const withCarrier = primary.match(/^\s*([A-Z]{2}|[A-Z]\d|\d[A-Z])[\s-]*(\d{1,4})\b/i);
  if (withCarrier?.[1] && withCarrier[2]) {
    return { carrierCode: withCarrier[1].toUpperCase(), digits: withCarrier[2] };
  }

  const digitsOnly = primary.match(/\b(\d{1,4})\b/);
  return { carrierCode: null, digits: digitsOnly?.[1] ?? "" };
}

/** Extracts digits only from a flight number (e.g. "UA 7945" -> "7945", "D7 522" -> "522"). */
export function formatVjwFlightNumberDigits(raw: string | null | undefined): string {
  return parseVjwFlightNumber(raw).digits;
}

/** Formats an ISO calendar date like "2027-02-12" as "Feb 12, 2027" in UTC. */
export function formatVjwDateDisplay(isoDate: string | null | undefined): string | null {
  if (!isoDate) return null;
  const match = isoDate.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!match) return null;
  const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
  if (Number.isNaN(date.getTime())) return null;
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  }).format(date);
}

/** Resolves a departure place into Visit Japan Web's uppercase ASCII city label plus optional IATA code. */
export function resolveEmbarkationPoint(fromPlace: string): { label: string; code: string | null } {
  const cleaned = fromPlace.trim();
  if (!cleaned) return { label: "", code: null };

  // If someone pasted a route like "SFO → NRT", take the origin segment.
  const segment =
    cleaned
      .split(/\s*(?:→|->|=>)\s*/)
      .map((part) => part.trim())
      .find(Boolean) ?? cleaned;

  // Step A: Parenthesized IATA code anywhere (e.g. "Los Angeles (LAX)", "Los Angeles (LAX) Terminal B").
  for (const match of segment.matchAll(/\(([A-Za-z]{3})\)/g)) {
    const candidate = match[1];
    if (!candidate) continue;
    const airport = lookupAirport(candidate);
    if (airport?.city) {
      return {
        label: sanitizeVjwAscii(airport.city, { uppercase: true }),
        code: airport.code,
      };
    }
  }

  // Step B: Standalone 3-letter IATA code (e.g. "LAX", "lax").
  if (/^[A-Za-z]{3}$/.test(segment)) {
    const airport = lookupAirport(segment);
    if (airport?.city) {
      return {
        label: sanitizeVjwAscii(airport.city, { uppercase: true }),
        code: airport.code,
      };
    }
  }

  // Step C: Trailing uppercase 3-letter IATA code (e.g. "Los Angeles LAX", "Los Angeles - LAX").
  const trailing = segment.match(/^(?:.+[\s,-])([A-Z]{3})$/);
  if (trailing?.[1]) {
    const airport = lookupAirport(trailing[1]);
    if (airport?.city) {
      return {
        label: sanitizeVjwAscii(airport.city, { uppercase: true }),
        code: airport.code,
      };
    }
  }

  // Step D: Leading uppercase IATA code only when text is not already a city name ("Los Angeles", "SAN Francisco").
  if (!looksLikeCityPlace(segment)) {
    const leading = segment.match(/^([A-Z]{3})(?:[\s,/|-]+.+)$/);
    if (leading?.[1]) {
      const airport = lookupAirport(leading[1]);
      if (airport?.city) {
        return {
          label: sanitizeVjwAscii(airport.city, { uppercase: true }),
          code: airport.code,
        };
      }
    }
  }

  // Step E: Fallback to city text, stripping a trailing unrecognized (XXX) only if city text precedes it.
  const fallbackCity = segment.replace(/^(.+?)\s*\([A-Za-z]{3}\)\s*$/, "$1").trim() || segment;
  return {
    label: sanitizeVjwAscii(fallbackCity, { uppercase: true }),
    code: null,
  };
}

function cleanNoteAddressLine(raw: string): string | null {
  const withoutMeta = raw
    .replace(/〒?\s*\d{3}[-−ー]\d{4}/g, " ")
    .replace(/,?\s*Japan\s*$/i, "")
    .trim();
  const sanitized = sanitizeVjwAscii(withoutMeta);
  if (!sanitized || !/[A-Za-z0-9]/.test(sanitized)) return null;
  return sanitized.slice(0, 200);
}

/** Pulls a street address line from hotel notes, stripped of postal codes and non-ASCII characters. */
export function extractAddressFromNotes(notes: string): string | null {
  if (!notes.trim()) return null;
  const labeled = notes.match(LABELED_ADDRESS_REGEX);
  if (labeled?.[1]?.trim()) {
    return cleanNoteAddressLine(labeled[1].trim());
  }
  for (const rawLine of notes.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.length < 8) continue;
    if (/^(?:phone|tel|telephone|fax|check[\s-]*in|check[\s-]*out|conf(?:irmation)?)\b/i.test(line)) {
      continue;
    }
    if (STREET_ADDRESS_LINE_REGEX.test(line)) {
      const cleaned = cleanNoteAddressLine(line);
      if (cleaned) return cleaned;
    }
  }
  return null;
}

function extractPhone(notes: string): string | null {
  if (!notes.trim()) return null;
  const jpCandidates: string[] = [];

  for (const rawLine of notes.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || SKIP_PHONE_LINE_REGEX.test(line)) continue;
    const withoutFax = line.replace(/\bfax\s*[:：\-]?\s*\+?[\d\s\-()]{8,20}/gi, " ");

    for (const match of withoutFax.matchAll(LABELED_PHONE_REGEX)) {
      const formatted = formatVjwPhone(match[1]);
      if (formatted?.startsWith("81")) jpCandidates.push(formatted);
    }
    for (const match of withoutFax.matchAll(JAPAN_PHONE_REGEX)) {
      const formatted = formatVjwPhone(match[0]);
      if (formatted?.startsWith("81")) jpCandidates.push(formatted);
    }
    for (const match of withoutFax.matchAll(INTL_PHONE_REGEX)) {
      const formatted = formatVjwPhone(match[0]);
      if (formatted?.startsWith("81")) jpCandidates.push(formatted);
    }
  }

  return jpCandidates[0] ?? null;
}

export function extractVisitJapanPrep(
  flights: Flight[],
  stays: Stay[],
  cities: City[],
  options?: { me?: Member | null; members?: Member[]; arrivalId?: string },
): VisitJapanPrep {
  const visits = japanVisits(flights, options?.me ?? null, options?.members ?? []);
  const selected = visits.find(v => v.flight.id === options?.arrivalId) ?? visits[0];
  const chosenFlight = selected?.flight;
  const period = selected?.period ?? null;
  const arrivalDate = selected?.arrival ?? null;
  const arrivals = visits.map(({ flight, arrival }) => ({
    id: flight.id,
    label: [formatVjwDateDisplay(arrival) ?? "Date unknown", flight.flightNumber, flight.toPlace].filter(Boolean).join(" · "),
  }));

  const arrivalFlight = chosenFlight
    ? (() => {
        const embarkation = resolveEmbarkationPoint(chosenFlight.fromPlace);
        const parsedNumber = parseVjwFlightNumber(chosenFlight.flightNumber);
        const isCodeshare =
          /\//.test(chosenFlight.flightNumber) ||
          /\b(?:codeshare|operated\s+by)\b/i.test(chosenFlight.notes);
        return {
          airline: chosenFlight.airline,
          carrierCode: parsedNumber.carrierCode,
          flightNumber: chosenFlight.flightNumber,
          flightNumberDigits: parsedNumber.digits,
          route: `${chosenFlight.fromPlace} → ${chosenFlight.toPlace}`,
          arrivalDate,
          arrivalDateDisplay: formatVjwDateDisplay(arrivalDate),
          isCodeshare,
          arrivalAirport: chosenFlight.toPlace,
          embarkationPoint: embarkation.label,
          embarkationCode: embarkation.code,
        };
      })()
    : null;

  const stayEntries = stays
    .filter(stay => !options?.me || participates(stay, { me: options.me, members: options.members ?? [options.me] }))
    .map((stay) => {
      const city = stay.cityId ? cities.find((c) => c.id === stay.cityId) ?? null : null;
      return {
        stay,
        city,
        effectiveStart: stay.checkIn ?? city?.startDate ?? null,
        effectiveEnd: stay.checkOut ?? stay.checkIn ?? city?.startDate ?? null,
        cityOrder: city?.sortOrder ?? Number.MAX_SAFE_INTEGER,
      };
    })
    .sort(
      (a, b) =>
        compareNullableAsc(a.effectiveStart, b.effectiveStart) ||
        a.cityOrder - b.cityOrder ||
        a.stay.id.localeCompare(b.stay.id),
    );

  const chosenEntry = arrivalDate
    ? stayEntries.find(({ stay, effectiveStart, effectiveEnd }) =>
        effectiveEnd && (stay.checkOut ? effectiveEnd > arrivalDate : effectiveEnd >= arrivalDate) &&
        (!period || !effectiveStart || effectiveStart <= period.departure))
    : stayEntries[0];

  const firstStay = chosenEntry
    ? {
        cityId: chosenEntry.stay.cityId ?? null,
        name: chosenEntry.stay.name,
        nameUpper: sanitizeVjwAscii(chosenEntry.stay.name, { uppercase: true }) || chosenEntry.stay.name.toUpperCase(),
        cityName: chosenEntry.city?.name ?? null,
        checkIn: chosenEntry.stay.checkIn,
        notes: chosenEntry.stay.notes,
        postalCode: extractPostalCodeFromNotes(chosenEntry.stay.notes),
        address: extractAddressFromNotes(chosenEntry.stay.notes),
        phone: extractPhone(chosenEntry.stay.notes),
      }
    : null;

  // Suggested short-stay count only. Visit Japan Web does not specify
  // endpoint counting. Keep both calendar counts available for review.
  const tripDays = period && period.nights <= 180 ? Math.max(1, period.nights) : null;
  return { arrivalFlight, firstStay, arrivals, arrivalId: chosenFlight?.id ?? null, period, tripDays };
}
