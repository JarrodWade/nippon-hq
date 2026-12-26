import { describe, expect, it } from "vitest";
import { splitEqual, splitUsd, usdFromJpy } from "../src/lib/money";
import { parseExpenseNote } from "../src/lib/note";

describe("split and FX arithmetic", () => {
  it("splits yen equally and distributes remainders", () => {
    expect(splitEqual(9600, 3)).toEqual([3200, 3200, 3200]);
    expect(splitEqual(100, 3)).toEqual([34, 33, 33]);
    expect(splitEqual(100, 3).reduce((a, b) => a + b, 0)).toBe(100);
  });

  it("makes USD splits add up to the total", () => {
    const jpy = splitEqual(9600, 3);
    const totalUsd = usdFromJpy(9600, 0.0061849);
    const usd = splitUsd(jpy, totalUsd);
    expect(usd.reduce((a, b) => a + b, 0)).toBeCloseTo(totalUsd, 2);
    expect(Math.round(usd.reduce((a, b) => a + b, 0) * 100)).toBe(Math.round(totalUsd * 100));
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

describe("ramen split defaults", () => {
  const members = ["JAYRROD", "Joel", "Robby", "Sam"];
  it.each([
    ["", members],
    [" for me and Joel", ["JAYRROD", "Joel"]],
    [" with Joel", ["JAYRROD", "Joel"]],
    [" for Joel only", ["Joel"]],
    [" for everyone excluding me", ["Joel", "Robby", "Sam"]],
    [" just for myself", ["JAYRROD"]],
  ] as const)("respects participants in 'I paid 6000 yen for ramen%s'", (suffix, expected) => {
    const note = parseExpenseNote("I paid 6000 yen for ramen" + suffix, members[0], members);
    expect(note?.participants.slice().sort()).toEqual([...expected].sort());
  });
});
