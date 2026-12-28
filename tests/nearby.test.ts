import { expect, it } from "vitest";
import type { Bootstrap, Idea } from "@/lib/contract";
import { measurePins, nearbyPlace, nextStop, savedPin, distanceLabel } from "@/lib/nearby";
import { googleMapsSearchUrl } from "@/lib/places/links";

const now = new Date("2027-04-01T01:00:00Z");
const at = now.getTime();
const coords = { latitude: 35.68212345, longitude: 139.76012345, accuracy: 17 };
const reading = (timestamp = at, accuracy = 17) => ({ coords: { ...coords, accuracy }, timestamp } as GeolocationPosition);
const tea = { id: "tea", title: "Tea", area: "Tokyo", category: "coffee", cityId: "tokyo",
  mapUrl: googleMapsSearchUrl("35.684,139.76", "") } as Idea;
const museum = { ...tea, id: "museum", title: "Museum", mapUrl: googleMapsSearchUrl("35.685,139.761", ""),
  scheduledDate: "2027-04-01", startTime: "11:00" };
const source = { trip: {}, cities: [{ id: "tokyo", name: "Tokyo", timeZone: "Asia/Tokyo" }],
  ideas: [tea, museum], stays: [], flights: [], trains: [] } as unknown as Bootstrap;

it("uses only saved destinations, never city centres, viewport centres or multi-stop routes", () => {
  expect(savedPin("https://maps.google.co.jp/maps/place/Tea/@30,135,10z/data=!3d35.684!4d139.76"))
    .toEqual({ latitude: 35.684, longitude: 139.76 });
  for (const url of [null, "https://maps.google.com/maps/place/Tea/@35,139,10z",
    "https://www.google.com/maps/dir/one/two/data=!3d35!4d139",
    "https://www.google.com/maps/place/X/data=!3d35!4d139!3d36!4d140",
    "https://www.google.com/maps/search/?query=Tea&query_place_id=abc",
    "https://google.com.example.com/maps?q=35,139", "https://maps.google.com/?q=91,139"]) {
    expect(savedPin(url)).toBeNull();
  }
});

it("rejects stale, future, invalid and coarse readings", () => {
  for (const pos of [reading(at - 31000), reading(at + 5000), reading(at, 201), reading(at, 0), reading(at, NaN)]) {
    expect(measurePins([tea], pos, at)).toBeNull();
  }
});

it("keeps only rounded distances, skips changed pins and omits the device origin from Maps", () => {
  const fix = measurePins([tea], reading(), at)!;
  expect(fix).toEqual({ at, accuracy: 50, distances: new Map([[tea.mapUrl, 250]]) });
  expect(nearbyPlace(museum, fix, null)).toBeNull();
  const place = nearbyPlace(tea, fix, null)!;
  expect(place).toMatchObject({ metres: 250, walk: 10, spare: null });
  const params = new URL(place.href).searchParams;
  expect(params.get("destination")).toBe("35.684,139.76");
  expect(params.has("origin")).toBe(false);
  expect(params.get("travelmode")).toBe("walking");
  expect(distanceLabel(50)).toContain("100 m");
  expect(distanceLabel(250)).toContain("250 m");
  expect(distanceLabel(1400)).toContain("1.4 km");
});

it("reserves both walks and a buffer only for a nearby pinned timed plan", () => {
  const next = nextStop(source, now, "Asia/Tokyo")!;
  expect(next).toMatchObject({ title: "Museum", minutes: 60 });
  const fix = measurePins([tea], reading(), at)!;
  expect(nearbyPlace(tea, fix, next)?.spare).toBe(35);
  expect(nearbyPlace(tea, fix, { ...next, minutes: 15 })?.spare).toBeLessThan(0);
  expect(nearbyPlace(tea, fix, { ...next, pin: null })?.spare).toBeNull();
  expect(nearbyPlace(tea, fix, { ...next, pin: { latitude: 36, longitude: 139 } })?.spare).toBeNull();
  expect(nextStop(source, new Date(at + 60 * 60000), "Asia/Tokyo")).toBeNull();
  expect(nextStop(source, now, "UTC")?.pin).toBeNull();
  const train = {id: "train", origin:"Tokyo", destination:"Kyoto", date:"2027-04-01", departTime:"10:30", arriveTime:"13:00"};
  const trip = { ...source, trains: [train] } as Bootstrap;
  expect(nextStop(trip, now, "Asia/Tokyo")).toMatchObject({ minutes:30, pin:null });
});
