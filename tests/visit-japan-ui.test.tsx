import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { Bootstrap } from "../src/lib/contract";

const sampleBootstrap: Bootstrap = {
  trip: {
    name: "Japan February",
    month: 2,
    windowNote: "",
    startDate: "2027-02-11",
    endDate: "2027-02-23",
  },
  me: { id: "m-jarrod", name: "Jarrod", photoUrl: null },
  members: [{ id: "m-jarrod", name: "Jarrod", photoUrl: null }],
  cities: [
    {
      id: "city-tokyo",
      name: "Tokyo",
      region: "Kanto",
      latitude: 35.6762,
      longitude: 139.6503,
      timeZone: "Asia/Tokyo",
      startDate: "2027-02-12",
      endDate: "2027-02-16",
      dayCount: 5,
      notes: "",
      sortOrder: 0,
      isSample: false,
      updatedBy: null,
    },
  ],
  stays: [
    {
      id: "stay-1",
      cityId: "city-tokyo",
      name: "Park Hyatt Tokyo",
      checkIn: "2027-02-12",
      checkOut: "2027-02-16",
      checkInTime: "15:00",
      checkOutTime: "12:00",
      url: null,
      mapUrl: null,
      confirmationUrl: null,
      confirmationImageId: null,
      documents: [],
      notes: "Phone: +81 3-5322-1234",
      updatedBy: null,
    },
  ],
  ideas: [],
  flights: [
    {
      id: "flight-1",
      airline: "ANA",
      flightNumber: "NH7",
      fromPlace: "SFO",
      toPlace: "HND",
      departAt: "2027-02-11T12:10",
      arriveAt: "2027-02-12T16:25",
      confirmation: "ABC123",
      confirmationUrl: null,
      documents: [],
      notes: "",
      travelers: "Jarrod",
      updatedBy: null,
    },
  ],
  trains: [],
  documents: [],
  unmatchedMail: [],
  pendingMail: [],
  forwardingAddress: null,
  memberEmail: null,
  memberEmailVerified: false,
  status: { tracker: "live", llm: "live", google: "off", legacyTrackerToken: false },
};

vi.mock("next/navigation", () => ({
  useParams: () => ({ tripId: "trip-japan-feb" }),
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  usePathname: () => "/trips/trip-japan-feb/entry",
  useSearchParams: () => new URLSearchParams(),
}));

vi.mock("../src/components/TripProvider", () => ({
  useTrip: () => ({
    bootstrap: sampleBootstrap,
    loading: false,
    error: null,
    refresh: vi.fn(),
    requireMember: () => true,
    showToast: vi.fn(),
  }),
}));

import { VisitJapanView } from "../src/components/VisitJapanView";

describe("VisitJapanView SSR", () => {
  it("renders official portal URL, web-only warning, cheat sheet with copy buttons, privacy note, and empty upload CTA", () => {
    const html = renderToStaticMarkup(React.createElement(VisitJapanView));

    expect(html).toContain("https://services.digital.go.jp/en/visit-japan-web/");
    expect(html).toContain("no official App Store app");
    expect(html).toContain("ANA NH7");
    expect(html).toContain("Park Hyatt Tokyo");
    expect(html).toContain("Copy");
    expect(html).toContain("Private to Jarrod");
    expect(html).toContain("Save QR screenshot");
  });

  it("renders Show full screen, Replace, and Remove when an entry QR is saved", () => {
    const html = renderToStaticMarkup(
      React.createElement(VisitJapanView, {
        initialPass: {
          hasEntryQr: true,
          hasTaxFreeQr: false,
          updatedAt: "2027-02-01T12:00:00.000Z",
        },
      }),
    );

    expect(html).toContain("Show full screen");
    expect(html).toContain("Replace");
    expect(html).toContain("Remove");
    expect(html).not.toContain("Save QR screenshot");
  });
});
