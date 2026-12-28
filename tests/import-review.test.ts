import { afterEach, expect, it, vi } from "vitest";
import { POST as preview } from "../src/app/api/import/route";
import { undoChange } from "../src/lib/changes";
import type { Flight, ImportItem, TripFolderDocument } from "../src/lib/contract";
import { sql } from "../src/lib/db";
import { blankImportItem, extractDocumentUnit } from "../src/lib/document-extract";
import { listFlights } from "../src/lib/flights";
import { importStops } from "../src/lib/import-itinerary";
import { previewImport } from "../src/lib/import-plan";
import { reviewConnections, reviewWarnings, type ReviewEntry } from "../src/lib/import-review";
import { saveImport } from "../src/lib/import-save";
import { listIdeas, listStays } from "../src/lib/plan";
import { listTrains } from "../src/lib/trains";
import { currentUser, runWithTrip } from "../src/lib/trip-context";
import { addTripEmail, addTripFile, getTripDocument, listTripDocuments } from "../src/lib/trip-documents";
import { createTrip } from "../src/lib/trips";
import { openTestSession, TEST_TRIP } from "./helpers";

afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

const show = [
  "ASIAN KUNG-FU GENERATION", "Ticket pickup deadline: 2028-02-03",
  "公演日：2028年2月19日", "会場：Kanamoto Hall, Sapporo",
  "開場 17:30 / 開演 18:30", "Seat 8A", "Access: JR Sapporo Station", "販売元：東京",
].join("\n");

const flight = blankImportItem({
  kind: "flight", participantIds: ["m-jarrod"], title: "IT212", flightNumber: "IT212", confirmation: "SHARED",
  fromPlace: "TPE Taipei", toPlace: "KIX Osaka", departAt: "2028-02-14T11:00:00", arriveAt: "2028-02-14T14:20:00",
});
const train = blankImportItem({
  kind: "train", title: "Haruka 24", trainName: "Haruka", trainNumber: "24", seat: "8A", car: "4",
  fromPlace: "Kansai Airport", toPlace: "Kyoto", departAt: "2028-02-14T15:30:00", arriveAt: "2028-02-14T16:55:00",
  confirmation: "SHARED",
});
const stay = blankImportItem({
  kind: "hotel", title: "Kyoto Garden Inn", city: "Kyoto", checkIn: "2028-02-14", checkOut: "2028-02-16",
});
const empty = { cities: [], stays: [], flights: [], trains: [], ideas: [] };
const entries = (...items: ImportItem[]): ReviewEntry[] => items.map((item, i) => ({ item, key: String(i), docId: "doc-" + i }));

it("connects an out-of-order airport arrival to a stay using pending or saved evidence only", () => {
  const [group] = reviewConnections(empty, entries(stay, flight));
  expect(group).toMatchObject({ destination: "Kyoto", option: { label: "Explore Haruka to Kyoto" } });
  expect(group!.steps.map(s => s.entry?.docId)).toEqual(["doc-1", "doc-0"]);
  expect(group!.option?.href).toContain("origin=KIX+Airport");
  expect(importStops([stay, flight], [true, true], [], {}).stops.has("new:osaka")).toBe(false);
  const [booked] = reviewConnections({ ...empty, flights: [flight as unknown as Flight] }, entries(stay, train));
  expect(booked!.steps.map(s => s.entry?.docId)).toEqual([undefined, "doc-1", "doc-0"]);
  expect(booked!.option).toBeUndefined();
  const [conflict] = reviewConnections(empty, entries(stay, flight, { ...train, departAt: "2028-02-14T14:00:00" }));
  expect(conflict!.warning).toMatch(/before landing/);
  expect(reviewConnections(empty, entries(stay, { ...flight, arriveAt: null }))).toEqual([]);
  expect(reviewConnections(empty, entries(stay, flight, { ...stay, title: "Other" }))).toEqual([]);
  expect(reviewWarnings(empty, entries(stay, stay, { ...train, fromPlace: null })).size).toBe(2);
});

it("keeps AKG an event in offline pasted and forwarded text, excluding pickup dates and access instructions", async () => {
  vi.stubEnv("XAI_API_KEY", "");
  const draft = await previewImport({ text: show, sessionHash: "demo" });
  const email = await addTripEmail({ name: "Fwd: Ticket", text: show });
  const saved = await extractDocumentUnit({ primary: email, siblings: [] }, { sessionHash: "demo" });
  for (const rows of [draft.items, saved?.extractedItems]) {
    expect(rows).toMatchObject([{ kind: "idea", category: "events", title: "ASIAN KUNG-FU GENERATION",
      checkIn: "2028-02-19", startTime: "18:30", city: "Sapporo", fromPlace: null }]);
  }
  const incomplete = await previewImport({ text: "ASIAN KUNG-FU GENERATION\nPickup deadline: 2028-02-03\nDoors 17:30", sessionHash: "demo" });
  expect(incomplete.items).toMatchObject([{ kind: "idea", checkIn: null, startTime: null }]);
});

