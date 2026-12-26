import { describe, expect, it } from "vitest";
import { cityForHotel, findCity, labelCities, mentionedCity, noSuchCity } from "../src/lib/city-match";
import type { City } from "../src/lib/contract";

const sapporo: City = {
  id: "c1",
  name: "Sapporo",
  region: "Hokkaido",
  latitude: null,
  longitude: null,
  timeZone: "Asia/Tokyo",
  startDate: null,
  endDate: null,
  dayCount: 0,
  notes: "",
  sortOrder: 0,
  isSample: false,
  updatedBy: null,
};

const tokyo: City = {
  ...sapporo,
  id: "c2",
  name: "Tokyo",
  region: "Tokyo",
};

describe("city match", () => {
  it("matches names case-insensitively and lists options on a miss", () => {
    expect(findCity([sapporo], "sapporo")?.id).toBe("c1");
    expect(findCity([sapporo], "Otaru")).toBeNull();
    expect(noSuchCity([sapporo], "Otaru")).toContain("Sapporo");
  });

  it("places a hotel on the city named in the hotel, even when another city was assigned", () => {
    expect(
      cityForHotel([tokyo, sapporo], { name: "Sapporo Grand Hotel" }, tokyo.id, { explicit: true }),
    ).toBe(sapporo.id);
  });

  it("keeps an explicit city when the hotel does not clearly belong elsewhere", () => {
    expect(cityForHotel([tokyo, sapporo], { name: "Park Hotel" }, tokyo.id, { explicit: true })).toBe(tokyo.id);
  });

  it("uses the address when the name is generic", () => {
    expect(
      cityForHotel(
        [tokyo, sapporo],
        { name: "Grand Hotel", notes: "Sapporo, Hokkaido" },
        tokyo.id,
        { explicit: true },
      ),
    ).toBe(sapporo.id);
  });

  it("does not treat a transfer-day checkout as belonging to the arriving city", () => {
    const datedSapporo = { ...sapporo, startDate: "2027-05-08", endDate: "2027-05-12", dayCount: 5 };
    const datedTokyo = { ...tokyo, startDate: "2027-05-12", endDate: "2027-05-16", dayCount: 5 };
    expect(
      cityForHotel(
        [datedSapporo, datedTokyo],
        { name: "Sapporo Grand Hotel", checkIn: "2027-05-08", checkOut: "2027-05-12" },
        datedTokyo.id,
        { explicit: true },
      ),
    ).toBe(datedSapporo.id);
    expect(
      cityForHotel(
        [datedSapporo, datedTokyo],
        { name: "Park Hotel", checkIn: "2027-05-12", checkOut: "2027-05-16" },
        datedTokyo.id,
        { explicit: true },
      ),
    ).toBe(datedTokyo.id);
  });

  it("picks the later Tokyo stretch by dates or by Tokyo (2)", () => {
    const first = { ...tokyo, id: "t1", startDate: "2027-02-11", endDate: "2027-02-14", dayCount: 4 };
    const sapporoStop = { ...sapporo, startDate: "2027-02-15", endDate: "2027-02-20", dayCount: 6 };
    const second = { ...tokyo, id: "t2", startDate: "2027-02-21", endDate: "2027-02-23", dayCount: 3 };
    const cities = [first, sapporoStop, second];
    expect(labelCities(cities).map((entry) => entry.label)).toEqual(["Tokyo", "Sapporo", "Tokyo (2)"]);
    expect(findCity(cities, "Tokyo (2)")?.id).toBe("t2");
    expect(findCity(cities, "Tokyo")).toBeNull();
    expect(findCity(cities, "Tokyo", { start: "2027-02-21", end: "2027-02-23" })?.id).toBe("t2");
    expect(mentionedCity(cities, "Park Hotel Tokyo", { start: "2027-02-21", end: "2027-02-23" })?.id).toBe("t2");
    expect(noSuchCity(cities, "Tokyo")).toContain("Tokyo (2)");
    expect(
      cityForHotel(
        cities,
        { name: "Park Hotel Tokyo", checkIn: "2027-02-21", checkOut: "2027-02-23" },
        first.id,
        { explicit: true },
      ),
    ).toBe("t2");
  });

  it("does not match Tokyo (1) for a later Tokyo stay separated by Sapporo", () => {
    const first = { ...tokyo, id: "t1", startDate: "2027-02-11", endDate: "2027-02-18", dayCount: 8 };
    const sapporoStop = { ...sapporo, startDate: "2027-02-18", endDate: "2027-02-21", dayCount: 4 };
    const cities = [first, sapporoStop];
    expect(findCity(cities, "Tokyo", { start: "2027-02-12", end: "2027-02-18" })?.id).toBe("t1");
    expect(findCity(cities, "Tokyo", { start: "2027-02-21", end: "2027-02-23" })).toBeNull();
    expect(mentionedCity(cities, "Andaz Tokyo Toranomon Hills", { start: "2027-02-21", end: "2027-02-23" })).toBeNull();
  });
});
