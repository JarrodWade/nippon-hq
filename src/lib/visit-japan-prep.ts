import type { City, Flight, Stay } from "./contract";

export const VISIT_JAPAN_WEB_URL = "https://services.digital.go.jp/en/visit-japan-web/";
export const VISIT_JAPAN_PORTAL_URL = "https://vjw-lp.digital.go.jp/en/";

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
    route: string;
    arrivalDate: string | null;
    arrivalAirport: string;
  } | null;
  firstStay: {
    name: string;
    cityName: string | null;
    checkIn: string | null;
    notes: string;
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
const PHONE_REGEX = /(?:\+\d{1,3}[\s-]?(?:\(0\)[\s-]?)?\d{1,4}[\s-]?\d{1,4}[\s-]?\d{3,4}|\b0\d{1,3}[-\s]\d{2,4}[-\s]\d{3,4}\b)/;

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

function extractPhone(notes: string): string | null {
  const match = notes.match(PHONE_REGEX);
  return match ? match[0].trim() : null;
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
    ? {
        airline: chosenFlight.airline,
        flightNumber: chosenFlight.flightNumber,
        route: `${chosenFlight.fromPlace} → ${chosenFlight.toPlace}`,
        arrivalDate: extractDateOnly(chosenFlight.arriveAt ?? chosenFlight.departAt),
        arrivalAirport: chosenFlight.toPlace,
      }
    : null;

  const sortedStays = [...stays].sort((a, b) => compareNullableAsc(a.checkIn, b.checkIn));
  const chosenStay = sortedStays[0] ?? null;
  const firstStay = chosenStay
    ? {
        name: chosenStay.name,
        cityName: cities.find((city) => city.id === chosenStay.cityId)?.name ?? null,
        checkIn: chosenStay.checkIn,
        notes: chosenStay.notes,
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