function mockModel(items: unknown[]) {
  vi.stubEnv("XAI_API_KEY", "mock");
  const fetch = vi.fn(async (_url: string, _input: RequestInit) => Response.json({
    status: "completed", output: [{ type: "message", content: [{ type: "output_text", text: JSON.stringify({ items }) }] }],
  }));
  vi.stubGlobal("fetch", fetch);
  return fetch;
}

const jpg = (n: number) => Buffer.from([255, 216, 255, 219, n]);
it("keeps one model request for mixed screenshots, rejects unknown indexes and saves only the correct attachments", async () => {
  const cookie = await openTestSession();
  const fetch = mockModel([
    { ...train, sourceIndex: 1, bookingEvidence: "JR Haruka 24 Kansai Airport to Kyoto" },
    { ...train, title: "Seat 8A", trainName: null, trainNumber: null, sourceIndex: 0, bookingEvidence: show },
    { ...stay, sourceIndex: 95, sourceDocumentId: "untrusted" },
  ]);
  const form = new FormData();
  for (const [i, name] of ["show.jpg", "haruka.jpg"].entries()) form.append("image", new File([jpg(i)], name, { type: "image/jpeg" }));
  const response = await preview(new Request("http://local/api/import", { method: "POST", headers: {
    cookie, "sec-fetch-site": "same-origin", "x-nippon-trip": TEST_TRIP,
  }, body: form }));
  expect(response.status).toBe(200);
  expect(fetch).toHaveBeenCalledOnce();
  const { documents: docs, items } = await response.json() as { documents: TripFolderDocument[]; items: ImportItem[] };
  expect(items.map(i => i.sourceDocumentId)).toEqual([docs[1].id, docs[0].id, null]);
  expect(items[1]).toMatchObject({ kind: "idea", startTime: "18:30", city: "Sapporo", toPlace: null });
  expect(items[1]).not.toHaveProperty("bookingEvidence");
  const request = { items: items.slice(0, 2), documentIds: docs.map(d => d.id), waiting: false, approved: [] };
  expect(await getTripDocument(docs[1].id)).toBeNull();
  const approval = { ...request, shareOriginals: request.documentIds };
  const formFiles = new FormData();
  for (const [i, file] of form.getAll("image").entries()) formFiles.set("source:" + docs[i].id, file);
  const receipt = await saveImport(approval, formFiles);
  expect(await saveImport(approval, formFiles)).toEqual(receipt);
  const trainDoc = (await listTripDocuments()).find(doc => doc.name === "haruka.jpg")!;
  expect((await listTrains()).find(t => t.trainNumber === "24")?.documents.map(d => d.name)).toEqual(["haruka.jpg"]);
  expect((await listIdeas(null)).find(i => i.title.includes("KUNG-FU"))).toMatchObject({
    documents: [{ name: "show.jpg" }], scheduledDate: "2028-02-19", startTime: "18:30",
  });
  expect(await getTripDocument(trainDoc.id)).toMatchObject({ attachedKind: "train", category: "train" });
  await undoChange(receipt.changeId!, currentUser().name);
  expect((await listTrains()).some(t => t.trainNumber === "24")).toBe(false);
  expect(await getTripDocument(trainDoc.id)).toMatchObject({ status: "kept", name: "haruka.jpg" });
});

it("retains distinct shared-reference legs, deduplicates exact repeats and refuses cross-trip sources", async () => {
  const doc = await addTripEmail({ name: "Reservations", text: "All confirmed" });
  const ret = { ...train, fromPlace: train.toPlace, toPlace: train.fromPlace, departAt: "2028-02-16T09:00:00", arriveAt: "2028-02-16T10:10:00" };
  const next = { ...flight, fromPlace: "KIX", toPlace: "HND", departAt: "2028-02-14T16:20:00", arriveAt: "2028-02-14T17:50:00" };
  const items = [train, ret, train, flight, next, flight, stay, stay].map(i => ({ ...i, sourceDocumentId: doc.id }));
  const input = { documentIds: [doc.id], waiting: true, approved: [], items };
  const user = currentUser();
  const trip = await createTrip(user, { name: "Isolated" });
  await runWithTrip({ tripId: trip.id, user, role: "owner" }, async () => {
    await expect(saveImport(input)).rejects.toMatchObject({ status: 409 });
    expect(await listTrains()).toEqual([]);
  });
  await saveImport(input);
  expect((await listTrains()).filter(t => t.confirmation === "SHARED")).toHaveLength(2);
  expect((await listFlights()).filter(f => f.confirmation === "SHARED")).toHaveLength(2);
  expect((await listStays()).filter(s => s.name === stay.title)).toHaveLength(1);
});

