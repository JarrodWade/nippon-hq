import { expect, it } from "vitest";
import { undoChange } from "../src/lib/changes";
import type { ImportItem } from "../src/lib/contract";
import { saveImport } from "../src/lib/import-save";
import { createCity, listCities, listIdeas, listStays } from "../src/lib/plan";
import { currentUser, runWithTrip } from "../src/lib/trip-context";
import { addTripEmail, getTripDocument } from "../src/lib/trip-documents";
import { createTrip } from "../src/lib/trips";

it("keeps reviewed dates independently of city windows and leaves undated activities in backlog", async () => {
  const user = currentUser();
  const trip = await createTrip(user, { name: "Journey import" });
  await runWithTrip({ tripId: trip.id, user, role: "owner" }, async () => {
    const { value: city } = await createCity(
      { name: "Kyoto", startDate: "2028-02-08", dayCount: 2 },
      { name: user.name, via: "app" },
    );
    const source = await addTripEmail({ name: "Plans", text: "Reviewed plans for February" });
    const activity: ImportItem = {
      kind: "idea", title: "Day trip", notes: "", category: "sites", city: null,
      checkIn: "2028-02-06", checkOut: null, area: null, url: null, airline: null, flightNumber: null,
      fromPlace: null, toPlace: null, departAt: null, arriveAt: null, confirmation: null, travelers: null,
      seat: null, trainName: null, trainNumber: null, car: null,
    };
    const review = {
      documentIds: [source.id], waiting: true, approved: [],
      items: [
        activity,
        { ...activity, title: "Gallery", city: city.name, departAt: "2028-02-06T15:30:00" },
        { ...activity, title: "Cafe", city: "Osaka", checkIn: null },
        { ...activity, kind: "hotel" as const, title: "Inn", city: "Taipei", checkOut: "2028-02-07" },
      ],
    };

    const receipt = await saveImport(review);
    expect(await saveImport(review)).toEqual(receipt);
    expect(await listCities()).toEqual([city]);
    const ideas = await listIdeas(null);
    expect(ideas).toHaveLength(3);
    expect(ideas).toEqual(expect.arrayContaining([
      expect.objectContaining({ title: "Day trip", scheduledDate: "2028-02-06", cityId: null, startTime: null }),
      expect.objectContaining({ title: "Gallery", scheduledDate: "2028-02-06", cityId: city.id, startTime: "15:30" }),
      expect.objectContaining({ title: "Cafe", scheduledDate: null, cityId: null, area: "Osaka" }),
    ]));
    expect(await listStays()).toEqual([expect.objectContaining({
      name: "Inn", cityId: null, checkIn: "2028-02-06", mapUrl: expect.stringContaining("Taipei"),
    })]);

    await undoChange(receipt.changeId!, user.name);
    expect(await listIdeas(null)).toEqual([]);
    expect(await listStays()).toEqual([]);
    expect(await getTripDocument(source.id)).toMatchObject({ status: "kept", body: source.body });
  });
});
