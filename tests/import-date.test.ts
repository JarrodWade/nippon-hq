import { describe, expect, it } from "vitest";
import { normalizeImportDate, parseLabeledStayDates, tripDateContext } from "../src/lib/dates";

const tripDates = tripDateContext({
  cities: [{ startDate: "2027-05-08", endDate: "2027-05-16" }],
  tripMonth: 5,
  now: new Date("2026-12-23T00:00:00Z"),
});

describe("import dates", () => {
  it("keeps a calendar day and drops a time suffix", () => {
    expect(normalizeImportDate("2027-05-12")).toBe("2027-05-12");
    expect(normalizeImportDate("2027-05-12T15:00:00")).toBe("2027-05-12");
  });

  it("reads booking dates the hotel form can save", () => {
    expect(normalizeImportDate("May 12, 2027")).toBe("2027-05-12");
    expect(normalizeImportDate("Sun, Feb 21", tripDates)).toBe("2027-02-21");
    expect(normalizeImportDate("Tue, Feb 23", tripDates)).toBe("2027-02-23");
    expect(normalizeImportDate("")).toBeNull();
    expect(normalizeImportDate(null)).toBeNull();
  });

  it("reads Check-in and Checkout when the dates sit on the next line", () => {
    const text = ["Andaz Tokyo Toranomon Hills", "Check-in", "Sun, Feb 21", "Checkout", "Tue, Feb 23"].join("\n");
    expect(parseLabeledStayDates(text, tripDates)).toEqual({
      checkIn: "2027-02-21",
      checkOut: "2027-02-23",
    });
  });
});
