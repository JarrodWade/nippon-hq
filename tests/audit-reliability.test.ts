import { afterEach, expect, it, vi } from "vitest";
import { assertSameSite } from "../src/lib/auth";
import { sql } from "../src/lib/db";
import { extractDocumentUnit, scanDocumentSignals, verifyDocumentExtraction, blankImportItem } from "../src/lib/document-extract";
import { parseTrainTicket, parseTrainTickets } from "../src/lib/train-import";
import { reviewBatch } from "../src/lib/import-review";
import { requeueDocumentForExtraction, addTripEmail, addTripFile, claimDocumentForExtraction, getTripDocument, saveDocumentExtraction, updateTripDocument } from "../src/lib/trip-documents";
import { pdfWithText } from "../src/lib/pdf-text";

afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

it("requires matching origin on older clients without fetch metadata", () => {
  const post = (origin: string) => assertSameSite(new Request("https://example.test/mutate", { method: "POST", headers: { origin } }));
  expect(() => post("https://example.test")).not.toThrow();
  expect(() => post("https://another.test")).toThrow("Forbidden");
});

it("rejects late extraction results after reclaim and after a user decision", async () => {
  const { id } = await addTripEmail({ name: "Old worker", text: "Synthetic booking", extractionStatus: "queued" });
  const a = await claimDocumentForExtraction(id);
  expect(a?.attempt).toBe(1);
  await expect(requeueDocumentForExtraction(id)).rejects.toMatchObject({ status: 409 });
  expect(await claimDocumentForExtraction(id, { force: true })).toBeNull();
  await sql("update trip_documents set extraction_started_at=now()-interval '6 minutes' where id=$1", [id]);
  const b = await claimDocumentForExtraction(id);
  expect(b?.attempt).toBe(2);
  const save = (attempt: number) => saveDocumentExtraction(id, { attempt, extractionStatus: "ready", extractedItems: [] });
  expect(await save(1)).toBeNull();
  expect((await save(2))?.extractionStatus).toBe("ready");
  expect(await save(1)).toBeNull();
  const c = await claimDocumentForExtraction(id, { force: true });
  await updateTripDocument(id, { status: "kept", extractionStatus: "skipped" });
  expect(await save(c!.attempt)).toBeNull();
  expect((await getTripDocument(id))?.extractionStatus).toBe("skipped");
});

it("keeps the date, service and seat of each distinct return ticket", () => {
  const tickets = [
    "Smart EX", "Reservation number:2003", "Departure date: Mar 23, 2027",
    "Kyoto(10:01)-->NOZOMI 6-->Tokyo(12:15)", "Car.9 Seat.1-D",
    "Reservation number:2004", "Departure date: Mar 25, 2027",
    "Tokyo(12:01)-->NOZOMI 9-->Kyoto(14:15)", "Car.4 Seat.3-A",
  ].join("\n");
  expect(parseTrainTicket(tickets)).toBeNull();
  const legs = parseTrainTickets(tickets);
  expect(legs).toMatchObject([
    { fromPlace: "Kyoto", trainNumber: "6", seat: "1D", departAt: "2027-03-23T10:01:00" },
    { fromPlace: "Tokyo", trainNumber: "9", seat: "3A", departAt: "2027-03-25T12:01:00" },
  ]);
  expect(verifyDocumentExtraction(tickets, scanDocumentSignals(tickets), [legs[0]!], { truncated: false }).ok).toBe(false);
});

it("attempts eight scans, keeps one model batch, flags failed and unlinked scans individually", async () => {
  vi.stubEnv("XAI_API_KEY", "synthetic");
  let uploads = 0, calls = 0, cleanups = 0;
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    if (init.method === "DELETE") { cleanups++; return Response.json({}); }
    if (url.endsWith("/files")) {
      uploads++;
      return uploads === 3 ? new Response(null, { status: 503 }) : Response.json({ id: "scan-" + uploads });
    }
    calls++;
    const items = [1, 2, 3, 4, 5, 6, 8].map(i => ({
      ...blankImportItem({ kind: "idea", title: "Pass " + i }), attachmentIndex: i,
    }));
    return Response.json({ status: "completed", output: [{ type: "message", content: [{ type: "output_text", text: JSON.stringify({ items }) }] }] });
  });
  const primary = await addTripEmail({ name: "Scans", text: "Please check these passes." });
  const siblings: (typeof primary)[] = [];
  for (let i = 1; i <= 8; i++) siblings.push(await addTripFile({ name: i + ".pdf", mime: "application/pdf", bytes: pdfWithText("scan " + i) }));
  const group = [...siblings, primary].map(doc => ({ ...doc, sourceInboundId: "same-message" }));
  expect(reviewBatch(group)).toHaveLength(9);
  expect(reviewBatch([{ ...primary, id: "other" }, ...group])).toHaveLength(10);
  const earlier = Array.from({length: 12}, (_, i) => ({ ...primary, id: "earlier-" + i }));
  expect(reviewBatch([...earlier, ...group])).toEqual(earlier);
  const result = await extractDocumentUnit({ primary, siblings }, { sessionHash: "eight-mock" });
  expect([uploads, calls, cleanups]).toEqual([8, 1, 7]);
  expect(result?.extractionStatus).toBe("needs_attention");
  expect(result?.extractedItems?.map(item => item.attachmentDocumentId)).toEqual([1,2,4,5,6,8].map(i => siblings[i-1].id));
  for (const [index, sibling] of siblings.entries()) {
    expect((await getTripDocument(sibling.id))?.extractionStatus).toBe([2,6].includes(index) ? "needs_attention" : "ready");
  }
});
