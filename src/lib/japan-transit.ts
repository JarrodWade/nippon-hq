import { z } from "zod";
import { calendarDateSchema } from "./contract";
import { isClockTime } from "./train-display";

// Only a user-selected station from this list leaves the app. In particular,
// don't forward an event title, place search, hotel address or GPS position.
export const stations = {
  "Kansai Airport": "関西空港(鉄道)", Kyoto: "京都", Osaka: "大阪", "Shin-Osaka": "新大阪",
  Tennoji: "天王寺", Nara: "奈良", "Kintetsu-Nara": "近鉄奈良", "Shin-Kobe": "新神戸",
  Himeji: "姫路", Hiroshima: "広島", Hakata: "博多", Nagoya: "名古屋", Kanazawa: "金沢",
  Tokyo: "東京", Shinagawa: "品川", Shinjuku: "新宿", Shibuya: "渋谷", Ueno: "上野",
  Akihabara: "秋葉原", Ikebukuro: "池袋", Yokohama: "横浜", "Shin-Yokohama": "新横浜",
  Odawara: "小田原", Sendai: "仙台", Sapporo: "札幌", "New Chitose Airport": "新千歳空港(鉄道)",
};
export type Station = keyof typeof stations;
export const stationNames = Object.keys(stations) as Station[];

export function stationFor(endpoint: string) {
  const name = endpoint.trim().replace(/(?: station|駅)$/i, "").toLowerCase();
  if (name === "kix airport" || name === "関西空港") return "Kansai Airport";
  if (name === "cts airport" || name === "新千歳空港") return "New Chitose Airport";
  return stationNames.find(key => key.toLowerCase() === name || stations[key] === name) ?? "";
}

export const timetableSchema = z.object({
  from: z.enum(stationNames), to: z.enum(stationNames),
  mode: z.enum(["arrival", "departure"]),
  date: calendarDateSchema, time: z.string().refine(isClockTime),
}).strict().refine(value => value.from !== value.to);
export type TimetableQuery = z.infer<typeof timetableSchema>;
export type ScheduledLeg = { from: string; to: string; line: string; depart: string; arrive: string; walk: boolean };
export type TimetableResult = { legs: ScheduledLeg[]; checkedAt: number };

export function japanInstant(date: string, time: string) {
  return Date.parse(date + "T" + time + ":00+09:00");
}

export function stationDeadline(date: string, time: string, buffer: string) {
  if (!/^\d{1,4}$/.test(buffer) || Number(buffer) >= 1440) return null;
  const clock = new Date(Date.parse(date + "T" + time + ":00Z") - Number(buffer) * 60000).toISOString();
  return { date: clock.slice(0, 10), time: clock.slice(11, 16) };
}
