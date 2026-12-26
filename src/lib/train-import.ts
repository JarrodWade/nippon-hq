import type { ImportItem } from "./contract";
import { normalizeImportDate, type ImportDateContext } from "./dates";
import { overnightArriveDate } from "./train-display";

export const EVENT_TICKET_RE =
  /\[?\s*ローチケ\s*\]?|ローソンチケット|\blawson\s+ticket\b|\bl-tike\b|イープラス|\beplus\b|チケットぴあ|\bticket\s+pia\b|公演日|公演日時|公演名|公演|会場名|会場|開演|開場|購入完了のお知らせ|当選のお知らせ|抽選結果|引換票番号|整理番号|ライブ|コンサート|ツアー|\bloppi\b|電子チケット|\bconcert\b|\blive\s+tour\b|\bdoors\s+open\b|\bstart\b.*(?:hall|arena|dome|stadium|theater|theatre)|\bkanamoto\s+hall\b|カナモトホール|\bbudokan\b|武道館|\bzepp\s+\w+\b|\bteamlab\b/i;

const STRONG_RAIL_HINT =
  /smart\s*ex|smartex|eki-?net|shinkansen|jr\s*(?:east|central|west|kyushu|hokkaido|shikoku)|jr(?:東日本|東海|西日本|九州|北海道|四国)|新幹線|スマート\s*EX|えきねっと|乗車券|特急券|新幹線eチケット|みどりの窓口|(?:tokaido|sanyo|kyushu)\s+shinkansen/i;

const NAMED_TRAIN_HINT =
  /(?:\b(?:nozomi|hikari|kodama|mizuho|sakura|hayabusa|komachi|tsubasa|tsubame)\s*(?:no\.?\s*)?\d{1,4}\b|(?:のぞみ|ひかり|こだま|みずほ|さくら|はやぶさ)\s*\d{1,4}\s*号?)/i;

