import { describe, expect, it } from "vitest";
import { railAppForTrain } from "../src/lib/rail-apps";

describe("railAppForTrain", () => {
  it("routes Hokkaido / Tohoku / Narita trains to JR-EAST", () => {
    expect(railAppForTrain({ origin: "Tokyo", destination: "Sapporo" }).id).toBe("jr-east");
    expect(railAppForTrain({ trainName: "Hayabusa 5" }).id).toBe("jr-east");
    expect(railAppForTrain({ origin: "Narita Airport", destination: "Shinjuku" }).id).toBe("jr-east");
  });

  it("routes Haruka and Kansai Airport trains to JR-WEST", () => {
    expect(railAppForTrain({ trainName: "Haruka 12" }).id).toBe("jr-west");
    expect(railAppForTrain({ origin: "Kansai Airport", destination: "Kyoto" }).id).toBe("jr-west");
  });

  it("defaults Tokaido / Sanyo / Kyushu Shinkansen routes to Smart EX", () => {
    expect(railAppForTrain({ origin: "Tokyo", destination: "Kyoto", trainName: "Nozomi" }).id).toBe("smart-ex");
    expect(railAppForTrain({ origin: "Osaka", destination: "Hiroshima" }).id).toBe("smart-ex");
  });
});
