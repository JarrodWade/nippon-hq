import { describe, expect, it } from "vitest";
import type { City, Stay } from "../src/lib/contract";
import { cityForDate, dayDate, nearestCity, stayOnDay } from "../src/lib/trip-day";

function city(partial: Partial<City> & Pick<City, "id" | "name">): City {
  return {
    region: "",
    latitude: null,
    longitude: null,
    timeZone: "Asia/Tokyo",
    startDate: null,
    endDate: null,
    dayCount: 1,
    notes: "",
    sortOrder: 0,
    isSample: false,
    updatedBy: null,
    ...partial,
  };
}

function stay(partial: Partial<Stay> & Pick<Stay, "id" | "cityId" | "name">): Stay {
  return {
    checkIn: null,
    checkOut: null,
    url: null,
    mapUrl: null,
    confirmationUrl: null,
    confirmationImageId: null,
    documents: [],
    notes: "",
    updatedBy: null,
    ...partial,
  };
}

describe("trip days", () => {
  it("dates each day from the city start", () => {
    expect(dayDate("2027-05-08", 1)).toBe("2027-05-08");
    expect(dayDate("2027-05-08", 3)).toBe("2027-05-10");
    expect(dayDate(null, 1)).toBeNull();
  });

  it("finds the city whose dates cover today", () => {
    const cities = [
      city({ id: "s", name: "Sapporo", startDate: "2027-05-08", endDate: "2027-05-11" }),
      city({ id: "t", name: "Tokyo", startDate: "2027-05-12", endDate: "2027-05-16" }),
    ];
    expect(cityForDate(cities, "2027-05-10")?.name).toBe("Sapporo");
    expect(cityForDate(cities, "2027-05-12")?.name).toBe("Tokyo");
    expect(cityForDate(cities, "2027-05-20")).toBeNull();
  });

  it("keeps the hotel on nights before checkout", () => {
    const stays = [
      stay({ id: "h", cityId: "t", name: "Park Hotel", checkIn: "2027-05-12", checkOut: "2027-05-15" }),
    ];
    expect(stayOnDay(stays, "t", "2027-05-12")?.name).toBe("Park Hotel");
    expect(stayOnDay(stays, "t", "2027-05-14")?.name).toBe("Park Hotel");
    expect(stayOnDay(stays, "t", "2027-05-15")).toBeNull();
  });

  it("matches a nearby city and ignores a far one", () => {
    const cities = [
      city({ id: "s", name: "Sapporo", latitude: 43.06, longitude: 141.35 }),
      city({ id: "t", name: "Tokyo", latitude: 35.68, longitude: 139.76 }),
    ];
    expect(nearestCity(cities, { latitude: 43.07, longitude: 141.35 })?.name).toBe("Sapporo");
    expect(nearestCity(cities, { latitude: 33.45, longitude: -112.07 })).toBeNull();
  });
});
