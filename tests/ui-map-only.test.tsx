import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { Bootstrap } from "../src/lib/contract";

const japanFebBootstrap: Bootstrap = {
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
      id: "c-tokyo-1",
      name: "Tokyo",
      region: "Tokyo",
      latitude: 35.68,
      longitude: 139.76,
      timeZone: "Asia/Tokyo",
      startDate: "2027-02-11",
      endDate: "2027-02-18",
      dayCount: 8,
      notes: "",
      sortOrder: 0,
      isSample: false,
      updatedBy: null,
    },
    {
      id: "c-sapporo",
      name: "Sapporo",
      region: "Hokkaido",
      latitude: 43.06,
      longitude: 141.35,
      timeZone: "Asia/Tokyo",
      startDate: "2027-02-18",
      endDate: "2027-02-21",
      dayCount: 4,
      notes: "",
      sortOrder: 1,
      isSample: false,
      updatedBy: null,
    },
  ],
  stays: [
    {
      id: "s-monterey",
      cityId: "c-tokyo-1",
      name: "Hotel Monterey Akasaka",
      checkIn: "2027-02-12",
      checkOut: "2027-02-18",
      checkInTime: "15:00",
      checkOutTime: "11:00",
      url: null,
      mapUrl: null,
      confirmationUrl: null,
      confirmationImageId: null,
      documents: [],
      notes: "",
      updatedBy: null,
    },
    {
      id: "s-sapporo",
      cityId: "c-sapporo",
      name: "Sapporo Grand Hotel",
      checkIn: "2027-02-18",
      checkOut: "2027-02-21",
      checkInTime: "15:00",
      checkOutTime: "11:00",
      url: null,
      mapUrl: null,
      confirmationUrl: null,
      confirmationImageId: null,
      documents: [],
      notes: "",
      updatedBy: null,
    },
  ],
  flights: [
    {
      id: "f-nh63",
      airline: "NH",
      flightNumber: "63",
      fromPlace: "HND Tokyo",
      toPlace: "CTS Sapporo",
      departAt: "2027-02-18T12:00:00",
      arriveAt: "2027-02-18T13:35:00",
      confirmation: "ICV7BP",
      confirmationUrl: null,
      documents: [],
      notes: "",
      travelers: "Jarrod",
      updatedBy: null,
    },
  ],
  trains: [
    {
      id: "t-nozomi",
      origin: "Tokyo",
      destination: "Kyoto",
      date: "2027-02-15",
      departTime: "09:00",
      arriveTime: "11:15",
      arriveDate: "2027-02-15",
      seat: "12A",
      trainName: "Nozomi",
      trainNumber: "23",
      car: "8",
      confirmation: "EX1234",
      confirmationUrl: null,
      documents: [],
      notes: "",
      travelers: "Jarrod",
      updatedBy: null,
    },
  ],
  ideas: [
    {
      id: "i-akg",
      cityId: "c-sapporo",
      category: "events",
      title: "ASIAN KUNG-FU GENERATION",
      area: "Kanamoto Hall",
      notes: "Reservation 9351958350",
      url: null,
      mapUrl: null,
      reservationUrl: null,
      ticketUrl: null,
      confirmationImageId: null,
      documents: [],
      day: 2,
      startTime: "18:30",
      sortOrder: 0,
      score: 0,
      myVote: 0,
      createdBy: null,
      updatedBy: null,
      isSample: false,
      needsTypeReview: false,
    },
  ],
  documents: [],
  unmatchedMail: [],
  pendingMail: [],
  forwardingAddress: null,
  memberEmail: null,
  memberEmailVerified: false,
  status: { tracker: "live", llm: "live", google: "off", legacyTrackerToken: false },
};

let currentCityParam = "c-tokyo-1";

vi.mock("next/navigation", () => ({
  useParams: () => ({ tripId: "trip-japan-feb" }),
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  usePathname: () => "/trips/trip-japan-feb",
  useSearchParams: () => new URLSearchParams(`city=${currentCityParam}`),
}));

