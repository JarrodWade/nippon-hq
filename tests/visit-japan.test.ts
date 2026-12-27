import { beforeAll, describe, expect, it } from "vitest";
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
  extractVisitJapanPrep,
  formatVjwDateDisplay,
  formatVjwFlightNumberDigits,
  formatVjwPhone,
  formatVjwPostalCode,
  resolveEmbarkationPoint,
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
      flightNumber: "NH 7",
      flightNumberDigits: "7",
      route: "SFO → HND",
      arrivalDate: "2026-05-03",
      arrivalDateDisplay: "May 3, 2026",
      arrivalAirport: "HND",
      embarkationPoint: "SAN FRANCISCO",
      embarkationCode: "SFO",
    });
  });

  it("falls back to earliest flight overall when none match Japan destinations", () => {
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
    expect(prep.arrivalFlight).toEqual({
      airline: "Delta",
      flightNumber: "DL 12",
      flightNumberDigits: "12",
      route: "AUS → LAX",
      arrivalDate: "2026-05-01",
      arrivalDateDisplay: "May 1, 2026",
      arrivalAirport: "LAX",
      embarkationPoint: "AUSTIN",
      embarkationCode: "AUS",
    });
  });

  it("picks earliest stay by checkIn, resolves cityName, extracts phone, and sums tripDays", () => {
    const cities = [
      makeCity({ id: "c-tokyo", name: "Tokyo", dayCount: 5 }),
      makeCity({ id: "c-kyoto", name: "Kyoto", dayCount: 4 }),
      makeCity({ id: "c-sapporo", name: "Sapporo", dayCount: 3 }),
    ];
    const stays = [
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
        name: "Park Hotel Tokyo",
        checkIn: "2026-05-03",
        notes: "Shiodome Media Tower, conf #98765432, front desk +81 3-6252-1111",
      }),
    ];

    const prep = extractVisitJapanPrep([], stays, cities);
    expect(prep.firstStay).toEqual({
      cityId: "c-tokyo",
      name: "Park Hotel Tokyo",
      nameUpper: "PARK HOTEL TOKYO",
      cityName: "Tokyo",
      checkIn: "2026-05-03",
      notes: "Shiodome Media Tower, conf #98765432, front desk +81 3-6252-1111",
      postalCode: null,
      address: null,
      phone: "81362521111",
    });
    expect(prep.tripDays).toBe(12);
  });

  it("extracts domestic Japanese phone formats, postal codes, and addresses cleanly", () => {
    const prep = extractVisitJapanPrep(
      [],
      [
        makeStay({
          id: "s-sapporo",
          cityId: "missing-city",
          name: "Hotel Monterey Akasaka",
          checkIn: "2026-05-10",
          notes: "Address: 〒107-0052 4-9-24 Akasaka, Minato-ku, Tokyo\nCall 03-3401-7111 for late arrival.",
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
      notes: "Address: 〒107-0052 4-9-24 Akasaka, Minato-ku, Tokyo\nCall 03-3401-7111 for late arrival.",
      postalCode: "1070052",
      address: "〒107-0052 4-9-24 Akasaka, Minato-ku, Tokyo",
      phone: "81334017111",
    });
  });

  it("formats Visit Japan Web fields and parses hotel lookup payloads accurately", () => {
    expect(formatVjwPostalCode("〒107-0052")).toBe("1070052");
    expect(formatVjwPostalCode("107-0052")).toBe("1070052");
    expect(formatVjwPostalCode("1070052")).toBe("1070052");
    expect(formatVjwPostalCode("no zip")).toBeNull();

    expect(formatVjwPhone("+81 3-3401-7111")).toBe("81334017111");
    expect(formatVjwPhone("03-3401-7111")).toBe("81334017111");
    expect(formatVjwPhone("+81 (0)3-3401-7111")).toBe("81334017111");

    expect(formatVjwFlightNumberDigits("UA 7945")).toBe("7945");
    expect(formatVjwFlightNumberDigits("7945")).toBe("7945");
    expect(formatVjwDateDisplay("2027-02-12")).toBe("Feb 12, 2027");
    expect(resolveEmbarkationPoint("LAX Los Angeles")).toEqual({
      label: "LOS ANGELES",
      code: "LAX",
    });

    expect(
      extractHotelDetailsFromGooglePlace({
        formattedAddress: "Japan, 〒107-0052 Tokyo, Minato City, Akasaka, 4-chōme−9−24",
        addressComponents: [{ types: ["postal_code"], longText: "107-0052" }],
        internationalPhoneNumber: "+81 3-3401-7111",
      }),
    ).toEqual({
      postalCode: "1070052",
      address: "Tokyo, Minato City, Akasaka, 4-chōme−9−24",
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
      address: "4-9-24, Akasaka, Minato, Tokyo",
      phone: null,
    });
  });

  it("handles empty arrays cleanly", () => {
    expect(extractVisitJapanPrep([], [], [])).toEqual({
      arrivalFlight: null,
      firstStay: null,
      tripDays: null,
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
});
