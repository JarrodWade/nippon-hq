import type { ImportItem } from "./contract";
import { lookupAirport } from "./airports";
import { normalizeImportDate, type ImportDateContext } from "./dates";
import { stripForwardedEmailHeaders } from "./email-text";
import { overnightArriveDate } from "./train-display";

export const EVENT_TICKET_RE =
  /\basian\s+kung[\s‐‑–-]*fu\s+generation\b|アジアン[・\s]*カンフー[・\s]*ジェネレーション|アジカン|\bakg\s+(?:tour|live|show)\b|\b(?:event\s+ticket|performance\s+date|doors\s*[:\d]|show\s*time|venue\s*:|artist\s*:)|\[?\s*ローチケ\s*\]?|ローソンチケット|\blawson\s+ticket\b|\bl-tike\b|イープラス|\beplus\b|チケットぴあ|\bticket\s+pia\b|公演日|公演日時|公演名|公演|会場名|会場|開演|開場|購入完了のお知らせ|当選のお知らせ|抽選結果|引換票番号|整理番号|ライブ|コンサート|ツアー|\bloppi\b|電子チケット|\bconcert\b|\blive\s+tour\b|\bdoors\s+open\b|\bstart\b.*(?:hall|arena|dome|stadium|theater|theatre)|\bkanamoto\s+hall\b|カナモトホール|\bbudokan\b|武道館|\bzepp\s+\w+\b|\bteamlab\b/i;

const STRONG_RAIL_HINT =
  /smart\s*ex|smartex|expy\.jp|ex\s*app|eki-?net|shinkansen|west\s*qr|jr[\s-]*(?:east|central|west|kyushu|hokkaido|shikoku)|jr(?:東日本|東海|西日本|九州|北海道|四国)|新幹線|スマート\s*EX|えきねっと|乗車券|特急券|新幹線eチケット|みどりの窓口|関空特急|はるか|haruka|narita\s*express|n'ex|skyliner|スカイライナー|(?:tokaido|sanyo|kyushu)\s+shinkansen/i;

const NAMED_TRAIN_HINT =
  /(?:\b(?:nozomi|hikari|kodama|mizuho|sakura|hayabusa|hayate|yamabiko|nasuno|komachi|tsubasa|tsubame|kamome|kagayaki|hakutaka|asama|tsurugi|toki|tanigawa|haruka|narita\s*express|thunderbird|romancecar|skyliner)\s*(?:no\.?\s*)?\d{1,4}\b|(?:のぞみ|ひかり|こだま|みずほ|さくら|はやぶさ|やまびこ|こまち|つばさ|つばめ|かもめ|かがやき|はくたか|あさま|とき|はるか)\s*\d{1,4}\s*号?)/i;

