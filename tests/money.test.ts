import { describe, expect, it } from "vitest";
import { splitEqual } from "../src/lib/money";
import { parseExpenseNote } from "../src/lib/note";

describe("split and FX arithmetic", () => {
  it("splits yen equally and distributes remainders", () => {
    expect(splitEqual(9600, 3)).toEqual([3200, 3200, 3200]);
    expect(splitEqual(100, 3)).toEqual([34, 33, 33]);
    expect(splitEqual(100, 3).reduce((a, b) => a + b, 0)).toBe(100);
  });

});

describe("ramen note", () => {
  it("parses the sample ramen note with the payer included", () => {
    const parsed = parseExpenseNote(
      "I covered ¥9,600 for ramen for me, Joel, and Robby",
      "Jarrod",
      ["Jarrod", "Joel", "Robby"],
    );
    expect(parsed).toMatchObject({
      totalJpy: 9600,
      paidBy: "Jarrod",
      includePayer: true,
    });
    expect(parsed?.participants.sort()).toEqual(["Jarrod", "Joel", "Robby"]);
  });
});

