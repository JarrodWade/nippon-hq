import { describe, expect, it } from "vitest";
import { findCity, noSuchCity } from "../src/lib/city-match";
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

describe("city match", () => {
  it("matches names case-insensitively and lists options on a miss", () => {
    expect(findCity([sapporo], "sapporo")?.id).toBe("c1");
    expect(findCity([sapporo], "Otaru")).toBeNull();
    expect(noSuchCity([sapporo], "Otaru")).toContain("Sapporo");
  });
});