const HOTEL_CONFIRM_HINT =
  /booking\s+is\s+confirmed|you(?:'|’)re\s+booked\s+at|upcoming\s+stay|hotel\s+reservation|宿泊予約|(?:check[\s-]*in\b[\s\S]{0,240}check-?out\b)/i;

const TRANSIT_CUE_RE =
  /\b(?:station|train|rail|railway|express|platform|car\s*[:#.]?\s*\d+|coach\s*[:#.]?\s*\d+|jr)\b|駅|号車|番線|特急/i;

const FLIGHT_HINT =
  /\b(?:airlines?|airways|tigerair|eva\s*air|china\s*airlines|starlux|peach\s*aviation|zipair|scoot|jetstar|cathay\s*pacific|singapore\s*airlines|korean\s*air|asiana|flight\s*(?:no\.?|number|#|details?|itinerary|info|confirmation|status)?|boarding\s*(?:pass|gate|time)|e-?ticket|baggage\s*allowance|checked\s*baggage|check-?in\s*counter|(?:departure|arrival)\s*terminal|terminal\s*[1-4]|airport\s*code|pnr)\b|台灣虎航|台湾虎航|虎航|長榮航空|长荣航空|中華航空|中华航空|星宇航空|樂桃航空|乐桃航空|全日空|日本航空|航空公司|航空|航班|班機|班机|航段|航廈|航厦|登機證|登机牌|登機門|登机口|機票|机票|電子機票|电子客票|託運行李|托运行李|手提行李|機場|机场|桃園國際機場|桃园国际机场|關西國際機場|关西国际机场|関西国際空港|成田国際空港|羽田空港|航空券|搭乗券|フライト/i;

const NON_AIRPORT_THREE_LETTER = new Set([
  "THE", "AND", "FOR", "NOT", "YOU", "ARE", "ALL", "CAN", "DAY", "MAY", "MAR", "APR", "JUN", "JUL", "AUG",
  "SEP", "OCT", "NOV", "DEC", "MON", "TUE", "WED", "THU", "FRI", "SAT", "SUN", "CAR", "TAX", "FEE", "BAG",
  "ONE", "TWO", "AIR", "FLY", "USD", "JPY", "TWD", "NTD", "CNY", "HKD", "EUR", "GBP", "PNR", "ETA", "ETD",
  "UTC", "GMT", "JST", "CST", "MDT", "PST", "EST", "PDF", "URL", "SMS", "APP", "FAQ", "VIP", "NEW", "OLD",
  "OUT", "NOW", "USE", "GET", "HAS", "WAS", "ITS", "OUR", "WHO", "HOW", "WHY", "YES", "BUT", "NON", "PER",
  "VIA", "ADD", "SEE", "PAY", "SET", "TOP", "END", "LOW", "MAX", "MIN", "REF", "NUM", "EXT", "TEL", "FAX",
  "BOX", "INC", "LTD", "COM", "ORG", "NET", "GOV", "EDU", "JPG", "PNG", "FWD", "EXP", "INF", "CHD", "ADT",
  "MRS", "MRN", "DEP", "ARR", "INT", "DOM", "SVC", "WEB", "MAP", "IDN", "TAI", "OSA", "KYO", "TOK",
]);

const EXPLICIT_AIRLINE_FLIGHT =
  /\b(?:IT|NH|JL|BR|CI|JX|MM|GK|ZG|TR|JQ|UA|DL|AA|AC|CX|SQ|KE|OZ|CA|MU|CZ|HX|UO|7C|LJ|TW|BX|BC|HD|7G|FW|NU)\s?-?\d{1,4}\b/;

const RAIL_BOOKING_OPERATOR = /smart\s*ex|smartex|expy\.jp|eki-?net|west\s*qr|jr[\s-]*west|jr西日本|スマート\s*EX|えきねっと/i;

export function looksLikeEventTicket(text: string): boolean {
  return EVENT_TICKET_RE.test(text);
}

// Access directions and venue seating are common in concert and hotel notices.
const ACCESS = /\b(?:access|directions|getting (?:there|here)|nearest station|how to (?:get|reach)|recommended route|walk from)\b|アクセス|最寄り?駅|徒歩|交通案内/i;
const RAIL_TICKET = /\b(?:train|rail|shinkansen) (?:ticket|booking|reservation)|smart\s*ex|expy\.jp|eki-?net|west\s*qr|えきねっと|乗車券|特急券|乗車日|号車|\b(?:car|coach)[\s:#.]*\d+/i;

export function hasExplicitRailSignal(text: string): boolean {
  const body = text.split(/\r?\n/).filter(line => !ACCESS.test(line)).join("\n");
  if (!STRONG_RAIL_HINT.test(body) && !NAMED_TRAIN_HINT.test(body) && !RAIL_TICKET.test(body)) return false;
  if (!looksLikeEventTicket(text) && !HOTEL_CONFIRM_HINT.test(text) && !ACCESS.test(text)) return true;
  // Mixed documents need independent booking evidence and an actual station pair.
  return RAIL_TICKET.test(body) && Boolean(parseRouteLeg(body) ||
    (/(?:departure station|乗車駅|^from:)/im.test(body) && /(?:arrival station|降車駅|^to:)/im.test(body)));
}

/** Find distinct valid 3-letter IATA airport codes across the text, ignoring common English/currency words. */
export function findAirportCodes(text: string): string[] {
  const found: string[] = [];
  const add = (code: string) => {
    const upper = code.toUpperCase();
    if (NON_AIRPORT_THREE_LETTER.has(upper)) return;
    if (!lookupAirport(upper)) return;
    if (!found.includes(upper)) found.push(upper);
  };
  for (const match of text.matchAll(/[（(]\s*([A-Z]{3})\s*[）)]/g)) add(match[1]!);
  for (const match of text.matchAll(/\b([A-Z]{3})\b/g)) add(match[1]!);
  return found;
}

/** True when the text strongly looks like an airline flight confirmation (English, Mandarin, or Japanese). */
export function looksLikeFlightConfirmation(text: string): boolean {
  const cleaned = stripForwardedEmailHeaders(text);
  if (!cleaned) return false;
  const airports = findAirportCodes(cleaned);
  if (airports.length >= 2) return true;
  if (FLIGHT_HINT.test(cleaned)) return true;
  if (airports.length >= 1 && EXPLICIT_AIRLINE_FLIGHT.test(cleaned)) return true;
  return false;
}

const STATIONS = [
  "Kansai International Airport",
  "Shin-Hakodate-Hokuto",
  "New Chitose Airport",
  "Kansai-Airport",
  "Kansai Airport",
  "KIX",
  "Narita Airport",
  "NRT",
  "Haneda Airport",
  "HND",
  "CTS",
  "Kagoshima-Chuo",
  "Shin-Yamaguchi",
  "Shin-Shirakawa",
  "Shin-Yokohama",
  "Shin-Hanamaki",
  "Hakone-Yumoto",
  "Shin-Imamiya",
  "Shin-Chitose",
  "Tokyo Station",
  "Kyoto Station",
  "Hakata Station",
  "Gifu-Hashima",
  "Shin-Aomori",
  "Shin-Osaka",
  "Shin-Kobe",
  "Shin-Tosu",
  "Shin-Fuji",
  "Kawaguchiko",
  "Utsunomiya",
  "Shinagawa",
  "Karuizawa",
  "Hamamatsu",
  "Toyohashi",
  "Hiroshima",
  "Kagoshima",
  "Fukushima",
  "Ikebukuro",
  "Matsumoto",
  "Shizuoka",
  "Fukuyama",
  "Kumamoto",
  "Nagasaki",
  "Takasaki",
  "Kanazawa",
  "Koriyama",
  "Hakodate",
  "Shinjuku",
  "Yokohama",
  "Kamakura",
  "Takayama",
  "Odawara",
  "Maibara",
  "Okayama",
  "Fukuoka",
  "Sapporo",
  "Tsuruga",
  "Niigata",
  "Morioka",
  "Yamagata",
  "Shibuya",
  "Mishima",
  "Nagoya",
  "Himeji",
  "Kokura",
  "Hakata",
  "Nagano",
  "Toyama",
  "Sendai",
  "Aomori",
  "Hakone",
  "Atami",
  "Tennoji",
  "Kyoto",
  "Osaka",
  "Namba",
  "Omiya",
  "Fukui",
  "Akita",
  "Nikko",
  "Tokyo",
  "Ueno",
  "Kobe",
  "Nara",
  "関西国際空港",
  "新千歳空港",
  "新函館北斗",
  "鹿児島中央",
  "関西空港",
  "成田空港",
  "羽田空港",
  "新大阪",
  "新横浜",
  "新神戸",
  "新今宮",
  "軽井沢",
  "名古屋",
  "小田原",
  "天王寺",
  "東京",
  "京都",
  "博多",
  "品川",
  "広島",
  "金沢",
  "仙台",
  "上野",
  "大宮",
  "岡山",
  "姫路",
  "小倉",
  "熊本",
  "長野",
  "熱海",
  "三島",
  "静岡",
  "浜松",
  "難波",
];

const TRAIN_NAMES = [
  "Narita Express",
  "Yufuin no Mori",
  "Fuji Excursion",
  "Thunderbird",
  "Romancecar",
  "Shirasagi",
  "Hayabusa",
  "Yamabiko",
  "Kagayaki",
  "Hakutaka",
  "Kuroshio",
  "Skyliner",
  "Komachi",
  "Tsubasa",
  "Tsubame",
  "Tsurugi",
  "Tanigawa",
  "Shinano",
  "Nozomi",
  "Hikari",
  "Kodama",
  "Mizuho",
  "Sakura",
  "Kamome",
  "Hayate",
  "Nasuno",
  "Haruka",
  "Yakumo",
  "Asama",
  "Sonic",
  "Azusa",
  "Kaiji",
  "Toki",
  "Hida",
  "のぞみ",
  "ひかり",
  "こだま",
  "みずほ",
  "さくら",
  "つばめ",
  "かもめ",
  "はやぶさ",
  "やまびこ",
  "こまち",
  "つばさ",
  "かがやき",
  "はくたか",
  "あさま",
  "とき",
  "はるか",
];

const ARROW_SPLIT = /\s*(?:--+>|->|→|⇒|➡|—>|–>)\s*/;
const METADATA_LINE =
  /(?:\bas\s+of\b|\bsent\s+(?:according|on|at)\b|\bemail\s+is\s+sent\b|\b(?:issue[d]?|booking|purchase|payment|reservation|pickup)\s+(?:date|time|deadline|on|at)\b|発行日|発券日|購入日|予約日時?|引換期限|開票日期|\bupdated\s+(?:on|at)\b|https?:\/\/)/i;

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function isAscii(value: string): boolean {
  return /^[\x20-\x7e]+$/.test(value);
}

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
      const escaped = escapeRegex(name);
      if (isAscii(name)) {
        return `(?<![A-Za-z])${escaped}(?:\\s+Station)?(?![A-Za-z])`;
      }
      // Avoid matching Japanese mailing addresses like 東京都品川区 or 札幌市 as train stations.
      return `${escaped}(?:駅|(?![都府県市区町村]))`;
    });
  return new RegExp(`(${parts.join("|")})`, "gi");
}

function cleanStationName(value: string): string {
  return value
    .trim()
    .replace(/\s+Station$/i, "")
    .replace(/駅$/u, "")
    .replace(/^[\s\-–—:：・|]+|[\s\-–—:：・|,;]+$/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

const STATION_JP_TO_EN: Record<string, string> = {
  関西国際空港: "Kansai Airport",
  関西空港: "Kansai Airport",
  新千歳空港: "New Chitose Airport",
  成田空港: "Narita Airport",
  羽田空港: "Haneda Airport",
  天王寺: "Tennoji",
  難波: "Namba",
  新今宮: "Shin-Imamiya",
};

function canonicalStation(value: string): string {
  const cleaned = cleanStationName(value);
  if (STATION_JP_TO_EN[cleaned]) return STATION_JP_TO_EN[cleaned]!;
  if (
    cleaned.toLowerCase() === "kansai-airport" ||
    cleaned.toLowerCase() === "kansai international airport" ||
    cleaned.toUpperCase() === "KIX"
  ) {
    return "Kansai Airport";
  }
  if (cleaned.toUpperCase() === "NRT" || cleaned.toLowerCase() === "narita airport") {
    return "Narita Airport";
  }
  if (cleaned.toUpperCase() === "HND" || cleaned.toLowerCase() === "haneda airport") {
    return "Haneda Airport";
  }
  if (cleaned.toUpperCase() === "CTS" || cleaned.toLowerCase() === "new chitose airport") {
    return "New Chitose Airport";
  }
  const exact = STATIONS.find((name) => cleanStationName(name).toLowerCase() === cleaned.toLowerCase());
  return exact ? cleanStationName(exact) : cleaned;
}

function findStations(text: string): string[] {
  const found: string[] = [];
  const re = stationPattern();
  for (const match of text.matchAll(re)) {
    const name = canonicalStation(match[1]!);
    if (!found.some((row) => row.toLowerCase() === name.toLowerCase())) found.push(name);
  }
  return found;
}

function parseClock(text: string): string | null {
  const twelve = text.match(/\b(\d{1,2}):([0-5]\d)\s*([ap]m)\b/i);
  if (twelve) {
    let hour = Number(twelve[1]);
    const pm = twelve[3]!.toLowerCase() === "pm";
    if (hour >= 1 && hour <= 12) {
      if (pm && hour < 12) hour += 12;
      if (!pm && hour === 12) hour = 0;
      return `${String(hour).padStart(2, "0")}:${twelve[2]}`;
    }
  }
  const twenty = text.match(/(?<!\d)([01]?\d|2[0-3]):([0-5]\d)(?!\d)/);
  if (twenty) return `${twenty[1]!.padStart(2, "0")}:${twenty[2]}`;
  return null;
}

function parseStationAndClock(segment: string): { station: string | null; clock: string | null } {
  const raw = segment.trim();
  if (!raw || /@|https?:\/\//i.test(raw)) return { station: null, clock: null };
  const clock = parseClock(raw);
  const withoutClock = raw
    .replace(/[（(]\s*(?:\d{1,2}:[0-5]\d(?:\s*[ap]m)?|dep\.?|arr\.?|発|着)[^）)]*[）)]/gi, " ")
    .replace(/\b\d{1,2}:[0-5]\d(?:\s*[ap]m)?\b/gi, " ")
    .replace(/(?:発|着)\s*$/u, "")
    .trim();
  const known = findStations(withoutClock);
  if (known[0]) return { station: known[0], clock };
  const cleaned = cleanStationName(withoutClock);
  if (!cleaned || cleaned.length < 2 || cleaned.length > 50 || /\d{3,}/.test(cleaned)) {
    return { station: null, clock };
  }
  return { station: cleaned, clock };
}

type RouteLeg = {
  origin: string;
  destination: string;
  departTime: string | null;
  arriveTime: string | null;
  trainName: string | null;
  trainNumber: string | null;
};

function parseRouteLeg(text: string): RouteLeg | null {
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || /@|https?:\/\//i.test(line)) continue;
    const parts = line.split(ARROW_SPLIT);
    if (parts.length === 3) {
      const left = parseStationAndClock(parts[0]!);
      const mid = trainNameAndNumber(parts[1]!);
      const right = parseStationAndClock(parts[2]!);
      const hasEvidence =
        Boolean(left.clock && right.clock) ||
        Boolean(mid.trainName) ||
        (findStations(parts[0]!).length > 0 && findStations(parts[2]!).length > 0);
      if (left.station && right.station && hasEvidence && left.station.toLowerCase() !== right.station.toLowerCase()) {
        return {
          origin: left.station,
          destination: right.station,
          departTime: left.clock,
          arriveTime: right.clock,
          trainName: mid.trainName,
          trainNumber: mid.trainNumber,
        };
      }
    }
    if (parts.length === 2) {
      const left = parseStationAndClock(parts[0]!);
      const right = parseStationAndClock(parts[1]!);
      const hasEvidence =
        Boolean(left.clock && right.clock) ||
        (findStations(parts[0]!).length > 0 && findStations(parts[1]!).length > 0);
      if (left.station && right.station && hasEvidence && left.station.toLowerCase() !== right.station.toLowerCase()) {
        return {
          origin: left.station,
          destination: right.station,
          departTime: left.clock,
          arriveTime: right.clock,
          trainName: null,
          trainNumber: null,
        };
      }
    }
    const hyphen = line.match(/^(.+?)\s+[-–—]\s+(.+)$/);
    if (hyphen?.[1] && hyphen[2]) {
      const leftStations = findStations(hyphen[1]);
      const rightStations = findStations(hyphen[2]);
      if (
        leftStations[0] &&
        rightStations[0] &&
        leftStations[0].toLowerCase() !== rightStations[0].toLowerCase()
      ) {
        return {
          origin: leftStations[0],
          destination: rightStations[0],
          departTime: parseClock(hyphen[1]),
          arriveTime: parseClock(hyphen[2]),
          trainName: null,
          trainNumber: null,
        };
      }
    }
  }

  const stationAlts = [...STATIONS]
    .sort((a, b) => b.length - a.length)
    .map((name) => {
      const escaped = escapeRegex(name);
      return isAscii(name) ? `(?<![A-Za-z])${escaped}(?![A-Za-z])` : `${escaped}(?:駅|(?![都府県市区町村]))`;
    })
    .join("|");
  const toRe = new RegExp(
    `(${stationAlts})(?:\\s+Station|駅)?(?:\\s*[（(]?\\s*(\\d{1,2}:[0-5]\\d(?:\\s*[ap]m)?)\\s*[）)]?)?\\s+to\\s+(${stationAlts})(?:\\s+Station|駅)?(?:\\s*[（(]?\\s*(\\d{1,2}:[0-5]\\d(?:\\s*[ap]m)?)\\s*[）)]?)?`,
    "i",
  );
  const toMatch = text.match(toRe);
  if (toMatch?.[1] && toMatch?.[3]) {
    const origin = canonicalStation(toMatch[1]);
    const destination = canonicalStation(toMatch[3]);
    if (origin.toLowerCase() !== destination.toLowerCase()) {
      return {
        origin,
        destination,
        departTime: toMatch[2] ? parseClock(toMatch[2]) : null,
        arriveTime: toMatch[4] ? parseClock(toMatch[4]) : null,
        trainName: null,
        trainNumber: null,
      };
    }
  }

  const hyphenRe = new RegExp(
    `(${stationAlts})(?:\\s+Station|駅)?\\s+[-–—]\\s+(${stationAlts})(?:\\s+Station|駅)?`,
    "i",
  );
  const hyphenMatch = text.match(hyphenRe);
  if (hyphenMatch?.[1] && hyphenMatch[2]) {
    const origin = canonicalStation(hyphenMatch[1]);
    const destination = canonicalStation(hyphenMatch[2]);
    if (origin.toLowerCase() !== destination.toLowerCase()) {
      return {
        origin,
        destination,
        departTime: null,
        arriveTime: null,
        trainName: null,
        trainNumber: null,
      };
    }
  }
  return null;
}

function labeledStation(text: string, labels: RegExp): string | null {
  for (const match of text.matchAll(labels)) {
    const raw = match[1]?.trim();
    if (!raw || /@|https?:\/\//i.test(raw)) continue;
    if (/^(?:date|time)\b/i.test(raw)) continue;
    const stations = findStations(raw);
    if (stations[0]) return stations[0];
    const parsed = parseStationAndClock(raw);
    if (parsed.station && !normalizeImportDate(parsed.station)) return parsed.station;
  }
  return null;
}

function labeledClock(text: string, labels: RegExp): string | null {
  for (const match of text.matchAll(labels)) {
    const value = match[1];
    if (!value) continue;
    const clock = parseClock(value);
    if (clock) return clock;
  }
  return null;
}

function nonMetadataText(text: string): string {
  return text
    .split(/\r?\n/)
    .filter((line) => !METADATA_LINE.test(line))
    .join("\n");
}

function allClocks(text: string): string[] {
  const cleaned = nonMetadataText(text);
  const clocks: string[] = [];
  for (const match of cleaned.matchAll(/(?<!\d)(\d{1,2}:[0-5]\d(?:\s*[ap]m)?)(?!\d)/gi)) {
    const parsed = parseClock(match[1]!);
    if (parsed) clocks.push(parsed);
  }
  return clocks;
}

function withoutValidityWindows(text: string): string {
  return text
    .replace(/\(\s*\d{1,2}[/.]\d{1,2}[/.]20\d{2}\s*~?\s*\)/g, " ")
    .replace(/\b\d{1,2}[/.]\d{1,2}[/.]20\d{2}\s*~/g, " ")
    .replace(/\b(?:valid(?:ity)?(?:\s+(?:from|period|until))?|expires?)\b[:\s]*\d{1,2}[/.]\d{1,2}[/.]20\d{2}~?/gi, " ");
}

function dateFrom(text: string, dates?: ImportDateContext): string | null {
  const labeledRe =
    /^\s*[-*•]?\s*(?:departure\s*date|boarding\s*date|travel\s*date|ride\s*date|use\s*date|date\s+of\s+(?:departure|travel|boarding)|date|乗車日|出発日|利用日)\s*[:：\-]?\s*(.+)$/gim;
  for (const match of text.matchAll(labeledRe)) {
    const parsed = normalizeImportDate(match[1], dates);
    if (parsed) return parsed;
  }
  const body = withoutValidityWindows(nonMetadataText(text));
  return (
    normalizeImportDate(body.match(/\b(20\d{2}-\d{2}-\d{2})\b/)?.[1] ?? null, dates) ??
    normalizeImportDate(body, dates) ??
    normalizeImportDate(withoutValidityWindows(text), dates)
  );
}

function trainNameAndNumber(text: string): { trainName: string | null; trainNumber: string | null } {
  let fallback: { trainName: string; trainNumber: null } | null = null;
  for (const name of TRAIN_NAMES) {
    const escaped = escapeRegex(name);
    const pattern = isAscii(name)
      ? `(?<![A-Za-z])${escaped}(?![A-Za-z])\\s*(?:No\\.?\\s*)?(\\d{1,4})?(?:\\s*号)?`
      : `${escaped}\\s*(?:No\\.?\\s*)?(\\d{1,4})?(?:\\s*号)?`;
    const re = new RegExp(pattern, "gi");
    for (const match of text.matchAll(re)) {
      if (match[1]) return { trainName: name, trainNumber: match[1] };
      if (!fallback) fallback = { trainName: name, trainNumber: null };
    }
  }
  return fallback ?? { trainName: null, trainNumber: null };
}

export function normalizeTrainNameAndNumber(
  rawName: string | null | undefined,
  rawNumber: string | null | undefined,
): { trainName: string | null; trainNumber: string | null } {
  const nameText = rawName?.trim() ?? "";
  const cleanedNum = rawNumber?.trim().replace(/^(?:no\.?|#)\s*/i, "").replace(/\s*号$/, "").trim() || null;
  if (!nameText) return { trainName: null, trainNumber: cleanedNum };
  const detected = trainNameAndNumber(nameText);
  if (detected.trainName) {
    return {
      trainName: detected.trainName,
      trainNumber: cleanedNum ?? detected.trainNumber,
    };
  }
  if (!cleanedNum) {
    const split = nameText.match(/^(.+?)\s+(?:no\.?\s*)?(\d{1,4})(?:\s*号)?$/i);
    if (split?.[1] && split?.[2]) {
      return { trainName: split[1].trim(), trainNumber: split[2] };
    }
  }
  return { trainName: nameText, trainNumber: cleanedNum };
}

export function isPlausibleTrainConfirmation(value: string | null | undefined): boolean {
  const code = value?.trim() ?? "";
  if (code.length < 3 || code.length > 32) return false;
  if (/\s/.test(code)) return false;
  if (/\d/.test(code)) return true;
  return /^[A-Z]{5,12}$/.test(code);
}

function confirmationFrom(text: string): string | null {
  const explicitPatterns = [
    /(?:reservation|confirmation|booking)\s*(?:no\.?|number|code|ref(?:erence)?|#)\s*[:#：]?\s*([A-Z0-9][A-Z0-9-]{2,})\b/gi,
    /(?:予約番号|受付番号|確認番号)\s*[:#：]?\s*([A-Z0-9][A-Z0-9-]{2,})\b/gi,
    /(?:reservation|confirmation|booking)\s*[:#：]\s*([A-Z0-9][A-Z0-9-]{2,})\b/gi,
  ];
  for (const re of explicitPatterns) {
    for (const match of text.matchAll(re)) {
      const code = match[1]?.trim();
      if (code && isPlausibleTrainConfirmation(code)) return code;
    }
  }
  return null;
}

export function normalizeCar(value: string | null | undefined): string | null {
  const raw = value?.trim() ?? "";
  if (!raw) return null;
  const fromEnglish = raw.match(/(?:car|coach)(?:\s*no\.?)?\s*[:#.]?\s*(\d{1,2})\b/i);
  if (fromEnglish?.[1]) return fromEnglish[1];
  const fromJapanese = raw.match(/(\d{1,2})\s*号車/) ?? raw.match(/号車\s*[:：#]?\s*(\d{1,2})\b/);
  if (fromJapanese?.[1]) return fromJapanese[1];
  const bare = raw.match(/^[:#.]?\s*(\d{1,2})$/);
  if (bare?.[1]) return bare[1];
  return raw;
}

function formatSeatTokens(raw: string): string | null {
  const stripped = raw
    .trim()
    .replace(/^(?:seat|座席)(?:\s*no\.?)?\s*[:#：.]?\s*/i, "")
    .trim();
  if (!stripped) return null;
  const tokens: string[] = [];
  for (const match of stripped.matchAll(/(\d{1,2})\s*(?:[-–]|番)?\s*([A-Fa-f])(?:\s*席)?/g)) {
    tokens.push(`${match[1]}${match[2]!.toUpperCase()}`);
  }
  if (tokens.length > 0) return tokens.join(", ");
  return stripped;
}

export function normalizeSeat(value: string | null | undefined): string | null {
  if (!value?.trim()) return null;
  return formatSeatTokens(value);
}

function seatFrom(text: string): { seat: string | null; car: string | null } {
  const car =
    text.match(/(?:^|[\s,·/|(\[])(?:car|coach)(?:\s*no\.?)?\s*[:#.]?\s*(\d{1,2})\b/i)?.[1] ??
    text.match(/(\d{1,2})\s*号車/)?.[1] ??
    text.match(/号車\s*[:：#]?\s*(\d{1,2})\b/)?.[1] ??
    null;

  const labeledSeat =
    text.match(
      /(?:^|[\s,·/|(\[])seat(?:\s*no\.?)?\s*[:#.]?\s*(\d{1,2}\s*[-–]?\s*[A-F](?:\s*[,/&]\s*\d{1,2}\s*[-–]?\s*[A-F])*)\b/i,
    )?.[1] ??
    text.match(
      /座席\s*[:：#]?\s*(\d{1,2}\s*(?:[-–]|番)?\s*[A-F](?:\s*席)?(?:\s*[,、/&]\s*\d{1,2}\s*(?:[-–]|番)?\s*[A-F](?:\s*席)?)*)/i,
    )?.[1] ??
    null;
  if (labeledSeat) return { seat: formatSeatTokens(labeledSeat), car };

  const jpSeat = text.match(/(\d{1,2})\s*番\s*([A-F])\s*席/i);
  if (jpSeat) return { seat: `${jpSeat[1]}${jpSeat[2]!.toUpperCase()}`, car };

  const fallbackText = text
    .split(/\r?\n/)
    .filter((line) => !/https?:\/\/|ic\s*card|membership\s*id|reservation\s*(?:no|number)/i.test(line))
    .join("\n");
  const bareSeat = fallbackText.match(/(?<![A-Z0-9-])(\d{1,2}[A-F])(?![A-Z0-9-])/)?.[1] ?? null;
  return { seat: bareSeat, car };
}

function notesFrom(text: string): string {
  const notes: string[] = [];
  if (/(?:^|\n)\s*green(?:\s+car)?\s*(?:\n|$)|\bgreen\s+car\b|グリーン車?/i.test(text)) {
    notes.push("Green Car");
  } else if (/\bgran\s*class\b|グランクラス/i.test(text)) {
    notes.push("Gran Class");
  }
  if (/\boversized\s+baggage\b|特大荷物/i.test(text)) {
    notes.push("Oversized baggage area");
  }
  if (/^\s*-?\s*ic\s+card\s+for\s+boarding\b|touch\s+your\s+ic\s+card|交通系icカード/im.test(text)) {
    notes.push("IC card boarding");
  }
  const validity = text.match(/\(\s*(\d{1,2}[/.]\d{1,2}[/.]20\d{2})\s*~\s*\)/) ??
    text.match(/\bvalid(?:ity)?(?:\s+from)?\s*[:\-]?\s*(\d{1,2}[/.]\d{1,2}[/.]20\d{2})/i);
  if (validity?.[1]) notes.push(`Valid from ${validity[1]}`);
  if (/\b1\s*way\b|\bone[-\s]?way\b/i.test(text)) notes.push("One way");
  return notes.join(" · ");
}

export function looksLikeTrainTicket(text: string): boolean {
  if (!text.trim()) return false;
  const cleaned = stripForwardedEmailHeaders(text);
  if (!cleaned) return false;
  if ((looksLikeEventTicket(cleaned) || HOTEL_CONFIRM_HINT.test(cleaned) || ACCESS.test(cleaned)) &&
      !hasExplicitRailSignal(text)) return false;
  if (looksLikeFlightConfirmation(cleaned)) {
    const named = trainNameAndNumber(cleaned);
    if (named.trainName && named.trainNumber) return true;
    if (RAIL_BOOKING_OPERATOR.test(text)) return true;
    // "E-Ticket" alone is not enough to treat the file as a flight.
    // Rail tickets often use that wording, including airport expresses.
    if (!EXPLICIT_AIRLINE_FLIGHT.test(cleaned) && findAirportCodes(cleaned).length < 2) {
      if (hasExplicitRailSignal(text)) return true;
      const named = trainNameAndNumber(cleaned);
      const route = parseRouteLeg(cleaned);
      if (route && (named.trainName || TRANSIT_CUE_RE.test(cleaned))) return true;
    }
    return false;
  }
  if (STRONG_RAIL_HINT.test(text) || RAIL_TICKET.test(cleaned)) return true;
  if (NAMED_TRAIN_HINT.test(cleaned) && !looksLikeEventTicket(cleaned)) return true;
  if (HOTEL_CONFIRM_HINT.test(cleaned)) return false;
  const route = parseRouteLeg(cleaned);
  if (route && TRANSIT_CUE_RE.test(cleaned) && (route.departTime || route.arriveTime || confirmationFrom(cleaned))) return true;
  return false;
}

// Repeated reservation headers form strong boundaries. Never let the first
// ticket supply dates or seat numbers to a later, different train.
function railSections(text: string): string[] {
  for (const marker of [
    /(?=^[ \t-]*(?:(?:reservation|booking)\s*(?:number|no\.?)|予約番号|受付番号)\s*[:：#])/gim,
    /(?=^[ \t-]*(?:departure date|乗車日|出発日)\s*[:：])/gim,
    /(?=^[ \t-]*(?:outbound|return|往路|復路)\s*[:：])/gim,
  ]) {
    const starts = Array.from(text.matchAll(marker), hit => hit.index);
    if (starts.length > 1) return starts.map((start, i) => text.slice(start, starts[i + 1]));
  }
  return [text];
}

export function railLegCount(text: string): number {
  if (!looksLikeTrainTicket(text)) return 0;
  const services = new Set(text.split(/\r?\n/).filter(line =>
    /\d{1,2}[:：]\d{2}.+(?:→|->|⇒|＞).+\d{1,2}[:：]\d{2}/.test(line),
  ).map(line => line.trim().toLowerCase()));
  return Math.max(services.size, railSections(text).length);
}

export function parseTrainTickets(text: string, dates?: ImportDateContext): ImportItem[] {
  if (!looksLikeTrainTicket(text)) return [];
  const sections = railSections(text);
  return sections.flatMap(section => {
    const item = parseTrainTicket(section, dates);
    return item ? [item] : [];
  });
}

export function parseTrainTicket(text: string, dates?: ImportDateContext): ImportItem | null {
  if (railLegCount(text) > 1) return null;
  if (!text.trim() || !looksLikeTrainTicket(text)) return null;
  const cleaned = stripForwardedEmailHeaders(text);
  if (!cleaned) return null;

  const leg = parseRouteLeg(cleaned);
  const labeledFrom = labeledStation(
    cleaned,
    /^\s*[-*•]?\s*(?:from|departure\s+station|origin|boarding\s+station|出発駅?|乗車駅)\s*[:：\-]\s*(.+)$/gim,
  );
  const labeledTo = labeledStation(
    cleaned,
    /^\s*[-*•]?\s*(?:to|arrival\s+station|destination|alighting\s+station|到着駅?|降車駅)\s*[:：\-]\s*(.+)$/gim,
  );
  const stations = findStations(cleaned);
  const origin = leg?.origin || labeledFrom || stations[0] || null;
  const destination =
    leg?.destination || labeledTo || stations.find((name) => name.toLowerCase() !== origin?.toLowerCase()) || null;
  if (!origin || !destination) return null;

  const date = dateFrom(cleaned, dates);
  const clocks = allClocks(cleaned);
  const departTime =
    leg?.departTime ??
    labeledClock(cleaned, /^\s*[-*•]?\s*(?:depart(?:ure|s|ing)?(?:\s*time)?|leaves?|出発(?:時刻)?)\s*[:：\-]?\s*(.+)$/gim) ??
    clocks[0] ??
    null;
  const arriveTime =
    leg?.arriveTime ??
    labeledClock(cleaned, /^\s*[-*•]?\s*(?:arriv(?:e|es|al|ing)?(?:\s*time)?|到着(?:時刻)?)\s*[:：\-]?\s*(.+)$/gim) ??
    clocks[1] ??
    null;

  const detectedTrain = trainNameAndNumber(cleaned);
  const trainName = leg?.trainName ?? detectedTrain.trainName;
  const trainNumber = leg?.trainNumber ?? detectedTrain.trainNumber;
  const { seat, car } = seatFrom(cleaned);
  const confirmation = confirmationFrom(cleaned);
  const title = [trainName, trainNumber].filter(Boolean).join(" ") || `${origin} to ${destination}`;
  const arriveDate = arriveTime ? overnightArriveDate(date, departTime, arriveTime) : null;

  return blankTrain({
    title,
    fromPlace: origin,
    toPlace: destination,
    departAt: date && departTime ? `${date}T${departTime}:00` : date ?? departTime,
    arriveAt: arriveDate && arriveTime ? `${arriveDate}T${arriveTime}:00` : arriveDate ?? arriveTime,
    confirmation,
    seat,
    trainName,
    trainNumber,
    car,
    notes: notesFrom(cleaned),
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
