import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { restoreTo, undoChange } from "../src/lib/changes";
import { createFlight, deleteFlight, listFlights, updateFlight } from "../src/lib/flights";
import { hopBetween, mapsDirUrl, resetHopCacheForTests } from "../src/lib/hop";
import { previewImport } from "../src/lib/import-plan";
import { createIdea, createStay, listCities, listIdeas, listStays, updateIdea, updateStay } from "../src/lib/plan";

const joel = { name: "Joel", via: "app" as const };

describe("flights, confirmations, hops and import", () => {
  beforeEach(async () => {
    await restoreTo(1, null);
    resetHopCacheForTests();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("adds, edits and undoes a flight", async () => {
    const made = await createFlight(
      { fromPlace: "HND", toPlace: "CTS", airline: "NH", flightNumber: "61", confirmation: "ABC123" },
      joel,
    );
    expect(made.value).toMatchObject({ fromPlace: "HND", toPlace: "CTS", confirmation: "ABC123" });
    await updateFlight(made.value.id, { travelers: "Jarrod, Robby" }, joel);
    expect((await listFlights())[0]?.travelers).toBe("Jarrod, Robby");
    const gone = await deleteFlight(made.value.id, joel);
    expect(await listFlights()).toHaveLength(0);
    await undoChange(gone!.changeId!, "Joel");
    expect((await listFlights())[0]?.flightNumber).toBe("61");
  });

  it("previews a pasted hotel and flight without saving them", async () => {
    const previous = process.env.XAI_API_KEY;
    delete process.env.XAI_API_KEY;
    try {
      const preview = await previewImport({
        text: "Hotel: Park Hyatt Tokyo\nNH 61 HND CTS",
        imageDataUrl: null,
        sessionHash: "test",
      });
      expect(preview.demo).toBe(true);
      expect(preview.items.map((item) => item.kind)).toEqual(["hotel", "flight"]);
      expect(preview.items[0]?.title).toContain("Park Hyatt Tokyo");
      expect(preview.items[0]?.city).toBe("Tokyo");
      expect(preview.items[1]).toMatchObject({ fromPlace: "HND", toPlace: "CTS", flightNumber: "61" });
      expect((await listStays()).some((stay) => stay.name.includes("Park Hyatt"))).toBe(false);
      expect(await listFlights()).toHaveLength(0);
    } finally {
      if (previous === undefined) delete process.env.XAI_API_KEY;
      else process.env.XAI_API_KEY = previous;
    }
  });
});
