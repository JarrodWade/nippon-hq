import { sql } from "../src/lib/db";
import { POST as render } from "../src/app/api/import/render/route";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { POST as extractDoc } from "../src/app/api/documents/[id]/extract/route";
import { POST as saveImportRoute } from "../src/app/api/import/save/route";
import type { City, ImportItem } from "../src/lib/contract";
import { extractTripDocuments, scanDocumentSignals, verifyDocumentExtraction } from "../src/lib/document-extract";
import { BOOKING_TEXT_MAX, prepareBookingDocumentText } from "../src/lib/document-text";
import { planImportStops } from "../src/lib/import-legs";
import { suggestTripForPendingMail } from "../src/lib/inbound-mail";
import { createCity, listCities, listIdeas, listStays } from "../src/lib/plan";
import { listFlights } from "../src/lib/flights";
import { runWithTrip, type TripScope } from "../src/lib/trip-context";
import { addTripEmail, listTripDocuments } from "../src/lib/trip-documents";
import { createTrip, listTripCardsForUser } from "../src/lib/trips";
import { mutateHeaders, openTestSession } from "./helpers";

const JARROD = { id: "m-jarrod", name: "Jarrod", photoUrl: null };

function xaiCompletion(items: unknown[]) {
  return Response.json({
    status: "completed",
    output: [
      {
        type: "message",
        role: "assistant",
        content: [{ type: "output_text", text: JSON.stringify({ items }), annotations: [] }],
      },
    ],
    citations: [],
  });
}

function itemBase(partial: Partial<ImportItem> & Pick<ImportItem, "kind" | "title">): ImportItem {
  return {
    city: null,
    notes: "",
    url: null,
    checkIn: null,
    checkOut: null,
    checkInTime: null,
    checkOutTime: null,
    startTime: null,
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
    ...partial,
  };
}

const HX3780_BODY = `
eTicket Itinerary and Receipt for Confirmation HX3780
Passenger: WADE/JARROD
${"[image: United Airlines Logo Header Banner]\n".repeat(40)}
Flight 1: Thu, Feb 11, 2027 UA2096 Phoenix, AZ, US (PHX) 06:45 AM to Los Angeles, CA, US (LAX) 07:21 AM
Flight 2: Thu, Feb 11, 2027 UA7945 Los Angeles, CA, US (LAX) 11:30 AM to Tokyo, JP (NRT) 04:30 PM (Fri, Feb 12, 2027)
Flight 3: Tue, Feb 23, 2027 UA7939 Tokyo, JP (HND) 10:55 PM to San Francisco, CA, US (SFO) 03:25 PM
Flight 4: Tue, Feb 23, 2027 UA2019 San Francisco, CA, US (SFO) 06:52 PM to Phoenix, AZ, US (PHX) 09:58 PM
Fare breakdown and baggage allowance details: ${"MileagePlus accrual rules and fare conditions. ".repeat(140)}
Track link: https://click.united.com/track?utm_source=email&utm_medium=eticket&token=${"a".repeat(160)}
`;

const ICV7BP_BODY = `
United / ANA Confirmation ICV7BP
Passenger: WADE/JARROD
Flight 1: Thu, Feb 18, 2027 NH63 Tokyo, JP (HND) 12:00 PM to Sapporo, JP (CTS) 01:35 PM
Flight 2: Sun, Feb 21, 2027 NH60 Sapporo, JP (CTS) 11:30 AM to Tokyo, JP (HND) 01:10 PM
`;

const MONTEREY_BODY = `
Booking.com - Your booking is confirmed!
Hotel Monterey Akasaka
Check-in: Fri, Feb 12, 2027 (15:00)
Check-out: Thu, Feb 18, 2027 (11:00)
Tokyo, Japan
Confirmation Number: BKG441290
`;

const SAPPORO_GRAND_BODY = `
Booking.com - You're booked at Sapporo Grand Hotel
Check-in: Thu, Feb 18, 2027 (15:00)
Check-out: Sun, Feb 21, 2027 (11:00)
Sapporo, Hokkaido, Japan
Confirmation Number: SGH88210
`;

const ANDAZ_BODY = `
${"[image: World of Hyatt Andaz Toranomon Hills Promotional Banner Alt Text]\n".repeat(80)}
World of Hyatt Reservation Confirmed
Andaz Tokyo Toranomon Hills
Check-in: Sun, Feb 21, 2027 (15:00)
Check-out: Tue, Feb 23, 2027 (12:00)
Minato-ku, Tokyo, Japan
Confirmation Number: HYATT99123
`;

