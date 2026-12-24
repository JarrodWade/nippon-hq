import type { ImportItem } from "./contract";
import { normalizeImportDate, type ImportDateContext } from "./dates";
import { overnightArriveDate } from "./train-display";

const TRAIN_HINT =
  /smart\s*ex|smartex|eki-?net|shinkansen|jr\s*(east|central|west|kyushu)|nozomi|hikari|kodama|mizuho|sakura|hayabusa|komachi|tsubasa|tokaido|sanyo|kyushu|新幹線|のぞみ|ひかり|こだま|みずほ|さくら|はやぶさ|スマート\s*EX|えきねっと/i;

const AIRPORT_PAIR = /\b[A-Z]{3}\b.*\b[A-Z]{3}\b/;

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
  const escaped = STATIONS.map((name) => name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).sort((a, b) => b.length - a.length);
  return new RegExp(`(${escaped.join("|")})(?:\\s+Station|駅)?`, "gi");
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
  const car = text.match(/(?:car|coach|号車)\s*[:#]?\s*(\d{1,2})/i)?.[1] ?? null;
  const seat =
    text.match(/(?:seat|座席)\s*[:#]?\s*([0-9]{1,2}\s*[A-F])/i)?.[1]?.replace(/\s+/g, "") ??
    text.match(/\b(\d{1,2}[A-F])\b/)?.[1] ??
    null;
  return { seat, car };
}

export function looksLikeTrainTicket(text: string): boolean {
  if (TRAIN_HINT.test(text)) return true;
  const stations = findStations(text);
  if (stations.length >= 2 && !AIRPORT_PAIR.test(text)) return true;
  return false;
}

export function parseTrainTicket(text: string, dates?: ImportDateContext): ImportItem | null {
  if (!text.trim() || !looksLikeTrainTicket(text)) return null;
  const labeledFrom = labeledStation(text, /(?:\bfrom\b|\bdeparture(?:\s+station)?\b|\borigin\b|出発)\s*[:\-]?\s*([^\n]+)/i);
  const labeledTo = labeledStation(text, /(?:\bto\b|\barrival(?:\s+station)?\b|\bdestination\b|到着)\s*[:\-]?\s*([^\n]+)/i);
  const arrow = text.match(
    new RegExp(`(${STATIONS.map((name) => name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})(?:\\s+Station|駅)?\\s*(?:→|->|to)\\s*(${STATIONS.map((name) => name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})`, "i"),
  );
  const stations = findStations(text);
  const origin = labeledFrom || arrow?.[1] || stations[0] || null;
  const destination = labeledTo || arrow?.[2] || stations.find((name) => name.toLowerCase() !== origin?.toLowerCase()) || null;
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
