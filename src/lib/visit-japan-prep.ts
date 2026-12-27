import { lookupAirport } from "./airports";
import type { City, Flight, Stay } from "./contract";

export const VISIT_JAPAN_WEB_URL = "https://services.digital.go.jp/en/visit-japan-web/";
export const VISIT_JAPAN_PORTAL_URL = "https://vjw-lp.digital.go.jp/en/";
export const VISIT_JAPAN_LIVE_URL = "https://vjw.digital.go.jp/";

export type VisitJapanQrKind = "entry" | "taxfree";

export type VisitJapanPassSummary = {
  hasEntryQr: boolean;
  hasTaxFreeQr: boolean;
  updatedAt: string | null;
};

export type VisitJapanPrep = {
  arrivalFlight: {
    airline: string;
    flightNumber: string;
    flightNumberDigits: string;
    route: string;
    arrivalDate: string | null;
    arrivalDateDisplay: string | null;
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
] as const;

const JAPAN_CITY_KEYWORDS = [
  "TOKYO",
  "HANEDA",
  "NARITA",
  "OSAKA",
  "KANSAI",
  "SAPPORO",
  "CHITOSE",
  "FUKUOKA",
  "NAGOYA",
  "OKINAWA",
] as const;

const JAPAN_CODE_REGEX = new RegExp(`\\b(?:${JAPAN_AIRPORT_CODES.join("|")})\\b`, "i");
const JAPAN_CITY_REGEX = new RegExp(`\\b(?:${JAPAN_CITY_KEYWORDS.join("|")})\\b`, "i");
const PHONE_REGEX =
  /(?:\+\d{1,3}[\s-]?(?:\(0\)[\s-]?)?\d{1,4}[\s-]?\d{1,4}[\s-]?\d{3,4}|\b0\d{1,3}[-\s]\d{2,4}[-\s]\d{3,4}\b)/;
const POSTAL_CODE_REGEX = /(?:〒\s*|(?<![\dA-Za-z#-]))(\d{3})[-−ー\s]?(\d{4})(?![\dA-Za-z])/;
const LABELED_ADDRESS_REGEX = /(?:^|\n)\s*(?:address|所在地|住所)\s*[:：\-]\s*(.+)/i;
const STREET_ADDRESS_LINE_REGEX =
  /(?:-ku\b|\bchome\b|丁目|〒\s*\d{3}[-−ー]\d{4}|\b\d{3}-\d{4}\b)/i;

function isJapanDestination(place: string): boolean {
  return JAPAN_CODE_REGEX.test(place) || JAPAN_CITY_REGEX.test(place);
}

function flightSortKey(flight: Flight): string | null {
  return flight.departAt ?? flight.arriveAt ?? null;
}

function compareNullableAsc(a: string | null, b: string | null): number {
  if (a === b) return 0;
  if (a === null) return 1;
  if (b === null) return -1;
  return a.localeCompare(b);
}

function extractDateOnly(value: string | null): string | null {
  if (!value) return null;
  const match = value.match(/^(\d{4}-\d{2}-\d{2})/);
  return match ? match[1]! : null;
}

/** Formats a Japanese 7-digit postal code with no hyphen (e.g. "〒107-0052" -> "1070052"). */
export function formatVjwPostalCode(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const match = raw.match(POSTAL_CODE_REGEX);
  if (!match) return null;
  return `${match[1]}${match[2]}`;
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

/** Extracts digits only from a flight number (e.g. "UA 7945" -> "7945"). */
export function formatVjwFlightNumberDigits(raw: string | null | undefined): string {
  if (!raw) return "";
  return raw.replace(/\D/g, "");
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

/** Resolves a departure place into Visit Japan Web's uppercase city label plus optional IATA code. */
export function resolveEmbarkationPoint(fromPlace: string): { label: string; code: string | null } {
  const cleaned = fromPlace.trim();
  if (!cleaned) return { label: "", code: null };
  const codeMatch = cleaned.match(/(?<![A-Za-z])([A-Za-z]{3})(?![A-Za-z])/);
  if (codeMatch?.[1]) {
    const code = codeMatch[1].toUpperCase();
    const airport = lookupAirport(code);
    if (airport?.city) {
      return { label: airport.city.toUpperCase(), code };
    }
  }
  return { label: cleaned.toUpperCase(), code: null };
}

/** Pulls a street address line from hotel notes when present. */
export function extractAddressFromNotes(notes: string): string | null {
  if (!notes.trim()) return null;
  const labeled = notes.match(LABELED_ADDRESS_REGEX);
  if (labeled?.[1]?.trim()) {
    return labeled[1].trim().slice(0, 200);
  }
  for (const rawLine of notes.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.length < 8) continue;
    if (/^(?:phone|tel|check[\s-]*in|check[\s-]*out|conf(?:irmation)?)\b/i.test(line)) continue;
    if (STREET_ADDRESS_LINE_REGEX.test(line)) {
      return line.replace(/^〒?\s*\d{3}[-−ー]\d{4}\s*/, "").trim().slice(0, 200) || null;
    }
  }
  return null;
}

function extractPhone(notes: string): string | null {
  const match = notes.match(PHONE_REGEX);
  return match ? formatVjwPhone(match[0].trim()) : null;
}

export function extractVisitJapanPrep(
  flights: Flight[],
  stays: Stay[],
  cities: City[],
): VisitJapanPrep {
  const sortedFlights = [...flights].sort((a, b) =>
    compareNullableAsc(flightSortKey(a), flightSortKey(b)),
  );
  const chosenFlight =
    sortedFlights.find((flight) => isJapanDestination(flight.toPlace)) ??
    sortedFlights[0] ??
    null;

  const arrivalFlight = chosenFlight
    ? (() => {
        const arrivalDate = extractDateOnly(chosenFlight.arriveAt ?? chosenFlight.departAt);
        const embarkation = resolveEmbarkationPoint(chosenFlight.fromPlace);
        return {
          airline: chosenFlight.airline,
          flightNumber: chosenFlight.flightNumber,
          flightNumberDigits: formatVjwFlightNumberDigits(chosenFlight.flightNumber),
          route: `${chosenFlight.fromPlace} → ${chosenFlight.toPlace}`,
          arrivalDate,
          arrivalDateDisplay: formatVjwDateDisplay(arrivalDate),
          arrivalAirport: chosenFlight.toPlace,
          embarkationPoint: embarkation.label,
          embarkationCode: embarkation.code,
        };
      })()
    : null;

  const sortedStays = [...stays].sort((a, b) => compareNullableAsc(a.checkIn, b.checkIn));
  const chosenStay = sortedStays[0] ?? null;
  const firstStay = chosenStay
    ? {
        cityId: chosenStay.cityId ?? null,
        name: chosenStay.name,
        nameUpper: chosenStay.name.toUpperCase(),
        cityName: chosenStay.cityId
          ? cities.find((city) => city.id === chosenStay.cityId)?.name ?? null
          : null,
        checkIn: chosenStay.checkIn,
        notes: chosenStay.notes,
        postalCode: formatVjwPostalCode(chosenStay.notes),
        address: extractAddressFromNotes(chosenStay.notes),
        phone: extractPhone(chosenStay.notes),
      }
    : null;

  const totalDays = cities.reduce((sum, city) => sum + city.dayCount, 0);
  const tripDays = totalDays > 0 ? totalDays : null;

  return {
    arrivalFlight,
    firstStay,
    tripDays,
  };
}
