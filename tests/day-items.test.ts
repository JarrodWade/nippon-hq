import { describe, expect, it } from "vitest";
import type { City, Flight, Idea, Stay } from "../src/lib/contract";
import { shouldShowDayMapsLink } from "../src/lib/day-hops";
import { collapsedDaySummary, dayItems, flightDayRoute } from "../src/lib/day-items";

function city(partial: Partial<City> & Pick<City, "id" | "name">): City {
  return {
    region: "",
    latitude: null,
    longitude: null,
    timeZone: "Asia/Tokyo",
    startDate: null,
    endDate: null,
    dayCount: 1,
    notes: "",
    sortOrder: 0,
    isSample: false,
    updatedBy: null,
    ...partial,
  };
}

function stay(partial: Partial<Stay> & Pick<Stay, "id" | "cityId" | "name">): Stay {
  return {
    checkIn: null,
    checkOut: null,
    checkInTime: null,
    checkOutTime: null,
    url: null,
    mapUrl: null,
    confirmationUrl: null,
    confirmationImageId: null,
    documents: [],
    notes: "",
    updatedBy: null,
    ...partial,
  };
}

function flight(partial: Partial<Flight> & Pick<Flight, "id" | "fromPlace" | "toPlace">): Flight {
  return {
    airline: "",
    flightNumber: "",
    departAt: null,
    arriveAt: null,
    confirmation: "",
    confirmationUrl: null,
    documents: [],
    notes: "",
    travelers: "",
    updatedBy: null,
    ...partial,
  };
}

function idea(partial: Partial<Idea> & Pick<Idea, "id" | "title">): Idea {
  return {
    cityId: "t",
    category: "sites",
    area: "",
    notes: "",
    url: null,
    mapUrl: null,
    reservationUrl: null,
    ticketUrl: null,
    confirmationImageId: null,
    documents: [],
    day: 3,
    startTime: null,
    sortOrder: 0,
    score: 0,
    myVote: 0,
    createdBy: null,
    updatedBy: null,
    isSample: false,
    needsTypeReview: false,
    ...partial,
  };
}

describe("day item order", () => {
  const tokyo = city({ id: "t", name: "Tokyo", startDate: "2027-02-21", endDate: "2027-02-23", dayCount: 3 });

  it("lists checkout at 3 PM, then the 8 PM flight, then untimed items", () => {
    const items = dayItems({
      city: tokyo,
      date: "2027-02-23",
      cities: [tokyo],
      stays: [
        stay({
          id: "andaz",
          cityId: "t",
          name: "Andaz Tokyo Toranomon Hills",
          checkIn: "2027-02-21",
          checkOut: "2027-02-23",
          checkOutTime: "15:00",
        }),
      ],
      flights: [
        flight({
          id: "home",
          airline: "NH",
          flightNumber: "7",
          fromPlace: "HND Haneda",
          toPlace: "LAX Los Angeles",
          departAt: "2027-02-23T20:00:00",
        }),
      ],
      trains: [],
      ideas: [
        idea({ id: "late", title: "Pack", startTime: null, sortOrder: 2 }),
        idea({ id: "lunch", title: "Ramen", startTime: "12:30", sortOrder: 1 }),
      ],
    });
    expect(items.map((item) => [item.kind, item.time, item.id])).toEqual([
      ["idea", "12:30", "idea:lunch"],
      ["stay", "15:00", "stay:andaz:out"],
      ["flight", "20:00", "flight:home"],
      ["idea", null, "idea:late"],
    ]);
    expect(collapsedDaySummary(items)).toBe("NH 7 HND");
  });

  it("shows PHX-LAX route on Tokyo Day 1 without treating it as a Tokyo arrival or adding a Maps hop into Tokyo", () => {
    const tokyo1 = city({ id: "t1", name: "Tokyo", startDate: "2027-02-11", endDate: "2027-02-18", dayCount: 8 });
    const phxLax = flight({
      id: "ua2096",
      airline: "United Airlines",
      flightNumber: "UA2096",
      fromPlace: "PHX Phoenix",
      toPlace: "LAX Los Angeles",
      departAt: "2027-02-11T06:45:00",
      arriveAt: "2027-02-11T07:21:00",
    });
    const laxNrt = flight({
      id: "ua7945",
      airline: "United Airlines",
      flightNumber: "UA7945",
      fromPlace: "LAX Los Angeles",
      toPlace: "NRT Tokyo",
      departAt: "2027-02-11T11:30:00",
      arriveAt: "2027-02-12T16:30:00",
    });
    const shibuya = idea({ id: "nadoya", cityId: "t1", title: "nadoya no katte", day: 1, startTime: "19:00" });

    const day1 = dayItems({
      city: tokyo1,
      date: "2027-02-11",
      cities: [tokyo1],
      stays: [],
      flights: [phxLax, laxNrt],
      trains: [],
      ideas: [shibuya],
    });
    const flightItem = day1.find((item) => item.kind === "flight");
    const ideaItem = day1.find((item) => item.kind === "idea");
    expect(flightItem?.kind).toBe("flight");
    if (flightItem?.kind === "flight") {
      expect(flightItem.inCity).toBe(false);
      expect(flightItem.arriving).toBe(false);
      expect(flightItem.departing).toBe(false);
      expect(flightDayRoute(flightItem.flight)).toBe("PHX → LAX");
      expect(collapsedDaySummary([flightItem])).toBe("United Airlines UA2096 PHX → LAX");
      expect(shouldShowDayMapsLink(flightItem, ideaItem, tokyo1)).toBe(false);
    }

    const day2 = dayItems({
      city: tokyo1,
      date: "2027-02-12",
      cities: [tokyo1],
      stays: [],
      flights: [phxLax, laxNrt],
      trains: [],
      ideas: [{ ...shibuya, day: 2 }],
    });
    const nrtItem = day2.find((item) => item.kind === "flight");
    const day2Idea = day2.find((item) => item.kind === "idea");
    expect(nrtItem?.kind === "flight" && nrtItem.inCity).toBe(true);
    expect(nrtItem?.kind === "flight" && nrtItem.arriving).toBe(true);
    expect(nrtItem && shouldShowDayMapsLink(nrtItem, day2Idea, tokyo1)).toBe(true);
  });
});
