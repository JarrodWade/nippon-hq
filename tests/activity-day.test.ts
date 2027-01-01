import { expect, it } from "vitest";
import { activityDayContext } from "@/lib/activity-day";
import { cityLine, cityCaption } from "@/lib/journey-city-line";
import type { City, Stay, Flight } from "@/lib/contract";
import { buildJourney } from "@/lib/journey";

const date = (d: number) => "2032-02-" + d;
function city(id: string, name: string, first: number, last: number): City {
  return {
    id, name, startDate: date(first), endDate: date(last), dayCount: last - first + 1,
    timeZone: "Asia/Tokyo", latitude: null, longitude: null, region: "", notes: "", sortOrder: 0, isSample: false, updatedBy: null,
  };
}
function stay(name: string, cityId: string | null, first: number, last: number): Stay {
  return {
    id: name, name, cityId, checkIn: date(first), checkOut: date(last), checkInTime: null, checkOutTime: null,
    notes: "Private notes", url: null, mapUrl: null, confirmationUrl: null, confirmationImageId: null, documents: [], updatedBy: null,
  };
}
const tokyo = city("t1", "Tokyo", 12, 14);
const sapporo = city("s", "Sapporo", 14, 17);
const again = city("t2", "Tokyo", 17, 19);
const inn = stay("Odori Inn", "s", 14, 17);
function timeline(stays: Stay[], cities = [tokyo, sapporo, again], flights: Flight[] = []) {
  return buildJourney({
    trip: { name: "Snow", startDate: date(12), endDate: date(20), month: 2, windowNote: "" },
    cities, stays, ideas: [], flights, trains: [],
  }).days;
}
function chooser(stays: Stay[], cities = [tokyo, sapporo, again]) {
  const days = timeline(stays, cities);
  return (n: number) => activityDayContext(days.find(day => day.date === date(n))!, cities);
}

it("shows the two local Sapporo transfer dates, repeat Tokyo and checkout-exclusive nights", () => {
  const day = chooser([inn, stay("East Inn", "t1", 12, 14), stay("West Inn", "t2", 17, 19)]);
  expect(day(14)).toMatchObject({place:"Tokyo → Sapporo", details:["Check out · East Inn","Check in · Odori Inn"]});
  for (const d of [15,16]) expect(day(d)).toMatchObject({place:"Sapporo",details:["Night · Odori Inn"]});
  expect(day(17)).toMatchObject({place:"Sapporo → Tokyo", details:["Check out · Odori Inn","Check in · West Inn"]});
  expect(day(19)).toMatchObject({place:"Tokyo",details:["Check out · West Inn"]});
  expect(JSON.stringify(day(17))).not.toContain("Private notes");
});

it("does not imply a single hotel on overlap or invent an overnight for incomplete and same-day stays", () => {
  const day = chooser([inn, stay("Second Inn", "t1",15,16)]);
  expect(day(15)).toMatchObject({place:"Multiple stays",details:expect.arrayContaining(["Check in · Tokyo · Second Inn","Night · Sapporo · Odori Inn"])});
  expect(day(16).place).toBe("Multiple stays");
  expect(chooser([{...inn,checkOut:null}])(14).details).toEqual(["Check in · Odori Inn"]);
  expect(chooser([{...inn,checkIn:null}])(17).details).toEqual(["Check out · Odori Inn"]);
  expect(chooser([{...inn,checkOut:date(14)}])(14).details).toEqual(["Check in/out · Odori Inn"]);
  expect(chooser([{...inn,checkOut:date(13)}])(14).details).toEqual([]);
});

it("uses only unambiguous fallback dates and keeps hotels without city links usable", () => {
  const day = chooser([]);
  expect(day(14).place).toBe("");
  expect(day(15).place).toBe("Sapporo");
  expect(day(20)).toMatchObject({place:"", details:[]});
  expect(chooser([],[])(15)).toMatchObject({place:"",details:[]});
  expect(chooser([stay("Snow Lodge", null, 14,17)],[])(15)).toMatchObject({place:"",details:["Night · Snow Lodge"]});
  expect(chooser([stay("Sapporo Snow Lodge",null,14,17)])(15).place).toBe("Sapporo");
});

it("centers a split on each transfer, reuses Tokyo and ends on checkout morning", () => {
  const { stops, segments } = cityLine(timeline([inn, stay("West", "t2", 17, 19), stay("East", "t1", 12, 14)]));
  expect(segments).toEqual([
    { start: 0, end: 2.5, city: "Tokyo", previous: "", flight: false },
    { start: 2.5, end: 5.5, city: "Sapporo", previous: "Tokyo", flight: false },
    { start: 5.5, end: 7.5, city: "Tokyo", previous: "Sapporo", flight: false },
  ]);
  expect(stops.map(cityCaption)).toEqual([
    "Tokyo", "Tokyo", "Tokyo → Sapporo", "Sapporo", "Sapporo",
    "Sapporo → Tokyo", "Tokyo", "Tokyo · Check-out", "",
  ]);
});

it("keeps same-city hotel switches continuous and leaves gaps without a confirmed base", () => {
  const stays = [stay("East", "t1", 12, 13), stay("West", "t2", 13, 14), stay("Third", "t2", 16, 17)];
  const { segments } = cityLine(timeline(stays));
  expect(segments).toMatchObject([{start:0,end:2.5,city:"Tokyo"}, {start:4,end:5.5,city:"Tokyo"}]);
  expect(cityLine(timeline([])).segments).toEqual([]);
  expect(cityLine(timeline([{...inn, checkOut:null}, stay("Same day","t2",17,17)])).segments).toEqual([]);
  expect(cityLine(timeline([stay("Unlinked",null,12,14)],[])).segments).toEqual([]);
  const conflict = cityLine(timeline([inn, stay("Other","t1",15,16)]));
  expect(cityCaption(conflict.stops[3])).toBe("");
  expect(conflict.segments.map(s => s.previous)).toEqual(["", ""]);
});

it("only marks a confirmed overnight flight and keeps the next city's check-in intact", () => {
  const flight: Flight = {
    id:"f", airline:"UA", flightNumber:"1", fromPlace:"LAX", toPlace:"NRT", travelers:"Everyone",
    departAt:date(13)+"T11:30", arriveAt:date(14)+"T16:30",
    confirmation:"", confirmationUrl:null, documents:[], notes:"", updatedBy:null,
  };
  const { stops, segments } = cityLine(timeline([inn], [sapporo], [flight]));
  expect(stops.slice(1,3).map(cityCaption)).toEqual(["In flight", "Sapporo"]);
  expect(segments[0]).toMatchObject({start:1,end:2,flight:true});
  for (const arriveAt of [null, date(13)+"T13:00"]) {
    expect(cityLine(timeline([], [], [{...flight,arriveAt}])).segments).toEqual([]);
  }
});