it("only applies a selected attachment from the same forwarded message", async () => {
  await sql("insert into inbound_mail(id,resend_email_id,trip_id,status) values ('msg','demo',$1,'placed')", [TEST_TRIP]);
  const primary = await addTripEmail({ text: "Your rail ticket is attached", sourceInboundId: "msg" });
  const file = async (i: number) => addTripFile({ name: i + ".jpg", mime: "image/jpeg", bytes: jpg(i), sourceInboundId: "msg" });
  const siblings = [await file(7), await file(8)];
  mockModel([{ ...train, attachmentIndex: 2 }]);
  const draft = await extractDocumentUnit({ primary, siblings }, { sessionHash: "attached" });
  expect(draft?.extractedItems?.[0]?.attachmentDocumentId).toBe(siblings[1].id);
  const input = { waiting: true, approved: [], items: draft!.extractedItems!, documentIds: [primary.id] };
  await expect(saveImport({ ...input, items: [{ ...input.items[0], attachmentDocumentId: "wrong" }] })).rejects.toMatchObject({ status: 409 });
  await saveImport(input);
  expect(await getTripDocument(siblings[0].id)).toMatchObject({ status: "waiting" });
  expect(await getTripDocument(siblings[1].id)).toMatchObject({ attachedKind: "train", status: "kept" });
});

it("uses a short-lived file for an unreadable scan and strips the original filename", async () => {
  vi.stubEnv("XAI_API_KEY", "mock");
  const calls: string[] = [];
  vi.stubGlobal("fetch", async (url: string, input: RequestInit) => {
    calls.push(input.method + " " + url.split("/").at(-1));
    if (url.endsWith("/files")) {
      const file = (input.body as FormData).get("file") as File;
      expect(file.name).toBe("booking-1.pdf");
      return Response.json({ id: "temp-file" });
    }
    if (input.method === "DELETE") return Response.json({ deleted: true });
    expect(input.body).toContain("temp-file");
    return Response.json({
      status: "completed", output: [{ type: "message", content: [{ type: "output_text", text: JSON.stringify({
        items: [{ ...train, title: "Seat 6", trainName: null, bookingEvidence: show }],
      }) }] }],
    });
  });
  const result = await previewImport({ sessionHash: "scan", text: "", sources: [{ text: "", scannedPdf: Buffer.from("%PDF-test") }] });
  expect(result.items).toMatchObject([{ kind: "idea", title: "ASIAN KUNG-FU GENERATION" }]);
  expect(calls).toEqual(["POST files", "POST responses", "DELETE temp-file"]);
});

it("does not borrow a check-in from checkout or the issue date in either offline path", async () => {
  vi.stubEnv("XAI_API_KEY", "");
  const text = "Hotel: Kyoto Garden Inn\nIssued: 2028-01-15\nCheckout: 2028-02-16\nAccess: Osaka KIX";
  const manual = await previewImport({ text, sessionHash: "partial" });
  const primary = await addTripEmail({ name: "Hotel reservation", text });
  const mail = await extractDocumentUnit({ primary, siblings: [] }, { sessionHash: "partial" });
  for (const items of [manual.items, mail?.extractedItems]) {
    expect(items).toMatchObject([{ kind: "hotel", city: "Kyoto", checkIn: null, checkOut: "2028-02-16" }]);
    expect(reviewWarnings(empty, entries(...items!)).get("0")).toContain("Check both stay dates.");
  }
});

it("keeps clocks but does not copy an outbound date onto an undated return flight", async () => {
  vi.stubEnv("XAI_API_KEY", "");
  const text = [
    "Flight number IT212", "Departure: TPE 2028-02-14 11:00", "Arrival: KIX 2028-02-14 14:20",
    "Returning", "Flight number IT213", "Departure: KIX 18:00", "Arrival: TPE 20:00",
  ].join("\n");
  const preview = await previewImport({ text, sessionHash: "undated" });
  expect(preview.items).toMatchObject([
    { kind: "flight", departAt: "2028-02-14T11:00:00", arriveAt: "2028-02-14T14:20:00" },
    { kind: "flight", departAt: "18:00", arriveAt: "20:00" },
  ]);
});

it("separates a concert email from the rail ticket attached to the same message in one pass", async () => {
  await sql("insert into inbound_mail(id,resend_email_id,trip_id,status) values ('mix','mix',$1,'placed')", [TEST_TRIP]);
  const primary = await addTripEmail({ text: show, sourceInboundId: "mix" });
  const rail = await addTripFile({ name: "rail.jpg", mime: "image/jpeg", bytes: jpg(15), sourceInboundId: "mix" });
  const fetch = mockModel([
    { ...train, title: "ASIAN KUNG-FU GENERATION", trainName: null, trainNumber: null, attachmentIndex: null },
    { ...train, attachmentIndex: 1, bookingEvidence: "Haruka 24 • Kansai Airport → Kyoto" },
  ]);
  const draft = await extractDocumentUnit({ primary, siblings: [rail] }, { sessionHash: "mixed-attachments" });
  expect(fetch).toHaveBeenCalledOnce();
  expect(draft?.extractedItems).toMatchObject([
    { kind: "idea", category: "events", checkIn: "2028-02-19", startTime: "18:30", attachmentDocumentId: null },
    { kind: "train", trainName: "Haruka", attachmentDocumentId: rail.id },
  ]);
});
