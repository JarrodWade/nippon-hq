import { z } from "zod";
import { calendarDateSchema } from "./contract";
import { isClockTime } from "./train-display";

// Only a user-selected station from this list leaves the app. In particular,
// don't forward an event title, place search, hotel address or GPS position.
export const stations = {
  "Kansai Airport": "関西空港(鉄道)", "New Chitose Airport": "新千歳空港(鉄道)",
  "Narita T1": "成田空港(鉄道)", "Narita T2/3": "空港第２ビル(鉄道)",
  "Haneda T1/2 (Keikyu)": "羽田空港第１・第２ターミナル(京急)",
  "Haneda T3 (Keikyu)": "羽田空港第３ターミナル(京急)",
  "Haneda T1 (Monorail)": "羽田空港第１ターミナル(東京モノレール・ＪＡＬ利用)",
  "Haneda T2 (Monorail)": "羽田空港第２ターミナル(東京モノレール・ＡＮＡ利用)",
  "Haneda T3 (Monorail)": "羽田空港第３ターミナル(東京モノレール)",
  Kyoto: "京都", "Kyoto-Kawaramachi": "京都河原町", "Saga-Arashiyama": "嵯峨嵐山",
  Osaka: "大阪", "Shin-Osaka": "新大阪", "Osaka-Namba": "大阪難波",
  "Nankai Namba": "なんば(南海線)", "JR Namba": "ＪＲ難波", "Shin-Imamiya": "新今宮",
  Tennoji: "天王寺", Nara: "奈良", "Kintetsu-Nara": "近鉄奈良", "Shin-Kobe": "新神戸",
  Himeji: "姫路", Hiroshima: "広島", Hakata: "博多", Nagoya: "名古屋", Kanazawa: "金沢",
  Tokyo: "東京", Shinagawa: "品川", Shinjuku: "新宿", Shibuya: "渋谷", Ueno: "上野",
  "Keisei Ueno": "京成上野", Nippori: "日暮里", Hamamatsucho: "浜松町", Shimbashi: "新橋",
  Akihabara: "秋葉原", Ikebukuro: "池袋", Yokohama: "横浜", "Shin-Yokohama": "新横浜",
  Odawara: "小田原", "Hakone-Yumoto": "箱根湯本", Kamakura: "鎌倉", Sendai: "仙台",
  Sapporo: "札幌", "Shin-Sapporo": "新札幌", Otaru: "小樽", Hakodate: "函館",
  "Shin-Hakodate-Hokuto": "新函館北斗",
};
export type Station = keyof typeof stations;
export const stationNames = Object.keys(stations).sort() as Station[];

// Match whole labels only. Never turn a nearby hotel, arbitrary address or
// bare Namba/Narita/Haneda into a particular station or terminal.
function stationKey(label: string) {
  return label.normalize("NFKC").toLowerCase().trim().replace(/(?: station|駅)$/, "")
    .replaceAll("ō", "o").replaceAll("ū", "u").replace(/[\s‐‑–-]/g, "");
}

const aliases: Partial<Record<Station, string[]>> = {
  "Kansai Airport": ["KIX", "KIX Airport", "Kansai International Airport", "Kansai International Airport (KIX)", "関西空港", "関西国際空港"],
  "New Chitose Airport": ["CTS", "CTS Airport", "New Chitose Airport (CTS)", "新千歳空港"],
  "Narita T2/3": ["空港第２ビル"],
  "Nankai Namba": ["南海難波", "南海なんば", "Namba (Nankai)"],
  Shimbashi: ["Shinbashi"],
};
const labels = new Map<string, Station>();
for (const key of stationNames) {
  for (const label of [key, stations[key], ...(aliases[key] ?? [])]) labels.set(stationKey(label), key);
}

export function stationFor(endpoint: string): Station | "" {
  const name = stationKey(endpoint);
  const exact = labels.get(name);
  if (exact) return exact;

  // T3 at Narita uses the T2 station. At Haneda the same terminal serves
  // two distinct rail systems, so an operator choice is also required.
  const narita = /^(?:nrt|narita(?:international)?(?:airport)?(?:\(nrt\))?)(?:terminal|t)([123])$/.exec(name)
    ?? /^成田(?:国際)?空港第?([123])ターミナル$/.exec(name);
  if (narita) return narita[1] === "1" ? "Narita T1" : "Narita T2/3";

  const haneda = /^(?:hnd|haneda(?:airport)?)(?:terminal|t)([123])(\(keikyu\)|keikyu|\(monorail\)|monorail)$/.exec(name)
    ?? /^羽田空港第?([123])ターミナル(\(京急\)|京急|\(東京モノレール\)|東京モノレール)$/.exec(name);
  if (!haneda) return "";
  if (/keikyu|京急/.test(haneda[2])) return haneda[1] === "3" ? "Haneda T3 (Keikyu)" : "Haneda T1/2 (Keikyu)";
  return haneda[1] === "1" ? "Haneda T1 (Monorail)" : haneda[1] === "2" ? "Haneda T2 (Monorail)" : "Haneda T3 (Monorail)";
}

export const timetableSchema = z.object({
  from: z.enum(stationNames), to: z.enum(stationNames),
  mode: z.enum(["arrival", "departure"]),
  date: calendarDateSchema, time: z.string().refine(isClockTime),
}).strict().refine(value => value.from !== value.to);
export type TimetableQuery = z.infer<typeof timetableSchema>;
export type ScheduledLeg = { from: string; to: string; line: string; platform?: string; depart: string; arrive: string; walk: boolean };
export type TimetableResult = { legs: ScheduledLeg[]; checkedAt: number };

export function japanInstant(date: string, time: string) {
  return Date.parse(date + "T" + time + ":00+09:00");
}

export function stationDeadline(date: string, time: string, buffer: string) {
  if (!calendarDateSchema.safeParse(date).success || !isClockTime(time) ||
      !/^\d{1,4}$/.test(buffer) || Number(buffer) >= 1440) return null;
  const clock = new Date(Date.parse(date + "T" + time + ":00Z") - Number(buffer) * 60000).toISOString();
  return { date: clock.slice(0, 10), time: clock.slice(11, 16) };
}
