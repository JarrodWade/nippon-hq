import { afterEach, expect, it, vi } from "vitest";
import { GET as bootstrap } from "../src/app/api/bootstrap/route";
import { POST as undo } from "../src/app/api/changes/[id]/undo/route";
import { POST as upload } from "../src/app/api/import/route";
import { POST as save } from "../src/app/api/import/save/route";
import type { Bootstrap, ImportItem, TripFolderDocument } from "../src/lib/contract";
import { sql } from "../src/lib/db";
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

  expect((await loadTrip()).documents).toEqual(before.documents);
  items[1]!.participantIds = ["m-jarrod"]; // Explicit review for unnamed passengers.
  const approval = new FormData();
  approval.set("review", JSON.stringify({ items, documentIds, waiting: false, approved: [], shareOriginals: documentIds }));
  for (const [i, file] of form.getAll("file").entries()) approval.set("source:" + documentIds[i], file);
  approval.set("source:" + documentIds[2], form.get("text")!);
  const confirm = () => save(new Request(api + "import/save", {
    method: "POST",
    headers: { cookie, "sec-fetch-site": "same-origin", "x-nippon-trip": TEST_TRIP },
    body: approval,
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
  expect(after.documents).toHaveLength(before.documents.length + 3);
});

const transcript = [
  "12/23/26, 1:06 AM - PrivateSender: Hotel: Kyoto River Inn",
  "2028-02-14 to 2028-02-16",
  "12/23/26, 1:07 AM - PrivateSender: confidential-synthetic-message",
].join("\n");

// A single uncompressed _chat.txt with its ZIP directory.
function chatZip(content = transcript) {
  const name = Buffer.from("_chat.txt");
  const text = Buffer.from(content);
  const local = Buffer.alloc(30);
  local.writeUInt32LE(0x04034b50);
  local.writeUInt16LE(name.length, 26);
  local.writeUInt32LE(text.length, 18);
  local.writeUInt32LE(text.length, 22);
  const directory = Buffer.alloc(46);
  directory.writeUInt32LE(0x02014b50);
  directory.writeUInt32LE(text.length, 20);
  directory.writeUInt32LE(text.length, 24);
  directory.writeUInt16LE(name.length, 28);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50);
  end.writeUInt16LE(1, 8);
  end.writeUInt16LE(1, 10);
  end.writeUInt32LE(directory.length + name.length, 12);
  end.writeUInt32LE(local.length + name.length + text.length, 16);
  return new Uint8Array(Buffer.concat([local, name, text, directory, name, end]));
}

it.each(["txt", "zip"])("rejects unrecognized %s exports before any model request or fallback", async mode => {
  const cookie = await openTestSession();
  const headers = { cookie, "sec-fetch-site": "same-origin", "x-nippon-trip": TEST_TRIP };
  const text = "[23 déc. 2026 14h30] PrivateSender: confidential-synthetic-message";
  const form = new FormData();
  form.set("export", mode === "txt" ? new File([text], "_chat.txt") : new File([chatZip(text)], "chat.zip"));
  const fetch = vi.fn();
  vi.stubGlobal("fetch", fetch);
  try {
    for (const key of ["", "stub"]) {
      vi.stubEnv("XAI_API_KEY", key);
      const response = await upload(new Request("http://local/api/import", { method: "POST", headers, body: form }));
      expect(response.status).toBe(400);
      expect(await response.text()).toContain("WhatsApp message headers");
    }
    expect(fetch).not.toHaveBeenCalled();
  } finally {
    vi.unstubAllGlobals();
  }
});

