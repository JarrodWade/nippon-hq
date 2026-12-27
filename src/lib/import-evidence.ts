import type { ImportItem } from "./contract";
import { extractImportDates, normalizeImportDate, parseLabeledStayDates, type ImportDateContext } from "./dates";
import { stripForwardedEmailHeaders } from "./email-text";
import { parseFlightPlace } from "./flight-display";
import { hasExplicitRailSignal, looksLikeEventTicket, parseTrainTicket, trainTimeFromWhen } from "./train-import";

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

const ARTIST = /(?:ASIAN\s+KUNG[\s‐‑–-]*FU\s+GENERATION|アジアン[・\s]*カンフー[・\s]*ジェネレーション|アジカン|\bAKG\b)/i;
const ADMIN_DATE = /(?:issued?|order(?:ed)?|purchase|payment|pickup|deadline|sale|booking date|sent:|購入日|申込|受付|入金|発券|引換|期限|販売|支払)/i;

/** A single checkout, issue or payment date must never become a check-in. */
export function stayDatesFromEvidence(text: string, dates: ImportDateContext) {
  const body = stripForwardedEmailHeaders(text).normalize("NFKC")
    .replace(/チェックイン[：:]?/g, "Check-in: ").replace(/チェックアウト[：:]?/g, "Check-out: ")
    .replace(/\s+(?=check[ -]*out\b)/gi, "\n");
  const labeled = {
    ...parseLabeledStayDates(body, dates),
    checkInTime: trainTimeFromWhen(body.match(/^check[ -]*in\b(.*)$/im)?.[1]),
    checkOutTime: trainTimeFromWhen(body.match(/^check[ -]*out\b(.*)$/im)?.[1]),
  };
  if (labeled.checkIn || labeled.checkOut) return labeled;
  const ranges = body.split("\n").filter(line => !ADMIN_DATE.test(line)).flatMap(line =>
    [...line.matchAll(/\b(20\d{2}-\d{2}-\d{2})\s*(?:to|through|[-–—~〜])\s*(20\d{2}-\d{2}-\d{2})\b/gi)]);
  if (ranges.length !== 1) return labeled;
  return { ...labeled, checkIn: normalizeImportDate(ranges[0]![1], dates), checkOut: normalizeImportDate(ranges[0]![2], dates) };
}

/** Prefer a performance label over issue/pickup dates and doors-open times. */
export function eventFromEvidence(text: string, dates: ImportDateContext): ImportItem | null {
  const body = stripForwardedEmailHeaders(text).normalize("NFKC");
  if (!looksLikeEventTicket(body)) return null;
  const lines = body.split("\n").map(line => line.trim()).filter(Boolean);
  const eventLabel = body.match(/(?:公演日時?|開催日時?|(?:event|performance|concert|show)\s+date)\s*[:：]?\s*([^\n]+)/i)?.[1];
  const candidates = extractImportDates(lines.filter(line => !ADMIN_DATE.test(line)).join("\n"), dates);
  const checkIn = normalizeImportDate(eventLabel, dates) ?? (candidates.length === 1 ? candidates[0] : null);
  const title = body.match(/(?:公演名|アーティスト|artist|event|show)\s*:\s*([^\n]+)/i)?.[1]?.trim() ||
    body.match(ARTIST)?.[0] || lines.find(line => looksLikeEventTicket(line)) || "Event";
  const area = body.match(/(?:会場名?|venue)\s*:\s*([^\n]+)/i)?.[1]?.trim() ??
    body.match(/Kanamoto Hall|Nippon Budokan|Tokyo Dome|Sapporo Dome|Zepp \w+|カナモトホール|日本武道館/i)?.[0];
  const start = body.match(/(?:開演|\b(?:show\s*time|start(?:s| time)?))\s*[:：]?\s*(\d{1,2}:\d{2}(?:\s*[ap]m)?)/i) ??
    body.match(/(\d{1,2}:\d{2}(?:\s*[ap]m)?)\s*(?:START|開演)/i);
  const notes = lines.filter(line => /予約番号|引換票|申込番号|座席|整理番号|料金|開場|doors|seat|reservation|confirmation|pickup|price|円|¥/i.test(line))
    .join("\n").slice(0, 4000);
  return {
    kind: "idea", category: "events", title: title.slice(0, 200), city: null, area: area?.slice(0, 120) ?? null,
    checkIn, startTime: trainTimeFromWhen(start?.[1]), notes, checkOut: null, url: null,
    fromPlace: null, toPlace: null, departAt: null, arriveAt: null, travelers: null, confirmation: null,
    airline: null, flightNumber: null, trainName: null, trainNumber: null, car: null, seat: null,
  };
}

/** Keep source-local evidence separate from ticket fields proposed by the extractor. */
export function resolveImportEvidence(item: ImportItem, text: string, dates: ImportDateContext): ImportItem {
  if (item.kind === "hotel" || (item.kind === "idea" && item.category === "events")) return item;
  const own = [item.title, item.area, item.notes].filter(Boolean).join("\n");
  const route = Boolean(item.fromPlace && item.toPlace);
  const flight = (parseFlightPlace(item.fromPlace).code && parseFlightPlace(item.toPlace).code) ||
    /^[A-Z0-9]{2}\s*-?\d{1,4}$/i.test(item.flightNumber ?? "");
  if (item.kind === "flight" && flight) return item;
  const event = looksLikeEventTicket(own) || looksLikeEventTicket(text);
  const sourceRail = hasExplicitRailSignal(text);
  const itemRail = hasExplicitRailSignal([own, item.trainName, item.trainNumber].filter(Boolean).join(" "));
  const bookedRail = route && itemRail && (sourceRail || (!text.trim() && item.car && item.seat));

  if (event && !bookedRail && (item.kind === "train" || looksLikeEventTicket(own))) {
    const evidence = eventFromEvidence(looksLikeEventTicket(text) ? text : own, dates);
    if (!evidence) return item;
    return {
      ...item, ...evidence, url: item.url,
      notes: evidence.notes || item.notes,
      checkIn: evidence.checkIn ?? (item.kind === "idea" ? item.checkIn : null),
      area: evidence.area ?? item.area,
    };
  }
  if (item.kind === "train" || (!sourceRail && !bookedRail)) return item;
  if (!itemRail && (!route || event)) return item;
  const parsed = parseTrainTicket(text, dates);
  if (!bookedRail && (!parsed || parsed.fromPlace !== item.fromPlace || parsed.toPlace !== item.toPlace)) return item;
  return { ...item, kind: "train", airline: null, flightNumber: null, category: null };
}
