import { beforeAll, expect, it } from "vitest";
import { POST as render } from "../src/app/api/import/render/route";
import { POST as upload } from "../src/app/api/images/route";
import { POST as create } from "../src/app/api/trains/route";
import { PATCH as patch } from "../src/app/api/trains/[id]/route";
import { sql } from "../src/lib/db";
import { addTripEmail, deleteTripDocument } from "../src/lib/trip-documents";
import { runWithTrip } from "../src/lib/trip-context";
import { createTrip } from "../src/lib/trips";
import { mutateHeaders, openTestSession, TEST_TRIP } from "./helpers";

let cookie: string;
const user = { id: "m-jarrod", name: "Jarrod", photoUrl: null };
beforeAll(async () => { cookie = await openTestSession(user.name); });

function observed(body: unknown, trip = TEST_TRIP) {
  return render(new Request("http://local/api/import/render", {
    method: "POST", headers: mutateHeaders(cookie, trip), body: JSON.stringify(body),
  }));
}

it("rejects extra render fields, isolates trips and preserves immutable events after removal", async () => {
  const trip = await createTrip(user, { name: "Isolation", month: 2 });
  const scope = { tripId: trip.id, user, role: "owner" as const };
  const { id } = await runWithTrip(scope, () => addTripEmail({ text: "private canary" }));
  const row = { id, surface: "folder" };
  expect((await observed([{ ...row, text: "private canary" }], trip.id)).status).toBe(400);
  expect((await observed([row])).status).toBe(200);
  expect((await observed([row, row], trip.id)).status).toBe(200);
  await runWithTrip(scope, () => deleteTripDocument(id));
  const trail = await sql("select * from document_audit where trace_id=$1 order by seq", [id]);
  expect(trail.map((r) => r.event)).toEqual(["uploaded", "client_rendered", "removed"]);
  expect(JSON.stringify(trail)).not.toContain("private canary");
  await expect(sql("delete from document_audit where trace_id=$1", [id])).rejects.toThrow(/append-only/);
  await expect(sql("update document_decision_evidence set truncated=true")).rejects.toThrow(/append-only/);
});

it("joins standalone attachments to their train, render and detachment without storing names", async () => {
  const form = new FormData();
  form.append("image", new File([new Uint8Array([255,216,255,219,0,67,0])], "private-canary.jpg"));
  const uploaded = await upload(new Request("http://local/api/images", {
    method: "POST", headers: { cookie, "sec-fetch-site": "same-origin", "x-nippon-trip": TEST_TRIP }, body: form,
  }));
  expect(uploaded.status).toBe(200);
  const { files, id } = await uploaded.json();
  const created = await create(new Request("http://local/api/trains", {
    method: "POST", headers: mutateHeaders(cookie),
    body: JSON.stringify({ origin: "Tokyo", destination: "Osaka", documents: files }),
  }));
  expect(created.status).toBe(200);
  const { train, changeId } = await created.json();
  const row = { id: train.id, surface: "train" };
  expect((await observed([row])).status).toBe(200);
  const detached = await patch(new Request("http://local/api/trains/" + train.id, {
    method: "PATCH", headers: mutateHeaders(cookie), body: JSON.stringify({ documents: [] }),
  }), { params: Promise.resolve({ id: train.id }) });
  expect(detached.status).toBe(200);
  await observed([row]);
  const trail = await sql("select * from document_audit where trace_id=$1 order by seq", [id]);
  expect(trail.map((r) => r.event)).toEqual(["uploaded", "file_attached", "client_rendered", "file_detached"]);
  expect(trail[1]).toMatchObject({ target_kind: "train", target_id: train.id, details: { changeId } });
  expect(JSON.stringify(trail)).not.toContain("private-canary");
});
