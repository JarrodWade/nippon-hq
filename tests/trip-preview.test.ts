import { afterEach, expect, it, vi } from "vitest";
import { GET } from "../src/app/api/journey-summary/route";
import { compactDateRange, countdownLabel, isPastTrip, isTripOngoing } from "../src/components/trip-dates";
import { createStay, createIdea } from "../src/lib/plan";
import { createTrip, listTripCardsForUser } from "../src/lib/trips";
import { currentUser, runWithTrip } from "../src/lib/trip-context";
import { calendarDateInZone } from "../src/lib/dates";
import { openTestSession, readHeaders, registerTestUser } from "./helpers";

const actor = { name: "Aki", via: "app" as const };
const trip = { id: "new-year", name: "New Year", startDate: "2031-12-30", endDate: "2032-01-02",
  month: null, windowNote: "", role: "owner" as const };

afterEach(() => vi.useRealTimers());

it("uses both years in card and picker dates, including a trip over New Year", () => {
  expect(compactDateRange(trip, true)).toBe("Dec 30, 2031 – Jan 2, 2032");
  expect(compactDateRange(trip)).toEqual(compactDateRange(trip, true));
  expect(compactDateRange({ ...trip, endDate: "2031-12-31" }, true)).toBe("Dec 30 – 31, 2031");
  expect(countdownLabel(trip, "2031-12-29")).toBe("Tomorrow");
  expect(countdownLabel(trip, "2031-12-30")).toBe("Day 1 of 4");
  expect(isTripOngoing(trip, "2032-01-02")).toBe(true);
  expect(isPastTrip(trip, "2032-01-03")).toBe(true);
  expect(countdownLabel({ ...trip, startDate: null, endDate: null }, "2031-12-26")).toBeNull();
});

it("matches device-day progress, limits preview fields and checks trip membership", async () => {
  const cookie = await openTestSession();
  const user = currentUser();
  const { id } = await createTrip(user, { name: trip.name, startDate: trip.startDate, endDate: trip.endDate });
  await runWithTrip({ tripId: id, user, role: "owner" }, async () => {
    await createStay({ name: "Garden Inn", checkIn: "2031-12-30", checkOut: "2032-01-01" }, actor);
    await createIdea({ title: "Museum", scheduledDate: "2031-12-31", startTime: "17:30", category: "sites",
      ticketUrl: "https://example.test/private" }, actor);
    await createIdea({ title: "Unscheduled", category: "coffee" }, actor);
  });
  const card = (await listTripCardsForUser(user.id)).find(t => t.id === id)!;
  const request = (auth: string, zone: string) => GET(new Request("http://local/api/journey-summary", {
    headers: { ...readHeaders(auth, id), "x-time-zone": zone },
  }));
  expect((await GET(new Request("http://local/api/journey-summary"))).status).toBe(401);
  expect((await request((await registerTestUser("Outside")).cookie, "UTC")).status).toBe(404);
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2031-12-31T21:00:00Z"));
  const phoenix = await request(cookie, "America/Phoenix");
  expect(phoenix.headers.get("cache-control")).toBe("private, no-store");
  const body = await phoenix.json();
  expect(body).toEqual({ today: calendarDateInZone("America/Phoenix"), tonight: "Garden Inn",
    next: { name: "Museum", time: "17:30", date: "2031-12-31", instant: Date.parse("2032-01-01T00:30:00Z") } });
  expect(countdownLabel(card, body.today)).toBe("Day 2 of 4");
  const tokyo = await (await request(cookie, "Asia/Tokyo")).json();
  expect(tokyo).toEqual({ today: "2032-01-01", tonight: null, next: null });
  expect(countdownLabel(card, tokyo.today)).toBe("Day 3 of 4");
  vi.setSystemTime(new Date("2032-01-01T00:30:00Z"));
  expect(await (await request(cookie, "America/Phoenix")).json()).toEqual({ today: "2031-12-31", tonight: "Garden Inn", next: null });
});