const LAWSON_BODY = `
[ローチケ]購入完了のお知らせ
公演名：ASIAN KUNG-FU GENERATION
公演日：2027/2/19 (Fri) 18:30START
会場名：Kanamoto Hall (Sapporo)
予約番号：9351958350
料金：6,600円
`;

describe("document text preparation", () => {
  it("strips image alt-text and tracking URLs and preserves booking details past 4,000 chars up to 40,000", () => {
    const padding = "Itinerary fare breakdown and meal notes. ".repeat(160); // ~6,560 chars
    const raw = [
      "[image: World of Hyatt Banner]",
      "[image: Multi-line\nLogo Placeholder]",
      "Tracking: <https://click.hyatt.com/r?utm_source=transactional&utm_campaign=confirm&sig=" + "x".repeat(120) + ">",
      "Hotel: Andaz Tokyo Toranomon Hills",
      padding,
      "Check-in: 2027-02-21",
      "Check-out: 2027-02-23",
      "Confirmation: HYATT99123",
    ].join("\n\n\n");

    const prepared = prepareBookingDocumentText(raw);
    expect(prepared.truncated).toBe(false);
    expect(prepared.charCount).toBeGreaterThan(4000);
    expect(prepared.charCount).toBeLessThanOrEqual(BOOKING_TEXT_MAX);
    expect(prepared.text).not.toContain("[image:");
    expect(prepared.text).not.toContain("click.hyatt.com");
    expect(prepared.text).toContain("Check-in: 2027-02-21");
    expect(prepared.text).toContain("Confirmation: HYATT99123");
  });

});

describe("split-city leg planner", () => {
  const tokyo1: City = {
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
  };
  const sapporo: City = {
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
  };

  it("proposes Tokyo (2) without stretching Tokyo (1) across Sapporo", () => {
    const items: ImportItem[] = [
      itemBase({ kind: "flight", title: "UA2096", airline: "UA", flightNumber: "2096", fromPlace: "PHX", toPlace: "LAX", departAt: "2027-02-11T06:45:00", arriveAt: "2027-02-11T07:21:00", confirmation: "HX3780" }),
      itemBase({ kind: "flight", title: "UA7945", airline: "UA", flightNumber: "7945", fromPlace: "LAX", toPlace: "NRT", departAt: "2027-02-11T11:30:00", arriveAt: "2027-02-12T16:30:00", confirmation: "HX3780" }),
      itemBase({ kind: "flight", title: "NH63", airline: "NH", flightNumber: "63", fromPlace: "HND", toPlace: "CTS", departAt: "2027-02-18T12:00:00", arriveAt: "2027-02-18T13:35:00", confirmation: "ICV7BP" }),
      itemBase({ kind: "flight", title: "NH60", airline: "NH", flightNumber: "60", fromPlace: "CTS", toPlace: "HND", departAt: "2027-02-21T11:30:00", arriveAt: "2027-02-21T13:10:00", confirmation: "ICV7BP" }),
      itemBase({ kind: "flight", title: "UA7939", airline: "UA", flightNumber: "7939", fromPlace: "HND", toPlace: "SFO", departAt: "2027-02-23T22:55:00", arriveAt: "2027-02-23T15:25:00", confirmation: "HX3780" }),
      itemBase({ kind: "hotel", title: "Hotel Monterey Akasaka", city: "Tokyo", checkIn: "2027-02-12", checkOut: "2027-02-18" }),
      itemBase({ kind: "hotel", title: "Sapporo Grand Hotel", city: "Sapporo", checkIn: "2027-02-18", checkOut: "2027-02-21" }),
      itemBase({ kind: "idea", title: "ASIAN KUNG-FU GENERATION", city: "Sapporo", category: "events", checkIn: "2027-02-19", startTime: "18:30", area: "Kanamoto Hall" }),
      itemBase({ kind: "hotel", title: "Andaz Tokyo Toranomon Hills", city: "Tokyo", checkIn: "2027-02-21", checkOut: "2027-02-23" }),
    ];

    const plan = planImportStops(items, items.map(() => true), [tokyo1, sapporo], {});
    const tokyo2 = plan.stops.get("new:tokyo:2027-02-21");
    expect(tokyo2).toBeDefined();
    expect(tokyo2?.city).toBeUndefined();
    expect(tokyo2?.displayName).toBe("Tokyo (2)");
    expect(tokyo2?.isSplitReturn).toBe(true);
    expect(tokyo2?.indexes).toEqual([8]); // Andaz Tokyo
    expect(tokyo2?.dates[0]).toBe("2027-02-21");
    expect(tokyo2?.dates[tokyo2.dates.length - 1]).toBe("2027-02-23");

    // Tokyo (1) only receives Monterey, NOT Andaz
    expect(plan.stops.get("c-tokyo-1")?.indexes).toEqual([5]);
    // Sapporo receives Sapporo Grand + AKG concert
    expect(plan.stops.get("c-sapporo")?.indexes).toEqual([6, 7]);
  });

});

