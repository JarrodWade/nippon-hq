import { readFileSync } from "node:fs";
import { afterEach, expect, it, vi } from "vitest";
import type { ImportItem } from "../src/lib/contract";
import { bookingDates } from "../src/lib/import-itinerary";
import { previewImport } from "../src/lib/import-plan";
import { demoExtractDocument } from "../src/lib/document-extract";
import { extractPdfTextAsync } from "../src/lib/pdf-text";
import { reviewConnections, reviewWarnings } from "../src/lib/import-review";

const fixture = (name: string) => readFileSync(new URL("./fixtures/journey/" + name, import.meta.url));
const hotel = `---------- Forwarded message ---------
From: Reservations <booking@example.invalid>
Date: Sat, 11 Dec 2027 10:00:00 +0900
Subject: Your stay is confirmed • Kyoto Garden Inn

Kyoto Garden Inn 京都ガーデンイン
Accommodation voucher — SAMPLE ONLY
Booking reference: ROOM-TEST-725
Address: Shimogyo-ku, Kyoto, Japan
Check-in: Monday, February 14, 2028 from 15:00
Check-out: Thursday, February 17, 2028 by 11:00
3 nights • 1 room • confirmed
Airport access: From Kansai International Airport (KIX), take the JR Haruka to Kyoto Station. Rail tickets sold separately.`;
const missing = "JR-WEST WEST QR\nReservation number: 7612\nIssue date: 2027-12-11 09:45\nHARUKA 24\nKansai Airport -> Kyoto\nCar 4 Seat 8-A";
const show = "ASIAN KUNG-FU GENERATION\n引換期限 2028年2月3日 23:00\n公演日 2028年2月19日\n開場 17:30 開演 18:30\n会場 カナモトホール（札幌市民ホール）\nKanamoto Hall, Sapporo\n指定席 1階 8列 12番\nアクセス JR札幌駅から徒歩15分\n販売元：テストチケット 東京都品川区";
afterEach(() => vi.unstubAllEnvs());

const empty = { cities: [], stays: [], flights: [], trains: [], ideas: [] };
const entries = (items: ImportItem[]) => items.map((item, i) => ({ key: String(i), item, docId: "source-" + item.sourceIndex }));
const pdf = async (name: string) => extractPdfTextAsync(fixture(name + ".pdf"));

function checkBookings(items: ImportItem[]) {
  expect(items).toHaveLength(5);
  const event = items.find(i => i.kind === "idea");
  expect(event).toMatchObject({
    sourceIndex: 0, category: "events", title: expect.stringMatching(/ASIAN KUNG-FU GENERATION/i),
    checkIn: "2028-02-19", startTime: "18:30", city: expect.stringMatching(/Sapporo|札幌/i),
    area: expect.stringMatching(/Kanamoto Hall|カナモトホール/i),
  });
  const flights = items.filter(i => i.kind === "flight").sort((a, b) => a.departAt!.localeCompare(b.departAt!));
  expect(flights).toMatchObject([
    { sourceIndex: 1, flightNumber: expect.stringMatching(/212$/), confirmation: "DEMO82",
      fromPlace: expect.stringContaining("TPE"), toPlace: expect.stringContaining("KIX"),
      departAt: "2028-02-14T11:00:00", arriveAt: "2028-02-14T14:20:00" },
    { sourceIndex: 1, flightNumber: expect.stringMatching(/213$/), confirmation: "DEMO82",
      fromPlace: expect.stringContaining("KIX"), toPlace: expect.stringContaining("TPE"),
      departAt: "2028-02-24T18:00:00", arriveAt: "2028-02-24T20:00:00" },
  ]);
  expect(items.find(i => i.kind === "hotel")).toMatchObject({
    sourceIndex: 2, title: expect.stringMatching(/^Kyoto Garden Inn/), city: "Kyoto",
    checkIn: "2028-02-14", checkInTime: "15:00", checkOut: "2028-02-17", checkOutTime: "11:00",
  });
  expect(items.find(i => i.kind === "train")).toMatchObject({
    sourceIndex: 3, trainName: expect.stringMatching(/Haruka/i), trainNumber: "24", seat: "8A", car: "4",
    departAt: "2028-02-14T15:30:00", arriveAt: "2028-02-14T16:55:00",
  });
  const [booked] = reviewConnections(empty, entries(items).reverse());
  expect(booked?.steps.map(step => step.entry?.docId)).toEqual(["source-1", "source-3", "source-2"]);
  expect(booked?.option).toBeUndefined();
  const [optional] = reviewConnections(empty, entries(items.filter(i => i.kind !== "train")));
  expect(optional?.option?.label).toContain("Haruka");
  expect(bookingDates({ ...event!, arriveAt: "2027-01-15", checkOut: "2027-03-28" })).toEqual(["2028-02-19"]);
}

it("aligns offline upload and folder drafts for separate tickets, flight sections and a forwarded stay", async () => {
  vi.stubEnv("XAI_API_KEY", "");
  const texts = [show, await pdf("flights"), hotel, await pdf("haruka")];
  const preview = await previewImport({ text: "", sources: texts.map(text => ({ text })), sessionHash: "offline" });
  checkBookings(preview.items);
  checkBookings(texts.flatMap((text, sourceIndex) =>
    demoExtractDocument(text, [], [], {}).map(item => ({ ...item, sourceIndex }))));
});

it("leaves an incomplete railway booking undated when only its issue date and clock are visible", async () => {
  vi.stubEnv("XAI_API_KEY", "");
  const preview = await previewImport({ text: missing, sessionHash: "offline" });
  for (const items of [preview.items, demoExtractDocument(missing, [], [], {})]) {
    expect(items).toMatchObject([{ kind: "train", departAt: null, arriveAt: null }]);
    expect(reviewWarnings(empty, entries(items)).get("0")).toContain("Check missing local dates or times.");
  }
});

// Optional paid check. Only fixed synthetic sources and the isolated test DB, one direct preview.
// With XAI_API_KEY set locally: NIPPON_LIVE_GROK=1 npm test -- tests/import-booking-fixtures.test.ts
it.skipIf(process.env.NIPPON_LIVE_GROK !== "1" || Boolean(process.env.CI))(
  "checks one live Grok extraction from synthetic screenshot, PDFs and email", async () => {
    if (!process.env.XAI_API_KEY?.trim()) throw new Error("A local xAI test key is required.");
    vi.stubEnv("XAI_BASE_URL", "https://api.x.ai/v1");
    const preview = await previewImport({
      sessionHash: "synthetic-only", text: "", sources: [
        { text: "", imageDataUrl: "data:image/png;base64," + fixture("show.png").toString("base64") },
        { text: await pdf("flights") }, { text: hotel }, { text: await pdf("haruka") },
      ],
    });
    expect(preview.demo).toBe(false);
    checkBookings(preview.items);
  }, 75_000,
);
