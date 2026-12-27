import { beforeEach, describe, expect, it } from "vitest";
import { listChanges, restoreTo, undoChange } from "../src/lib/changes";
import {
  createCity,
  createIdea,
  createStay,
  deleteCity,
  getCity,
  getIdea,
  getTrip,
  listCities,
  listIdeas,
  listStays,
  updateCity,
  updateIdea,
  patchTrip,
  updateStay,
} from "../src/lib/plan";

const joel = { name: "Joel", via: "app" as const };
const robby = { name: "Robby", via: "app" as const };
const last = async () => (await listChanges({ limit: 1 })).changes[0]!;

async function otaru(startDate: string | null = "2027-07-10", dayCount = 4) {
  return (await createCity({ name: "Otaru", startDate, dayCount }, joel)).value;
}
async function idea(cityId: string, title: string, day: number | null = null) {
  return (await createIdea({ cityId, category: "food", title, day }, joel)).value;
}

describe("cities, days and the backlog", () => {
  beforeEach(async () => {
    await restoreTo(1, null);
  });

  it("carries days along when the stop moves, and keeps calendar dates when its length changes", async () => {
    const city = await otaru();
    const first = await idea(city.id, "First", 1);
    const lastDay = await idea(city.id, "Last", 4);
    await updateCity(city.id, { startDate: "2027-07-20", endDate: "2027-07-23" }, joel);
    expect((await getIdea(first.id))!.day).toBe(1);

    await updateCity(city.id, { startDate: "2027-07-19", endDate: "2027-07-23" }, joel);
    expect((await getIdea(first.id))!.day).toBe(2);
    expect((await getIdea(lastDay.id))!.day).toBe(5);

    await updateCity(city.id, { endDate: "2027-07-21" }, joel);
    expect((await getIdea(first.id))!.day).toBe(2);
    expect((await getIdea(lastDay.id))!.day).toBeNull();
    expect((await last()).summary).toBe("Changed the dates for Otaru, 1 back to the backlog");

    await undoChange((await last()).id, "Robby");
    expect((await getIdea(lastDay.id))!.day).toBe(5);
    expect((await getCity(city.id))!.endDate).toBe("2027-07-23");
  });

  it("places hotels on the matching city, including after that city is added", async () => {
    const sapporo = (await listCities()).find((c) => c.name === "Sapporo")!;
    await deleteCity(sapporo.id, joel);
    const tokyo = (await listCities()).find((c) => c.name === "Tokyo")!;
    await createStay({ cityId: tokyo.id, name: "Park Hotel Tokyo" }, joel);
    const misplaced = await createStay(
      { cityId: tokyo.id, name: "Sapporo Grand Hotel", checkIn: "2027-05-08", checkOut: "2027-05-12" },
      joel,
    );
    expect(misplaced.value.cityId).toBe(tokyo.id);

    const added = await createCity({ name: "Sapporo", startDate: "2027-05-08", endDate: "2027-05-12" }, joel);
    const stays = await listStays();
    expect(stays.find((stay) => stay.name === "Sapporo Grand Hotel")!.cityId).toBe(added.value.id);
    expect(stays.find((stay) => stay.name === "Park Hotel Tokyo")!.cityId).toBe(tokyo.id);
    expect((await last()).summary).toBe("Added Sapporo, moved 1 hotel");

    const again = await createStay({ cityId: tokyo.id, name: "Sapporo Grand Hotel" }, joel);
    expect(again.value.cityId).toBe(added.value.id);

    const kept = await createStay({ cityId: tokyo.id, name: "Park Hotel" }, joel);
    expect(kept.value.cityId).toBe(tokyo.id);
    const edited = await updateStay(kept.value.id, { notes: "Near the station" }, joel);
    expect(edited!.value.cityId).toBe(tokyo.id);
  });

  it("keeps the calendar date when an activity changes city", async () => {
    const city = await otaru();
    const made = await idea(city.id, "Canal", 2);
    const sapporo = (await listCities()).find((c) => c.name === "Sapporo")!;
    const moved = await updateIdea(made.id, { cityId: sapporo.id }, joel);
    expect(moved!.value).toMatchObject({ day: null, scheduledDate: "2027-07-11" });
  });
});

describe("change log", () => {
  beforeEach(async () => {
    await restoreTo(1, null);
  });

  it("undoes a trip edit", async () => {
    const done = await patchTrip({ month: 7, windowNote: "July" }, robby);
    expect(done.value.month).toBe(7);
    await undoChange(done.changeId!, "Joel");
    expect(await getTrip()).toMatchObject({ month: 5, windowNote: "May, about two weeks, Hokkaido down to Tokyo" });
  });

  it("keeps hotels visible when deleting a city and restores the link on undo", async () => {
    const city = await otaru();
    await idea(city.id, "Canal", 1);
    await createStay({ cityId: city.id, name: "Canal Hotel" }, joel);
    const gone = await deleteCity(city.id, robby);
    expect((await listIdeas(null)).find((i) => i.title === "Canal")).toMatchObject({ cityId: null, scheduledDate: "2027-07-10" });
    expect(await listStays()).toMatchObject([{ name: "Canal Hotel", cityId: null }]);
    await undoChange(gone!.changeId!, "Joel");
    expect((await listIdeas(null)).find((i) => i.title === "Canal")!.day).toBe(1);
    expect(await listStays()).toMatchObject([{ cityId: city.id }]);
  });

});
