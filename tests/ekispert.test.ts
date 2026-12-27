import { afterEach, expect, it, vi } from "vitest";
import { lookupSchedule, readSchedule } from "../src/lib/ekispert";
import { stationDeadline, stationFor, type TimetableQuery } from "../src/lib/japan-transit";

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
