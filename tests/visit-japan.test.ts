import { beforeAll, describe, expect, it, vi } from "vitest";
import { GET as hotelLookupGet } from "../src/app/api/visit-japan/hotel-lookup/route";
import { POST as inviteAcceptPost } from "../src/app/api/invites/[token]/route";
import { POST as inviteCreatePost } from "../src/app/api/trips/[id]/invites/route";
import { GET as qrGet } from "../src/app/api/visit-japan/qr/route";
import {
  DELETE as visitJapanDelete,
  GET as visitJapanGet,
  POST as visitJapanPost,
} from "../src/app/api/visit-japan/route";
import type { City, Flight, Stay } from "../src/lib/contract";
import { MAY_TRIP_ID } from "../src/lib/trip-context";
import {
  VISIT_JAPAN_LIVE_URL,
  extractAddressFromNotes,
  extractPostalCodeFromNotes,
  extractVisitJapanPrep,
  formatVjwDateDisplay,
  formatVjwFlightNumberDigits,
  formatVjwPhone,
  formatVjwPostalCode,
  parseVjwFlightNumber,
  resolveEmbarkationPoint,
  sanitizeVjwAscii,
} from "../src/lib/visit-japan-prep";
import {
  extractHotelDetailsFromGooglePlace,
  extractHotelDetailsFromNominatim,
} from "../src/lib/visit-japan-hotel";
import { mutateHeaders, openTestSession, registerTestUser, TEST_PASSWORD } from "./helpers";

const PNG = Buffer.from(
  "89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000a49444154789c63000100000500010d0a2db40000000049454e44ae426082",
  "hex",
);

function makeCity(overrides: Partial<City>): City {
  return {
    id: "city-1",
    name: "Tokyo",
    region: "Kanto",
    latitude: null,
    longitude: null,
    timeZone: "Asia/Tokyo",
    startDate: null,
    endDate: null,
    dayCount: 0,
    notes: "",
    sortOrder: 0,
    isSample: false,
    updatedBy: null,
    ...overrides,
  };
}

function makeFlight(overrides: Partial<Flight>): Flight {
  return {
    id: "flight-1",
    airline: "ANA",
    flightNumber: "NH 7",
    fromPlace: "SFO",
    toPlace: "HND",
    departAt: null,
    arriveAt: null,
    confirmation: "",
    confirmationUrl: null,
    documents: [],
    notes: "",
    travelers: "",
    updatedBy: null,
    ...overrides,
  };
}

function makeStay(overrides: Partial<Stay>): Stay {
  return {
    id: "stay-1",
    cityId: "city-1",
    name: "Park Hotel Tokyo",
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
    ...overrides,
  };
}

async function uploadQr(cookie: string, tripId: string, bytes: Buffer, kind?: string, filename = "qr.png") {
  const form = new FormData();
  if (kind !== undefined) form.set("kind", kind);
  form.set("file", new File([new Uint8Array(bytes)], filename, { type: "image/png" }));
  return visitJapanPost(
    new Request("http://local/api/visit-japan", {
      method: "POST",
      headers: {
        "sec-fetch-site": "same-origin",
        cookie,
        "x-nippon-trip": tripId,
      },
      body: form,
    }),
  );
}

