import { afterEach, expect, it, vi } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ImportSheet } from "../src/components/ImportSheet";
import { sql } from "../src/lib/db";
import { blankImportItem, extractTripDocuments } from "../src/lib/document-extract";
import { reviewAttachment } from "../src/lib/import-review";
import { saveImport } from "../src/lib/import-save";
import { currentTrip } from "../src/lib/trip-context";
import {
  addTripEmail, addTripFile, claimDocumentForExtraction, getTripDocument, requeueDocumentForExtraction,
} from "../src/lib/trip-documents";
import { TEST_TRIP } from "./helpers";

vi.mock("../src/components/TripProvider", () => ({
  useTrip: () => ({ bootstrap: { cities: [], ideas: [], flights: [], trains: [], stays: [], trip: {} } }),
}));

afterEach(() => vi.unstubAllEnvs());

async function message(sourceInboundId: string) {
  await sql("insert into inbound_mail(id,resend_email_id,trip_id,status) values ($1,$1,$2,'placed')", [sourceInboundId, TEST_TRIP]);
  const email = await addTripEmail({ text: "Concert at Zepp Osaka", sourceInboundId });
  const file = await addTripFile({
    name: "concert.jpg", mime: "image/jpeg", bytes: Buffer.from([255, 216, 255, 219, 1]),
    sourceInboundId, extractionStatus: "ready",
  });
  return { email, file };
}

it("allows explicit email-only review after leaving the only attachment in Documents", async () => {
  const { email, file } = await message("leave-ticket");
  const item = blankImportItem({ kind: "idea", category: "events", title: "Zepp show", sourceDocumentId: email.id });
  expect(reviewAttachment(email, file.id, [file])).toEqual({ choices: [file], unavailable: false });
  await saveImport({ documentIds: [file.id], leaveDocumentIds: [file.id], items: [], approved: [], waiting: true });
  const html = renderToStaticMarkup(createElement(ImportSheet, {
    open: true, cities: [], onClose: () => undefined,
    waitingDocuments: [{
      ...email, extractionStatus: "ready", extractedItems: [{ ...item, attachmentDocumentId: file.id }],
    }],
  }));
  expect(html).toContain("This attachment is unavailable");
  expect(html).toContain("Email only");
  expect(html).toMatch(/<input type="checkbox"[^>]*disabled/);
  const other = { ...file, id: "different-file", sourceInboundId: "other-email" };
  expect(reviewAttachment(email, file.id, [other])).toEqual({ choices: [], unavailable: true });
  expect(reviewAttachment(email, null, [other])).toEqual({ choices: [], unavailable: false });
  await saveImport({ documentIds: [email.id], items: [{ ...item, attachmentDocumentId: null }], approved: [], waiting: true });
  expect(await getTripDocument(email.id)).toMatchObject({ extractionStatus: "applied" });
  expect(await getTripDocument(file.id)).toMatchObject({ extractionStatus: "skipped", attachedId: null });
});

it("does not reclaim skipped or applied siblings during forced retry, even if a stale claim races the save", async () => {
  vi.stubEnv("XAI_API_KEY", "");
  const { email, file } = await message("retry-ticket");
  const applied = await addTripFile({
    name: "used.jpg", mime: "image/jpeg", bytes: Buffer.from([255, 216, 255, 219, 2]),
    sourceInboundId: "retry-ticket", status: "kept", extractionStatus: "applied",
  });
  await saveImport({ documentIds: [file.id], leaveDocumentIds: [file.id], items: [], approved: [], waiting: true });
  expect(await claimDocumentForExtraction(file.id, { force: true })).toBeNull();
  const [result] = await extractTripDocuments(currentTrip(), [email.id], { sessionHash: "retry", force: true });
  expect(result?.id).toBe(email.id);
  expect(await getTripDocument(file.id)).toMatchObject({ status: "kept", extractionStatus: "skipped" });
  expect(await getTripDocument(applied.id)).toMatchObject({ status: "kept", extractionStatus: "applied" });
  await requeueDocumentForExtraction(file.id);
  expect(await claimDocumentForExtraction(file.id, { force: true })).toMatchObject({ status: "waiting", extractionStatus: "reading" });
});
