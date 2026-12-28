import { describe, expect, it } from "vitest";
import type { City, Flight, Idea, ManualEstimate, Stay, Train, Trip } from "../src/lib/contract";
import { buildJourney, connection } from "../src/lib/journey";
import { journeyChecks } from "../src/lib/journey-checks";
import { journeyInstant, leaveBy, transferMinutes, transferSignature, transferWindow } from "../src/lib/journey-transit";

const date = "2030-02-12";
const me = { id: "a", name: "Aki", photoUrl: null };
const members = [me, { id: "b", name: "Ben", photoUrl: null }];
const cities = [{ id: "k", name: "Kyoto", timeZone: "Asia/Tokyo" }] as City[];
const inbound = {
  id: "flight", fromPlace: "TPE", toPlace: "KIX", departAt: date + "T11:15+08:00", arriveAt: date + "T14:20+09:00",
  airline: "Test", flightNumber: "XX 1", travelers: "Aki", confirmation: "fixture",
} as Flight;
const train = {
  id: "rail", origin: "Kansai Airport", destination: "Kyoto", date, departTime: "14:00", arriveTime: "15:20",
  trainName: "Haruka", travelers: "", confirmation: "fixture", seat: "1A",
} as Train;
const idea = (title: string, startTime: string | null, overrides: Partial<Idea> = {}) => ({
  title, startTime, id: title, cityId: "k", area: "", scheduledDate: date, category: "events", ...overrides,
}) as Idea;

function fixture({ flights = [], trains = [], ideas = [], stays = [] }: {
  flights?: Flight[]; trains?: Train[]; ideas?: Idea[]; stays?: Stay[];
}) {
  const { days } = buildJourney({ trip: {} as Trip, cities, flights, trains, ideas, stays });
  const estimates: Record<string, ManualEstimate> = {};
  const checks = () => journeyChecks(days, { cities, members, me, stays, transit: { enabled: false, estimates } });
  return { days, checks, estimates };
}

describe("Quiet day checks", () => {
  it("compares absolute clocks, including overnight flights and an arrival before the next local stop", () => {
    const flight = { ...inbound, fromPlace: "LAX", departAt: "2030-02-11T10:00-08:00" };
    const result = fixture({ flights: [flight], trains: [train] }).checks();
    expect(result.size).toBe(1);
    expect(result.get(date)).toMatchObject([{ kind: "overlap", until: Date.parse(date + "T14:00+09:00") }]);
    expect(fixture({ flights: [flight], trains: [{ ...train, departTime: "14:20" }] }).checks().size).toBe(0);
    expect(fixture({ flights: [{ ...inbound, fromPlace: "HND", toPlace: "TPE",
      departAt: date + "T13:00", arriveAt: date + "T14:00" }], ideas: [idea("Show", "14:30")] }).checks().get(date)?.[0].kind).toBe("overlap");
  });

  it("avoids uncertain or unrelated plans, activity durations and hotel check-in windows", () => {
    for (const override of [{ travelers: "Ben" }, { travelers: "unmatched" }, { arriveAt: null },
      { arriveAt: date + "T14:20Z" }, { fromPlace: "TBD" }, { arriveAt: date + "T09:00" }]) {
      expect(fixture({ flights: [{ ...inbound, ...override }], trains: [train] }).checks().size).toBe(0);
    }
    const ideas = [idea("Flexible", null), idea("Unknown zone", "14:30", { cityId: null }), idea("A", "16:00"), idea("B", "16:01")];
    const stay = { id: "stay", name: "Inn", checkIn: date, checkInTime: "14:15" } as Stay;
    expect(fixture({ trains: [train], ideas, stays: [stay] }).checks().size).toBe(0);
    expect(journeyInstant("2030-11-03", "01:30", "America/New_York")).toBeNull();
    expect(journeyInstant(date, "12:00", "Invalid/Timezone")).toBeNull();
  });

  it("matches only an exact repeated ticket, not another seat or leg on the same reservation", () => {
    const copy = { ...train, id: "copy" };
    const checks = fixture({ trains: [train, copy] }).checks();
    expect(checks.get(date)).toMatchObject([{ kind: "duplicate" }]);
    expect(checks.get(date)?.[0].detail).not.toContain("fixture");
    for (const change of [{ seat: "1B" }, { confirmation: "" }, { travelers: "Ben" },
      { origin: "Kyoto", destination: "Hakata", departTime: "16:00", arriveTime: "19:00" }]) {
      expect(fixture({ trains: [train, { ...copy, ...change }] }).checks().size).toBe(0);
    }
  });

  it("only suggests a single missing night between stays and skips overnight travel or incomplete lodging", () => {
    const stays = [
      { id: "one", name: "Inn A", checkIn: "2030-02-10", checkOut: date, cityId: "k" },
      { id: "two", name: "Inn B", checkIn: "2030-02-13", checkOut: "2030-02-17", cityId: "k" },
    ] as Stay[];
    expect(fixture({ stays }).checks().get(date)).toMatchObject([{ kind: "night" }]);
    expect(fixture({ stays: stays.slice(1) }).checks().size).toBe(0);
    expect(fixture({ stays: [...stays, { ...stays[0], checkIn: date, checkOut: null }] }).checks().size).toBe(0);
    expect(fixture({ stays, flights: [{ ...inbound, arriveAt: "2030-02-13T04:00" }] }).checks().size).toBe(0);
    expect(fixture({ stays, trains: [{ ...train, departTime: "22:02", arriveTime: "06:55" }] }).checks().size).toBe(0);
    expect(fixture({ stays, ideas: [idea("Night bus", null, { category: "travel" })] }).checks().size).toBe(0);
  });

  it("combines current private estimates across flexible stops, clears stale links and rechecks changed plans", () => {
    const { days, checks, estimates } = fixture({
      trains: [train], ideas: [idea("Coffee", null, { afterKey: "train:rail" }), idea("Show", "16:00")],
    });
    const items = days[0].items;
    const key = (i: number) => transferSignature(items[i], items[i+1], date, false, connection(items[i], items[i+1])!,
      transferWindow(items[i], items[i+1], date, false, cities));
    estimates[key(0)] = { travel: 15, buffer: 0, confirmed: false };
    expect(checks().size).toBe(0);
    estimates[key(1)] = { travel: 20, buffer: 10, confirmed: false };
    const check = checks().get(date)?.[0];
    expect(check?.title).toBe("Transfer short by 5 min");
    estimates[key(1)].buffer = 12;
    expect(checks().get(date)?.[0].id).not.toEqual(check?.id);
    estimates[key(1)].buffer = 5;
    expect(checks().size).toBe(0);
    estimates[key(1)].buffer = 10;
    items[1].exit = "Other origin";
    expect(checks().size).toBe(0);
  });

  it("shows a usable connection window after clock confirmation and withholds conflicting airport offsets", () => {
    const pair = (flight: Flight) => fixture({ flights: [flight], trains: [{ ...train, departTime: "15:00" }] }).days[0].items;
    const [a,b] = pair(inbound);
    const plan = transferWindow(a,b,date,false,cities)!;
    expect(transferMinutes(plan,false)).toBeNull();
    expect(transferMinutes(plan,true)).toBe(40);
    expect(leaveBy(plan,"30","10",true)).toEqual({ date, time: "14:20" });
    expect(leaveBy(plan,"31","10",true)).toBe("conflict");
    expect(transferWindow(pair({ ...inbound, arriveAt: date + "T14:20Z" })[0],b,date,false,cities)).toBeNull();
  });
});