describe("pending mail trip suggestion", () => {
  it("suggests Japan February over Nippon V3 for February booking mail", () => {
    const trips = [
      { id: "trip-nippon-v3", name: "Nippon V3", startDate: "2027-05-10", endDate: "2027-05-24", month: 5, cityNames: ["Tokyo", "Kyoto"] },
      { id: "trip-feb", name: "Japan February", startDate: null, endDate: null, month: 2, cityNames: ["Tokyo", "Sapporo"] },
    ];
    const cities = new Map([
      ["trip-nippon-v3", [{ name: "Tokyo", startDate: "2027-05-10", endDate: "2027-05-17" }]],
      ["trip-feb", [
        { name: "Tokyo", startDate: "2027-02-11", endDate: "2027-02-18" },
        { name: "Sapporo", startDate: "2027-02-18", endDate: "2027-02-21" },
      ]],
    ]);
    expect(suggestTripForPendingMail({ subject: "Sapporo Grand Hotel", body: SAPPORO_GRAND_BODY }, trips, cities).suggestedTripId).toBe("trip-feb");
    expect(suggestTripForPendingMail({ subject: "United Confirmation HX3780", body: HX3780_BODY }, trips, cities).suggestedTripId).toBe("trip-feb");
    expect(suggestTripForPendingMail({ subject: "Andaz Tokyo Toranomon Hills", body: ANDAZ_BODY }, trips, cities).suggestedTripId).toBe("trip-feb");
  });
});