const HOTEL_CONFIRM_HINT =
  /booking\s+is\s+confirmed|you(?:'|’)re\s+booked\s+at|upcoming\s+stay|hotel\s+reservation|宿泊予約|(?:check[\s-]*in\b[\s\S]{0,240}check-?out\b)/i;

const TRANSIT_CUE_RE =
  /\b(?:station|train|rail|railway|express|platform|car\s*\d+|coach\s*\d+|seat|depart(?:ure|s|ing)?|arriv(?:e|es|al|ing)?|jr)\b|駅|号車|指定席|自由席|出発|到着|番線|特急/i;

const AIRPORT_PAIR = /(?<![A-Za-z0-9])[A-Z]{3}(?![A-Za-z0-9]).*(?<![A-Za-z0-9])[A-Z]{3}(?![A-Za-z0-9])/;

export function looksLikeEventTicket(text: string): boolean {
  return EVENT_TICKET_RE.test(text);
}

export function hasExplicitRailSignal(text: string): boolean {
  return STRONG_RAIL_HINT.test(text) || NAMED_TRAIN_HINT.test(text);
}

const STATIONS = [
  "Kagoshima-Chuo",
  "Shin-Hakodate-Hokuto",
  "Shin-Yokohama",
  "Shin-Osaka",
  "Shin-Kobe",
  "Hakone-Yumoto",
  "Tokyo Station",
  "Kyoto Station",
  "Hakata Station",
  "Shinagawa",
  "Odawara",
  "Hiroshima",
  "Fukuoka",
  "Sapporo",
  "Kanazawa",
  "Nagoya",
  "Hakata",
  "Hakone",
  "Kyoto",
  "Osaka",
  "Tokyo",
  "Sendai",
  "Ueno",
  "Kobe",
  "Nara",
  "新大阪",
  "東京",
  "京都",
  "博多",
  "品川",
  "小田原",
  "新横浜",
];

const TRAIN_NAMES = ["Nozomi", "Hikari", "Kodama", "Mizuho", "Sakura", "Hayabusa", "Komachi", "Tsubasa", "Tsubame", "のぞみ", "ひかり", "こだま", "みずほ", "さくら", "はやぶさ"];

function blankTrain(partial: Partial<ImportItem> & Pick<ImportItem, "title">): ImportItem {
  return {
    kind: "train",
    city: null,
    notes: "",
    url: null,
    checkIn: null,
    checkOut: null,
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

function stationPattern(): RegExp {
  const parts = [...STATIONS]
    .sort((a, b) => b.length - a.length)
    .map((name) => {
      const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      if (/^[A-Za-z0-9\s-]+$/.test(name)) {
        return `(?<![A-Za-z])${escaped}(?:\\s+Station)?(?![A-Za-z])`;
      }
      // Avoid matching Japanese mailing addresses like 東京都品川区 or 札幌市 as train stations.
      return `${escaped}(?:駅|(?![都府県市区町村]))`;
    });
  return new RegExp(`(${parts.join("|")})`, "gi");
}

function findStations(text: string): string[] {
  const found: string[] = [];
  const re = stationPattern();
  for (const match of text.matchAll(re)) {
    const name = match[1]!.replace(/\s+Station$/i, "").replace(/駅$/u, "");
    if (!found.some((row) => row.toLowerCase() === name.toLowerCase())) found.push(name);
  }
  return found;
}

function extractExplicitRoute(text: string): { origin: string; destination: string } | null {
  const labeledFrom = labeledStation(text, /(?:\bfrom\b|\bdeparture(?:\s+station)?\b|\borigin\b|出発|乗車駅)\s*[:：\-]?\s*([^\n]+)/i);
  const labeledTo = labeledStation(text, /(?:\bto\b|\barrival(?:\s+station)?\b|\bdestination\b|到着|降車駅)\s*[:：\-]?\s*([^\n]+)/i);
  if (labeledFrom && labeledTo && labeledFrom.toLowerCase() !== labeledTo.toLowerCase()) {
    return { origin: labeledFrom, destination: labeledTo };
  }
  const stationUnit = [...STATIONS]
    .sort((a, b) => b.length - a.length)
    .map((name) => {
      const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      if (/^[A-Za-z0-9\s-]+$/.test(name)) {
        return `(?<![A-Za-z])${escaped}(?:\\s+Station)?(?![A-Za-z])`;
      }
      return `${escaped}(?:駅|(?![都府県市区町村]))`;
    })
    .join("|");
  const arrow = text.match(
    new RegExp(
      `(${stationUnit})(?:\\s+\\d{1,2}:\\d{2})?\\s*(?:→|->|⇒|\\bto\\b)\\s*(${stationUnit})`,
      "i",
    ),
  );
  if (arrow?.[1] && arrow?.[2]) {
    const origin = arrow[1].replace(/\s+Station$/i, "").replace(/駅$/u, "");
    const destination = arrow[2].replace(/\s+Station$/i, "").replace(/駅$/u, "");
    if (origin.toLowerCase() !== destination.toLowerCase()) {
      return { origin, destination };
    }
  }
  return null;
}

function labeledStation(text: string, labels: RegExp): string | null {
  const match = text.match(labels);
  if (!match?.[1]) return null;
  const stations = findStations(match[1]);
  return stations[0] ?? match[1].trim().split(/\s{2,}|\n/)[0]?.trim() ?? null;
}

function parseClock(text: string): string | null {
  const twenty = text.match(/\b([01]?\d|2[0-3]):([0-5]\d)\b/);
  if (twenty) return `${twenty[1]!.padStart(2, "0")}:${twenty[2]}`;
  const twelve = text.match(/\b(\d{1,2}):([0-5]\d)\s*([ap]m)\b/i);
  if (!twelve) return null;
  let hour = Number(twelve[1]);
  const pm = twelve[3]!.toLowerCase() === "pm";
  if (hour < 1 || hour > 12) return null;
  if (pm && hour < 12) hour += 12;
  if (!pm && hour === 12) hour = 0;
  return `${String(hour).padStart(2, "0")}:${twelve[2]}`;
}

function labeledClock(text: string, labels: RegExp): string | null {
  const match = text.match(labels);
  return match?.[1] ? parseClock(match[1]) : null;
}

function allClocks(text: string): string[] {
  const clocks: string[] = [];
  for (const match of text.matchAll(/\b([01]?\d|2[0-3]):([0-5]\d)\b/g)) {
    clocks.push(`${match[1]!.padStart(2, "0")}:${match[2]}`);
  }
  return clocks;
}

function trainNameAndNumber(text: string): { trainName: string | null; trainNumber: string | null } {
  for (const name of TRAIN_NAMES) {
    const re = new RegExp(`${name}\\s*(?:No\\.?\\s*)?(\\d{1,4})?`, "i");
    const match = text.match(re);
    if (match) return { trainName: name, trainNumber: match[1] ?? null };
  }
  return { trainName: null, trainNumber: null };
}

function confirmationFrom(text: string): string | null {
  const labeled = text.match(
    /(?:reservation|confirmation|予約番号|受付番号)(?:\s*(?:no\.?|number|#))?\s*[:#]?\s*([A-Z0-9][A-Z0-9-]{3,})/i,
  );
  return labeled?.[1] ?? null;
}

function seatFrom(text: string): { seat: string | null; car: string | null } {
  const car =
    text.match(/(\d{1,2})\s*号車/)?.[1] ??
    text.match(/(?:car|coach)\s*[:#]?\s*(\d{1,2})/i)?.[1] ??
    null;
  const seat =
    text.match(/(?:seat|座席)\s*[:#]?\s*([0-9]{1,2}\s*[A-F])/i)?.[1]?.replace(/\s+/g, "") ??
    text.match(/\b(\d{1,2}[A-F])\b/)?.[1] ??
    null;
  return { seat, car };
}

export function looksLikeTrainTicket(text: string): boolean {
  if (!text.trim()) return false;
  if (looksLikeEventTicket(text) && !STRONG_RAIL_HINT.test(text)) return false;
  if (STRONG_RAIL_HINT.test(text)) return true;
  if (NAMED_TRAIN_HINT.test(text) && !looksLikeEventTicket(text)) return true;
  if (HOTEL_CONFIRM_HINT.test(text) || AIRPORT_PAIR.test(text)) return false;
  const route = extractExplicitRoute(text);
  if (route && TRANSIT_CUE_RE.test(text)) return true;
  return false;
}

export function parseTrainTicket(text: string, dates?: ImportDateContext): ImportItem | null {
  if (!text.trim() || !looksLikeTrainTicket(text)) return null;
  const explicitRoute = extractExplicitRoute(text);
  const labeledFrom = labeledStation(text, /(?:\bfrom\b|\bdeparture(?:\s+station)?\b|\borigin\b|出発|乗車駅)\s*[:：\-]?\s*([^\n]+)/i);
  const labeledTo = labeledStation(text, /(?:\bto\b|\barrival(?:\s+station)?\b|\bdestination\b|到着|降車駅)\s*[:：\-]?\s*([^\n]+)/i);
  const stations = findStations(text);
  const origin = explicitRoute?.origin || labeledFrom || stations[0] || null;
  const destination =
    explicitRoute?.destination || labeledTo || stations.find((name) => name.toLowerCase() !== origin?.toLowerCase()) || null;
  if (!origin || !destination) return null;

  const date =
    normalizeImportDate(text.match(/\b(20\d{2}-\d{2}-\d{2})\b/)?.[1] ?? null, dates) ??
    normalizeImportDate(text, dates);
  const departTime =
    labeledClock(text, /(?:\bdepart(?:ure|s|ing)?\b|\bleave[s]?\b|出発)\s*[:\-]?\s*([^\n]+)/i) ?? allClocks(text)[0] ?? null;
  const arriveTime =
    labeledClock(text, /(?:\barriv(?:e|es|al|ing)?\b|到着)\s*[:\-]?\s*([^\n]+)/i) ?? allClocks(text)[1] ?? null;
  const { trainName, trainNumber } = trainNameAndNumber(text);
  const { seat, car } = seatFrom(text);
  const confirmation = confirmationFrom(text);
  const title = [trainName, trainNumber].filter(Boolean).join(" ") || `${origin} to ${destination}`;
  const arriveDate = overnightArriveDate(date, departTime, arriveTime);
  return blankTrain({
    title,
    fromPlace: origin,
    toPlace: destination,
    departAt: date && departTime ? `${date}T${departTime}:00` : date,
    arriveAt: arriveDate && arriveTime ? `${arriveDate}T${arriveTime}:00` : arriveDate,
    confirmation,
    seat,
    trainName,
    trainNumber,
    car,
    notes: [car ? `Car ${car}` : "", seat ? `Seat ${seat}` : ""].filter(Boolean).join(" · "),
  });
}

export function trainDateFromWhen(value: string | null | undefined, dates?: ImportDateContext): string | null {
  if (!value) return null;
  const iso = value.match(/(20\d{2}-\d{2}-\d{2})/);
  if (iso) return iso[1]!;
  return normalizeImportDate(value, dates);
}

export function trainTimeFromWhen(value: string | null | undefined): string | null {
  if (!value) return null;
  const iso = value.match(/T(\d{2}:\d{2})(?::\d{2})?/);
  if (iso) return iso[1]!;
  return parseClock(value);
}
