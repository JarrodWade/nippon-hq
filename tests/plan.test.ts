import { beforeEach, describe, expect, it } from "vitest";
import { ChangeConflict, listChanges, previewRestore, restoreTo, undoChange } from "../src/lib/changes";
import { sql } from "../src/lib/db";
import {
  createCity,
  createIdea,
  createStay,
  deleteCity,
  deleteIdea,
  getCity,
  getIdea,
  getTrip,
  listCities,
  listIdeas,
  listStays,
  updateCity,
  patchTrip,
  updateIdea,
  updateStay,
  voteIdea,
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

  it("starts as Sapporo then Tokyo in May, and can put the v1 samples back", async () => {
    expect((await listCities()).map((c) => c.name)).toEqual(["Sapporo", "Tokyo"]);
    expect((await getTrip()).month).toBe(5);
    const tokyo = (await listIdeas(null)).filter((i) => i.title === "Meiji Jingu");
    expect(tokyo.map((i) => i.day)).toEqual([null]);
    expect((await listIdeas(null)).some((i) => i.title === "Arrive at Haneda")).toBe(false);
    await undoChange(1, "Joel");
    expect((await listCities()).map((c) => c.name).sort()).toEqual(["Kyoto", "Osaka", "Sapporo", "Tokyo"]);
    const kyoto = (await listCities()).find((c) => c.name === "Kyoto")!;
    expect(kyoto.dayCount).toBe(3);
    const days = (await listIdeas(null)).filter((i) => i.cityId === kyoto.id && i.day).map((i) => i.day);
    expect([...new Set(days)]).toEqual([1, 2, 3]);
  });

  it("allows a second stretch with the same city name", async () => {
    const first = (await listCities()).find((c) => c.name === "Tokyo")!;
    const again = await createCity({ name: "Tokyo", startDate: "2027-05-20", endDate: "2027-05-22" }, joel);
    expect(again.value.id).not.toBe(first.id);
    expect(again.value.name).toBe("Tokyo");
    expect((await listCities()).filter((c) => c.name === "Tokyo")).toHaveLength(2);
    const city = await otaru();
    await updateCity(city.id, { name: "Tokyo" }, joel);
    expect((await getCity(city.id))!.name).toBe("Tokyo");
  });

  it("derives the end date and refuses a day the city does not have", async () => {
    const city = await otaru();
    expect(city.endDate).toBe("2027-07-13");
    await expect(idea(city.id, "Sushi", 5)).rejects.toThrow("Otaru has no Day 5 yet");
    await expect(createIdea({ cityId: null, category: "food", title: "x", day: 1 }, joel)).rejects.toThrow();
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

  it("saves hotel check-in and check-out times", async () => {
    const tokyo = (await listCities()).find((c) => c.name === "Tokyo")!;
    const created = await createStay(
      {
        cityId: tokyo.id,
        name: "Andaz Tokyo Toranomon Hills",
        checkIn: "2027-02-21",
        checkOut: "2027-02-23",
        checkInTime: "15:00",
        checkOutTime: "15:00",
      },
      joel,
    );
    expect(created.value.checkOutTime).toBe("15:00");
    const edited = await updateStay(created.value.id, { checkOutTime: "11:00" }, joel);
    expect(edited!.value.checkOutTime).toBe("11:00");
    expect(edited!.value.checkInTime).toBe("15:00");
  });

  it("sends an idea to the backlog when it changes city", async () => {
    const city = await otaru();
    const made = await idea(city.id, "Canal", 2);
    const sapporo = (await listCities()).find((c) => c.name === "Sapporo")!;
    const moved = await updateIdea(made.id, { cityId: sapporo.id }, joel);
    expect(moved!.value.day).toBeNull();
  });
});

describe("change log", () => {
  beforeEach(async () => {
    await restoreTo(1, null);
  });

  it("records who did what and skips edits that change nothing", async () => {
    const city = await otaru();
    const made = await idea(city.id, "Canal");
    await updateIdea(made.id, { notes: "Go at dusk" }, robby);
    const entry = await last();
    expect(entry).toMatchObject({ actor: "Robby", summary: "Edited Canal", details: ["Notes: none → Go at dusk"], undoable: true });
    const again = await updateIdea(made.id, { notes: "Go at dusk" }, robby);
    expect(again!.changeId).toBeNull();
    expect((await last()).id).toBe(entry.id);
  });

  it("undoes a trip edit", async () => {
    const done = await patchTrip({ month: 7, windowNote: "July" }, robby);
    expect(done.value.month).toBe(7);
    await undoChange(done.changeId!, "Joel");
    expect(await getTrip()).toMatchObject({ month: 5, windowNote: "May, about two weeks, Hokkaido down to Tokyo" });
  });

  it("undoes one change and keeps later edits to other fields", async () => {
    const city = await otaru();
    const made = await idea(city.id, "Canal");
    const placed = await updateIdea(made.id, { day: 2 }, joel);
    await updateIdea(made.id, { notes: "Bring a coat" }, robby);
    await undoChange(placed!.changeId!, "Jarrod");
    expect(await getIdea(made.id)).toMatchObject({ day: null, notes: "Bring a coat" });
    const all = (await listChanges({})).changes;
    expect(all.find((c) => c.id === placed!.changeId)!.undoneBy).toBe(all[0]!.id);
  });

  it("stops when someone changed the same field later, unless forced", async () => {
    const city = await otaru();
    const made = await idea(city.id, "Canal");
    const placed = await updateIdea(made.id, { day: 2 }, joel);
    await updateIdea(made.id, { day: 3 }, robby);
    await expect(undoChange(placed!.changeId!, "Jarrod")).rejects.toBeInstanceOf(ChangeConflict);
    expect((await getIdea(made.id))!.day).toBe(3);
    await undoChange(placed!.changeId!, "Jarrod", true);
    expect((await getIdea(made.id))!.day).toBeNull();
  });

  it("brings a deleted city back with everything in it", async () => {
    const city = await otaru();
    await idea(city.id, "Canal", 1);
    await createStay({ cityId: city.id, name: "Canal Hotel" }, joel);
    const gone = await deleteCity(city.id, robby);
    expect((await listIdeas(null)).some((i) => i.title === "Canal")).toBe(false);
    expect(await listStays()).toHaveLength(0);
    await undoChange(gone!.changeId!, "Joel");
    expect((await listIdeas(null)).find((i) => i.title === "Canal")!.day).toBe(1);
    expect(await listStays()).toHaveLength(1);
  });

  it("restores the whole trip to a point, votes included, and can undo the restore", async () => {
    const city = await otaru();
    const made = await idea(city.id, "Canal", 1);
    const point = (await last()).id;
    await updateIdea(made.id, { title: "Wrecked" }, robby);
    await voteIdea(made.id, { id: "m-joel", name: "Joel" }, 1);
    await deleteIdea(made.id, robby);
    await idea(city.id, "Junk");
    await deleteCity(city.id, robby);

    const preview = await previewRestore(point);
    expect(preview.changeCount).toBe(5);
    expect(preview.rowCount).toBe(4);
    const restored = await restoreTo(point, "Jarrod");
    const now = (await listIdeas(null)).filter((i) => i.cityId === city.id);
    expect(now.map((i) => [i.title, i.day, i.score])).toEqual([["Canal", 1, 0]]);
    expect((await previewRestore(point)).rowCount).toBe(0);

    await undoChange(restored!, "Robby");
    expect(await getCity(city.id)).toBeNull();
  });

  it("logs every one of many edits made at once", async () => {
    const city = await otaru();
    const before = (await last()).id;
    await Promise.all(Array.from({ length: 25 }, (_, n) => idea(city.id, `Idea ${n}`)));
    const made = await sql<{ n: string }>("select count(*)::text as n from change_sets where id > $1", [before]);
    expect(Number(made[0]!.n)).toBe(25);
    const orders = (await listIdeas(null)).filter((i) => i.cityId === city.id).map((i) => i.sortOrder);
    expect(new Set(orders).size).toBe(25);
  });
});