describe("extractVisitJapanPrep", () => {
  const inbound = makeFlight({
    id: "entry", fromPlace: "Los Angeles (LAX)", toPlace: "Narita (NRT)",
    departAt: "2027-02-11T12:00-08:00", arriveAt: "2027-02-12T16:25+09:00",
  });
  const outbound = makeFlight({
    id: "exit", fromPlace: "Haneda (HND)", toPlace: "LAX",
    departAt: "2027-02-23T18:00", arriveAt: "2027-02-23T11:00-08:00",
  });

  it("uses Japan crossings for Feb 12–23 despite 16 city days, home connections and domestic flights", () => {
    const flights = [
      makeFlight({ fromPlace: "PHX", toPlace: "LAX", departAt: "2027-02-11T06:15" }),
      inbound,
      makeFlight({ fromPlace: "HND", toPlace: "CTS", departAt: "2027-02-16T09:35" }),
      makeFlight({ fromPlace: "Sapporo", toPlace: "Tokyo", arriveAt: "2027-02-20T11:00" }),
      outbound,
      makeFlight({ fromPlace: "LAX", toPlace: "PHX", departAt: "2027-02-24T07:00" }),
    ];
    const prep = extractVisitJapanPrep(flights.reverse(), [], [
      makeCity({ dayCount: 8 }), makeCity({ name: "Sapporo", dayCount: 5 }), makeCity({ dayCount: 3 }),
    ]);
    expect(prep.arrivals).toHaveLength(1);
    expect(prep.arrivalFlight?.embarkationCode).toBe("LAX");
    expect(prep.period).toEqual({ arrival: "2027-02-12", departure: "2027-02-23", nights: 11, calendarDays: 12 });
    expect(prep.tripDays).toBe(11);
  });

  it("uses the Japan-local dates of both endpoints and ignores another traveler's earlier exit", () => {
    const me = { id: "a", name: "Aki", photoUrl: null };
    const members = [me, { ...me, id: "b", name: "Ben" }];
    const prep = extractVisitJapanPrep([
      { ...inbound, travelers: "Aki", arriveAt: "2027-02-11T23:40Z" },
      { ...outbound, travelers: "Ben", departAt: "2027-02-15" },
      { ...outbound, travelers: "Aki", departAt: "2027-02-22T16:20+00:00" },
    ], [], [], { me, members });
    expect(prep.tripDays).toBe(11);
    expect(extractVisitJapanPrep([{ ...inbound, travelers: "Ben" }, outbound], [], [], { me, members }).arrivalFlight).toBeNull();
  });

  it("pairs each entry separately and changes hotel when the chosen visit changes", () => {
    const flights = [
      inbound, { ...outbound, toPlace: "ICN", departAt: "2027-02-15" },
      { ...inbound, id: "again", fromPlace: "ICN", toPlace: "KIX", arriveAt: "2027-02-19" }, outbound,
    ];
    const stays = [
      makeStay({ name: "Before", checkIn: "2027-02-11", checkOut: "2027-02-12" }),
      makeStay({ name: "Tokyo", checkIn: "2027-02-12", checkOut: "2027-02-15" }),
      makeStay({ name: "Osaka", checkIn: "2027-02-19", checkOut: "2027-02-23" }),
    ];
    expect(extractVisitJapanPrep(flights, stays, [])).toMatchObject({ tripDays: 3, firstStay: { name: "Tokyo" } });
    expect(extractVisitJapanPrep(flights, stays, [], { arrivalId: "again" })).toMatchObject({
      tripDays: 4, firstStay: { name: "Osaka" }, arrivalFlight: { arrivalAirport: "KIX" },
    });
  });

  it("shows same-day travel as one date without inventing a night", () => {
    const exit = { ...outbound, departAt: "2027-02-12T22:00" };
    expect(extractVisitJapanPrep([exit, inbound], [], [])).toMatchObject({
      tripDays: 1, period: { nights: 0, calendarDays: 1 },
    });
    expect(extractVisitJapanPrep([{ ...exit, departAt: "2027-02-12" }, inbound], [], []).tripDays).toBe(1);
    expect(extractVisitJapanPrep([{ ...exit, departAt: "2027-02-12T08:00" }, inbound], [], []).tripDays).toBeNull();
  });

  it("does not invent durations for missing, contradictory, unknown or ambiguous flights", () => {
    for (const flights of [
      [], [inbound], [outbound], [{ ...inbound, arriveAt: "2027-02-30" }, outbound],
      [inbound, { ...outbound, departAt: null }], [inbound, { ...outbound, toPlace: "TBD" }],
      [inbound, { ...outbound, toPlace: "Ishigaki" }],
      [inbound, { ...outbound, departAt: "2027-02-17" }, outbound],
      [inbound, { ...inbound, id: "second", arriveAt: "2027-02-20" }, outbound],
    ]) {
      expect(extractVisitJapanPrep(flights, [], [makeCity({ dayCount: 16 })]).tripDays).toBeNull();
    }
  });

  it("prefers Japan-bound arrival flight over return or domestic non-Japan flights", () => {
    const flights = [
      makeFlight({
        id: "f-pos",
        airline: "United",
        flightNumber: "UA 100",
        fromPlace: "AUS",
        toPlace: "SFO",
        departAt: "2026-05-01T08:00:00-05:00",
        arriveAt: "2026-05-01T10:00:00-07:00",
      }),
      makeFlight({
        id: "f-ret",
        airline: "ANA",
        flightNumber: "NH 8",
        fromPlace: "NRT",
        toPlace: "SFO",
        departAt: "2026-05-15T17:00:00+09:00",
        arriveAt: "2026-05-15T10:30:00-07:00",
      }),
      makeFlight({
        id: "f-arr",
        airline: "ANA",
        flightNumber: "NH 7",
        fromPlace: "SFO",
        toPlace: "HND",
        departAt: "2026-05-02T12:00:00-07:00",
        arriveAt: "2026-05-03T15:30:00+09:00",
      }),
    ];

    const prep = extractVisitJapanPrep(flights, [], []);
    expect(prep.arrivalFlight).toEqual({
      airline: "ANA",
      carrierCode: "NH",
      flightNumber: "NH 7",
      flightNumberDigits: "7",
      route: "SFO → HND",
      arrivalDate: "2026-05-03",
      arrivalDateDisplay: "May 3, 2026",
      isCodeshare: false,
      arrivalAirport: "HND",
      embarkationPoint: "SAN FRANCISCO",
      embarkationCode: "SFO",
    });
  });

  it("does not present a home connection as a Japan arrival", () => {
    const flights = [
      makeFlight({
        id: "f-late",
        fromPlace: "LAX",
        toPlace: "SEA",
        departAt: "2026-05-10T10:00:00Z",
      }),
      makeFlight({
        id: "f-early",
        airline: "Delta",
        flightNumber: "DL 12",
        fromPlace: "AUS",
        toPlace: "LAX",
        departAt: "2026-05-01T10:00:00Z",
      }),
    ];

    const prep = extractVisitJapanPrep(flights, [], []);
    expect(prep.arrivalFlight).toBeNull();
    expect(prep.tripDays).toBeNull();
  });

  it("ignores domestic Japan legs, supports regional JP airports, respects group travelers, and converts UTC to JST", () => {
    const members = [
      { id: "m-jarrod", name: "Jarrod", photoUrl: null },
      { id: "m-alice", name: "Alice", photoUrl: null },
    ];
    const flights = [
      makeFlight({
        id: "f-dom",
        airline: "JAL",
        flightNumber: "JL 501",
        fromPlace: "HND",
        toPlace: "CTS",
        departAt: null,
        arriveAt: null,
        travelers: "Jarrod",
      }),
      makeFlight({
        id: "f-alice",
        airline: "ANA",
        flightNumber: "NH 7",
        fromPlace: "San Francisco (SFO)",
        toPlace: "Haneda (HND)",
        departAt: "2027-02-10T12:00",
        arriveAt: "2027-02-11T16:00",
        travelers: "Alice",
      }),
      makeFlight({
        id: "f-jarrod",
        airline: "United Airlines",
        flightNumber: "UA7945 / NH105",
        fromPlace: "Los Angeles (LAX)",
        toPlace: "Niigata (KIJ)",
        departAt: "2027-02-11T04:00:00Z",
        arriveAt: "2027-02-11T23:25:00Z",
        travelers: "Jarrod",
      }),
    ];

    const prep = extractVisitJapanPrep(flights, [], [], { me: members[0], members });
    expect(prep.arrivalFlight).toMatchObject({
      airline: "United Airlines",
      carrierCode: "UA",
      flightNumberDigits: "7945",
      isCodeshare: true,
      embarkationPoint: "LOS ANGELES",
      embarkationCode: "LAX",
      arrivalDate: "2027-02-12",
      arrivalDateDisplay: "Feb 12, 2027",
    });
  });

  it("never substitutes an overseas departure date for a missing Japan arrival", () => {
    const prep = extractVisitJapanPrep(
      [
        makeFlight({
          fromPlace: "Los Angeles (LAX)",
          toPlace: "Tokyo (NRT)",
          departAt: "2027-02-11T12:10",
          arriveAt: "16:25",
        }),
      ],
      [],
      [],
    );
    expect(prep.arrivalFlight).toMatchObject({
      arrivalDate: null,
      arrivalDateDisplay: null,
    });
  });

  it("picks earliest stay by checkIn, skips pre-trip hotel, uses city startDate for undated stays, and leaves missing departure unknown", () => {
    const cities = [
      makeCity({ id: "c-tokyo", name: "Tokyo", dayCount: 5, startDate: "2026-05-03", sortOrder: 0 }),
      makeCity({ id: "c-kyoto", name: "Kyoto", dayCount: 4, startDate: "2026-05-08", sortOrder: 1 }),
      makeCity({ id: "c-sapporo", name: "Sapporo", dayCount: 3, startDate: "2026-05-12", sortOrder: 2 }),
    ];
    const stays = [
      makeStay({
        id: "s-lax",
        cityId: null,
        name: "Hyatt Regency LAX",
        checkIn: "2026-05-01",
        checkOut: "2026-05-02",
        notes: "Phone: +1-310-555-1234",
      }),
      makeStay({
        id: "s-kyoto",
        cityId: "c-kyoto",
        name: "Ace Hotel Kyoto",
        checkIn: "2026-05-08",
        notes: "Phone: 075-229-9000",
      }),
      makeStay({
        id: "s-nodate",
        cityId: "c-sapporo",
        name: "Undated Hotel",
        checkIn: null,
        notes: "",
      }),
      makeStay({
        id: "s-tokyo",
        cityId: "c-tokyo",
        name: "Hoshinoya Tōkyō",
        checkIn: null,
        notes: "Shiodome Media Tower, conf #98765432, Fax: +81 3-6252-1199\nfront desk +81 3-6252-1111",
      }),
    ];

    const prep = extractVisitJapanPrep(
      [
        makeFlight({
          fromPlace: "SFO",
          toPlace: "HND",
          departAt: "2026-05-02T12:00",
          arriveAt: "2026-05-03T15:30",
        }),
      ],
      stays,
      cities,
    );
    expect(prep.firstStay).toEqual({
      cityId: "c-tokyo",
      name: "Hoshinoya Tōkyō",
      nameUpper: "HOSHINOYA TOKYO",
      cityName: "Tokyo",
      checkIn: null,
      notes: "Shiodome Media Tower, conf #98765432, Fax: +81 3-6252-1199\nfront desk +81 3-6252-1111",
      postalCode: null,
      address: null,
      phone: "81362521111",
    });
    expect(prep.tripDays).toBeNull();
  });

  it("extracts domestic Japanese phone formats, postal codes, and ASCII street addresses cleanly", () => {
    const prep = extractVisitJapanPrep(
      [],
      [
        makeStay({
          id: "s-sapporo",
          cityId: "missing-city",
          name: "Hotel Monterey Akasaka",
          checkIn: "2026-05-10",
          notes:
            "Phone: +813-3401-7111\nAddress: 〒107-0052 4-chōme−9−24 Akasaka, Minato-ku, Tokyo\nCall (03) 3401-7111 for late arrival.",
        }),
      ],
      [],
    );
    expect(prep.firstStay).toEqual({
      cityId: "missing-city",
      name: "Hotel Monterey Akasaka",
      nameUpper: "HOTEL MONTEREY AKASAKA",
      cityName: null,
      checkIn: "2026-05-10",
      notes:
        "Phone: +813-3401-7111\nAddress: 〒107-0052 4-chōme−9−24 Akasaka, Minato-ku, Tokyo\nCall (03) 3401-7111 for late arrival.",
      postalCode: "1070052",
      address: "4-chome-9-24 Akasaka, Minato-ku, Tokyo",
      phone: "81334017111",
    });

    // Various phone formats and agency/fax skipping
    expect(extractVisitJapanPrep([], [makeStay({ notes: "Fax: +81 3-3401-7112\nTel: 0334017111" })], []).firstStay?.phone).toBe("81334017111");
    expect(extractVisitJapanPrep([], [makeStay({ notes: "Call +81 (03) 3401-7111" })], []).firstStay?.phone).toBe("81334017111");
    expect(extractVisitJapanPrep([], [makeStay({ notes: "81-3-3401-7111" })], []).firstStay?.phone).toBe("81334017111");
    expect(extractVisitJapanPrep([], [makeStay({ notes: "Booking 01-2345-6789\nExpedia: +1-800-397-3342" })], []).firstStay?.phone).toBeNull();
  });

  it("uses live www VJW URL, resolves embarkation without Lagos/San Diego bugs, and sanitizes ASCII", () => {
    expect(VISIT_JAPAN_LIVE_URL).toBe("https://www.vjw.digital.go.jp/");

    expect(resolveEmbarkationPoint("Los Angeles (LAX)")).toEqual({ label: "LOS ANGELES", code: "LAX" });
    expect(resolveEmbarkationPoint("San Francisco (SFO)")).toEqual({ label: "SAN FRANCISCO", code: "SFO" });
    expect(resolveEmbarkationPoint("New York (JFK)")).toEqual({ label: "NEW YORK", code: "JFK" });
    expect(resolveEmbarkationPoint("San Jose (SJC)")).toEqual({ label: "SAN JOSE", code: "SJC" });
    expect(resolveEmbarkationPoint("Abu Dhabi (AUH)")).toEqual({ label: "ABU DHABI", code: "AUH" });
    expect(resolveEmbarkationPoint("Tel Aviv (TLV)")).toEqual({ label: "TEL-AVIV", code: "TLV" });
    expect(resolveEmbarkationPoint("Rio de Janeiro (GIG)")).toEqual({ label: "RIO DE JANEIRO", code: "GIG" });
    expect(resolveEmbarkationPoint("Denver (DEN)")).toEqual({ label: "DENVER", code: "DEN" });
    expect(resolveEmbarkationPoint("Las Vegas (LAS)")).toEqual({ label: "LAS VEGAS", code: "LAS" });
    expect(resolveEmbarkationPoint("Seattle-Tacoma (SEA)")).toEqual({ label: "SEATTLE", code: "SEA" });
    expect(resolveEmbarkationPoint("Los Angeles")).toEqual({ label: "LOS ANGELES", code: null });
    expect(resolveEmbarkationPoint("LOS ANGELES")).toEqual({ label: "LOS ANGELES", code: null });
    expect(resolveEmbarkationPoint("San Francisco")).toEqual({ label: "SAN FRANCISCO", code: null });
    expect(resolveEmbarkationPoint("Seattle-Tacoma")).toEqual({ label: "SEATTLE-TACOMA", code: null });
    expect(resolveEmbarkationPoint("LAX")).toEqual({ label: "LOS ANGELES", code: "LAX" });
    expect(resolveEmbarkationPoint("lax")).toEqual({ label: "LOS ANGELES", code: "LAX" });
    expect(resolveEmbarkationPoint("LAX Los Angeles")).toEqual({ label: "LOS ANGELES", code: "LAX" });
    expect(resolveEmbarkationPoint("Los Angeles (LAX) Terminal B")).toEqual({ label: "LOS ANGELES", code: "LAX" });
    expect(resolveEmbarkationPoint("SFO → NRT")).toEqual({ label: "SAN FRANCISCO", code: "SFO" });
    expect(resolveEmbarkationPoint("ZRH")).toEqual({ label: "ZURICH", code: "ZRH" });
    expect(resolveEmbarkationPoint("YUL")).toEqual({ label: "MONTREAL", code: "YUL" });
    expect(resolveEmbarkationPoint("GRU")).toEqual({ label: "SAO PAULO", code: "GRU" });

    expect(sanitizeVjwAscii("4-chōme−9−24 Akasaka")).toBe("4-chome-9-24 Akasaka");
    expect(sanitizeVjwAscii("Hoshinoya Tōkyō", { uppercase: true })).toBe("HOSHINOYA TOKYO");
    expect(extractAddressFromNotes("Address: 〒107-0052 4-chōme-9-24 Akasaka, Minato City")).toBe(
      "4-chome-9-24 Akasaka, Minato City",
    );
  });

  it("rejects phones and booking numbers in postal extraction and formats alphanumeric carriers", () => {
    expect(extractPostalCodeFromNotes("Phone: +813-3401-7111")).toBeNull();
    expect(extractPostalCodeFromNotes("813-3401-7111")).toBeNull();
    expect(extractPostalCodeFromNotes("813 3401 7111")).toBeNull();
    expect(extractPostalCodeFromNotes("090-1234-5678")).toBeNull();
    expect(extractPostalCodeFromNotes("+1 (310) 555-1234")).toBeNull();
    expect(extractPostalCodeFromNotes("Booking confirmation: 4829103")).toBeNull();
    expect(extractPostalCodeFromNotes("Reservation ID: 123-4567-8901")).toBeNull();
    expect(extractPostalCodeFromNotes("Total: 120 0000 JPY")).toBeNull();
    expect(extractPostalCodeFromNotes("Phone: +813-3401-7111\n4-9-24 Akasaka, Tokyo 107-0052")).toBe(
      "1070052",
    );
    expect(extractPostalCodeFromNotes("Postal code: 1070052")).toBe("1070052");
    expect(extractPostalCodeFromNotes("〒107-0052")).toBe("1070052");

    expect(formatVjwPostalCode("〒107-0052")).toBe("1070052");
    expect(formatVjwPostalCode("107-0052")).toBe("1070052");
    expect(formatVjwPostalCode("1070052")).toBe("1070052");
    expect(formatVjwPostalCode("000-0000")).toBeNull();
    expect(formatVjwPostalCode("no zip")).toBeNull();

    expect(formatVjwPhone("+81 3-3401-7111")).toBe("81334017111");
    expect(formatVjwPhone("03-3401-7111")).toBe("81334017111");
    expect(formatVjwPhone("+81 (0)3-3401-7111")).toBe("81334017111");

    expect(parseVjwFlightNumber("UA 7945")).toEqual({ carrierCode: "UA", digits: "7945" });
    expect(parseVjwFlightNumber("UA7945 / NH105")).toEqual({ carrierCode: "UA", digits: "7945" });
    expect(parseVjwFlightNumber("D7 522")).toEqual({ carrierCode: "D7", digits: "522" });
    expect(parseVjwFlightNumber("7C 1102")).toEqual({ carrierCode: "7C", digits: "1102" });
    expect(parseVjwFlightNumber("5J 5054")).toEqual({ carrierCode: "5J", digits: "5054" });
    expect(formatVjwFlightNumberDigits("UA 7945")).toBe("7945");
    expect(formatVjwFlightNumberDigits("7945")).toBe("7945");
    expect(formatVjwDateDisplay("2027-02-12")).toBe("Feb 12, 2027");
  });

  it("parses Google Places and Nominatim hotel payloads into ASCII street-only address with separated prefecture/city", () => {
    expect(
      extractHotelDetailsFromGooglePlace({
        formattedAddress: "4-chōme−9−24 Akasaka, Minato City, Tokyo 107-0052, Japan",
        addressComponents: [
          { types: ["postal_code"], longText: "107-0052" },
          { types: ["administrative_area_level_1"], longText: "Tokyo" },
          { types: ["locality"], longText: "Minato City" },
        ],
        internationalPhoneNumber: "+81 3-3401-7111",
      }),
    ).toEqual({
      postalCode: "1070052",
      address: "4-chome-9-24 Akasaka",
      prefecture: "Tokyo",
      city: "Minato City",
      phone: "81334017111",
    });

    expect(
      extractHotelDetailsFromNominatim({
        address: {
          postcode: "107-0052",
          house_number: "4-9-24",
          road: "Akasaka",
          city_district: "Minato",
          city: "Tokyo",
        },
      }),
    ).toEqual({
      postalCode: "1070052",
      address: "4-9-24, Akasaka",
      prefecture: "Tokyo",
      city: "Minato",
      phone: null,
    });

    expect(
      extractHotelDetailsFromNominatim({
        display_name: "東京都港区赤坂",
        address: { postcode: "107-0052" },
      }),
    ).toEqual({
      postalCode: "1070052",
      address: null,
      prefecture: null,
      city: null,
      phone: null,
    });
  });

  it("handles empty arrays cleanly", () => {
    expect(extractVisitJapanPrep([], [], [])).toEqual({
      arrivalFlight: null,
      firstStay: null,
      tripDays: null,
      arrivals: [], arrivalId: null, period: null,
    });
  });
});