describe("end-to-end 6-booking Japan February pipeline, verification retry, concurrency, and partial save", () => {
  let cookie: string;

  beforeAll(async () => {
    cookie = await openTestSession("Jarrod");
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    delete process.env.XAI_API_KEY;
    delete process.env.XAI_BASE_URL;
  });

  async function setupJapanFebruaryTrip() {
    const trip = await createTrip(JARROD, { name: "Japan February", month: 2 });
    const scope: TripScope = { tripId: trip.id, user: JARROD, role: "owner" };
    await runWithTrip(scope, async () => {
      await createCity({ name: "Tokyo", startDate: "2027-02-11", endDate: "2027-02-18" }, { name: "Jarrod", via: "app" });
      await createCity({ name: "Sapporo", startDate: "2027-02-18", endDate: "2027-02-21" }, { name: "Jarrod", via: "app" });
    });
    return { trip, scope };
  }

  it("extracts all 6 bookings independently with no combined truncation, declines Tokyo (2) keeping Andaz waiting, and leaves unread docs waiting", async () => {
    const { trip, scope } = await setupJapanFebruaryTrip();
    process.env.XAI_API_KEY = "test-xai-key";
    process.env.XAI_BASE_URL = "http://127.0.0.1:9999";

    const grokBodies: string[] = [];
    vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.includes("/responses")) {
        const bodyStr = String(init?.body ?? "");
        grokBodies.push(bodyStr);
        if (bodyStr.includes("HX3780")) {
          return xaiCompletion([
            itemBase({ kind: "flight", title: "UA2096", airline: "UA", flightNumber: "2096", fromPlace: "PHX Phoenix", toPlace: "LAX Los Angeles", departAt: "2027-02-11T06:45:00", arriveAt: "2027-02-11T07:21:00", confirmation: "HX3780", travelers: "Jarrod" }),
            itemBase({ kind: "flight", title: "UA7945", airline: "UA", flightNumber: "7945", fromPlace: "LAX Los Angeles", toPlace: "NRT Tokyo", departAt: "2027-02-11T11:30:00", arriveAt: "2027-02-12T16:30:00", confirmation: "HX3780", travelers: "Jarrod" }),
            itemBase({ kind: "flight", title: "UA7939", airline: "UA", flightNumber: "7939", fromPlace: "HND Tokyo", toPlace: "SFO San Francisco", departAt: "2027-02-23T22:55:00", arriveAt: "2027-02-23T15:25:00", confirmation: "HX3780", travelers: "Jarrod" }),
            itemBase({ kind: "flight", title: "UA2019", airline: "UA", flightNumber: "2019", fromPlace: "SFO San Francisco", toPlace: "PHX Phoenix", departAt: "2027-02-23T18:52:00", arriveAt: "2027-02-23T21:58:00", confirmation: "HX3780", travelers: "Jarrod" }),
          ]);
        }
        if (bodyStr.includes("ICV7BP")) {
          return xaiCompletion([
            itemBase({ kind: "flight", title: "NH63", airline: "NH", flightNumber: "63", fromPlace: "HND Tokyo", toPlace: "CTS Sapporo", departAt: "2027-02-18T12:00:00", arriveAt: "2027-02-18T13:35:00", confirmation: "ICV7BP", travelers: "Jarrod" }),
            itemBase({ kind: "flight", title: "NH60", airline: "NH", flightNumber: "60", fromPlace: "CTS Sapporo", toPlace: "HND Tokyo", departAt: "2027-02-21T11:30:00", arriveAt: "2027-02-21T13:10:00", confirmation: "ICV7BP", travelers: "Jarrod" }),
          ]);
        }
        if (bodyStr.includes("Hotel Monterey Akasaka")) {
          return xaiCompletion([
            itemBase({ kind: "hotel", title: "Hotel Monterey Akasaka", city: "Tokyo", checkIn: "2027-02-12", checkOut: "2027-02-18", checkInTime: "15:00", checkOutTime: "11:00", notes: "Confirmation BKG441290" }),
          ]);
        }
        if (bodyStr.includes("Sapporo Grand Hotel")) {
          return xaiCompletion([
            itemBase({ kind: "hotel", title: "Sapporo Grand Hotel", city: "Sapporo", checkIn: "2027-02-18", checkOut: "2027-02-21", checkInTime: "15:00", checkOutTime: "11:00", notes: "Confirmation SGH88210" }),
          ]);
        }
        if (bodyStr.includes("Andaz Tokyo Toranomon Hills")) {
          return xaiCompletion([
            itemBase({ kind: "hotel", title: "Andaz Tokyo Toranomon Hills", city: "Tokyo", checkIn: "2027-02-21", checkOut: "2027-02-23", checkInTime: "15:00", checkOutTime: "12:00", notes: "Confirmation HYATT99123" }),
          ]);
        }
        if (bodyStr.includes("ASIAN KUNG-FU GENERATION")) {
          return xaiCompletion([
            itemBase({ kind: "idea", title: "ASIAN KUNG-FU GENERATION", city: "Sapporo", category: "events", checkIn: "2027-02-19", startTime: "18:30", area: "Kanamoto Hall", notes: "Reservation 9351958350 · 6,600円" }),
          ]);
        }
        return xaiCompletion([]);
      }
      return Response.json({ results: [] });
    });

    // Add all 6 emails in bottom-up order (matching the screen recording: Andaz first, HX3780 last)
    // plus a 7th unread document that won't be extracted yet, and a quoted duplicate of HX3780.
    const docs = await runWithTrip(scope, async () => {
      const andaz = await addTripEmail({ name: "Andaz Tokyo Toranomon Hills", text: ANDAZ_BODY });
      const sapporoGrand = await addTripEmail({ name: "Sapporo Grand Hotel", text: SAPPORO_GRAND_BODY });
      const monterey = await addTripEmail({ name: "Hotel Monterey Akasaka", text: MONTEREY_BODY });
      const lawson = await addTripEmail({ name: "[ローチケ]購入完了のお知らせ", text: LAWSON_BODY });
      const icv7bp = await addTripEmail({ name: "United Confirmation ICV7BP", text: ICV7BP_BODY });
      const hx3780 = await addTripEmail({ name: "United Confirmation HX3780", text: HX3780_BODY });
      const unreadExtra = await addTripEmail({ name: "Later dinner reservation", text: "Dinner reservation in Tokyo 2027-02-14" });
      const hx3780Dup = await addTripEmail({
        name: "Fwd: United Confirmation HX3780",
        text: HX3780_BODY.split("\n").map((line) => `> ${line}`).join("\n"),
      });
      return { andaz, sapporoGrand, monterey, lawson, icv7bp, hx3780, unreadExtra, hx3780Dup };
    });

    // Verify duplicate content-hash detection catches the quoted re-forward of HX3780
    const beforeExtract = await runWithTrip(scope, () => listTripDocuments());
    expect(beforeExtract.find((d) => d.id === docs.hx3780Dup.id)?.isDuplicate).toBe(true);
    expect(beforeExtract.find((d) => d.id === docs.hx3780.id)?.isDuplicate).toBe(false);

    // Extract the 6 bookings independently (leaving unreadExtra untouched in 'queued')
    const sixIds = [
      docs.andaz.id,
      docs.sapporoGrand.id,
      docs.monterey.id,
      docs.lawson.id,
      docs.icv7bp.id,
      docs.hx3780.id,
    ];
    await extractTripDocuments(scope, sixIds, { sessionHash: "sess-1", userId: JARROD.id });

    // Exactly 6 independent Grok calls (1 per booking, never concatenated!)
    expect(grokBodies).toHaveLength(6);
    for (const body of grokBodies) {
      // No single Grok prompt combines two different bookings
      const markers = ["HX3780", "ICV7BP", "Hotel Monterey Akasaka", "Sapporo Grand Hotel", "Andaz Tokyo Toranomon Hills", "ASIAN KUNG-FU GENERATION"];
      const matchedMarkers = markers.filter((m) => body.includes(m));
      expect(matchedMarkers).toHaveLength(1);
    }

    const afterExtract = await runWithTrip(scope, () => listTripDocuments());
    // All 6 are ready AND still status='waiting' until the user reviews
    for (const id of sixIds) {
      const doc = afterExtract.find((d) => d.id === id);
      expect(doc?.status).toBe("waiting");
      expect(doc?.extractionStatus).toBe("ready");
      expect((doc?.extractedItems ?? []).length).toBeGreaterThan(0);
    }
    expect(afterExtract.find((d) => d.id === docs.unreadExtra.id)?.extractionStatus).toBe("queued");

    // Trip card summary reports waiting / ready / reading counts
    const cards = await listTripCardsForUser(JARROD.id);
    const febCard = cards.find((c) => c.id === trip.id);
    expect(febCard?.waitingDocCount).toBe(8);
    expect(febCard?.readyDocCount).toBe(6);
    expect(febCard?.readingDocCount).toBe(2);

    // Now simulate the user declining "Tokyo (2)":
    // Save the 5 non-Andaz bookings while deferring Andaz Tokyo and leaving unreadExtra & hx3780Dup untouched.
    const fiveSavedIds = [docs.hx3780.id, docs.icv7bp.id, docs.monterey.id, docs.sapporoGrand.id, docs.lawson.id];
    const itemsToSave = fiveSavedIds.flatMap((id) => afterExtract.find((d) => d.id === id)?.extractedItems ?? []);

    const saveRes = await saveImportRoute(
      new Request("http://local/api/import/save", {
        method: "POST",
        headers: mutateHeaders(cookie, trip.id),
        body: JSON.stringify({
          documentIds: fiveSavedIds,
          deferredDocuments: [{ id: docs.andaz.id, note: "Needs a Tokyo (Feb 21–23) stop to attach" }],
          waiting: true,
          items: itemsToSave,
          approved: ["trip"],
        }),
      }),
    );
    expect(saveRes.status).toBe(200);

    // Verify itinerary writes: 6 flights, 2 stays (Monterey + Sapporo Grand), 1 dated Sapporo event, Tokyo (1) NOT stretched
    const [cities, flights, stays, ideas, finalDocs] = await runWithTrip(scope, () =>
      Promise.all([listCities(), listFlights(), listStays(), listIdeas(null), listTripDocuments()]),
    );
    expect(cities).toHaveLength(2);
    expect(cities.find((c) => c.name === "Tokyo")).toMatchObject({ startDate: "2027-02-11", endDate: "2027-02-18" });
    expect(flights).toHaveLength(6);
    expect(stays.map((s) => s.name).sort()).toEqual(["Hotel Monterey Akasaka", "Sapporo Grand Hotel"]);
    const concert = ideas.find((i) => i.title === "ASIAN KUNG-FU GENERATION");
    expect(await sql("select event from document_audit where document_id=$1 and event='deferred'", [docs.andaz.id]))
      .toEqual([{ event: "deferred" }]);
    expect(concert).toMatchObject({ day: 2, startTime: "18:30", area: "Kanamoto Hall" });

    // Verify document statuses:
    // - 5 saved docs are 'kept' + 'applied' and attached directly to the created items (not blindly 'On Tokyo')
    for (const id of fiveSavedIds) {
      const doc = finalDocs.find((d) => d.id === id);
      expect(doc?.status).toBe("kept");
      expect(doc?.extractionStatus).toBe("applied");
    }
    expect(finalDocs.find((d) => d.id === docs.hx3780.id)?.attachedKind).toBe("flight");
    expect(finalDocs.find((d) => d.id === docs.hx3780.id)?.attachedLabel).toContain("HX3780");
    expect(finalDocs.find((d) => d.id === docs.monterey.id)?.attachedKind).toBe("stay");
    expect(finalDocs.find((d) => d.id === docs.monterey.id)?.attachedLabel).toBe("Hotel Monterey Akasaka");
    // - Declined Andaz Tokyo remains 'waiting' with 'needs_attention'
    const andazAfter = finalDocs.find((d) => d.id === docs.andaz.id);
    expect(andazAfter?.status).toBe("waiting");
    expect(andazAfter?.extractionStatus).toBe("needs_attention");
    expect(andazAfter?.extractionWarnings?.some((w) => w.includes("Tokyo"))).toBe(true);
    // - Unread and duplicate docs were NOT marked 'kept'
    expect(finalDocs.find((d) => d.id === docs.unreadExtra.id)?.status).toBe("waiting");
    expect(finalDocs.find((d) => d.id === docs.hx3780Dup.id)?.status).toBe("waiting");

    // Re-read on a kept document resets it to waiting and re-extracts
    const rereadRes = await extractDoc(
      new Request(`http://local/api/documents/${docs.monterey.id}/extract`, {
        method: "POST",
        headers: mutateHeaders(cookie, trip.id),
        body: JSON.stringify({}),
      }),
      { params: Promise.resolve({ id: docs.monterey.id }) },
    );
    expect(rereadRes.status).toBe(200);
    const rereadBody = (await rereadRes.json()) as { document: { status: string; extractionStatus: string } };
    expect(rereadBody.document.status).toBe("waiting");
    expect(rereadBody.document.extractionStatus).toBe("ready");
  });


  it("retries when a Lawson concert notice is misread as a train and lands it as an event", async () => {
    const { scope } = await setupJapanFebruaryTrip();
    process.env.XAI_API_KEY = "test-xai-key";
    process.env.XAI_BASE_URL = "http://127.0.0.1:9999";

    const realLawsonBody = [
      "[ローチケ]購入完了のお知らせ",
      "公演名：ASIAN KUNG-FU GENERATION",
      "公演日：2027年2月19日 (Fri) 開場 17:30 / 開演 18:30",
      "会場名：カナモトホール (Sapporo)",
      "座席：1階 12列 14番",
      "予約番号：9351958350",
      "料金：6,600円",
      "株式会社ローソンエンタテインメント 東京都品川区",
    ].join("\n");

    let failRetry = false;
    let calls = 0;
    vi.stubGlobal("fetch", async (_input: RequestInfo | URL, init?: RequestInit) => {
      calls += 1;
      const bodyStr = String(init?.body ?? "");
      if (calls === 1) {
        return xaiCompletion([
          itemBase({
            kind: "train",
            title: "Tokyo to Shinagawa",
            fromPlace: "Tokyo",
            toPlace: "Shinagawa",
            departAt: "2027-02-19T17:30:00",
            arriveAt: "2027-02-19T18:30:00",
            confirmation: "9351958350",
          }),
        ]);
      }
      if (failRetry) throw new Error("private-provider-error");
      expect(bodyStr).toContain("misclassified as a train");
      return xaiCompletion([
        itemBase({
          kind: "idea",
          title: "ASIAN KUNG-FU GENERATION",
          city: "Sapporo",
          category: "events",
          checkIn: "2027-02-19",
          startTime: "18:30",
          area: "Kanamoto Hall",
          notes: "Reservation 9351958350 · 6,600円",
        }),
      ]);
    });

    const doc = await runWithTrip(scope, () =>
      addTripEmail({ name: "[ローチケ]購入完了のお知らせ", text: realLawsonBody }),
    );
    await extractTripDocuments(scope, [doc.id], { sessionHash: "sess-akg", userId: JARROD.id });
    expect(calls).toBe(2);

    const docs = await runWithTrip(scope, () => listTripDocuments());
    const after = docs.find((d) => d.id === doc.id);
    expect(after?.extractionStatus).toBe("ready");
    expect(after?.extractedItems).toHaveLength(1);
    expect(after?.extractedItems?.[0]).toMatchObject({
      kind: "idea",
      category: "events",
      title: "ASIAN KUNG-FU GENERATION",
      city: "Sapporo",
      checkIn: "2027-02-19",
      startTime: "18:30",
    });
    const observe = (body: unknown[]) => render(new Request("http://local/api/import/render", {
      method: "POST", headers: mutateHeaders(cookie, scope.tripId), body: JSON.stringify(body),
    }));
    expect((await observe([{ surface: "review", id: doc.id, kind: "idea", index: 0 }])).status).toBe(200);
    const saved = await saveImportRoute(new Request("http://local/api/import/save", {
      method: "POST", headers: mutateHeaders(cookie, scope.tripId),
      body: JSON.stringify({ documentIds: [doc.id], items: after!.extractedItems, waiting: true, approved: [] }),
    }));
    expect(saved.status).toBe(200);
    const { changeId } = await saved.json();
    const [target] = await sql<{ target_id: string }>(
      "select target_id from document_audit where document_id=$1 and event='created' and target_kind='idea'", [doc.id],
    );
    expect((await observe([{ surface: "idea", id: target!.target_id }])).status).toBe(200);
    const trail = await sql<{ event: string; details: Record<string, unknown> }>(
      `select event, details, event_signal, explicit_rail from document_audit
       left join document_decision_evidence on event_seq=seq where trace_id=$1 order by seq`, [doc.id],
    );
    expect(trail.map((r) => r.event)).toEqual([
      "uploaded", "extract_started", "classified", "retry_started", "classified", "selected", "stored",
      "client_rendered", "review_confirmed", "created", "attached", "updated", "saved", "client_rendered",
    ]);
    expect(trail[2]).toMatchObject({
      event_signal: true, explicit_rail: false,
      details: { attempt: "first", original: [{ kind: "train" }], items: [{ kind: "train" }], issues: ["event_as_train"] },
    });
    expect(trail[4]?.details).toMatchObject({ attempt: "retry", issues: [], items: [{ kind: "idea", event: true }] });
    expect(trail[5]?.details.attempt).toBe("retry");
    expect(trail[12]?.details.changeId).toBe(changeId);
    expect(trail[13]?.details.surface).toBe("idea");
    expect(JSON.stringify(trail)).not.toMatch(/Kanamoto|GENERATION|Reservation|ローチケ|sess-akg|@/);

    // A failed retry must leave the first result selected, with no provider error in the trail.
    calls = 0;
    const second = await runWithTrip(scope, () => addTripEmail({ text: realLawsonBody }));
    failRetry = true;
    await extractTripDocuments(scope, [second.id], { sessionHash: "test", userId: JARROD.id });
    const retained = await sql("select event, details from document_audit where trace_id=$1 order by seq", [second.id]);
    expect(retained).toContainEqual(expect.objectContaining({ event: "retry_failed" }));
    expect(retained.find((r) => r.event === "selected")?.details).toMatchObject({
      attempt: "first", items: [{ kind: "train" }],
    });
    expect(JSON.stringify(retained)).not.toContain("private-provider-error");
  });

  it("does not raise false missing-leg or needs_attention warnings on HND-CTS flight + Sapporo Grand Hotel or header route summaries", async () => {
    const { scope } = await setupJapanFebruaryTrip();
    process.env.XAI_API_KEY = "test-xai-key";
    process.env.XAI_BASE_URL = "http://127.0.0.1:9999";

    const noisyAnaBody = [
      "United / ANA ROUND-TRIP CODE-SHARE eTicket Confirmation ICV7BP",
      "Passenger: WADE/JARROD",
      "Flight 1: Thu, Feb 18, 2027 NH63 Tokyo, JP (HND) 12:00 PM to Sapporo, JP (CTS) 01:35 PM",
      "Operated by All Nippon Airways (ANA) · Terminal 2 Domestic (DOM)",
      "Flight 2: Sun, Feb 21, 2027 NH60 Sapporo, JP (CTS) 11:30 AM to Tokyo, JP (HND) 01:10 PM",
      "Operated by All Nippon Airways (ANA)",
      "Check-in online 24 hours before departure. Check out our Marriott Bonvoy hotel partners for MileagePlus miles.",
    ].join("\n");

    const sapporoHotelWithAccess = [
      "Booking.com - You're booked at Sapporo Grand Hotel",
      "Check-in: Thu, Feb 18, 2027 (15:00)",
      "Check-out: Sun, Feb 21, 2027 (11:00)",
      "Sapporo, Hokkaido, Japan",
      "Access: 8 min walk from JR Sapporo Station. Operated by Granvista Hotels & Resorts, Tokyo.",
      "Confirmation Number: SGH88210",
    ].join("\n");

    // 1. Signal scanner produces only genuine airport legs and no false hotel/train signals.
    const flightSignals = scanDocumentSignals(noisyAnaBody);
    expect(flightSignals.airportPairs).toEqual([
      { from: "HND", to: "CTS" },
      { from: "CTS", to: "HND" },
    ]);
    expect(flightSignals.hasHotelSignal).toBe(false);
    expect(flightSignals.hasTrainSignal).toBe(false);

    const hotelSignals = scanDocumentSignals(sapporoHotelWithAccess);
    expect(hotelSignals.hasHotelSignal).toBe(true);
    expect(hotelSignals.hasTrainSignal).toBe(false);
    expect(hotelSignals.airportPairs).toEqual([]);

    // 2. Email header route summary PHX->NRT is satisfied by connected segments PHX->LAX + LAX->NRT.
    const summarySignals = scanDocumentSignals(
      "Trip summary: Phoenix (PHX) to Tokyo (NRT)\nFlight 1: PHX → LAX\nFlight 2: LAX → NRT",
    );
    const summaryCheck = verifyDocumentExtraction(
      "Trip summary: Phoenix (PHX) to Tokyo (NRT)\nFlight 1: PHX → LAX\nFlight 2: LAX → NRT",
      summarySignals,
      [
        itemBase({ kind: "flight", title: "UA2096", fromPlace: "PHX Phoenix", toPlace: "LAX Los Angeles" }),
        itemBase({ kind: "flight", title: "UA7945", fromPlace: "LAX Los Angeles", toPlace: "NRT Tokyo" }),
      ],
      { truncated: false },
    );
    expect(summaryCheck.ok).toBe(true);
    expect(summaryCheck.issues).toEqual([]);

    // 3. End-to-end extraction on HND-CTS + Sapporo Grand Hotel succeeds as 'ready' with zero warnings and no fake train.
    vi.stubGlobal("fetch", async (_input: RequestInfo | URL, init?: RequestInit) => {
      const bodyStr = String(init?.body ?? "");
      if (bodyStr.includes("ICV7BP")) {
        return xaiCompletion([
          itemBase({
            kind: "flight",
            title: "NH63",
            airline: "NH",
            flightNumber: "63",
            fromPlace: "Tokyo Haneda (HND) Terminal 2",
            toPlace: "New Chitose (CTS) Domestic",
            departAt: "2027-02-18T12:00:00",
            arriveAt: "2027-02-18T13:35:00",
            confirmation: "ICV7BP",
            travelers: "Jarrod",
          }),
          itemBase({
            kind: "flight",
            title: "NH60",
            airline: "NH",
            flightNumber: "60",
            fromPlace: "New Chitose (CTS)",
            toPlace: "Tokyo Haneda (HND)",
            departAt: "2027-02-21T11:30:00",
            arriveAt: "2027-02-21T13:10:00",
            confirmation: "ICV7BP",
            travelers: "Jarrod",
          }),
        ]);
      }
      return xaiCompletion([
        itemBase({
          kind: "hotel",
          title: "Sapporo Grand Hotel",
          city: "Sapporo",
          checkIn: "2027-02-18",
          checkOut: "2027-02-21",
          checkInTime: "15:00",
          checkOutTime: "11:00",
          notes: "Confirmation SGH88210",
        }),
      ]);
    });

    const { anaDoc, hotelDoc } = await runWithTrip(scope, async () => ({
      anaDoc: await addTripEmail({ name: "United Confirmation ICV7BP", text: noisyAnaBody }),
      hotelDoc: await addTripEmail({ name: "Sapporo Grand Hotel", text: sapporoHotelWithAccess }),
    }));

    await extractTripDocuments(scope, [anaDoc.id, hotelDoc.id], { sessionHash: "sess-sapporo", userId: JARROD.id });
    const docs = await runWithTrip(scope, () => listTripDocuments());

    const anaAfter = docs.find((d) => d.id === anaDoc.id);
    const hotelAfter = docs.find((d) => d.id === hotelDoc.id);
    expect(anaAfter?.extractionStatus).toBe("ready");
    expect(anaAfter?.extractionWarnings ?? []).toEqual([]);
    expect(anaAfter?.extractedItems?.map((i) => i.kind)).toEqual(["flight", "flight"]);

    expect(hotelAfter?.extractionStatus).toBe("ready");
    expect(hotelAfter?.extractionWarnings ?? []).toEqual([]);
    expect(hotelAfter?.extractedItems?.map((i) => i.kind)).toEqual(["hotel"]);
  });
});
