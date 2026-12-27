import { newId } from "./ids";
import { observeExtraction, classification } from "./document-audit";
import { after } from "next/server";
import { z } from "zod";
import { lookupAirport } from "./airports";
import { cityLabel, findCity, mentionedCity } from "./city-match";
import {
  ideaCategorySchema,
  type City,
  type ImportItem,
  type Member,
  type TripFolderDocument,
} from "./contract";
import {
  normalizeImportDate,
  parseLabeledStayDates,
  parseNoteDate,
  tripDateContext,
  type ImportDateContext,
} from "./dates";
import { categoryForImportItems } from "./document-category";
import { BOOKING_TEXT_MAX, prepareBookingDocumentText, type PreparedBookingText } from "./document-text";
import { parseFlightPlace } from "./flight-display";
import { assignedNames, formatTravelers } from "./flight-people";
import { LLM_LIMIT_MESSAGE, reserveLlmCall } from "./llm-budget";
import { extractPdfTextAsync } from "./pdf-text";
import { getTrip, listCities } from "./plan";
import { getImage, listMembers, llmConfigured } from "./store";
import { overnightArriveDate } from "./train-display";
import {
  EVENT_TICKET_RE,
  hasExplicitRailSignal,
  looksLikeEventTicket,
  looksLikeTrainTicket,
  parseTrainTicket,
  trainDateFromWhen,
  trainTimeFromWhen,
} from "./train-import";
import { currentTripId, runWithTrip, type TripScope } from "./trip-context";
import {
  claimDocumentForExtraction,
  getTripDocument,
  listDocumentsNeedingExtraction,
  listTripDocuments,
  saveDocumentExtraction,
  type ExtractionMeta,
} from "./trip-documents";
import { deleteXaiFile, uploadXaiFile, xaiRespond, type XaiContentPart } from "./xai";

const EXTRACTION_CONCURRENCY = 2;

const NON_AIRPORT_CODES = new Set([
  "THE", "AND", "FOR", "ALL", "DAY", "MON", "TUE", "WED", "THU", "FRI", "SAT", "SUN",
  "JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC",
  "EST", "PST", "CST", "MST", "JST", "UTC", "GMT", "PDT", "EDT", "CDT", "MDT", "SGT", "KST", "ICT",
  "USD", "JPY", "EUR", "GBP", "CAD", "AUD", "CNY", "TWD", "KRW", "SGD", "NZD", "CHF", "THB", "MYR",
  "PHP", "VND", "INR", "MXN", "BRL", "AED", "SAR", "QAR", "PLN", "SEK", "NOK", "DKK", "IDR",
  "ANA", "JAL", "UAL", "AAL", "SWA", "ASA", "ACA", "AFR", "KLM", "DLH", "BAW", "QFA", "CPA", "EVA", "KAL",
  "DOM", "INT", "BIZ", "ECO", "PRE", "PRO", "TSA", "ADT", "CHD", "INF", "PAX", "TKT", "RES", "BKG",
  "FLT", "DEP", "ARR", "SEQ", "GRP", "REG", "LOC", "OPT", "SVC", "VAT", "AMT", "BAL", "DUE", "NET",
  "SUB", "TOT", "QTY", "NUM", "TEL", "FAX", "ORG", "COM", "GOV", "EDU",
  "TAX", "FEE", "BAG", "AIR", "NEW", "TOP",
  "ONE", "TWO", "NON", "YES", "NOT", "GET", "CAN", "USE", "OUT", "NOW", "WAY", "WHO",
  "YOU", "OUR", "ARE", "HAS", "WAS", "PER", "VIA", "EXT", "REF", "PNR", "ETA", "ETD",
  "FAQ", "APP", "WEB", "URL", "PDF", "SMS", "VIP", "EXP", "END", "MAX", "MIN", "STD",
  "INC", "LTD", "LLC", "PTY", "USA", "JPN", "GBR", "AUS", "ADD", "SEE", "BUY", "PAY",
  "CAR", "BUS", "MAP", "HRS", "SEC", "NO", "ID", "TO", "AT", "IN", "ON", "OF",
]);

const AIRLINE_PREFIX =
  /\b(UA|NH|JL|AA|DL|AC|AS|WN|B6|HA|SQ|CX|KE|OZ|BR|CI|QF|BA|LH|AF|KL|MM|GK|BC|7G|ANA|JAL)\s*-?\s*(\d{1,4})\b/g;

