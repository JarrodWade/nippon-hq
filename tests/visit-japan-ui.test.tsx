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
      name: "Hotel Monterey Akasaka",
      checkIn: "2027-02-12",
      checkOut: "2027-02-16",
      checkInTime: "15:00",
      checkOutTime: "12:00",
      url: null,
      mapUrl: null,
      confirmationUrl: null,
      confirmationImageId: null,
      documents: [],
      notes: "Phone: +813-3401-7111\nAddress: 〒107-0052 4-chōme-9-24 Akasaka, Minato-ku, Tokyo",
      updatedBy: null,
    },
  ],
  ideas: [],
  flights: [
    {
      id: "flight-1",
      airline: "United Airlines",
      flightNumber: "UA 7945",
      fromPlace: "Los Angeles (LAX)",
      toPlace: "Tokyo (NRT)",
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

    expect(html).toContain("https://www.vjw.digital.go.jp/");
    expect(html).toContain("https://services.digital.go.jp/en/visit-japan-web/");
    expect(html).toContain("no official App Store app");
    expect(html).toContain("Planned arrival date");
    expect(html).toContain("Feb 12, 2027");
    expect(html).toContain("UA · United Airlines");
    expect(html).toContain("Flight number (numbers only)");
    expect(html).toContain("7945");
    expect(html).toContain("Point of embarkation");
    expect(html).toContain("LOS ANGELES");
    expect(html).not.toContain("LAGOS");
    expect(html).toContain("Postal code");
    expect(html).toContain("1070052");
    expect(html).not.toContain("8133401<");
    expect(html).toContain("4-chome-9-24 Akasaka");
    expect(html).not.toContain("ō");
    expect(html).not.toContain("〒");
    expect(html).toContain("HOTEL MONTEREY AKASAKA");
    expect(html).toContain("81334017111");
    expect(html).toContain("Check your international arrival and departure dates");
    expect(html).not.toContain("Period of stay: 5 days");
    expect(html).not.toContain("Copy period of stay");
    expect(html).toContain(">Copy all<");
    expect(html).toContain("Copy all details");
    expect(html).toContain("Private to Jarrod");
    expect(html).toContain("Save QR screenshot");
  });

  it("shows the Japan date basis and an editable suggestion", () => {
    sampleBootstrap.flights.push({
      ...sampleBootstrap.flights[0], id: "return", fromPlace: "NRT", toPlace: "LAX",
      departAt: "2027-02-23T16:00", arriveAt: "2027-02-23T09:30",
    });
    try {
      const html = renderToStaticMarkup(React.createElement(VisitJapanView));
      expect(html).toContain("Feb 12, 2027 – Feb 23, 2027");
      expect(html).toContain("11 nights · 12 calendar dates · JST");
      expect(html).toContain('value="11"');
      expect(html).toContain("Copy period of stay");
    } finally {
      sampleBootstrap.flights.pop();
    }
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
    expect(html).toContain("Prepare encrypted offline QR · 24 hours");
    expect(html).toContain("Online view only.");
    expect(html).not.toContain("checked=");
    expect(html).toContain("Replace");
    expect(html).toContain("Remove");
    expect(html).not.toContain("Save QR screenshot");
  });
});