vi.mock("../src/components/TripProvider", () => ({
  useTrip: () => ({
    bootstrap: japanFebBootstrap,
    loading: false,
    error: null,
    refresh: vi.fn(),
    requireMember: () => true,
    upsertIdeaLocal: vi.fn(),
    upsertCityLocal: vi.fn(),
    toastUndo: vi.fn(),
    showToast: vi.fn(),
    setNamePickerOpen: vi.fn(),
  }),
}));

import { MapsDirLink } from "../src/components/HopLine";
import { StaysView } from "../src/components/StaysView";
import { TrainsView } from "../src/components/TrainsView";
import { TripView } from "../src/components/TripView";
import { JourneyToday } from "../src/components/JourneyToday";
import { buildJourney } from "../src/lib/journey";
import { journeyToday } from "../src/lib/journey-today";

describe("Today shortcuts", () => {
  function render(now: string, trip = japanFebBootstrap) {
    const summary = journeyToday(buildJourney(trip).days, trip.cities, new Date(now), "Asia/Tokyo");
    return renderToStaticMarkup(React.createElement(JourneyToday, { summary, onJump: vi.fn() }));
  }

  it("uses the arrival station on a shared train card and offers the saved file and tonight’s hotel", () => {
    const html = render("2027-02-15T01:00Z", {
      ...japanFebBootstrap,
      trains: [{ ...japanFebBootstrap.trains[0], documents: [{ id: "pass", name: "Pass", mime: "image/png" }] }],
    });
    expect(html).toContain("Arrive Kyoto");
    expect(html).toContain("destination=Kyoto+Station");
    expect(html).not.toContain("destination=Tokyo+Station");
    expect(html).toContain("Documents for Nozomi 23");
    expect(html).toContain("Tonight");
    expect(html).toContain("Hotel Monterey Akasaka");
    expect(html).not.toContain("Confirmation for");
  });

  it("only links actual safe tickets and keeps lodging visible without upcoming timed plans", () => {
    const concert = (ticketUrl: string) => render("2027-02-19T08:00Z", {
      ...japanFebBootstrap, ideas: [{ ...japanFebBootstrap.ideas[0], ticketUrl }],
    });
    expect(concert("https://example.org/ticket")).toContain('href="https://example.org/ticket"');
    expect(concert("javascript:alert(1)")).not.toContain("Ticket for");
    expect(render("2027-02-19T11:00Z", {
      ...japanFebBootstrap, stays: japanFebBootstrap.stays.map(stay => ({ ...stay, checkOutTime: null })),
    })).toMatch(/No upcoming timed plans.*Tonight.*Sapporo Grand Hotel/);
    expect(render("2027-02-24T01:00Z")).toBe("");
  });
});

