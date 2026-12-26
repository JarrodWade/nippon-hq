import { afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { POST as confirm } from "../src/app/api/expenses/[id]/confirm/route";
import { POST as retry } from "../src/app/api/expenses/[id]/tracker/route";
import { GET as status, PUT as connect, DELETE as disconnect } from "../src/app/api/tracker-token/route";
import { POST as message } from "../src/app/api/messages/route";
import { buildPayload, createDraft, getExpense } from "../src/lib/expenses";
import { formatPaymentNote } from "../src/lib/payment-note";
import { sql } from "../src/lib/db";
import { createTrip } from "../src/lib/trips";
import { mutateHeaders, openTestSession, readHeaders, TEST_TRIP } from "./helpers";

const jarrodToken = "vpt_test_jarrod_example";
const joelToken = "vpt_test_joel_example";
let jarrod: string;
let joel: string;
let otherTrip: string;
const post = vi.fn();
beforeAll(async () => {
  jarrod = await openTestSession("Jarrod");
  joel = await openTestSession("Joel");
  otherTrip = (await createTrip({ id: "m-jarrod", name: "Jarrod" }, { name: "Another trip" })).id;
  await sql(`insert into fx_cache (id,rate,source,as_of,fetched_at) values (1,0.007,'test',current_date,now())
    on conflict (id) do update set fetched_at = now()`);
});
function put(cookie: string, token: string, tripId = TEST_TRIP) {
  return connect(new Request("http://local/api/tracker-token", {
    method: "PUT", headers: mutateHeaders(cookie, tripId), body: JSON.stringify({ token }),
  }));
}
async function connected(cookie: string, tripId = TEST_TRIP) {
  return (await (await status(new Request("http://local/api/tracker-token", { headers: readHeaders(cookie, tripId) }))).json()).saved;
}
beforeEach(async () => {
  vi.stubGlobal("fetch", post.mockReset());
  await sql("delete from trip_notes_connections");
  expect((await put(jarrod, jarrodToken)).status).toBe(200);
});
afterEach(() => vi.unstubAllGlobals());

async function draft() {
  const payload = await buildPayload({
    description: "Dinner", totalJpy: 4550, paidBy: "Joel", participants: ["Jarrod", "Joel"],
    date: "2027-05-03", submittedBy: "Joel", notes: "PRIVATE RECEIPT",
  });
  await createDraft(payload);
  const note = formatPaymentNote(payload, "Jarrod");
  const submit = (handler = confirm, cookie = jarrod, expectedNote = note, sendToTracker = true) =>
    handler(new Request("http://local/api/expenses/expense", {
      method: "POST", headers: mutateHeaders(cookie), body: JSON.stringify({ sendToTracker, expectedNote }),
    }), { params: Promise.resolve({ id: payload.id }) });
  return { id: payload.id, submit, note };
}
function accepted(duplicate = false) {
  return Response.json({ id: "inbox-1", status: duplicate ? "already_received" : "pending_review", duplicate },
    { status: duplicate ? 200 : 202 });
}

it("uses only the confirming member's connection and never sends a draft twice under racing confirms", async () => {
  await put(joel, joelToken);
  const { submit, note } = await draft();
  expect(post).not.toHaveBeenCalled();
  expect((await submit(confirm, jarrod, "stale note")).status).toBe(409);
  expect(post).not.toHaveBeenCalled();
  post.mockResolvedValueOnce(accepted());
  const responses = await Promise.all([submit(), submit()]);
  expect(responses.every(r => r.ok)).toBe(true);
  const body = await (await submit()).json();
  expect(body.expense.status).toBe("sent");
  expect(JSON.stringify(body)).not.toContain("vpt_");
  expect(post).toHaveBeenCalledTimes(1);
  const [, init] = post.mock.calls[0];
  expect(init.headers.Authorization).toBe("Bearer " + jarrodToken);
  expect(JSON.parse(init.body)).toEqual({ request_id: expect.any(String), text: note });
  expect(init.body).not.toContain("PRIVATE RECEIPT");
  expect((await submit(retry, joel)).status).toBe(403);
});

it("isolates connections per trip, encrypts stored values and rejects sharing one token", async () => {
  expect(await connected(jarrod, otherTrip)).toBe(false);
  expect((await put(jarrod, jarrodToken, otherTrip)).status).toBe(409);
  expect((await put(joel, jarrodToken)).status).toBe(409);
  expect((await put(jarrod, "vpt_test_second_trip", otherTrip)).status).toBe(200);
  expect(JSON.stringify(await sql("select * from trip_notes_connections"))).not.toContain("vpt_");
  await disconnect(new Request("http://local/api/tracker-token", { method: "DELETE", headers: mutateHeaders(jarrod, otherTrip) }));
  expect(await connected(jarrod, otherTrip)).toBe(false);
  expect(await connected(jarrod)).toBe(true);
});

it("preserves the local log, disconnects rejected credentials and reuses the request on a manual retry", async () => {
  const { submit, id } = await draft();
  post.mockResolvedValueOnce(Response.json({ error: { code: "unauthorized", message: jarrodToken } }, { status: 401 }));
  const failed = await (await submit()).json();
  expect(failed.expense).toMatchObject({ status: "failed", canSendToTracker: true });
  expect(JSON.stringify(failed)).not.toContain(jarrodToken);
  expect(await connected(jarrod)).toBe(false);
  expect((await submit(retry, joel)).status).toBe(403);
  expect((await submit(retry)).status).toBe(409);
  expect((await getExpense(id))?.status).toBe("failed");
  await put(jarrod, "vpt_test_replacement");
  post.mockResolvedValueOnce(accepted(true));
  expect((await (await submit(retry)).json()).expense.status).toBe("sent");
  expect(post.mock.calls[0][1].body).toEqual(post.mock.calls[1][1].body);
  expect(post).toHaveBeenCalledTimes(2);
});

it("honors Retry-After across expenses for that token", async () => {
  post.mockResolvedValueOnce(Response.json({ error: { code: "rate_limited" } },
    { status: 429, headers: { "Retry-After": "60" } }));
  const { submit } = await draft();
  const first = await (await submit()).json();
  expect(Date.parse(first.expense.retryAt)).toBeGreaterThan(Date.now() + 50000);
  await submit(retry);
  const next = await (await (await draft()).submit()).json();
  expect(next.expense.retryAt).toEqual(first.expense.retryAt);
  expect(post).toHaveBeenCalledTimes(1);
});

it("can send a local-only expense later and recover after an interrupted delivery", async () => {
  const { submit, note, id } = await draft();
  expect((await (await submit(confirm, jarrod, note, false)).json()).expense.status).toBe("logged");
  expect(post).not.toHaveBeenCalled();
  const original = "2027-05-03 Dinner with Jarrod 4550 JPY, Joel paid";
  await sql(`update expenses set status='sending', tracker_retry_at = now() - interval '1 minute',
    tracker_note=$1, tracker_request_id='previous-attempt' where id=$2`, [original, id]);
  expect((await getExpense(id))?.trackerNote).toBe(original);
  post.mockResolvedValueOnce(accepted(true));
  expect((await (await submit(retry, jarrod, original)).json()).expense.status).toBe("sent");
  expect(JSON.parse(post.mock.calls[0][1].body)).toEqual({ request_id: "previous-attempt", text: original });
});

it("keeps a mistakenly pasted token out of messages and assistant requests", async () => {
  const form = new FormData();
  form.set("text", "please connect " + jarrodToken);
  const headers = new Headers(mutateHeaders(jarrod));
  headers.delete("content-type");
  const response = await message(new Request("http://local/api/messages", { method: "POST", headers, body: form }));
  expect(response.status).toBe(400);
  expect(await response.text()).not.toContain(jarrodToken);
  expect(await sql("select 1 from chat_messages where text like '%vpt_%'")).toHaveLength(0);
  expect(post).not.toHaveBeenCalled();
});

it("keeps the expense logged when the tracker connection cannot be decrypted", async () => {
  const { submit } = await draft();
  await sql("update trip_notes_connections set sealed_token = 'unreadable'");
  const { expense } = await (await submit()).json();
  expect(expense.status).toBe("failed");
  expect(expense.error).toMatch(/Reconnect/);
  expect(post).not.toHaveBeenCalled();
  await put(jarrod, jarrodToken);
  post.mockResolvedValueOnce(accepted());
  expect((await (await submit(retry)).json()).expense.status).toBe("sent");
});

it("moves the old token only once, for its owner and explicitly selected trip", async () => {
  await sql("delete from trip_notes_connections");
  await sql("insert into member_notes_tokens (member_id,token) values ($1,$2)", ["m-jarrod", jarrodToken]);
  const claim = (cookie: string, trip = TEST_TRIP) => connect(new Request("http://local/api/tracker-token", {
    method: "PUT", headers: mutateHeaders(cookie, trip), body: JSON.stringify({ useSaved: true }),
  }));
  expect((await claim(joel)).status).toBe(409);
  expect(await connected(jarrod)).toBe(false);
  expect(await (await claim(jarrod)).json()).toEqual({ saved: true });
  expect(await connected(jarrod)).toBe(true);
  expect((await claim(jarrod, otherTrip)).status).toBe(409);
  expect(await sql("select 1 from member_notes_tokens where member_id = 'm-jarrod'")).toHaveLength(0);
  expect(post).not.toHaveBeenCalled();
});
