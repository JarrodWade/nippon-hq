import { afterEach, expect, it, vi } from "vitest";
import { lookupSchedule, readSchedule } from "../src/lib/ekispert";
import { stationDeadline, stationFor, stationNames, stations, timetableSchema, type TimetableQuery } from "../src/lib/japan-transit";

const query: TimetableQuery = { from: "Kansai Airport", to: "Kyoto", date: "2035-03-04", time: "16:30", mode: "arrival" };
const point = (Name: string) => ({ Station: { Name, Type: "train" } });
const clock = (time: string) => ({ Datetime: { text: "2035-03-04T" + time + ":00+09:00", operation: "today" } });
const train = { Type: "train", Name: "ＪＲ特急はるか", DepartureState: clock("15:00"),
  ArrivalState: clock("16:20"), TimeReliability: "onTimetable" };
const course = { searchType: "arrival", dataType: "onTimetable",
  Route: { Point: [point("関西空港(鉄道)"), point("京都")], Line: train } };
const response = (Course: unknown) => ({ ResultSet: { Course } });
afterEach(() => { vi.unstubAllEnvs(); });

it("sends only stations and JST options to the official endpoint, including midnight", async () => {
  vi.stubEnv("EKISPERT_API_KEY", "test-key");
  const stub = vi.fn(async (_url: URL) => response([course]));
  const result = await lookupSchedule(query, stub);
  expect(stub).toHaveBeenCalledTimes(1);
  const url = stub.mock.calls[0][0];
  expect(url.origin + url.pathname).toBe("https://api.ekispert.jp/v1/json/search/course/extreme");
  expect(Object.fromEntries(url.searchParams)).toEqual({ key: "test-key", viaList: "関西空港(鉄道):京都",
    date: "20350304", time: "1630", searchType: "arrival", answerCount: "3" });
  expect(result?.legs[0]).toMatchObject({ line: train.Name, from: "関西空港(鉄道)", to: "京都", walk: false });
  await lookupSchedule({ ...query, time: "00:05", mode: "departure" }, stub);
  expect(stub.mock.calls[1][0].searchParams.get("time")).toBe("0005");
  expect(stub.mock.calls[1][0].searchParams.get("searchType")).toBe("departure");
  expect(stationFor("KIX Airport")).toBe("Kansai Airport");
  expect(stationFor("Kyoto Inn")).toBe("");
  expect(stationDeadline("2035-03-05", "00:20", "30")).toEqual({ date: "2035-03-04", time: "23:50" });
});

it("accepts scheduled rail and estimated walking, rejects driving, expired and unreliable options", () => {
  const now = Date.parse("2035-03-04T14:10:00+09:00");
  const read = (item: unknown) => readSchedule(response(item), query, now);
  expect(read(course)).toHaveLength(1);
  const platform = (no: string) => read({ ...course, Route: { ...course.Route,
    Line: { ...train, DepartureState: { ...train.DepartureState, no } } } })?.[0]?.platform;
  expect(platform("4")).toBe("4");
  expect(platform("不定")).toBeUndefined();
  for (const change of [{ Type: "car" }, { Type: "plane" }, { TimeReliability: "average" },
    { ArrivalState: clock("16:45") }, { DepartureState: clock("13:00") }, { ArrivalState: clock("14:55") },
    { DepartureState: clock("25:00") }, { Name: null }]) {
    expect(read({ ...course, Route: { ...course.Route, Line: { ...train, ...change } } })).toBeNull();
  }
  expect(read({ ...course, dataType: "plain" })).toBeNull();
  expect(read({ ...course, Route: { ...course.Route, Point: [point("東京"),point("京都")] } })).toBeNull();
  const walk = { Name: "徒歩", Type: "walk", TimeReliability: "average", DepartureState: clock("16:20"), ArrivalState: clock("16:26") };
  expect(read([{}, { ...course, Route: { Point: [point("関西空港(鉄道)"), point("京都駅"), point("京都")],
    Line: [train, walk] } }])?.[1].walk).toBe(true);
  expect(readSchedule(response({ ...course, searchType: "departure" }), { ...query, mode: "departure" }, now)).toBeNull();
});

