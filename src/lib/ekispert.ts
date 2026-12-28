import { get } from "node:https";
import { z } from "zod";
import { sql } from "./db";
import { japanInstant, stations, type ScheduledLeg, type TimetableQuery } from "./japan-transit";

export function timetableBudget() {
  const raw = process.env.EKISPERT_DAILY_LIMIT ?? "";
  return process.env.EKISPERT_API_KEY?.trim() && /^[1-9]\d{0,3}$/.test(raw) ? Number(raw) : 0;
}

// Count attempts, including timeouts, before contacting the provider.
export async function reserveLookup(limit: number) {
  if (!limit) return false;
  const rows = await sql(`insert into ekispert_budget (day,attempts)
    values ((now() at time zone 'Asia/Tokyo')::date,1)
    on conflict (singleton) do update set day=excluded.day,
      attempts=case when ekispert_budget.day=excluded.day then ekispert_budget.attempts+1 else 1 end
    where ekispert_budget.day<>excluded.day or ekispert_budget.attempts<$1 returning attempts`, [limit]);
  return rows.length === 1;
}

// Ekispert requires a query-string credential. Keep its URL out of Next's
// fetch cache, development fetch logs, redirects and client-facing errors.
function requestSchedule(url: URL): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const fail = () => reject(new Error("Timetable unavailable"));
    const request = get(url, { headers: { accept: "application/json" }, signal: AbortSignal.timeout(6500) }, response => {
      if (response.statusCode !== 200) { response.destroy(); fail(); return; }
      let body = "";
      response.setEncoding("utf8");
      response.on("error", fail);
      response.on("data", chunk => {
        body += chunk;
        if (body.length > 512000) { response.destroy(); fail(); }
      });
      response.on("end", () => {
        try { resolve(JSON.parse(body)); } catch { fail(); }
      });
    });
    request.on("error", fail);
  });
}

const name = z.string().trim().min(1).max(160);
const datetime = z.string().regex(/^\d{4}-\d\d-\d\dT(?:[01]\d|2[0-3]):[0-5]\d:00\+09:00$/)
  .refine(s => Number.isFinite(Date.parse(s)) && new Date(Date.parse(s) + 32400000).toISOString().startsWith(s.slice(0, 19)));
const state = z.object({ no: z.string().optional(), Datetime: z.object({ text: datetime }) });
const line = z.object({
  Type: z.union([z.string(), z.object({ text: z.string() }).transform(v => v.text)]).optional(),
  TimeReliability: z.string(), Name: name, DepartureState: state, ArrivalState: state,
  // Line.Comment can warn of service suspensions on specific dates. Do
  // not silently drop those caveats when presenting a suggested route.
  Comment: z.never().optional(),
});
const course = z.object({
  dataType: z.literal("onTimetable"), searchType: z.enum(["arrival", "departure"]),
  Route: z.object({
    Line: z.union([z.array(line).min(1).max(16), line.transform(v => [v])]),
    Point: z.array(z.object({ Station: z.object({ Name: name }) })).min(2).max(17),
  }),
});

// https://docs.ekispert.com/v1/api/search/course/extreme.html
export function readSchedule(raw: unknown, query: TimetableQuery, now: number) {
  const parsed = z.object({ ResultSet: z.object({
    Error: z.never().optional(),
    Course: z.union([z.array(z.unknown()).max(20), z.record(z.string(), z.unknown())]),
  }) }).safeParse(raw);
  if (!parsed.success) return null;
  const courses = parsed.data.ResultSet.Course;
  for (const option of Array.isArray(courses) ? courses : [courses]) {
    const result = course.safeParse(option);
    if (!result.success || result.data.searchType !== query.mode) continue;
    const { Line: lines, Point: points } = result.data.Route;
    if (points.length !== lines.length + 1 || points[0].Station.Name !== stations[query.from] ||
        points.at(-1)?.Station.Name !== stations[query.to]) continue;
    const legs: ScheduledLeg[] = [];
    let previous = now;
    for (const [i, part] of lines.entries()) {
      const walk = part.Type === "walk" || (!part.Type && part.Name === "徒歩");
      if (walk) {
        if (part.TimeReliability !== "average" && part.TimeReliability !== "onTimetable") break;
      } else if (part.Type !== "train" || part.TimeReliability !== "onTimetable") break;
      const depart = part.DepartureState.Datetime.text, arrive = part.ArrivalState.Datetime.text;
      if (Date.parse(depart) < previous || Date.parse(arrive) < Date.parse(depart) || (!walk && depart === arrive)) break;
      previous = Date.parse(arrive);
      const platform = part.DepartureState.no;
      legs.push({ ...(!walk && platform && /^\d{1,3}$/.test(platform) ? { platform } : {}), from: points[i].Station.Name, to: points[i+1].Station.Name, line: part.Name, depart, arrive, walk });
    }
    if (legs.length !== lines.length || !legs.some(l => !l.walk)) continue;
    const when = japanInstant(query.date, query.time);
    const gap = query.mode === "arrival" ? when - previous : Date.parse(legs[0].depart) - when;
    if (gap >= 0 && gap < 86400000) return legs;
  }
  return null;
}

export async function lookupSchedule(query: TimetableQuery, request = requestSchedule) {
  const url = new URL("https://api.ekispert.jp/v1/json/search/course/extreme");
  url.search = new URLSearchParams({
    key: process.env.EKISPERT_API_KEY!.trim(), viaList: stations[query.from] + ":" + stations[query.to],
    searchType: query.mode, date: query.date.replaceAll("-", ""), time: query.time.replace(":", ""), answerCount: "3",
  }).toString();
  const raw = await request(url);
  const checkedAt = Date.now();
  const legs = readSchedule(raw, query, checkedAt);
  return legs ? { legs, checkedAt } : null;
}