it.each(["paste", "txt", "zip"])("keeps %s chat sources private on review and saving plans without consent", async mode => {
  vi.stubEnv("XAI_API_KEY", "");
  vi.stubEnv("RESEND_API_KEY", "");
  const cookie = await openTestSession();
  const second = await openTestSession("Joel");
  const trip = async (): Promise<Bootstrap> =>
    (await bootstrap(new Request("http://local/api/bootstrap", { headers: readHeaders(second) }))).json();
  const before = await trip();
  const form = new FormData();
  if (mode === "paste") form.set("text", transcript);
  else form.set("export", mode === "txt" ? new File([transcript], "_chat.txt") : new File([chatZip()], "chat.zip"));
  const headers = { cookie, "sec-fetch-site": "same-origin", "x-nippon-trip": TEST_TRIP };
  const response = await upload(new Request("http://local/api/import", { method: "POST", headers, body: form }));
  expect(response.status).toBe(200);
  const { documents, items, whatsapp } = await response.json();
  expect(whatsapp).toBe(true);
  expect(items[0]).toMatchObject({ kind: "hotel", title: "Kyoto River Inn" });
  expect(JSON.stringify(items)).not.toContain("PrivateSender");
  expect((await trip()).documents).toEqual(before.documents);
  const approval = { items, documentIds: [documents[0].id], waiting: false, approved: [] };
  const request = new FormData();
  request.set("review", JSON.stringify(approval));
  // A payload without explicit permission must never promote an attached source.
  request.set("source:" + documents[0].id, transcript);
  const saved = await save(new Request("http://local/api/import/save", { method: "POST", headers, body: request }));
  expect(saved.status).toBe(200);
  const after = await trip();
  expect(after.documents).toEqual(before.documents);
  expect(after.stays.some(row => row.name === "Kyoto River Inn")).toBe(true);
  expect(JSON.stringify(after)).not.toMatch(/PrivateSender|confidential-synthetic-message/);
});

it("shares only approved sources, rolls back invalid approval and safely retries", async () => {
  vi.stubEnv("XAI_API_KEY", "");
  vi.stubEnv("RESEND_API_KEY", "");
  const cookie = await openTestSession();
  const trip = async (): Promise<Bootstrap> =>
    (await bootstrap(new Request("http://local/api/bootstrap", { headers: readHeaders(cookie) }))).json();
  const before = await trip();
  const headers = { cookie, "sec-fetch-site": "same-origin", "x-nippon-trip": TEST_TRIP };
  const form = new FormData();
  form.set("text", transcript);
  const file = new File([new Uint8Array(pdfWithText("Flight IT215 KIX -> TPE 2028-02-16 11:00 14:20"))], "inbound.pdf");
  form.set("file", file);
  const response = await upload(new Request("http://local/api/import", { method: "POST", headers, body: form }));
  const { documents, items } = await response.json();
  items[0].participantIds = ["m-jarrod"];
  const documentIds = documents.map((doc: TripFolderDocument) => doc.id);
  const data = new FormData();
  data.set("review", JSON.stringify({ documentIds, items, waiting: false, approved: [], shareOriginals: [documentIds[0]] }));
  const confirm = () => save(new Request("http://local/api/import/save", { method: "POST", headers, body: data }));
  expect((await confirm()).status).toBe(400);
  expect((await trip()).documents).toEqual(before.documents);
  data.set("source:" + documentIds[0], file);
  const receipt = await confirm();
  expect(receipt.status).toBe(200);
  expect(await (await confirm()).json()).toEqual(await receipt.json());
  const after = await trip();
  expect(after.documents).toHaveLength(before.documents.length + 1);
  const shared = after.documents.find(doc => doc.name === "inbound.pdf");
  expect(shared?.attachedKind).toBe("flight");
  expect(items.map((item: ImportItem) => item.kind)).toEqual(["flight", "hotel"]);
  const audit = await sql(
    `select event, target_kind, details->'items' as items from document_audit
     where document_id = $1 and event in ('review_confirmed','created','reused') order by seq`,
    [shared!.id],
  );
  expect(audit).toMatchObject([
    { event: "review_confirmed", items: [{ kind: "flight" }] },
    { target_kind: "flight", items: [{ kind: "flight" }] },
  ]);
  expect(JSON.stringify(after)).not.toMatch(/PrivateSender|confidential-synthetic-message/);
});
