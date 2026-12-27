import { afterEach, expect, it, vi } from "vitest";
import { GET as bootstrap } from "../src/app/api/bootstrap/route";
import { POST as undo } from "../src/app/api/changes/[id]/undo/route";
import { POST as upload } from "../src/app/api/import/route";
import { POST as save } from "../src/app/api/import/save/route";
import type { Bootstrap, ImportItem, TripFolderDocument } from "../src/lib/contract";
import { reviewConnections } from "../src/lib/import-review";
import { pdfWithText } from "../src/lib/pdf-text";
import { mutateHeaders, openTestSession, readHeaders, TEST_TRIP } from "./helpers";

afterEach(() => vi.unstubAllEnvs());

it("keeps each original through mixed PDF and text upload, save, retry and undo", async () => {
  vi.stubEnv("XAI_API_KEY", "");
  vi.stubEnv("RESEND_API_KEY", "");
  const cookie = await openTestSession();
  const api = "http://local/api/";
  const loadTrip = async (): Promise<Bootstrap> => {
    const response = await bootstrap(new Request(api + "bootstrap", { headers: readHeaders(cookie) }));
    expect(response.status).toBe(200);
    return response.json();
  };
  const before = await loadTrip();
  const form = new FormData();
  for (const [name, text] of [
    ["show.pdf", "ASIAN KUNG-FU GENERATION Concert 2028-02-19 Start 18:30"],
    ["flight.pdf", "Flight IT212 TPE -> KIX 2028-02-14 11:00 14:20"],
  ] as const) {
    const bytes = new Uint8Array(pdfWithText(text));
    form.append("file", new File([bytes], name, { type: "application/pdf" }));
  }
  form.set("text", "Hotel: Kyoto Garden Inn\nCheck-in: 2028-02-14\nCheck-out: 2028-02-16");

  const result = await upload(new Request(api + "import", {
    method: "POST",
    headers: { cookie, "sec-fetch-site": "same-origin", "x-nippon-trip": TEST_TRIP },
    body: form,
  }));
  expect(result.status).toBe(200);
  const { items, documents } = await result.json() as { items: ImportItem[]; documents: TripFolderDocument[] };
  expect(items).toMatchObject([
    { kind: "idea", category: "events", checkIn: "2028-02-19", startTime: "18:30" },
    { kind: "flight", arriveAt: "2028-02-14T14:20:00" },
    { kind: "hotel", city: "Kyoto", checkIn: "2028-02-14", checkOut: "2028-02-16" },
  ]);
  const documentIds = documents.map(doc => doc.id);
  expect(items.map(item => item.sourceDocumentId)).toEqual(documentIds);
  const entries = items.map((item, i) => ({ item, docId: documentIds[i]!, key: String(i) }));
  expect(reviewConnections(before, entries)[0]?.option?.label).toContain("Haruka");

  const confirm = () => save(new Request(api + "import/save", {
    method: "POST",
    headers: mutateHeaders(cookie),
    body: JSON.stringify({ items, documentIds, waiting: false, approved: [] }),
  }));
  const response = await confirm();
  expect(response.status).toBe(200);
  const receipt = await response.json();
  expect(await (await confirm()).json()).toEqual(receipt);
  const saved = await loadTrip();
  expect(saved.ideas.find(i => i.title.includes("KUNG-FU"))?.documents[0]?.name).toBe("show.pdf");
  expect(saved.flights.find(f => f.arriveAt === "2028-02-14T14:20:00")?.documents[0]?.name).toBe("flight.pdf");
  for (const key of ["flights", "ideas", "stays"] as const) {
    expect(saved[key]).toHaveLength(before[key].length + 1);
  }
  expect(saved.cities).toEqual(before.cities);
  expect(saved.trains).toEqual(before.trains);

  const id = String(receipt.changeId);
  const undone = await undo(new Request(api + "changes/" + id + "/undo", {
    method: "POST", headers: mutateHeaders(cookie), body: "{}",
  }), { params: Promise.resolve({ id }) });
  expect(undone.status).toBe(200);
  const after = await loadTrip();
  for (const key of ["flights", "ideas", "trains", "stays"] as const) {
    expect(after[key]).toEqual(before[key]);
  }
  expect(after.documents.filter(d => documentIds.includes(d.id))).toHaveLength(3);
});
