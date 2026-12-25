import { expect, it } from "vitest";
import { activityDay, expandedDates, importStops } from "../src/lib/import-itinerary";
import { tripCreateSchema, type City, type ImportItem } from "../src/lib/contract";
import { createTrip, listTripsForUser } from "../src/lib/trips";
import { runWithTrip } from "../src/lib/trip-context";
import { patchTrip } from "../src/lib/plan";

const range = { startDate: "2027-12-30", endDate: "2028-01-02" };
const city = { id: "c", name: "Tokyo", ...range, dayCount: 4 } as City;
const hotel = { kind: "hotel", city: "Kyoto", checkIn: "2028-01-01", checkOut: "2028-01-04" } as ImportItem;

it("persists independent cross-year dates and rejects incomplete or backwards ranges", async () => {
  const user = { id: "m-jarrod", name: "Jarrod" };
  const input = { name: "New Year", ...range };
  expect(tripCreateSchema.safeParse({ ...input, endDate: undefined }).success).toBe(false);
  expect(tripCreateSchema.safeParse({ ...input, endDate: "2027-01-01" }).success).toBe(false);
  const trip = await createTrip(user, input);
  expect(await listTripsForUser(user.id)).toContainEqual(expect.objectContaining(input));
  const updated = await runWithTrip({ tripId: trip.id, user, role: "owner" }, () =>
    patchTrip({ ...range, endDate: "2028-01-05" }, { name: user.name, via: "app" }));
  expect(updated.value.endDate).toBe("2028-01-05");
});

it("groups proposed cities once, ignores deselected rows and never guesses the first city", () => {
  const rows = [hotel, hotel, { ...hotel, city: null }, { ...hotel, city: "Osaka" }];
  const { stops, missing } = importStops(rows, [true, true, true, false], [city], {});
  expect(stops.size).toBe(1);
  expect(stops.get("new:kyoto")?.indexes).toEqual([0, 1]);
  expect(missing).toEqual([2]);
  expect(importStops(rows, [true], [city], { 0: "Tokyo" }).stops.get("c")?.city).toEqual(city);
});

it("extends only missing days, preserves existing lengths and schedules within the chosen city", () => {
  expect(expandedDates(city, ["2028-01-01"])).toBeNull();
  expect(expandedDates(city, ["2028-01-04"])).toEqual({ ...range, endDate: "2028-01-04" });
  expect(expandedDates(undefined, ["2027-12-30"], 4)).toEqual(range);
  expect(activityDay(city, { ...hotel, kind: "idea", checkOut: null })).toBe(3);
  expect(activityDay(city, { ...hotel, kind: "idea", checkIn: "2028-01-04" })).toBeNull();
});