describe("visit japan API routes & privacy isolation", () => {
  beforeAll(() => {
    process.env.ADMIN_PASSWORD = TEST_PASSWORD;
    process.env.VITEST = "true";
    process.env.PGLITE_MEMORY = "1";
  });

  it("stores, serves, deletes QR passes per person without leaking across trip members", async () => {
    const jarrod = await openTestSession("Jarrod");
    const sam = await registerTestUser("Sam Guest VJW");

    // Invite Sam onto the SAME trip as Jarrod.
    const inviteRes = await inviteCreatePost(
      new Request(`http://local/api/trips/${MAY_TRIP_ID}/invites`, {
        method: "POST",
        headers: mutateHeaders(jarrod, MAY_TRIP_ID),
      }),
      { params: Promise.resolve({ id: MAY_TRIP_ID }) },
    );
    expect(inviteRes.status).toBe(200);
    const { token } = (await inviteRes.json()) as { token: string };

    const acceptRes = await inviteAcceptPost(
      new Request(`http://local/api/invites/${token}`, {
        method: "POST",
        headers: mutateHeaders(sam.cookie, MAY_TRIP_ID),
      }),
      { params: Promise.resolve({ token }) },
    );
    expect(acceptRes.status).toBe(200);

    // Jarrod uploads Entry QR.
    const entryUp = await uploadQr(jarrod, MAY_TRIP_ID, PNG, "entry");
    expect(entryUp.status).toBe(200);
    const entrySummary = (await entryUp.json()) as {
      hasEntryQr: boolean;
      hasTaxFreeQr: boolean;
      updatedAt: string | null;
    };
    expect(entrySummary.hasEntryQr).toBe(true);
    expect(entrySummary.hasTaxFreeQr).toBe(false);
    expect(entrySummary.updatedAt).toBeTruthy();

    // Jarrod reads summary and fetches Entry QR bytes via query param.
    const jGet1 = await visitJapanGet(
      new Request("http://local/api/visit-japan", {
        headers: { cookie: jarrod, "x-nippon-trip": MAY_TRIP_ID },
      }),
    );
    expect(jGet1.status).toBe(200);
    expect(await jGet1.json()).toMatchObject({ hasEntryQr: true, hasTaxFreeQr: false });

    const jEntryQr = await qrGet(
      new Request(`http://local/api/visit-japan/qr?trip=${MAY_TRIP_ID}&kind=entry`, {
        headers: { cookie: jarrod },
      }),
    );
    expect(jEntryQr.status).toBe(200);
    expect(jEntryQr.headers.get("content-type")).toBe("image/png");
    expect(jEntryQr.headers.get("cache-control")).toBe("private, no-store");
    expect(jEntryQr.headers.get("x-content-type-options")).toBe("nosniff");
    expect(Buffer.from(await jEntryQr.arrayBuffer())).toEqual(PNG);

    // Jarrod uploads Tax-Free QR.
    const taxUp = await uploadQr(jarrod, MAY_TRIP_ID, PNG, "taxfree");
    expect(taxUp.status).toBe(200);
    expect(await taxUp.json()).toMatchObject({ hasEntryQr: true, hasTaxFreeQr: true });

    const jTaxQr = await qrGet(
      new Request(`http://local/api/visit-japan/qr?trip=${MAY_TRIP_ID}&kind=taxfree`, {
        headers: { cookie: jarrod },
      }),
    );
    expect(jTaxQr.status).toBe(200);
    expect(jTaxQr.headers.get("content-type")).toBe("image/png");

    // Sam (member on the SAME trip) cannot see Jarrod's QRs.
    const sGet = await visitJapanGet(
      new Request("http://local/api/visit-japan", {
        headers: { cookie: sam.cookie, "x-nippon-trip": MAY_TRIP_ID },
      }),
    );
    expect(sGet.status).toBe(200);
    expect(await sGet.json()).toEqual({
      hasEntryQr: false,
      hasTaxFreeQr: false,
      updatedAt: null,
    });

    const sEntryQr = await qrGet(
      new Request(`http://local/api/visit-japan/qr?trip=${MAY_TRIP_ID}&kind=entry`, {
        headers: { cookie: sam.cookie },
      }),
    );
    expect(sEntryQr.status).toBe(404);

    // Invalid bytes return 400.
    const badFile = await uploadQr(jarrod, MAY_TRIP_ID, Buffer.from("not an image"), "entry", "bad.txt");
    expect(badFile.status).toBe(400);

    // Invalid kind returns 400.
    const badKind = await uploadQr(jarrod, MAY_TRIP_ID, PNG, "passport");
    expect(badKind.status).toBe(400);

    // Deleting Entry QR clears only Entry QR while keeping Tax-Free QR.
    const delEntry = await visitJapanDelete(
      new Request("http://local/api/visit-japan?kind=entry", {
        method: "DELETE",
        headers: mutateHeaders(jarrod, MAY_TRIP_ID),
      }),
    );
    expect(delEntry.status).toBe(200);
    expect(await delEntry.json()).toMatchObject({ hasEntryQr: false, hasTaxFreeQr: true });

    const jEntryAfter = await qrGet(
      new Request(`http://local/api/visit-japan/qr?trip=${MAY_TRIP_ID}&kind=entry`, {
        headers: { cookie: jarrod },
      }),
    );
    expect(jEntryAfter.status).toBe(404);

    const jTaxAfter = await qrGet(
      new Request(`http://local/api/visit-japan/qr?trip=${MAY_TRIP_ID}&kind=taxfree`, {
        headers: { cookie: jarrod },
      }),
    );
    expect(jTaxAfter.status).toBe(200);

    // Deleting Tax-Free QR clears both.
    const delTax = await visitJapanDelete(
      new Request("http://local/api/visit-japan?kind=taxfree", {
        method: "DELETE",
        headers: mutateHeaders(jarrod, MAY_TRIP_ID),
      }),
    );
    expect(delTax.status).toBe(200);
    expect(await delTax.json()).toEqual({
      hasEntryQr: false,
      hasTaxFreeQr: false,
      updatedAt: null,
    });
  });

  it("sets cache-control private, no-store on empty hotel lookups and max-age on hits", async () => {
    const jarrod = await openTestSession("Jarrod");
    const fetchSpy = vi.spyOn(globalThis, "fetch");

    try {
      fetchSpy.mockResolvedValueOnce(new Response("[]", { status: 200 }));
      const missRes = await hotelLookupGet(
        new Request("http://local/api/visit-japan/hotel-lookup?name=Unknown+Ryokan&city=Tokyo", {
          headers: { cookie: jarrod, "x-nippon-trip": MAY_TRIP_ID },
        }),
      );
      expect(missRes.status).toBe(200);
      expect(missRes.headers.get("cache-control")).toBe("private, no-store");
      expect(await missRes.json()).toMatchObject({ source: null });

      fetchSpy.mockResolvedValueOnce(
        new Response(
          JSON.stringify([
            {
              address: {
                postcode: "107-0052",
                house_number: "4-9-24",
                road: "Akasaka",
                city_district: "Minato",
                city: "Tokyo",
              },
            },
          ]),
          { status: 200 },
        ),
      );
      const hitRes = await hotelLookupGet(
        new Request("http://local/api/visit-japan/hotel-lookup?name=Hotel+Monterey+Akasaka&city=Tokyo", {
          headers: { cookie: jarrod, "x-nippon-trip": MAY_TRIP_ID },
        }),
      );
      expect(hitRes.status).toBe(200);
      expect(hitRes.headers.get("cache-control")).toBe("private, max-age=86400");
      expect(await hitRes.json()).toEqual({
        postalCode: "1070052",
        address: "4-9-24, Akasaka",
        prefecture: "Tokyo",
        city: "Minato",
        phone: null,
        source: "osm",
      });
    } finally {
      fetchSpy.mockRestore();
    }
  });
});
