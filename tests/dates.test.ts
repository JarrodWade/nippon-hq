import { describe, expect, it } from "vitest";
import { addDays, normalizeImportDate, tripDateContext } from "../src/lib/dates";

describe("date audit fixes", () => {
  it("adds days to Date values using the same UTC calendar day as date strings", () => {
    expect(addDays(new Date("2028-02-28T23:00:00Z"), 1)).toBe("2028-02-29");
    expect(addDays("2028-02-28", 1)).toBe("2028-02-29");
  });

  it("parses numeric slash/dot and Japanese dates", () => {
    const ctx = tripDateContext({
      cities: [{ startDate: "2027-05-12", endDate: "2027-05-20" }],
      tripMonth: 5,
      now: new Date("2026-12-25T00:00:00Z"),
    });
    expect(normalizeImportDate("2026/05/12", ctx)).toBe("2026-05-12");
    expect(normalizeImportDate("2026.05.12", ctx)).toBe("2026-05-12");
    expect(normalizeImportDate("5/12", ctx)).toBe("2027-05-12");
    expect(normalizeImportDate("5月12日", ctx)).toBe("2027-05-12");
    expect(normalizeImportDate("2028年5月12日", ctx)).toBe("2028-05-12");
  });
});
