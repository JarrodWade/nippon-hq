import { describe, expect, it } from "vitest";
import { normalizeImportDate } from "../src/lib/dates";

describe("import dates", () => {
  it("keeps a calendar day and drops a time suffix", () => {
    expect(normalizeImportDate("2027-05-12")).toBe("2027-05-12");
    expect(normalizeImportDate("2027-05-12T15:00:00")).toBe("2027-05-12");
  });

  it("drops dates the hotel form cannot save", () => {
    expect(normalizeImportDate("May 12, 2027")).toBeNull();
    expect(normalizeImportDate("")).toBeNull();
    expect(normalizeImportDate(null)).toBeNull();
  });
});
