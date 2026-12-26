import { describe, expect, it } from "vitest";
import { railAppForTrain } from "../src/lib/rail-apps";

describe("railAppForTrain", () => {
  it("routes Hokkaido / Tohoku / Narita trains to JR-EAST", () => {
    expect(railAppForTrain({ origin: "Tokyo", destination: "Sapporo" }).id).toBe("jr-east");
    expect(railAppForTrain({ trainName: "Hayabusa 5" }).id).toBe("jr-east");
    expect(railAppForTrain({ origin: "Narita Airport", destination: "Shinjuku" }).id).toBe("jr-east");
  });

});
