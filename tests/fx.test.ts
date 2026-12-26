import { describe, expect, it } from "vitest";
import { parseFrankfurterQuote } from "../src/lib/fx";

describe("FX quotes", () => {
  it("reads the current Frankfurter v2 payload", () => {
    expect(parseFrankfurterQuote([{ date: "2026-12-23", base: "JPY", quote: "USD", rate: 0.0061829 }])).toEqual({
      rate: 0.0061829,
      asOf: "2026-12-23",
    });
  });

  it("still reads the older latest payload", () => {
    expect(parseFrankfurterQuote({ date: "2026-12-22", rates: { USD: 0.0061849 } })).toEqual({
      rate: 0.0061849,
      asOf: "2026-12-22",
    });
  });
});
