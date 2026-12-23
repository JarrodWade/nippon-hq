import { describe, expect, it } from "vitest";
import { applyRangeTap, dateInRange, monthGrid, monthHintDate, shiftMonth } from "../src/lib/date-range";

describe("date range selection", () => {
  it("sets start on the first tap and end on the second", () => {
    const started = applyRangeTap({ start: "", end: "" }, "2027-05-12");
    expect(started).toEqual({ start: "2027-05-12", end: "" });
    expect(applyRangeTap(started, "2027-05-18")).toEqual({ start: "2027-05-12", end: "2027-05-18" });
  });

  it("swaps when the second tap is before the start", () => {
    expect(applyRangeTap({ start: "2027-05-18", end: "" }, "2027-05-12")).toEqual({
      start: "2027-05-12",
      end: "2027-05-18",
    });
  });

  it("starts a new range after a complete band", () => {
    expect(applyRangeTap({ start: "2027-05-12", end: "2027-05-18" }, "2027-06-01")).toEqual({
      start: "2027-06-01",
      end: "",
    });
  });

  it("treats a same-day second tap as a one-day band", () => {
    expect(applyRangeTap({ start: "2027-05-12", end: "" }, "2027-05-12")).toEqual({
      start: "2027-05-12",
      end: "2027-05-12",
    });
  });

  it("marks every day in the band, including the ends", () => {
    expect(dateInRange("2027-05-12", "2027-05-12", "2027-05-18")).toBe(true);
    expect(dateInRange("2027-05-15", "2027-05-12", "2027-05-18")).toBe(true);
    expect(dateInRange("2027-05-18", "2027-05-12", "2027-05-18")).toBe(true);
    expect(dateInRange("2027-05-11", "2027-05-12", "2027-05-18")).toBe(false);
    expect(dateInRange("2027-05-15", "2027-05-12", "")).toBe(false);
  });

  it("builds a Sunday-start May 2027 grid", () => {
    const cells = monthGrid(2027, 5);
    expect(cells[0]).toBeNull();
    expect(cells[6]).toBe("2027-05-01");
    expect(cells.filter(Boolean)).toHaveLength(31);
    expect(shiftMonth(2027, 1, -1)).toEqual({ year: 2026, month: 12 });
  });

  it("opens a May trip on May of the coming year when today is December", () => {
    expect(monthHintDate(5, new Date("2026-12-23T00:00:00Z"))).toBe("2027-05-01");
    expect(monthHintDate(12, new Date("2026-12-23T00:00:00Z"))).toBe("2026-12-01");
  });
});
