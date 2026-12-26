import { afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { POST as confirm } from "../src/app/api/expenses/[id]/confirm/route";
import { POST as retry } from "../src/app/api/expenses/[id]/tracker/route";
import { PUT as connect } from "../src/app/api/tracker-token/route";
import { POST as message } from "../src/app/api/messages/route";
import { buildPayload, createDraft } from "../src/lib/expenses";
import { formatPaymentNote } from "../src/lib/payment-note";
import { sql } from "../src/lib/db";
import { mutateHeaders, openTestSession, TEST_TRIP } from "./helpers";

const jarrodToken = "vpt_test_jarrod_example";
const joelToken = "vpt_test_joel_example";
let jarrod: string;
let joel: string;
const post = vi.fn();
beforeAll(async () => {
  jarrod = await openTestSession("Jarrod");
  joel = await openTestSession("Joel");
  await sql(`insert into fx_cache (id,rate,source,as_of,fetched_at) values (1,0.007,'test',current_date,now())
    on conflict (id) do update set fetched_at = now()`);
});
function put(cookie: string, token: string, tripId = TEST_TRIP) {
  return connect(new Request("http://local/api/tracker-token", {
    method: "PUT", headers: mutateHeaders(cookie, tripId), body: JSON.stringify({ token }),
  }));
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

