import { describe, expect, it } from "vitest";
import { formatCurrentTimeContext, selectDocumentsForAssistant } from "../src/lib/assistant";
import type { ImportItem, TripFolderDocument } from "../src/lib/contract";
import type { TripCardSummary } from "../src/lib/trips";
import { isTripChatArchived, partitionTripsForChatSwitcher, switchTripHref } from "../src/components/chat-switcher";

function makeTrip(overrides: Partial<TripCardSummary> & { id: string; name: string }): TripCardSummary {
  return {
    windowNote: "",
    month: null,
    startDate: null,
    endDate: null,
    role: "owner",
    ...overrides,
  };
}

function makeDoc(overrides: Partial<TripFolderDocument> & { id: string; name: string }): TripFolderDocument {
  return {
    mime: "text/plain",
    kind: "email",
    status: "waiting",
    category: null,
    imageId: null,
    createdAt: "2026-12-01T00:00:00.000Z",
    body: "",
    attachedKind: null,
    attachedId: null,
    attachedLabel: null,
    extractionStatus: "ready",
    extractedItems: [],
    extractionError: null,
    isDuplicate: false,
    ...overrides,
  };
}

function makeItem(overrides: Partial<ImportItem> & { kind: ImportItem["kind"]; title: string }): ImportItem {
  return {
    city: null,
    notes: "",
    url: null,
    checkIn: null,
    checkOut: null,
    category: null,
    area: null,
    airline: null,
    flightNumber: null,
    fromPlace: null,
    toPlace: null,
    departAt: null,
    arriveAt: null,
    confirmation: null,
    travelers: null,
    seat: null,
    trainName: null,
    trainNumber: null,
    car: null,
    ...overrides,
  };
}

describe("chat switcher archiving helpers", () => {
  const today = "2026-12-26";

  it("marks only trips whose endDate is strictly before today as archived", () => {
    expect(isTripChatArchived({ endDate: "2026-12-25" }, today)).toBe(true);
    expect(isTripChatArchived({ endDate: "2026-12-26" }, today)).toBe(false);
    expect(isTripChatArchived({ endDate: "2027-02-23" }, today)).toBe(false);
    expect(isTripChatArchived({ endDate: null }, today)).toBe(false);
    expect(isTripChatArchived({}, today)).toBe(false);
  });

  it("partitions trips into sorted activeTrips and reverse-chronological pastTrips", () => {
    const trips: TripCardSummary[] = [
      makeTrip({ id: "t-old", name: "Old Kyoto", startDate: "2025-10-01", endDate: "2025-10-10" }),
      makeTrip({ id: "t-may", name: "Nippon V3", startDate: "2027-05-12", endDate: "2027-05-26" }),
      makeTrip({ id: "t-recent-past", name: "Autumn Osaka", startDate: "2026-11-01", endDate: "2026-11-12" }),
      makeTrip({ id: "t-feb", name: "Japan February", startDate: "2027-02-11", endDate: "2027-02-23" }),
      makeTrip({ id: "t-now", name: "Winter Tokyo", startDate: "2026-12-24", endDate: "2026-12-26" }),
    ];

    const { activeTrips, pastTrips } = partitionTripsForChatSwitcher(trips, today);

    expect(activeTrips.map((t) => t.id)).toEqual(["t-now", "t-feb", "t-may"]);
    expect(pastTrips.map((t) => t.id)).toEqual(["t-recent-past", "t-old"]);
  });

  it("preserves the current top-level tab when switching trips", () => {
    expect(switchTripHref("trip-b", "/trips/trip-a")).toBe("/trips/trip-b");
    expect(switchTripHref("trip-b", "/trips/trip-a/flights")).toBe("/trips/trip-b");
    expect(switchTripHref("trip-b", "/trips/trip-a/stays")).toBe("/trips/trip-b");
    expect(switchTripHref("trip-b", "/trips/trip-a/trains")).toBe("/trips/trip-b");
    expect(switchTripHref("trip-b", "/trips/trip-a/chat")).toBe("/trips/trip-b/chat");
    expect(switchTripHref("trip-b", "/trips/trip-a/expenses")).toBe("/trips/trip-b/expenses");
  });
});

describe("selectDocumentsForAssistant", () => {
  it("caps snippets to 500 chars and caps returned docs to 15", () => {
    const longBody = "Shinkansen confirmation ".repeat(40);
    const docs = Array.from({ length: 20 }, (_, i) =>
      makeDoc({ id: `d-${i}`, name: `Doc ${i}`, body: longBody }),
    );

    const selected = selectDocumentsForAssistant(docs);
    expect(selected).toHaveLength(15);
    expect(selected[0]!.snippet.length).toBeLessThanOrEqual(500);
    expect(selected[0]!.snippet).not.toContain("\n");
  });

  it("filters documents case-insensitively across name, category, attachedLabel, body, and extracted titles", () => {
    const docs = [
      makeDoc({ id: "d-1", name: "ANA Flight Confirmation", body: "NH105 LAX to HND" }),
      makeDoc({ id: "d-2", name: "Sapporo Grand Hotel", category: "stay", attachedLabel: "Sapporo" }),
      makeDoc({
        id: "d-3",
        name: "Receipt email",
        extractedItems: [
          makeItem({
            kind: "idea",
            title: "Kanamoto Hall Concert",
            city: "Sapporo",
          }),
        ],
      }),
    ];

    expect(selectDocumentsForAssistant(docs, "nh105").map((d) => d.id)).toEqual(["d-1"]);
    expect(selectDocumentsForAssistant(docs, "STAY").map((d) => d.id)).toEqual(["d-2"]);
    expect(selectDocumentsForAssistant(docs, "kanamoto").map((d) => d.id)).toEqual(["d-3"]);
    expect(selectDocumentsForAssistant(docs, "nonexistent")).toEqual([]);
  });
});

describe("formatCurrentTimeContext", () => {
  it("includes Japan (Asia/Tokyo) date/time and adds speaker local time only when different", () => {
    const sampleDate = new Date("2026-12-26T15:00:00.000Z"); // 2026-12-27 00:00 JST

    const jstOnly = formatCurrentTimeContext("Asia/Tokyo", sampleDate);
    expect(jstOnly).toContain("Current time in Japan (Asia/Tokyo):");
    expect(jstOnly).toContain("2026");
    expect(jstOnly).not.toContain("Speaker's local time");

    const withLocal = formatCurrentTimeContext("America/Denver", sampleDate);
    expect(withLocal).toContain("Current time in Japan (Asia/Tokyo):");
    expect(withLocal).toContain("Speaker's local time (America/Denver):");
  });
});
