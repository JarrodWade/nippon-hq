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

  it("keeps hotel and idea confirmation details", async () => {
    const tokyo = (await listCities()).find((city) => city.name === "Tokyo")!;
    const stay = await createStay(
      {
        cityId: tokyo.id,
        name: "Park Hotel",
        confirmationUrl: "https://example.com/hotel",
        confirmationImageId: "img-hotel",
      },
      joel,
    );
    expect((await listStays()).find((row) => row.id === stay.value.id)).toMatchObject({
      confirmationUrl: "https://example.com/hotel",
      confirmationImageId: "img-hotel",
      documents: [{ id: "img-hotel", name: "Confirmation photo", mime: "image/jpeg" }],
    });
    await updateStay(stay.value.id, { confirmationUrl: "https://example.com/hotel-2" }, joel);
    expect((await listStays()).find((row) => row.id === stay.value.id)?.confirmationUrl).toBe(
      "https://example.com/hotel-2",
    );

    const idea = await createIdea(
      { cityId: tokyo.id, category: "activity", title: "TeamLab", ticketUrl: "https://example.com/ticket" },
      joel,
    );
    await updateIdea(idea.value.id, { confirmationImageId: "img-idea" }, joel);
    expect((await listIdeas(null)).find((row) => row.id === idea.value.id)).toMatchObject({
      ticketUrl: "https://example.com/ticket",
      confirmationImageId: "img-idea",
      documents: [{ id: "img-idea", name: "Confirmation photo", mime: "image/jpeg" }],
    });
  });

  it("keeps several files and photos on a hotel, idea, and flight", async () => {
    const tokyo = (await listCities()).find((city) => city.name === "Tokyo")!;
    const hotelDocs = [
      { id: "img-a", name: "booking-1.jpg", mime: "image/jpeg" },
      { id: "img-b", name: "booking-2.jpg", mime: "image/jpeg" },
      { id: "pdf-a", name: "folio.pdf", mime: "application/pdf" },
    ];
    const stay = await createStay({ cityId: tokyo.id, name: "Park Hotel", documents: hotelDocs }, joel);
    expect((await listStays()).find((row) => row.id === stay.value.id)?.documents).toEqual(hotelDocs);
    expect((await listStays()).find((row) => row.id === stay.value.id)?.confirmationImageId).toBe("img-a");

    const ideaDocs = [
      { id: "img-c", name: "ticket-front.jpg", mime: "image/jpeg" },
      { id: "img-d", name: "ticket-back.jpg", mime: "image/jpeg" },
    ];
    const idea = await createIdea({ cityId: tokyo.id, category: "activity", title: "TeamLab" }, joel);
    await updateIdea(idea.value.id, { documents: ideaDocs }, joel);
    expect((await listIdeas(null)).find((row) => row.id === idea.value.id)?.documents).toEqual(ideaDocs);

    const flightDocs = [
      { id: "img-e", name: "boarding-pass.jpg", mime: "image/jpeg" },
      { id: "pdf-b", name: "eticket.pdf", mime: "application/pdf" },
    ];
    const flight = await createFlight({ fromPlace: "HND", toPlace: "CTS", documents: flightDocs }, joel);
    expect((await listFlights()).find((row) => row.id === flight.value.id)?.documents).toEqual(flightDocs);
    await updateFlight(flight.value.id, { documents: flightDocs.slice(0, 1) }, joel);
    expect((await listFlights()).find((row) => row.id === flight.value.id)?.documents).toEqual(flightDocs.slice(0, 1));
  });

  it("always returns a Maps transit link, and drive time when routing works", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: string | URL) => {
        const url = String(input);
        if (url.includes("nominatim")) {
          const tokyo = url.includes("Tokyo");
          return new Response(JSON.stringify([{ lat: tokyo ? "35.68" : "35.66", lon: tokyo ? "139.76" : "139.70" }]), {
            status: 200,
          });
        }
        return new Response(JSON.stringify({ routes: [{ duration: 720, distance: 5400 }] }), { status: 200 });
      }),
    );
    const hop = await hopBetween("Tokyo Station Tokyo", "Shibuya Tokyo");
    expect(hop.mapsUrl).toBe(mapsDirUrl("Tokyo Station Tokyo", "Shibuya Tokyo"));
    expect(hop.minutes).toBe(12);
    expect(hop.km).toBe(5.4);
  });

  it("falls back to the Maps link when a place cannot be found", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(JSON.stringify([]), { status: 200 })),
    );
    const hop = await hopBetween("Nowhere", "Elsewhere");
    expect(hop).toEqual({
      minutes: null,
      km: null,
      mapsUrl: mapsDirUrl("Nowhere", "Elsewhere"),
    });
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
