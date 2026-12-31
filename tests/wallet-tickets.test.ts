import { beforeAll, expect, it } from "vitest";
import { GET, POST, PATCH, DELETE } from "@/app/api/tickets/route";
import { addTripFile, addTripEmail, deleteTripDocument } from "@/lib/trip-documents";
import { createIdea } from "@/lib/plan";
import { currentUser } from "@/lib/trip-context";
import { createTrip, addTripMember, removeTripMember } from "@/lib/trips";
import { tripRevision } from "@/lib/trip-revision";
import { GET as exportTrip } from "@/app/api/export/route";
import { GET as bootstrap } from "@/app/api/bootstrap/route";
import type { WalletTicket } from "@/lib/wallet-ticket";
import { openTestSession, mutateHeaders, TEST_TRIP } from "./helpers";

const origin = "https://nipponhq.app/api/tickets";
const png = Buffer.from("89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000a49444154789c63000100000500010d0a2db40000000049454e44ae426082", "hex");
const details = { name: "Private concert pass", date: "2027-02-24", ideaId: null, url: null, viewerIds: [] as string[] };
const joel = "m-joel", owner = "m-jarrod", sam = "m-sam";
const sessions = new Map<string, string>();
beforeAll(async () => {
  for (const name of ["Jarrod", "Joel", "Sam"]) sessions.set("m-" + name.toLowerCase(), await openTestSession(name));
});

function request(user: string, method = "GET", input?: unknown, query = "", trip = TEST_TRIP) {
  const headers = new Headers(mutateHeaders(sessions.get(user), trip));
  if (input instanceof FormData) headers.delete("content-type");
  return new Request(origin + query, { method, headers, body: input instanceof FormData ? input : JSON.stringify(input) });
}
function create(user: string, changes: object, bytes?: Buffer, trip = TEST_TRIP) {
  const form = new FormData();
  form.set("details", JSON.stringify({ ...details, documentId: null, ...changes }));
  if (bytes) form.append("file", new Blob([new Uint8Array(bytes)], {type: "image/jpeg"}), "ticket.jpg");
  return POST(request(user, "POST", form, "", trip));
}
const key = ({ id, revision }: WalletTicket) => ({ id, revision });
const list = async (user: string, trip = TEST_TRIP): Promise<WalletTicket[]> =>
  (await (await GET(request(user, "GET", undefined, "", trip))).json()).tickets;
const file = (user: string, id: string, extra = "", trip = TEST_TRIP) =>
  GET(request(user, "GET", undefined, "?id=" + id + extra, trip));

it("restricts originals, thumbnails, listing, editing and resharing to live grants", async () => {
  const before = await tripRevision();
  const saved = await create(joel, {}, png);
  expect(saved.status).toBe(201);
  const row: WalletTicket = await saved.json();
  expect(row).toMatchObject({ ...details, mime: "image/png", ownerId: joel });
  expect(await list(joel)).toContainEqual(row);
  expect(await tripRevision()).toBe(before);
  expect(await list(owner)).not.toContainEqual(row);
  for (const extra of ["", "&preview=1", "&download=1"]) expect((await file(owner, row.id, extra)).status).toBe(404);
  expect((await GET(new Request(origin + "?id=" + row.id))).status).toBe(401);
  const change = { ...details, ...key(row), viewerIds: [owner, sam] };
  const result = await PATCH(request(joel, "PATCH", change));
  expect(result.status).toBe(200);
  const updated: WalletTicket = await result.json();
  expect(updated.viewerIds).toEqual([owner, sam]);
  expect(await tripRevision()).not.toBe(before);
  expect(await list(owner)).toContainEqual({ ...updated, viewerIds: [] });
  const content = await file(owner, row.id);
  expect(content.headers.get("cache-control")).toBe("private, no-store");
  expect(Buffer.from(await content.arrayBuffer())).toEqual(png);
  const thumbnail = await file(owner, row.id, "&preview=1");
  expect(thumbnail.headers.get("content-type")).toBe("image/jpeg");
  expect(Buffer.from(await thumbnail.arrayBuffer()).subarray(0,3).toString("hex")).toBe("ffd8ff");
  expect((await file(sam, row.id, "&download=1")).headers.get("content-disposition")).toContain("attachment");
  const offline = request(owner, "GET", undefined, "?id=" + row.id);
  offline.headers.set("x-offline-owner", joel);
  expect((await GET(offline)).status).toBe(403);
  expect((await PATCH(request(owner, "PATCH", { ...change, ...key(updated), viewerIds: [sam] }))).status).toBe(404);
  expect((await DELETE(request(owner, "DELETE", key(updated)))).status).toBe(404);
  expect((await DELETE(request(joel, "DELETE", key(row)))).status).toBe(404);
  const unshared = await (await PATCH(request(joel, "PATCH", { ...details, ...key(updated) }))).json();
  expect((await file(owner, row.id)).status).toBe(404);
  expect((await DELETE(request(joel, "DELETE", key(unshared)))).status).toBe(200);
  expect((await file(joel, row.id)).status).toBe(404);
});

