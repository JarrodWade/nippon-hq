import { describe, expect, it } from "vitest";
import type { City, Stay } from "../src/lib/contract";
import { cityForDate, dayDate, nearestCity, stayOnDay, staysOnDay } from "../src/lib/trip-day";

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
    checkInTime: null,
    checkOutTime: null,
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

});