describe("Map-only UI, generic day-hop train icon, Shinkansen trains tab, and G badge removal", () => {
  it("renders TripView Tokyo with Map-only stays, no Taxi buttons, no hardcoded Ginza G badge, Japanese day-stop badges kept, and Shinkansen only on the top Trains tab", () => {
    currentCityParam = "c-tokyo-1";
    const html = renderToStaticMarkup(React.createElement(TripView));

    expect(html).not.toContain("🚕");
    expect(html).not.toContain("Taxi");
    expect(html).toContain("Hotel Monterey Akasaka");
    expect(html).not.toContain("Suggested transit");
    expect(html).not.toContain("Leave by · Plan departure");
    expect(html).toContain('aria-label="Open Hotel Monterey Akasaka in Maps"');

    // Hardcoded Ginza Line G badge (#F39700) is removed from hotel rows
    expect(html).not.toContain("#F39700");
    // Station numbers run across the whole trip, regardless of the old city parameter.
    expect(html).toContain(">DAY<");
    expect(html).toContain(">13<");
    expect(html).toContain("Entry QR");
    expect(html).toContain("Sapporo Grand Hotel");
    expect(html).toContain(">01<");

    // The Shinkansen shortcut stays visible above the dates.
    const shinkansenImgs = html.match(/<img[^>]+src="\/images\/icon-trains\.png"/g) ?? [];
    expect(shinkansenImgs).toHaveLength(1);
    const shortcuts = html.match(/<nav aria-label="Bookings".*?<\/nav>/)?.[0];
    expect(shortcuts).toBeTruthy();
    expect(html).toContain(shortcuts + '<nav id="date-strip"');
    const dates = html.match(/<nav id="date-strip".*?<\/nav>/)?.[0];
    expect(dates).toContain("Jump to day 8, Thu, Feb 18, Tokyo → Sapporo");
    expect(dates).toContain("Jump to day 5, Mon, Feb 15, Tokyo"); // Kyoto day trip
    expect(dates?.match(/class="journey-interchange"/g)).toHaveLength(1);
    expect(dates).not.toContain("Hotel Monterey Akasaka");
    for (const kind of ["flights", "trains", "stays"]) {
      expect(shortcuts).toContain(`href="/trips/trip-japan-feb/${kind}"`);
    }
  });

  it("renders Sapporo days section Maps to Sapporo Grand Hotel with a generic train SVG (not Shinkansen) and no Taxi buttons when Transit is on", ({ onTestFinished }) => {
    currentCityParam = "c-sapporo";
    japanFebBootstrap.transit = { enabled: false, showTransit: true, estimates: {} };
    onTestFinished(() => { delete japanFebBootstrap.transit; });
    const html = renderToStaticMarkup(React.createElement(TripView));

    expect(html).not.toContain("🚕");
    expect(html).not.toContain("Taxi");
    expect(html).toContain("Suggested transit · CTS Airport → Sapporo Grand Hotel");
    expect(html).toContain("Hotel Monterey Akasaka → HND Airport");
    expect(html).toContain("Leave by · Plan departure for HND Airport");
    expect(html).toContain("Leave by · Plan departure for ASIAN KUNG-FU GENERATION");
    expect(html).not.toContain("Plan departure for Sapporo Grand Hotel");
    expect(html).not.toContain("Plan · Plan departure");
    expect(html).not.toContain("travelmode=driving");
    expect(html).not.toContain("#F39700");

    // Still only 1 Shinkansen image on the whole page (the top Trains tab pill)
    const shinkansenImgs = html.match(/<img[^>]+src="\/images\/icon-trains\.png"/g) ?? [];
    expect(shinkansenImgs).toHaveLength(1);

    // Direct check on MapsDirLink markup
    const hopHtml = renderToStaticMarkup(
      React.createElement(MapsDirLink, {
        from: "Sapporo CTS",
        to: "Sapporo Grand Hotel Sapporo",
        toLabel: "Sapporo Grand Hotel",
      }),
    );
    expect(hopHtml).toContain("Maps to Sapporo Grand Hotel");
    expect(hopHtml).toContain("<svg");
    expect(hopHtml).not.toContain("/images/icon-trains.png");
  });

  it("renders StaysView with Map-only links and no Taxi UI", () => {
    const html = renderToStaticMarkup(React.createElement(StaysView));
    expect(html).not.toContain("🚕");
    expect(html).not.toContain("Taxi");
    expect(html).toContain("Hotel Monterey Akasaka");
    expect(html).toContain("Sapporo Grand Hotel");
    expect(html).not.toContain("Suggested transit");
    expect(html).not.toContain("Leave by · Plan departure");
    expect(html).toContain('aria-label="Open Hotel Monterey Akasaka in Maps"');
    expect(html).toContain('aria-label="Open Sapporo Grand Hotel in Maps"');
  });

  it("keeps Shinkansen icon on TrainsView cards", () => {
    const html = renderToStaticMarkup(React.createElement(TrainsView));
    expect(html).toContain("/images/icon-trains.png");
    expect(html).toContain("Nozomi 23");
  });
});