it("copies only owned documents, keeps the email private and does not duplicate the same file", async () => {
  const pdf = Buffer.from("%PDF-1.7 Synthetic ticket");
  const doc = await addTripFile({ bytes: pdf, name: "Personal.pdf", mime: "application/pdf" });
  const info = { documentId: doc.id, viewerIds: [joel] };
  expect((await create(sam, info)).status).toBe(404);
  expect((await create(owner, info, png)).status).toBe(400);
  const response = await create(owner, info);
  expect(response.status).toBe(201);
  const row: WalletTicket = await response.json();
  expect(row.documentId).toBe(doc.id);
  expect((await create(owner, info)).status).toBe(409);
  expect(await list(joel)).toContainEqual({ ...row, viewerIds: [], documentId: null });
  const source = await addTripEmail({ text: "Subject: Theater ticket\n\nConfirmation details" });
  const link = { documentId: source.id, url: "https://provider.example/entry?token=demo" };
  expect((await create(sam, link)).status).toBe(404);
  expect((await create(owner, { documentId: source.id })).status).toBe(404);
  const live = await create(owner, link);
  expect(live.status).toBe(201);
  const saved = await live.json();
  expect(saved).toMatchObject({ ...link, mime: null });
  expect((await file(owner, saved.id)).status).toBe(404);
  expect((await PATCH(request(owner,"PATCH",{ ...details, ...key(saved) }))).status).toBe(404);
  await deleteTripDocument(doc.id);
  expect(Buffer.from(await (await file(joel, row.id)).arrayBuffer())).toEqual(pdf);
  expect((await file(joel, row.id, "&preview=1")).status).toBe(404);
  const viewer = await GET(new Request(origin + "?trip=" + TEST_TRIP + "&id=" + row.id, {
    headers: { cookie: sessions.get(joel)! },
  }));
  expect(viewer.status).toBe(200);
  expect(viewer.headers.get("content-type")).toBe("application/pdf");
  expect((await create(owner, info)).status).toBe(404);
  for (const ticket of [row, saved]) await DELETE(request(owner, "DELETE", key(ticket)));
});

it("revokes both ways on departure, including stale edits after rejoining", async () => {
  const { id: trip } = await createTrip(currentUser(), { name: "Departures" });
  await addTripMember(trip, joel);
  await addTripMember(trip, sam);
  const response = await create(joel, { viewerIds: [sam] }, png, trip);
  expect(response.status).toBe(201);
  const row: WalletTicket = await response.json();
  expect((await file(sam, row.id)).status).toBe(404);
  expect((await file(sam, row.id, "", trip)).status).toBe(200);
  await removeTripMember(trip, sam);
  await addTripMember(trip, sam);
  expect(await list(sam,trip)).toEqual([]);
  const changed = { ...details, ...key(row), viewerIds: [sam] };
  expect((await PATCH(request(joel, "PATCH", changed, "", trip))).status).toBe(404);
  const [fresh] = await list(joel,trip);
  expect((await PATCH(request(joel, "PATCH", { ...changed, ...key(fresh) }, "", trip))).status).toBe(200);
  await removeTripMember(trip, joel);
  expect(await list(sam,trip)).toEqual([]);
  await addTripMember(trip, joel);
  expect(await list(sam,trip)).toEqual([]);
  expect((await list(joel,trip))[0].viewerIds).toEqual([]);
});

it("only exposes linked activity ids in Journey and validates trip, identity, URLs and bytes", async () => {
  const { value: idea } = await createIdea({ category: "sites", title: "Museum" }, { name:"Jarrod", via:"app" });
  const link = { ideaId: idea.id, url: "https://tickets.example/live?token=synthetic" };
  const saved = await create(owner, link);
  expect(saved.status).toBe(201);
  const row: WalletTicket = await saved.json();
  const own = await (await bootstrap(request(owner))).json();
  expect(own.walletIdeaIds).toContain(idea.id);
  expect(JSON.stringify(own)).not.toContain("tickets.example/live");
  expect((await (await bootstrap(request(joel))).json()).walletIdeaIds ?? []).not.toContain(idea.id);
  expect(await (await exportTrip(request(owner))).text()).not.toContain("tickets.example/live");
  const { id: trip } = await createTrip(currentUser(), { name: "Other trip" });
  expect((await create(owner, link, undefined, trip)).status).toBe(400);
  expect((await create(owner, { ...link, viewerIds: [joel] }, undefined, trip)).status).toBe(400);
  for (const url of ["http://insecure.example", "javascript:void(0)", "https://localhost/path", "https://name:pass@vendor.example", "no"]) {
    expect((await create(owner, { url })).status).toBe(400);
  }
  expect((await create(owner, {}, Buffer.from("<svg/>"))).status).toBe(400);
  expect((await create(owner, {}, Buffer.alloc(4_000_001))).status).toBe(413);
  expect((await create(owner, link, png)).status).toBe(400);
  expect((await create(owner, {})).status).toBe(400);
  const switched = request(owner);
  switched.headers.set("x-wallet-owner", joel);
  expect((await GET(switched)).status).toBe(403);
  await DELETE(request(owner, "DELETE", key(row)));
});
