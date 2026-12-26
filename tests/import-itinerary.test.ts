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