it("recognizes exact bilingual station names, keeping operators and airport terminals distinct", () => {
  for (const station of stationNames) {
    expect(stationFor(station + " Station")).toBe(station);
    expect(stationFor(stations[station] + "駅")).toBe(station);
  }
  const matches = {
    "ＫＩＸ": "Kansai Airport", "Kansai International Airport (KIX)": "Kansai Airport",
    "CTS Airport": "New Chitose Airport", "新千歳空港駅": "New Chitose Airport",
    "Shin Ōsaka Station": "Shin-Osaka", "京都河原町駅": "Kyoto-Kawaramachi",
    "Namba (Nankai)": "Nankai Namba", "ＪＲ難波駅": "JR Namba", "大阪難波": "Osaka-Namba",
    "Narita Airport Terminal 1": "Narita T1", "成田空港第２ターミナル": "Narita T2/3", "NRT T3": "Narita T2/3",
    "HND T1 Keikyu": "Haneda T1/2 (Keikyu)", "羽田空港第２ターミナル（東京モノレール）": "Haneda T2 (Monorail)",
    "Haneda Airport Terminal 3 (Keikyu)": "Haneda T3 (Keikyu)",
  };
  for (const [label, station] of Object.entries(matches)) expect(stationFor(label)).toBe(station);
  for (const label of ["Namba", "NRT Airport", "成田空港", "NRT T4", "HND", "Haneda T3", "HND T2 Hotel",
    "Kyoto Station Hotel", "新大阪駅前", "Tokyo → Kyoto", "KIX:Tokyo", "35.7,139.7", ""]) {
    expect(stationFor(label)).toBe("");
  }
  expect(timetableSchema.safeParse({ ...query, to: "NRT T3" }).success).toBe(false);
  expect(timetableSchema.safeParse({ ...query, to: "Narita T2/3" }).success).toBe(true);
  expect(stationDeadline("2035-02-29", "12:00", "45")).toBeNull();
  expect(stationDeadline("2035-02-28", "25:00", "45")).toBeNull();
});

it("skips routes with operator warnings, expired schedules and invalid intervals, even with matching endpoints", () => {
  const now = Date.parse("2035-03-04T14:00:00+09:00");
  const invalid = [
    { Comment: { type: "attention", text: "特定日運休" } }, { Comment: [{ type: "attention" }] },
    { TimeReliability: "outside" }, { TimeReliability: "interval" }, { ArrivalState: clock("15:00") },
  ].map(change => ({ ...course, Route: { ...course.Route, Line: { ...train, ...change } } }));
  expect(readSchedule(response(invalid), query, now)).toBeNull();
  expect(readSchedule(response([...invalid, course]), query, now)).toHaveLength(1);
  expect(readSchedule({ ResultSet: { Error: {}, Course: course } }, query, now)).toBeNull();
});

it("uses the actual JST calendar dates for after-midnight trains and rejects a full-day mismatch", () => {
  const now = Date.parse("2035-03-04T23:10:00+09:00");
  const overnight = { ...course, searchType: "departure", Route: { ...course.Route, Line: {
    ...train, Type: { text: "train", detail: "express" }, DepartureState: clock("23:20"),
    ArrivalState: { Datetime: { text: "2035-03-05T00:40:00+09:00", operation: "yesterday" } },
  } } };
  const requested: TimetableQuery = { ...query, time: "23:20", mode: "departure" };
  expect(readSchedule(response(overnight), requested, now)?.[0].arrive).toBe("2035-03-05T00:40:00+09:00");
  expect(readSchedule(response(overnight), { ...requested, date: "2035-03-03" }, now - 86400000)).toBeNull();
});
