import { afterEach, expect, it, vi } from "vitest";
import { POST } from "../src/app/api/messages/route";
import { currentTrip, runWithTrip } from "../src/lib/trip-context";
import { createTrip } from "../src/lib/trips";
import { createCity, createStay, listIdeas } from "../src/lib/plan";
import { nearestBranch } from "../src/lib/places/nearest";
import { openTestSession } from "./helpers";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

function row(id: string, text: string, latitude: number, businessStatus = "OPERATIONAL") {
  return { id, displayName: { text }, businessStatus, location: { latitude, longitude: 139.7 },
    formattedAddress: "Tokyo, Japan", types: ["restaurant"] };
}

async function withHotel(check: (plan: Parameters<typeof nearestBranch>[1]) => Promise<void>) {
  const scope = currentTrip();
  const trip = await createTrip(scope.user, { name: "Tokyo", startDate: "2031-04-04", endDate: "2031-04-15" });
  await runWithTrip({ ...scope, tripId: trip.id }, async () => {
    const actor = { name: "Traveler", via: "app" as const };
    const { value: city } = await createCity({ name: "Tokyo", timeZone: "Asia/Tokyo", startDate: "2031-04-04", endDate: "2031-04-15" }, actor);
    const { value: stay } = await createStay({ cityId: city.id, name: "Example Inn Akasaka", checkIn: "2031-04-04", checkOut: "2031-04-07", notes: "PRIVATE_NOTE" }, actor);
    vi.stubEnv("GOOGLE_PLACES_API_KEY", "synthetic");
    vi.stubEnv("GOOGLE_PLACES_URL", "https://places.test/search");
    await check({ stays: [stay], cities: [city] });
  });
}

it("answers the nearest branch question with one review card and no Grok call or itinerary write", async () => {
  await withHotel(async () => {
    const cookie = await openTestSession();
    vi.stubEnv("XAI_API_KEY", "synthetic");
    const fetch = vi.fn().mockResolvedValueOnce(Response.json({ places: [row("inn", "Example Inn Akasaka", 35.6)] }))
      .mockResolvedValueOnce(Response.json({ places: [
        row("closed", "Yakiniku Like Akasaka", 35.601, "CLOSED_PERMANENTLY"),
        row("wrong", "Yakiniku Grill", 35.602),
        row("far", "Yakiniku Like East", 35.64),
        row("best", "Yakiniku LIKE West", 35.62),
        row("bad", "Yakiniku Like Unknown", 97),
      ] }));
    vi.stubGlobal("fetch", fetch);
    const before = await listIdeas(null);
    const form = new FormData();
    form.set("text", "What’s the closest yakiniku like to my hotel in Akasaka");
    form.set("requestId", "nearest-branch");
    const res = await POST(new Request("http://local/api/messages", { method: "POST", body: form,
      headers: { cookie, "sec-fetch-site": "same-origin", "x-nippon-trip": currentTrip().tripId } }));
    const reply = (await res.json()).messages.at(-1);
    expect(reply.text).toContain("2.2 km in a straight line");
    expect(reply.text).toContain("query_place_id=best");
    expect(reply.placeReview).toEqual({ items: [{ id: 1, title: "Yakiniku LIKE West", category: "food", area: "Tokyo, Japan" }], selected: [1], date: null });
    expect(await listIdeas(null)).toEqual(before);
    expect(fetch.mock.calls.map(c => c[0])).toEqual(["https://places.test/search", "https://places.test/search"]);
    const requests = fetch.mock.calls.map(c => JSON.parse(c[1].body));
    expect(requests[0].textQuery).toBe("Example Inn Akasaka Tokyo");
    expect(requests[1]).toMatchObject({textQuery:"yakiniku like", locationBias:{circle:{center:{latitude:35.6, longitude:139.7}}}});
    expect(JSON.stringify(requests)).not.toMatch(/PRIVATE|2031|closest/);
  });
});

it("declines ambiguous hotels and ignores unmatched, distant and unverified results", async () => {
  await withHotel(async plan => {
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    const q = { place: "Blue Coffee", area: "Akasaka" };
    const stay = plan.stays[0];
    expect(await nearestBranch(q, { ...plan, stays: [stay, { ...stay, name: "Other Akasaka" }] })).toBeUndefined();
    expect(await nearestBranch(q, { ...plan, stays: [{ ...stay, proposedStay: true }] })).toBeUndefined();
    expect(fetch).not.toHaveBeenCalled();
    fetch.mockResolvedValueOnce(Response.json({ places: [row("wrong", "Other Inn", 35.6)] }));
    expect(await nearestBranch(q, plan)).toBeUndefined();
    fetch.mockResolvedValueOnce(Response.json({ places: [row("far", "Blue Coffee", 37), row("other", "Blue Coffees", 35.6)] }));
    const pinned = { ...plan, stays: [{ ...stay, mapUrl: "https://www.google.com/maps?q=35.6,139.7" }] };
    expect(await nearestBranch(q, pinned)).toBeUndefined();
    expect(fetch).toHaveBeenCalledTimes(2);
  });
});