const STRONG_HOTEL_BOOKING_RE =
  /booking\s+is\s+confirmed|you(?:'|’)re\s+booked\s+at|upcoming\s+stay|hotel\s+reservation|宿泊予約|チェックイン[\s\S]{0,120}チェックアウト/i;

const HOTEL_BRAND_RE =
  /world\s+of\s+hyatt|booking\.com|andaz\s+tokyo|hotel\s+monterey|sapporo\s+grand\s+hotel|agoda|rakuten\s+travel|expedia|hotels\.com|marriott|hilton|hyatt|ryokan/i;

const NON_PLACE_PAREN_PREFIX_RE =
  /(?:airlines?|airways|operated\s+by|carrier|domestic|international|economy|business|first\s+class|adult|child|infant|passenger|terminal|gate|seat|class|fare|yen|dollar|currency|time\s*zone)\s*$/i;

const BOOKING_KEYWORD_RE =
  /confirmation|reservation|itinerary|e-?ticket|boarding|shinkansen|flight|hotel|check-?in|check-?out|ticket|予約|公演|航空|新幹線|宿泊/i;

const llmItemSchema = z.object({
  kind: z.enum(["hotel", "idea", "flight", "train"]),
  title: z.string(),
  city: z.string().nullable(),
  notes: z.string(),
  url: z.string().nullable(),
  checkIn: z.string().nullable(),
  checkOut: z.string().nullable(),
  checkInTime: z.string().nullable().optional().default(null),
  checkOutTime: z.string().nullable().optional().default(null),
  startTime: z.string().nullable().optional().default(null),
  category: ideaCategorySchema.nullable(),
  area: z.string().nullable(),
  airline: z.string().nullable(),
  flightNumber: z.string().nullable(),
  fromPlace: z.string().nullable(),
  toPlace: z.string().nullable(),
  departAt: z.string().nullable(),
  arriveAt: z.string().nullable(),
  confirmation: z.string().nullable(),
  travelers: z.string().nullable(),
  seat: z.string().nullable().optional().default(null),
  trainName: z.string().nullable().optional().default(null),
  trainNumber: z.string().nullable().optional().default(null),
  car: z.string().nullable().optional().default(null),
});

const llmResultSchema = z.object({ items: z.array(llmItemSchema).max(20) });

export type AirportPair = { from: string; to: string };

export type DocumentSignals = {
  airportPairs: AirportPair[];
  flightNumbers: string[];
  confirmationCodes: string[];
  hasHotelSignal: boolean;
  hasEventSignal: boolean;
  hasTrainSignal: boolean;
  hasBookingKeywords: boolean;
};

export type VerificationResult = {
  ok: boolean;
  issues: string[];
  warnings: string[];
};

function isRealAirport(code: string): boolean {
  const upper = code.toUpperCase();
  if (NON_AIRPORT_CODES.has(upper)) return false;
  return Boolean(lookupAirport(upper));
}

function addUniquePair(pairs: AirportPair[], seen: Set<string>, from: string, to: string) {
  const a = from.toUpperCase();
  const b = to.toUpperCase();
  if (a === b || !isRealAirport(a) || !isRealAirport(b)) return;
  const k = `${a}->${b}`;
  if (seen.has(k)) return;
  seen.add(k);
  pairs.push({ from: a, to: b });
}

/**
 * Deterministic Stage 1 scanner: detects candidate flight airport pairs, flight numbers,
 * hotel signals, Japanese/English event signals, and train signals.
 */
export function scanDocumentSignals(text: string): DocumentSignals {
  const airportPairs: AirportPair[] = [];
  const seenPairs = new Set<string>();
  const flightNumbers: string[] = [];
  const seenFlights = new Set<string>();
  const confirmationCodes: string[] = [];
  const seenConfirm = new Set<string>();

  // 1. Explicit arrow/dash/to airport pairs with strict token boundaries:
  //    PHX → LAX, PHX-LAX, (PHX) to (LAX) — never substrings like ROUND-TRIP or CODE-SHARE.
  for (const match of text.matchAll(
    /(?<![A-Za-z0-9])\(?([A-Z]{3})\)?(?![A-Za-z0-9])\s*(?:→|->|–|—|-|\bto\b)\s*(?<![A-Za-z0-9])\(?([A-Z]{3})\)?(?![A-Za-z0-9])/g,
  )) {
    addUniquePair(airportPairs, seenPairs, match[1]!, match[2]!);
  }

  // 2. Parenthesized airport codes in flight segments (e.g. "Phoenix, AZ, US (PHX) ... Los Angeles, CA, US (LAX)")
  const parenMatches = [...text.matchAll(/\(([A-Z]{3})\)/g)]
    .map((m) => ({ code: m[1]!, index: m.index ?? 0 }))
    .filter((entry) => {
      if (!isRealAirport(entry.code)) return false;
      const before = text.slice(Math.max(0, entry.index - 40), entry.index);
      return !NON_PLACE_PAREN_PREFIX_RE.test(before);
    });
  for (let i = 0; i + 1 < parenMatches.length; i += 1) {
    const cur = parenMatches[i]!;
    const next = parenMatches[i + 1]!;
    const between = text.slice(cur.index + 5, next.index);
    // Pair consecutive parenthesized airports on the same segment without crossing blank paragraph breaks.
    if (
      between.length <= 220 &&
      !/\n\s*\n/.test(between) &&
      cur.code !== next.code &&
      /(?:\bto\b|→|->|–|—|-|\d{1,2}:\d{2}|depart|arrive)/i.test(between)
    ) {
      // Only pair sequential non-overlapping legs when the text looks like an airline itinerary.
      if (/(?:flight|depart|arrive|ua|nh|jl|united|ana|jal|\d{1,2}:\d{2})/i.test(text)) {
        addUniquePair(airportPairs, seenPairs, cur.code, next.code);
        i += 1; // Consume as a (from, to) pair so leg1.to doesn't pair with leg2.from!
      }
    }
  }

  // 3. Flight numbers
  for (const match of text.matchAll(AIRLINE_PREFIX)) {
    const carrier = match[1]!.toUpperCase() === "ANA" ? "NH" : match[1]!.toUpperCase() === "JAL" ? "JL" : match[1]!.toUpperCase();
    const num = `${carrier}${match[2]}`;
    if (!seenFlights.has(num)) {
      seenFlights.add(num);
      flightNumbers.push(num);
    }
  }

  // 4. Confirmation codes
  for (const match of text.matchAll(
    /(?:confirmation(?:\s+number)?|record\s+locator|booking\s+reference|reservation\s+(?:number|code)|予約番号)\s*[:#]?\s*([A-Z0-9]{5,12})\b/gi,
  )) {
    const code = match[1]!.toUpperCase();
    if (!seenConfirm.has(code)) {
      seenConfirm.add(code);
      confirmationCodes.push(code);
    }
  }

  const hasCheckInOut =
    /check[\s-]*in\b/i.test(text) && /(?:check-?out\b|check\s+out\s*[:\-\n\d])/i.test(text);
  const hasStayWord = /(?:hotel|inn|resort|ryokan|stay|room|night)/i.test(text);
  const hasHotelSignal =
    airportPairs.length === 0
      ? STRONG_HOTEL_BOOKING_RE.test(text) || HOTEL_BRAND_RE.test(text) || (hasCheckInOut && hasStayWord)
      : STRONG_HOTEL_BOOKING_RE.test(text) ||
        (hasCheckInOut && hasStayWord && Boolean(parseLabeledStayDates(text).checkIn));
  const hasEventSignal = EVENT_TICKET_RE.test(text);
  const hasTrainSignal = !hasEventSignal && !hasHotelSignal && airportPairs.length === 0 && looksLikeTrainTicket(text);
  const hasBookingKeywords =
    airportPairs.length > 0 ||
    flightNumbers.length > 0 ||
    hasHotelSignal ||
    hasEventSignal ||
    hasTrainSignal ||
    BOOKING_KEYWORD_RE.test(text);

  return {
    airportPairs,
    flightNumbers,
    confirmationCodes,
    hasHotelSignal,
    hasEventSignal,
    hasTrainSignal,
    hasBookingKeywords,
  };
}

function normalizeClockTime(value: string | null | undefined): string | null {
  if (!value) return null;
  const trimmed = value.trim();
  const h24 = trimmed.match(/^([01]?\d|2[0-3]):([0-5]\d)(?::\d{2})?$/);
  if (h24) return `${h24[1]!.padStart(2, "0")}:${h24[2]}`;
  const h12 = trimmed.match(/^(\d{1,2}):([0-5]\d)\s*([ap]m)$/i);
  if (!h12) return null;
  let hour = Number(h12[1]);
  const pm = h12[3]!.toLowerCase() === "pm";
  if (hour < 1 || hour > 12) return null;
  if (pm && hour < 12) hour += 12;
  if (!pm && hour === 12) hour = 0;
  return `${String(hour).padStart(2, "0")}:${h12[2]}`;
}

export function blankImportItem(partial: Partial<ImportItem> & Pick<ImportItem, "kind" | "title">): ImportItem {
  return {
    city: null,
    notes: "",
    url: null,
    checkIn: null,
    checkOut: null,
    checkInTime: null,
    checkOutTime: null,
    startTime: null,
    category: null,
    area: null,
    airline: null,
    flightNumber: null,
    fromPlace: null,
    toPlace: null,
    departAt: null,
    arriveAt: null,
    confirmation: null,
    travelers: null,
    seat: null,
    trainName: null,
    trainNumber: null,
    car: null,
    ...partial,
  };
}

function extractFlightAirportCode(place: string | null | undefined): string {
  const raw = (place ?? "").trim();
  if (!raw) return "";
  const parsed = parseFlightPlace(raw).code;
  if (parsed) return parsed;
  const paren = raw.match(/\(([A-Z]{3})\)/);
  if (paren?.[1] && isRealAirport(paren[1])) return paren[1];
  for (const m of raw.matchAll(/(?<![A-Za-z0-9])([A-Z]{3})(?![A-Za-z0-9])/g)) {
    if (isRealAirport(m[1]!)) return m[1]!;
  }
  return "";
}

function isFlightLegCovered(graph: Map<string, Set<string>>, from: string, to: string): boolean {
  if (graph.get(from)?.has(to)) return true;
  // A summary origin->destination pair (e.g. PHX->NRT in an email header) is already covered
  // when extracted connecting segments form a directed path PHX -> LAX -> NRT.
  const visited = new Set<string>([from]);
  const queue = [from];
  while (queue.length > 0) {
    const cur = queue.shift()!;
    const neighbors = graph.get(cur);
    if (!neighbors) continue;
    for (const next of neighbors) {
      if (next === to) return true;
      if (!visited.has(next)) {
        visited.add(next);
        queue.push(next);
      }
    }
  }
  return false;
}

/**
 * Deterministic Stage 3 verification checks run after extraction.
 * Catches collapsed flight legs, missing hotel dates/city, dropped or misclassified Japanese concert tickets,
 * empty booking yields, and truncation warnings.
 */
export function verifyDocumentExtraction(
  sourceText: string,
  signals: DocumentSignals,
  items: ImportItem[],
  prepared: Pick<PreparedBookingText, "truncated">,
): VerificationResult {
  const issues: string[] = [];
  const warnings: string[] = [];

  if (prepared.truncated) {
    warnings.push("Document was long; double-check all items against the original.");
  }

  // 1. Flight-leg coverage
  if (signals.airportPairs.length > 0) {
    const extractedFlights = items.filter((item) => item.kind === "flight");
    const extractedGraph = new Map<string, Set<string>>();
    for (const f of extractedFlights) {
      const fromCode = extractFlightAirportCode(f.fromPlace);
      const toCode = extractFlightAirportCode(f.toPlace);
      if (fromCode && toCode) {
        const nextSet = extractedGraph.get(fromCode) ?? new Set<string>();
        nextSet.add(toCode);
        extractedGraph.set(fromCode, nextSet);
      }
    }
    const missingPairs = signals.airportPairs.filter(
      (pair) => !isFlightLegCovered(extractedGraph, pair.from, pair.to),
    );
    if (missingPairs.length > 0) {
      const list = missingPairs.map((p) => `${p.from}→${p.to}`).join(", ");
      issues.push(`Missing flight leg(s): ${list}`);
    }
  }

  // 2. Hotel completeness
  if (signals.hasHotelSignal) {
    const hotels = items.filter((item) => item.kind === "hotel");
    if (hotels.length === 0) {
      issues.push("Hotel confirmation detected, but no hotel item was extracted.");
    } else {
      for (const hotel of hotels) {
        const missingFields: string[] = [];
        if (!hotel.checkIn) missingFields.push("checkIn");
        if (!hotel.checkOut) missingFields.push("checkOut");
        if (!hotel.city?.trim()) missingFields.push("city");
        if (missingFields.length > 0) {
          issues.push(`Hotel "${hotel.title}" is missing: ${missingFields.join(", ")}`);
        }
      }
    }
  }

  // 3. Event/ticket yield (concert tickets must land as events/ideas, not trains)
  if (signals.hasEventSignal) {
    const hasEventIdea = items.some((item) => item.kind === "idea");
    const misreadAsTrain =
      !hasExplicitRailSignal(sourceText) && items.some((item) => item.kind === "train");
    if (misreadAsTrain) {
      issues.push(
        "Concert or event ticket was misclassified as a train. Emit it as kind idea with category events, not kind train.",
      );
    } else if (!hasEventIdea) {
      issues.push("Event or ticket confirmation detected, but no event item was extracted.");
    }
  }

  // 4. Empty yield on booking mail
  if (signals.hasBookingKeywords && items.length === 0 && issues.length === 0 && sourceText.trim().length > 0) {
    issues.push("No booking items could be extracted from this document.");
  }

  return {
    ok: issues.length === 0,
    issues,
    warnings,
  };
}

function classifyTrain(item: ImportItem, sourceText: string, dates: ImportDateContext): ImportItem {
  if (item.kind === "train") return item;
  const combinedText = `${item.title}\n${item.notes}\n${sourceText}`;
  if (item.kind === "idea" && item.category === "events") return item;
  if (looksLikeEventTicket(combinedText) && !hasExplicitRailSignal(combinedText)) return item;
  const parsed = parseTrainTicket(combinedText, dates);
  const stationPair = Boolean(item.fromPlace && item.toPlace && looksLikeTrainTicket(`${item.fromPlace} ${item.toPlace} ${sourceText}`));
  if (item.kind === "flight" && (parsed || stationPair) && !/\b[A-Z]{3}\b/.test(`${item.fromPlace ?? ""} ${item.toPlace ?? ""}`)) {
    return {
      ...item,
      kind: "train",
      fromPlace: item.fromPlace || parsed?.fromPlace || null,
      toPlace: item.toPlace || parsed?.toPlace || null,
      seat: item.seat ?? parsed?.seat ?? null,
      trainName: item.trainName ?? parsed?.trainName ?? null,
      trainNumber: item.trainNumber ?? parsed?.trainNumber ?? item.flightNumber,
      car: item.car ?? parsed?.car ?? null,
    };
  }
  if (item.kind === "idea" && parsed) return { ...parsed, notes: item.notes || parsed.notes };
  return item;
}

function normalizeTrainItem(item: ImportItem, dates: ImportDateContext): ImportItem {
  const date = trainDateFromWhen(item.departAt, dates) ?? trainDateFromWhen(item.checkIn, dates);
  const parsedArrive = trainDateFromWhen(item.arriveAt, dates);
  const departTime = trainTimeFromWhen(item.departAt);
  const arriveTime = trainTimeFromWhen(item.arriveAt);
  const resolvedArrive = parsedArrive ?? overnightArriveDate(date, departTime, arriveTime) ?? date;
  return {
    ...item,
    kind: "train",
    fromPlace: item.fromPlace,
    toPlace: item.toPlace,
    departAt: date && departTime ? `${date}T${departTime}:00` : date,
    arriveAt: resolvedArrive && arriveTime ? `${resolvedArrive}T${arriveTime}:00` : resolvedArrive,
    title:
      item.title ||
      [item.trainName, item.trainNumber].filter(Boolean).join(" ") ||
      `${item.fromPlace ?? ""} to ${item.toPlace ?? ""}`.trim(),
  };
}

/** Infer a Japan destination city from well-known city/venue hints when not yet in the trip's city list. */
const KNOWN_DESTINATION_HINTS: Array<{ city: string; pattern: RegExp }> = [
  { city: "Tokyo", pattern: /\b(?:tokyo|shibuya|shinjuku|ginza|akasaka|toranomon|minato-?ku|roppongi|asakusa|ueno|haneda|narita)\b|東京/i },
  { city: "Sapporo", pattern: /\b(?:sapporo|kanamoto\s+hall|susukino|odori|chitose|hokkaido)\b|札幌|カナモトホール/i },
  { city: "Kyoto", pattern: /\b(?:kyoto|gion|arashiyama)\b|京都/i },
  { city: "Osaka", pattern: /\b(?:osaka|namba|umeda|dotonbori|kansai)\b|大阪/i },
  { city: "Fukuoka", pattern: /\b(?:fukuoka|hakata|tenjin)\b|福岡|博多/i },
  { city: "Hakone", pattern: /\b(?:hakone|odawara)\b|箱根/i },
  { city: "Hiroshima", pattern: /\b(?:hiroshima|miyajima)\b|広島/i },
  { city: "Kanazawa", pattern: /\bkanazawa\b|金沢/i },
  { city: "Nagoya", pattern: /\bnagoya\b|名古屋/i },
  { city: "Nara", pattern: /\bnara\b|奈良/i },
  { city: "Sendai", pattern: /\bsendai\b|仙台/i },
  { city: "Okinawa", pattern: /\b(?:okinawa|naha)\b|沖縄|那覇/i },
];

export function inferDestinationCityName(text: string): string | null {
  for (const hint of KNOWN_DESTINATION_HINTS) {
    if (hint.pattern.test(text)) return hint.city;
  }
  return null;
}

export function placeExtractedItem(
  item: ImportItem,
  cities: City[],
  members: Member[],
  dates: ImportDateContext,
  sourceText: string,
): ImportItem {
  const labeled = item.kind === "hotel" ? parseLabeledStayDates(sourceText, dates) : { checkIn: null, checkOut: null };
  const dated: ImportItem = {
    ...item,
    checkIn: normalizeImportDate(item.checkIn, dates) ?? labeled.checkIn,
    checkOut: normalizeImportDate(item.checkOut, dates) ?? labeled.checkOut,
    checkInTime: normalizeClockTime(item.checkInTime),
    checkOutTime: normalizeClockTime(item.checkOutTime),
    startTime: normalizeClockTime(item.startTime),
  };
  const asTrain = classifyTrain(dated, sourceText, dates);
  if (asTrain.kind === "flight") {
    const matched = assignedNames(asTrain.travelers ?? "", members);
    return matched.length > 0 ? { ...asTrain, travelers: formatTravelers(matched) } : asTrain;
  }
  if (asTrain.kind === "train") return normalizeTrainItem(asTrain, dates);

  const when = { start: dated.checkIn, end: dated.checkOut };
  if (dated.city) {
    const found = findCity(cities, dated.city, when);
    return found ? { ...dated, city: cityLabel(cities, found) } : dated;
  }
  const hit = mentionedCity(cities, `${dated.title} ${dated.notes} ${dated.area ?? ""} ${sourceText}`, when);
  if (hit) return { ...dated, city: cityLabel(cities, hit) };
  const inferred = inferDestinationCityName(`${dated.title} ${dated.area ?? ""} ${dated.notes} ${sourceText}`);
  return inferred ? { ...dated, city: inferred } : dated;
}

/**
 * Deterministic multi-leg airline eTicket parser (for demo mode / offline fallback).
 */
export function parseAirlineEticket(text: string, dates: ImportDateContext, members: Member[]): ImportItem[] {
  const signals = scanDocumentSignals(text);
  if (signals.airportPairs.length === 0) return [];
  const confirmation = signals.confirmationCodes[0] ?? null;
  const matchedTravelers = assignedNames(text, members);
  const travelers = matchedTravelers.length > 0 ? formatTravelers(matchedTravelers) : null;

  const lines = text.split(/\r?\n/);
  const items: ImportItem[] = [];

  for (let idx = 0; idx < signals.airportPairs.length; idx += 1) {
    const pair = signals.airportPairs[idx]!;
    const flightNumRaw = signals.flightNumbers[idx] ?? null;
    const carrierMatch = flightNumRaw?.match(/^([A-Z0-9]{2})(\d{1,4})$/);
    const airline = carrierMatch?.[1] ?? "";
    const flightNumber = carrierMatch?.[2] ?? "";

    // Find the line window near this pair to extract date and departure/arrival times.
    const lineIdx = lines.findIndex((line) => line.includes(pair.from) && line.includes(pair.to));
    const windowText =
      lineIdx >= 0
        ? lines.slice(Math.max(0, lineIdx - 2), Math.min(lines.length, lineIdx + 4)).join("\n")
        : text;
    const date = normalizeImportDate(windowText, dates) ?? parseNoteDate(windowText);
    const times = [...windowText.matchAll(/\b(\d{1,2}:\d{2}(?:\s*[APap][Mm])?)\b/g)]
      .map((m) => normalizeClockTime(m[1]))
      .filter((t): t is string => Boolean(t));
    const departTime = times[0] ?? null;
    const arriveTime = times[1] ?? null;
    const departAt = date && departTime ? `${date}T${departTime}:00` : date;
    const arriveAt = date && arriveTime ? `${date}T${arriveTime}:00` : null;

    const fromAirport = lookupAirport(pair.from);
    const toAirport = lookupAirport(pair.to);
    items.push(
      blankImportItem({
        kind: "flight",
        title: flightNumRaw || `${pair.from} to ${pair.to}`,
        airline: airline || null,
        flightNumber: flightNumber || null,
        fromPlace: fromAirport ? `${pair.from} ${fromAirport.city}` : pair.from,
        toPlace: toAirport ? `${pair.to} ${toAirport.city}` : pair.to,
        departAt,
        arriveAt,
        confirmation,
        travelers,
      }),
    );
  }

  return items;
}

const GENERIC_STAY_TITLE = /^(details|reservation|upcoming stay details|your reservation|booking confirmation|confirmed)$/i;
const SKIP_STAY_LINE =
  /^(upcoming stay details|your reservation|manage|dining options|view all|confirmation\s*#?.*|check[\s-]*in\b.*|check[\s-]*out\b.*|\d+\s+nights?\b.*|world of hyatt.*|\d+\s+king bed|subject:.*|from:.*|to:.*|date:.*)$/i;

function hotelTitleFromText(text: string, fallbackName = ""): string | null {
  const labeled = text.match(/(?:hotel|stay|inn|property)\s*[:\-]\s*([^\n]+)/i);
  if (labeled?.[1]) {
    const title = labeled[1]
      .trim()
      .replace(/,?\s*check-?in\b.*$/i, "")
      .replace(/,?\s*check-?out\b.*$/i, "")
      .replace(/[,\s]+$/, "")
      .slice(0, 160);
    if (title && !GENERIC_STAY_TITLE.test(title)) return title;
  }
  const bookedAt = text.match(/(?:booked\s+at|reservation\s+at|stay\s+at)\s+([^\n.!]+)/i);
  if (bookedAt?.[1]) {
    const title = bookedAt[1].trim().slice(0, 160);
    if (title && !GENERIC_STAY_TITLE.test(title)) return title;
  }
  if (fallbackName && /(?:hotel|andaz|hyatt|hilton|marriott|inn|ryokan|resort|monterey|grand)/i.test(fallbackName)) {
    const clean = fallbackName
      .replace(/^(?:booking\s+confirmation|your\s+reservation|confirmation)\s*[:\-–—]\s*/i, "")
      .trim()
      .slice(0, 160);
    if (clean && !GENERIC_STAY_TITLE.test(clean)) return clean;
  }
  const lines = text.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  const nameLines: string[] = [];
  for (const line of lines) {
    if (/^check[\s-]*in\b/i.test(line) || /^check[\s-]*out\b/i.test(line)) break;
    if (SKIP_STAY_LINE.test(line) || GENERIC_STAY_TITLE.test(line)) continue;
    if (/confirmation/i.test(line) || /^\+?\d[\d\s().-]{6,}$/.test(line)) continue;
    if (nameLines.length > 0 && (/,/.test(line) || /\d{3,}/.test(line) || /minato-ku|tokyo \d/i.test(line))) break;
    if (line.length < 3 || line.length > 80) continue;
    if (nameLines.length === 0 && (/,/.test(line) || /\d{5,}/.test(line))) continue;
    nameLines.push(line);
    if (nameLines.join(" ").length >= 80) break;
  }
  const title = nameLines.join(" ").slice(0, 160);
  return title || null;
}

function parseEventDemo(text: string, dates: ImportDateContext, fallbackName = ""): ImportItem | null {
  if (!EVENT_TICKET_RE.test(`${fallbackName}\n${text}`)) return null;
  const jpDateMatch = text.match(/(20\d{2})年\s*(\d{1,2})月\s*(\d{1,2})日/);
  const jpDate = jpDateMatch
    ? `${jpDateMatch[1]}-${jpDateMatch[2]!.padStart(2, "0")}-${jpDateMatch[3]!.padStart(2, "0")}`
    : null;
  const eventDate = jpDate ?? normalizeImportDate(text, dates) ?? parseNoteDate(text);
  const startMatch =
    text.match(/(?:開演|start)\s*[:：]?\s*(\d{1,2}:\d{2})/i) ??
    text.match(/(\d{1,2}:\d{2})\s*(?:START|開演)/i);
  const startTime = normalizeClockTime(startMatch?.[1]);
  const venueMatch =
    text.match(/(?:会場名?|venue)\s*[:：]\s*([^\n]+)/i) ??
    text.match(/\b(Kanamoto Hall|Nippon Budokan|Tokyo Dome|Sapporo Dome|Zepp \w+|カナモトホール)\b/i);
  const area = venueMatch?.[1]?.trim().slice(0, 120) ?? null;
  const titleMatch =
    text.match(/(?:公演名|artist|event|show)\s*[:：]\s*([^\n]+)/i) ??
    text.match(/\b(ASIAN KUNG-FU GENERATION[^\n]*)/i);
  const title = (titleMatch?.[1]?.trim() || fallbackName.replace(/^\[ローチケ\]\s*/, "").trim() || "Event").slice(0, 200);
  const confirmMatch = text.match(/(?:予約番号|引換票番号|申込番号|reservation(?:\s+number)?|confirmation)\s*[:：#]?\s*([A-Z0-9-]{4,})/i);
  const priceMatch = text.match(/([\d,]+\s*円|¥\s*[\d,]+)/);
  const notes = [
    confirmMatch?.[1] ? `Reservation ${confirmMatch[1]}` : "",
    priceMatch?.[1] ? priceMatch[1] : "",
  ]
    .filter(Boolean)
    .join(" · ");
  const city = inferDestinationCityName(`${title} ${area ?? ""} ${text}`);
  return blankImportItem({
    kind: "idea",
    title,
    city,
    category: "events",
    checkIn: eventDate,
    startTime,
    area,
    notes,
  });
}

/** Deterministic offline/demo parser used when XAI_API_KEY is unset. */
export function demoExtractDocument(
  text: string,
  cities: City[],
  members: Member[],
  dates: ImportDateContext,
  fallbackName = "",
): ImportItem[] {
  const items: ImportItem[] = [];
  const signals = scanDocumentSignals(`${fallbackName}\n${text}`);

  if (signals.airportPairs.length > 0) {
    items.push(...parseAirlineEticket(text, dates, members));
  }

  if (signals.hasEventSignal && items.length === 0) {
    const event = parseEventDemo(text, dates, fallbackName);
    if (event) items.push(event);
  }

  if (signals.hasTrainSignal && items.length === 0) {
    const train = parseTrainTicket(text, dates);
    if (train) items.push(train);
  }

  if (signals.hasHotelSignal || (items.length === 0 && /(?:hotel|stay|inn)\b/i.test(text))) {
    const labeledStay = parseLabeledStayDates(text, dates);
    const isoDates = [...text.matchAll(/\b(20\d{2}-\d{2}-\d{2})\b/g)].map((match) => match[1]!);
    const title = hotelTitleFromText(text, fallbackName);
    if (title) {
      const checkIn = labeledStay.checkIn ?? isoDates[0] ?? normalizeImportDate(text, dates);
      const checkOut = labeledStay.checkOut ?? isoDates[1] ?? null;
      const cityHit =
        mentionedCity(cities, `${title} ${text}`, { start: checkIn, end: checkOut }) ?? null;
      const cityName = cityHit
        ? cityLabel(cities, cityHit)
        : inferDestinationCityName(`${title} ${text}`);
      const confirm = signals.confirmationCodes[0] ?? null;
      items.push(
        blankImportItem({
          kind: "hotel",
          title,
          city: cityName,
          checkIn,
          checkOut,
          confirmation: confirm,
          notes: confirm ? `Confirmation ${confirm}` : "",
        }),
      );
    }
  }

  if (items.length === 0 && text.trim()) {
    const fallbackFlight = text.match(/\b([A-Za-z]{2})\s?(\d{1,4})\b.*?\b([A-Za-z]{3})\b.*?\b([A-Za-z]{3})\b/);
    if (fallbackFlight) {
      items.push(
        blankImportItem({
          kind: "flight",
          title: `${fallbackFlight[1]!.toUpperCase()}${fallbackFlight[2]}`,
          airline: fallbackFlight[1]!.toUpperCase(),
          flightNumber: fallbackFlight[2] ?? null,
          fromPlace: fallbackFlight[3]!.toUpperCase(),
          toPlace: fallbackFlight[4]!.toUpperCase(),
        }),
      );
    } else {
      items.push(
        blankImportItem({
          kind: "idea",
          checkIn: parseNoteDate(text),
          title: (fallbackName || text.trim().split("\n")[0] || "Note").slice(0, 200),
          city: (() => {
            const hit = mentionedCity(cities, text);
            return hit ? cityLabel(cities, hit) : inferDestinationCityName(text);
          })(),
          category: "events",
          notes: text.trim().slice(0, 4000),
        }),
      );
    }
  }

  return items.map((item) => placeExtractedItem(item, cities, members, dates, text));
}

function buildSingleDocumentSchema(): Record<string, unknown> {
  return {
    type: "object",
    additionalProperties: false,
    required: ["items"],
    properties: {
      items: {
        type: "array",
        items: {
          type: "object",
          additionalProperties: false,
          required: [
            "kind",
            "title",
            "city",
            "notes",
            "url",
            "checkIn",
            "checkOut",
            "checkInTime",
            "checkOutTime",
            "startTime",
            "category",
            "area",
            "airline",
            "flightNumber",
            "fromPlace",
            "toPlace",
            "departAt",
            "arriveAt",
            "confirmation",
            "travelers",
            "seat",
            "trainName",
            "trainNumber",
            "car",
          ],
          properties: {
            kind: { type: "string", enum: ["hotel", "idea", "flight", "train"] },
            title: { type: "string" },
            city: { type: ["string", "null"] },
            notes: { type: "string" },
            url: { type: ["string", "null"] },
            checkIn: { type: ["string", "null"] },
            checkOut: { type: ["string", "null"] },
            checkInTime: { type: ["string", "null"] },
            checkOutTime: { type: ["string", "null"] },
            startTime: { type: ["string", "null"] },
            category: { type: ["string", "null"], enum: ["food", "coffee", "sites", "events", "travel", null] },
            area: { type: ["string", "null"] },
            airline: { type: ["string", "null"] },
            flightNumber: { type: ["string", "null"] },
            fromPlace: { type: ["string", "null"] },
            toPlace: { type: ["string", "null"] },
            departAt: { type: ["string", "null"] },
            arriveAt: { type: ["string", "null"] },
            confirmation: { type: ["string", "null"] },
            travelers: { type: ["string", "null"] },
            seat: { type: ["string", "null"] },
            trainName: { type: ["string", "null"] },
            trainNumber: { type: ["string", "null"] },
            car: { type: ["string", "null"] },
          },
        },
      },
    },
  };
}

async function callGrokForSingleDocument(input: {
  documentName: string;
  text: string;
  imageDataUrls: string[];
  pdfFiles?: { name: string; bytes: Buffer }[];
  cities: City[];
  members: Member[];
  trip: { startDate?: string | null; endDate?: string | null; month: number | null };
  dates: ImportDateContext;
  sessionHash: string;
  userId?: string | null;
  retryFeedback?: string[];
}): Promise<{ original: ImportItem[]; items: ImportItem[] }> {
  if (!(await reserveLlmCall(input.sessionHash, input.userId))) {
    throw Object.assign(new Error(LLM_LIMIT_MESSAGE), { status: 429, code: "LLM_LIMIT" });
  }
  const memberNames = input.members.map((m) => m.name).join(", ") || "none yet";
  const cityDates =
    input.cities
      .map((city) => {
        const span = [city.startDate, city.endDate].filter(Boolean).join(" to ");
        const label = cityLabel(input.cities, city);
        return span ? `${label} ${span}` : label;
      })
      .join(", ") || "none yet";
  const tripYearHint = input.dates.tripYear
    ? `Trip year: ${input.dates.tripYear}${input.dates.tripMonth ? `, trip month: ${input.dates.tripMonth}` : ""}.`
    : input.dates.tripMonth
      ? `Trip month: ${input.dates.tripMonth}.`
      : "";

  const instructions = [
    `Extract all trip items from this single booking document (${input.documentName}).`,
    "Return hotels, flights, trains, and places/events/tickets.",
    `Cities already on the trip: ${cityDates}. Use one of those city names when it fits. Keep a clearly named city even if it is not yet listed or falls on a second visit to the same city (for example, Tokyo for a later stay after Sapporo).`,
    input.trip.startDate
      ? `Trip dates: ${input.trip.startDate} through ${input.trip.endDate}. Infer missing years within this range.`
      : tripYearHint,
    `People on the trip: ${memberNames}. For flight travelers, use those first names.`,
    "Airline tickets often write one passenger as LAST/FIRST, such as WADE/JARROD. That is one person.",
    "Emit every flight segment as its own item. Never collapse connecting flights (e.g., PHX→LAX and LAX→NRT must remain two separate flight items).",
    "For flights, put airport codes in fromPlace/toPlace (e.g., PHX, LAX, NRT, HND, CTS, SFO) and local departure/arrival timestamps as YYYY-MM-DDTHH:MM:00 in departAt and arriveAt.",
    "For hotels, always return checkIn and checkOut as YYYY-MM-DD, city, checkInTime/checkOutTime (HH:MM 24-hour) if stated, and confirmation number in notes.",
    "For concerts, shows, museum tickets, or Japanese ticket notices (e.g., Lawson Ticket / ローチケ / ローソンチケット, イープラス, チケットぴあ, 公演, 会場, 開場/開演, 座席), ALWAYS emit kind idea with category events — NEVER kind train, even when the email mentions seat numbers, times, or Japanese city names like Tokyo/Sapporo/Shinagawa in venue or company addresses. Put the event date in checkIn (YYYY-MM-DD), startTime (HH:MM 24-hour) if stated, venue in area, city inferred from the venue/trip context, and reservation/pickup/price details in notes.",
    "A booked train or Shinkansen is kind train (not flight/idea). Emit EVERY booked train ticket or leg as its own separate train item (for example, two Haruka Express PDFs or outbound and return tickets must remain two separate train items). Airport express trains (Haruka, Narita Express / N'EX, Keisei Skyliner, Rapid Airport) between an airport station and a city station are ALWAYS kind train, NEVER flight. Only emit kind train when the document is an actual rail ticket (Smart EX, Eki-net, JR, Shinkansen, Haruka, etc.). Never invent a train leg that was not booked. Put origin station in fromPlace, destination station in toPlace, seat in seat, car in car, and YYYY-MM-DDTHH:MM:00 in Japan time.",
    "Use null for unknown fields. Do not invent confirmation numbers or prices.",
    input.retryFeedback && input.retryFeedback.length > 0
      ? `IMPORTANT — A previous extraction pass missed required details:\n- ${input.retryFeedback.join("\n- ")}\nPlease re-read the document carefully and fix every item listed above.`
      : "",
    input.text ? `Document text:\n${input.text}` : "No text body; read the attached image(s) or PDF file(s).",
  ]
    .filter(Boolean)
    .join("\n");

  const content: XaiContentPart[] = [{ type: "input_text", text: instructions }];
  for (const imageDataUrl of input.imageDataUrls) {
    content.push({ type: "input_image", image_url: imageDataUrl, detail: "high" });
  }

  const uploadedFileIds: string[] = [];
  try {
    for (const pdf of (input.pdfFiles ?? []).slice(0, 4)) {
      const fileId = await uploadXaiFile(pdf.bytes, pdf.name, "application/pdf");
      if (fileId) {
        uploadedFileIds.push(fileId);
        content.push({ type: "input_file", file_id: fileId });
      }
    }

    const result = await xaiRespond({
      input: [{ role: "user", content }],
      tools: [],
      format: { name: "trip_document_extract", schema: buildSingleDocumentSchema() },
    });
    const parsed = llmResultSchema.safeParse(JSON.parse(result.text || '{"items":[]}'));
    if (!parsed.success) throw Object.assign(new Error("Could not read that document"), { status: 502 });
    return {
      original: parsed.data.items,
      items: parsed.data.items.map((item) =>
        placeExtractedItem(item, input.cities, input.members, input.dates, input.text),
      ),
    };
  } finally {
    await Promise.all(uploadedFileIds.map((id) => deleteXaiFile(id)));
  }
}

type ExtractionUnit = {
  primary: TripFolderDocument;
  siblings: TripFolderDocument[];
};

function groupIntoExtractionUnits(docs: TripFolderDocument[]): ExtractionUnit[] {
  const byInbound = new Map<string, TripFolderDocument[]>();
  const standalone: TripFolderDocument[] = [];
  for (const doc of docs) {
    if (doc.sourceInboundId) {
      const list = byInbound.get(doc.sourceInboundId) ?? [];
      list.push(doc);
      byInbound.set(doc.sourceInboundId, list);
    } else {
      standalone.push(doc);
    }
  }
  const units: ExtractionUnit[] = [];
  for (const group of byInbound.values()) {
    const emailIdx = group.findIndex((d) => d.kind === "email");
    const primary = emailIdx >= 0 ? group[emailIdx]! : group[0]!;
    const siblings = group.filter((d) => d.id !== primary.id);
    units.push({ primary, siblings });
  }
  for (const doc of standalone) {
    units.push({ primary: doc, siblings: [] });
  }
  return units;
}

async function loadUnitPayload(unit: ExtractionUnit): Promise<{
  rawText: string;
  imageDataUrls: string[];
  pdfCount: number;
  pdfSections: { name: string; text: string }[];
  lowTextPdfs: { name: string; bytes: Buffer }[];
}> {
  const textParts: string[] = [];
  const imageDataUrls: string[] = [];
  const pdfSections: { name: string; text: string }[] = [];
  const lowTextPdfs: { name: string; bytes: Buffer }[] = [];
  let pdfCount = 0;
  const allDocs = [unit.primary, ...unit.siblings];
  for (const doc of allDocs) {
    if (doc.kind === "email") {
      const header = doc.name ? `Subject: ${doc.name}\n` : "";
      if (doc.body.trim()) textParts.push(`${header}${doc.body}`);
      continue;
    }
    if (!doc.imageId) continue;
    const image = await getImage(doc.imageId);
    if (!image || image.tripId !== currentTripId()) continue;
    if (doc.mime.startsWith("image/")) {
      imageDataUrls.push(`data:${doc.mime};base64,${image.bytes.toString("base64")}`);
    } else if (doc.mime === "application/pdf") {
      pdfCount += 1;
      const extracted = await extractPdfTextAsync(image.bytes);
      if (extracted) {
        pdfSections.push({ name: doc.name, text: extracted });
        textParts.push(`--- Attachment: ${doc.name} ---\n${extracted}`);
      }
      if (extracted.trim().length < 80) {
        lowTextPdfs.push({ name: doc.name, bytes: image.bytes });
      }
    }
  }
  return {
    rawText: textParts.filter(Boolean).join("\n\n"),
    imageDataUrls,
    pdfCount,
    pdfSections,
    lowTextPdfs,
  };
}

export async function extractDocumentUnit(
  unit: ExtractionUnit,
  options: { sessionHash: string; userId?: string | null; force?: boolean },
): Promise<TripFolderDocument | null> {
  const claimedPrimary = await claimDocumentForExtraction(unit.primary.id, { force: options.force });
  if (!claimedPrimary) return null;

  const runId = newId();
  const primaryId = claimedPrimary.id;
  await observeExtraction(primaryId, "extract_started", { runId });
  const claimedSiblings: TripFolderDocument[] = [];
  for (const sibling of unit.siblings) {
    const claimed = await claimDocumentForExtraction(sibling.id, { force: options.force });
    if (claimed) {
      claimedSiblings.push(claimed);
      await observeExtraction(claimed.id, "extract_started", { runId, primaryId });
    }
  }

  try {
    const [cities, members, trip] = await Promise.all([listCities(), listMembers(), getTrip()]);
    const dates = tripDateContext({
      cities,
      tripMonth: trip.month,
      tripStartDate: trip.startDate,
      tripEndDate: trip.endDate,
    });
    const { rawText, imageDataUrls, pdfCount, pdfSections, lowTextPdfs } = await loadUnitPayload({
      primary: claimedPrimary,
      siblings: claimedSiblings.length > 0 ? claimedSiblings : unit.siblings,
    });

    if (!rawText.trim() && imageDataUrls.length === 0 && !(lowTextPdfs.length > 0 && llmConfigured())) {
      const saved = await saveDocumentExtraction(claimedPrimary.id, {
        runId, primaryId,
        extractionStatus: "needs_attention",
        extractedItems: [],
        extractionMeta: {
          charCount: 0,
          truncated: false,
          warnings: ["Could not read text from this document."],
        },
        extractionError: null,
      });
      for (const sib of claimedSiblings) {
        await saveDocumentExtraction(sib.id, {
          runId, primaryId,
          extractionStatus: "ready",
          extractedItems: [],
          extractionMeta: { mergedDocumentIds: [claimedPrimary.id] },
        });
      }
      return saved;
    }

    const prepared = prepareBookingDocumentText(rawText, BOOKING_TEXT_MAX);
    const signals = scanDocumentSignals(`${claimedPrimary.name}\n${prepared.text}`);
    let items: ImportItem[] = [];
    const evidence = {
      hasEventSignal: signals.hasEventSignal, hasTrainSignal: signals.hasTrainSignal,
      explicitRail: hasExplicitRailSignal(prepared.text), hasHotelSignal: signals.hasHotelSignal,
      flightPairs: signals.airportPairs.length, truncated: prepared.truncated,
    };
    let winner: "first" | "retry" = "first";
    let retried = false;
    let source: ExtractionMeta["source"] = "llm";
    let verification: VerificationResult;

    // Fast-path deterministic train parser for single Smart EX / JR tickets when no images or extra PDFs are attached.
    const fastTrain =
      pdfCount <= 1 &&
      lowTextPdfs.length === 0 &&
      signals.hasTrainSignal &&
      !signals.hasHotelSignal &&
      !signals.hasEventSignal &&
      imageDataUrls.length === 0
        ? parseTrainTicket(prepared.text, dates)
        : null;

    if (fastTrain) {
      source = "parser";
      items = [placeExtractedItem(fastTrain, cities, members, dates, prepared.text)];
      verification = verifyDocumentExtraction(prepared.text, signals, items, prepared);
    } else if (!llmConfigured()) {
      source = "demo";
      if (!prepared.text && imageDataUrls.length > 0) {
        const saved = await saveDocumentExtraction(claimedPrimary.id, {
          runId, primaryId,
          extractionStatus: "needs_attention",
          extractedItems: [],
          extractionMeta: {
            charCount: 0,
            truncated: false,
            warnings: ["Screenshot reading needs the trip assistant."],
            source: "demo",
          },
        });
        for (const sib of claimedSiblings) {
          await saveDocumentExtraction(sib.id, {
            runId, primaryId,
            extractionStatus: "ready",
            extractedItems: [],
            extractionMeta: { mergedDocumentIds: [claimedPrimary.id] },
          });
        }
        return saved;
      }
      if (pdfSections.length > 1) {
        const combined: ImportItem[] = [];
        for (const section of pdfSections) {
          const secPrepared = prepareBookingDocumentText(section.text, BOOKING_TEXT_MAX);
          combined.push(...demoExtractDocument(secPrepared.text, cities, members, dates, section.name));
        }
        items = combined;
      } else {
        items = demoExtractDocument(prepared.text, cities, members, dates, claimedPrimary.name);
      }
      verification = verifyDocumentExtraction(prepared.text, signals, items, prepared);
    } else {
      const first = await callGrokForSingleDocument({
        documentName: claimedPrimary.name,
        text: prepared.text,
        imageDataUrls,
        pdfFiles: lowTextPdfs,
        cities,
        members,
        trip,
        dates,
        sessionHash: options.sessionHash,
        userId: options.userId,
      });
      items = first.items;
      verification = verifyDocumentExtraction(prepared.text, signals, items, prepared);
      await classification(primaryId, {
        runId, source, attempt: "first", original: first.original, items, issues: verification.issues, evidence,
      });

      if (!verification.ok) {
        retried = true;
        await observeExtraction(primaryId, "retry_started", { runId });
        try {
          const { items: retryItems, original } = await callGrokForSingleDocument({
            documentName: claimedPrimary.name,
            text: prepared.text,
            imageDataUrls,
            pdfFiles: lowTextPdfs,
            cities,
            members,
            trip,
            dates,
            sessionHash: options.sessionHash,
            userId: options.userId,
            retryFeedback: verification.issues,
          });
          const retryCheck = verifyDocumentExtraction(prepared.text, signals, retryItems, prepared);
          await classification(primaryId, {
            runId, source, attempt: "retry", original, items: retryItems, issues: retryCheck.issues, evidence,
          });
          if (retryCheck.ok || retryItems.length >= items.length) {
            winner = "retry";
            items = retryItems;
            verification = retryCheck;
          }
        } catch (retryErr) {
          await observeExtraction(primaryId, "retry_failed", { runId });
          const retryMsg = retryErr instanceof Error ? retryErr.message : "Retry failed";
          verification = {
            ok: false,
            issues: [...verification.issues, retryMsg],
            warnings: verification.warnings,
          };
        }
      }
    }

    if (source !== "llm") {
      await classification(primaryId, { runId, source, attempt: "first", items, issues: verification.issues, evidence });
    }
    await observeExtraction(primaryId, "selected", { runId, attempt: winner, items });
    const taggedItems = items.map((item) => ({
      ...item,
      sourceDocumentId: claimedPrimary.id,
    }));
    const category = categoryForImportItems(taggedItems);
    const warnings = [...verification.warnings, ...(verification.ok ? [] : verification.issues)];
    const extractionStatus = verification.ok ? "ready" : "needs_attention";

    const saved = await saveDocumentExtraction(claimedPrimary.id, {
      runId, primaryId,
      extractionStatus,
      extractedItems: taggedItems,
      extractionMeta: {
        charCount: prepared.charCount,
        truncated: prepared.truncated,
        warnings,
        retried,
        source,
        mergedDocumentIds: claimedSiblings.map((s) => s.id),
      },
      extractionError: null,
      category,
    });

    for (const sib of claimedSiblings) {
      await saveDocumentExtraction(sib.id, {
        runId, primaryId,
        extractionStatus: "ready",
        extractedItems: [],
        extractionMeta: { mergedDocumentIds: [claimedPrimary.id] },
        category,
      });
    }
    return saved;
  } catch (err) {
    const message = err instanceof Error ? err.message : "Could not read this document.";
    const failed = await saveDocumentExtraction(claimedPrimary.id, {
      runId, primaryId,
      extractionStatus: "failed",
      extractedItems: [],
      extractionMeta: { warnings: [message] },
      extractionError: message,
    });
    for (const sib of claimedSiblings) {
      await saveDocumentExtraction(sib.id, {
        runId, primaryId,
        extractionStatus: "failed",
        extractedItems: [],
        extractionError: message,
      });
    }
    return failed;
  }
}

/**
 * Extract waiting documents for a trip independently (never concatenated across bookings),
 * with bounded concurrency (CONCURRENCY = 2) and atomic DB lease claiming.
 */
export async function extractTripDocuments(
  scope: TripScope,
  documentIds: string[] | undefined,
  options: { sessionHash: string; userId?: string | null; force?: boolean },
): Promise<TripFolderDocument[]> {
  return runWithTrip(scope, async () => {
    let targets: TripFolderDocument[];
    if (documentIds && documentIds.length > 0 && options.force) {
      const loaded = await Promise.all(documentIds.map((id) => getTripDocument(id)));
      targets = loaded.filter((doc): doc is TripFolderDocument => Boolean(doc));
      // Also include any siblings sharing sourceInboundId so inbound email + attachments stay grouped.
      const inboundIds = new Set(targets.map((d) => d.sourceInboundId).filter((v): v is string => Boolean(v)));
      if (inboundIds.size > 0) {
        const allDocs = await listTripDocuments();
        for (const doc of allDocs) {
          if (doc.sourceInboundId && inboundIds.has(doc.sourceInboundId) && !targets.some((t) => t.id === doc.id)) {
            const full = await getTripDocument(doc.id);
            if (full) targets.push(full);
          }
        }
      }
    } else {
      targets = await listDocumentsNeedingExtraction(documentIds);
    }

    if (targets.length === 0) return [];
    const units = groupIntoExtractionUnits(targets);
    const results: TripFolderDocument[] = [];

    let cursor = 0;
    const worker = async () => {
      while (cursor < units.length) {
        const idx = cursor;
        cursor += 1;
        const unit = units[idx];
        if (!unit) continue;
        const result = await extractDocumentUnit(unit, options);
        if (result) results.push(result);
      }
    };

    const workers = Array.from({ length: Math.min(EXTRACTION_CONCURRENCY, units.length) }, () => worker());
    await Promise.all(workers);
    return results;
  });
}

/**
 * Schedule background extraction using Next.js `after()`.
 * In Vitest (`VITEST === "true"`), skips automatic unawaited background execution unless explicitly awaited
 * (or runs inline when `awaitInTest: true`) so tests stay deterministic and never leak handles across DB resets.
 */
export function scheduleDocumentExtraction(
  scope: TripScope,
  documentIds: string[],
  options: { sessionHash: string; userId?: string | null; awaitInTest?: boolean },
): Promise<void> | void {
  if (documentIds.length === 0) return;

  if (process.env.VITEST === "true") {
    if (options.awaitInTest) {
      return extractTripDocuments(scope, documentIds, {
        sessionHash: options.sessionHash,
        userId: options.userId,
      }).then(() => undefined);
    }
    return;
  }

  const work = extractTripDocuments(scope, documentIds, {
    sessionHash: options.sessionHash,
    userId: options.userId,
  }).catch((err) => {
    console.error("Background document extraction failed", err instanceof Error ? err.message : "");
  });

  try {
    after(() => work);
  } catch {
    void work;
  }
}
