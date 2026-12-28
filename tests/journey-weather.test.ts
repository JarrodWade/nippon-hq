import { describe, expect, it } from "vitest";
import type { City, WeatherCity, WeatherTypical } from "@/lib/contract";
import { buildJourney, type JourneyDay } from "@/lib/journey";
import { FRESH_MS, STALE_MS } from "@/lib/weather/limits";
import { averageFor, readingFor, weatherStops } from "@/lib/weather/journey";

function city(name: string, id = name) {
  return { name, id, latitude: 35, longitude: 135, timeZone: "Asia/Tokyo", startDate: null, endDate: null } as City;
}
const kyoto = city("Kyoto");
const osaka = city("Osaka");
const taipei = city("Taipei");
const dates = ["2032-04-01", "2032-04-02", "2032-04-03"];

describe("Journey weather placement", () => {
  it("splits overnight flights by endpoint, leads with the arrival hotel and keeps transfer cities", () => {
    const { days } = buildJourney({
      trip: { startDate: dates[0], endDate: dates[2] },
      cities: [taipei, osaka, kyoto], ideas: [],
      stays: [{ id: "k", cityId: kyoto.id, checkIn: dates[1], checkOut: dates[2], name: "Inn" }],
      flights: [{ id:"f", fromPlace:"TPE", toPlace:"KIX", departAt: dates[0]+"T23:30", arriveAt: dates[1]+"T03:10" }],
      trains: [{ id:"t", origin:"Osaka", destination:"Kyoto", date: dates[1], departTime:"08:00", arriveTime:"09:00" }],
    } as unknown as Parameters<typeof buildJourney>[0]);
    const names = days.map(day => weatherStops(day, [taipei, osaka, kyoto]).map(c => c.name));
    expect(names).toEqual([["Taipei"], ["Kyoto", "Osaka"], ["Kyoto"]]);
  });

  it("avoids another passenger’s flight, respects return visits and skips guesses", () => {
    const phoenix = city("Phoenix");
    const day = {date: dates[0], items: [{kind:"flight", enter:"PHX", exit:"", flight:{travelers:"Kai", fromPlace:"PHX"}}]} as JourneyDay;
    const viewer = {me:{name:"Emi"},members:[{name:"Emi"},{name:"Kai"}]};
    expect(weatherStops(day, [phoenix,kyoto], viewer)).toEqual([]);
    expect(weatherStops(day, [phoenix,kyoto])).toEqual([phoenix]);
    const first = {...city("Tokyo","t1"),startDate:dates[0],endDate:dates[0]};
    const last = {...city("Tokyo","t2"),startDate:dates[2],endDate:dates[2]};
    expect(weatherStops({date:dates[2],items:[]},[first,last])).toEqual([last]);
    expect(weatherStops({date:dates[1],items:[]},[first,last])).toEqual([]);
    expect(weatherStops({date:dates[0],items:[]},[])).toEqual([]);
  });

  it("uses the activity location independent of a legacy city window", () => {
    const day = {date:dates[1], items:[{kind:"idea",idea:{area:"Osaka",cityId:kyoto.id,title:"Coffee"}}]} as JourneyDay;
    expect(weatherStops(day,[kyoto,osaka])).toEqual([osaka]);
  });
});

describe("local date and freshness", () => {
  const now = Date.parse("2032-04-01T16:00:00Z");
  const entry = {
    timeZone:"Asia/Tokyo", fetchedAt:new Date(now).toISOString(), current:{tempC:18},
    days: dates.map(date => ({date,weatherCode:0,highC:18,lowC:9,precipitationChance:null})),
    typical: {monthLabel:"April"} as WeatherTypical,
  } as WeatherCity;
  it("filters past local dates, expires stored readings and labels stale ones", () => {
    expect(readingFor(entry,now).days[0].date).toBe(dates[1]);
    expect(readingFor({...entry,timeZone:"America/Phoenix"},now).days[0].date).toBe(dates[0]);
    expect(readingFor(entry,now+FRESH_MS).stale).toBe(true);
    expect(readingFor({...entry,isStale:true},now).stale).toBe(true);
    expect(readingFor(entry,now+STALE_MS)).toMatchObject({days:[],current:null});
    expect(readingFor({...entry,fetchedAt:null},now).days).toEqual([]);
  });
  it("never substitutes averages for missing forecast dates or uses a different month", () => {
    expect(averageFor(entry,"2032-04-04",dates[1])).toBeNull();
    expect(averageFor(entry,"2032-04-10",dates[1])).toBe(entry.typical);
    expect(averageFor(entry,"2032-05-01",dates[1])).toBeNull();
    const may = {monthLabel:"May"} as WeatherTypical;
    expect(averageFor({...entry,averages:[may]},"2032-05-01",dates[1])).toBe(may);
  });
});
