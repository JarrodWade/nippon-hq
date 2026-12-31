import { expect, it } from "vitest";
import { GET } from "@/app/api/offline/route";
import { GET as ticket } from "@/app/api/tickets/route";
import { sql } from "@/lib/db";
import { addTripFile } from "@/lib/trip-documents";
import { stillAllowed } from "../public/vault.js";
import { openTestSession, readHeaders, TEST_TRIP } from "./helpers";

it("offers each permitted ticket file once, skips live links and invalidates revoked offline access", async () => {
  const owner = await openTestSession();
  const guest = await openTestSession("Joel");
  const read = async (cookie: string, prepare = true) => {
    const response = await GET(new Request("https://local/api/offline" + (prepare ? "?prepare" : ""), {
      headers: readHeaders(cookie),
    }));
    expect(response.status).toBe(200);
    return response.json();
  };
  const bytes = Buffer.from("%PDF-1.5");
  const doc = await addTripFile({ name: "Private original", mime: "application/pdf", bytes, status: "kept" });
  const [museum] = await sql<{ id: string }>(
    `insert into wallet_tickets (trip_id, owner_id, name, ticket_date, mime, bytes, document_id)
      values ($1, 'm-jarrod', 'Museum', '2027-02-18', 'application/pdf', $2, $3) returning id`,
    [TEST_TRIP, bytes, doc.id],
  );
  await sql(
    `insert into wallet_tickets (trip_id, owner_id, name, ticket_date, mime, bytes, url)
      values ($1, 'm-jarrod', 'Concert', '2027-02-16', 'image/png', $2, null),
             ($1, 'm-jarrod', 'Issuer only', null, null, null, 'https://issuer.test/live-code')`,
    [TEST_TRIP, bytes],
  );
  const prepared = await read(owner);
  expect(prepared.choices.slice(0, 2).map((row: { name: string }) => row.name))
    .toEqual(["2027-02-16 · Concert", "2027-02-18 · Museum"]);
  expect(JSON.stringify(prepared)).not.toMatch(/Private original|Issuer only|live-code/);
  const check = await read(owner, false);
  expect(check.scope).toEqual(prepared.scope);
  expect(JSON.stringify(check)).not.toMatch(/Concert|Museum|wallet-ticket:/);
  expect((await read(guest)).choices).toEqual([]);
  await sql(
    "insert into wallet_ticket_viewers (trip_id, owner_id, ticket_id, viewer_id) values ($1, 'm-jarrod', $2, 'm-joel')",
    [TEST_TRIP, museum.id],
  );
  const shared = await read(guest);
  expect(shared.choices[0]).toMatchObject({ name: "2027-02-18 · Museum", id: "wallet-ticket:" + museum.id });
  const download = (account: string) => ticket(new Request("https://local/api/tickets?id=" + museum.id, {
    headers: { ...readHeaders(guest), "x-offline-owner": account },
  }));
  expect((await download("m-jarrod")).status).toBe(403);
  const file = await download("m-joel");
  expect(file.headers.get("content-type")).toBe("application/pdf");
  expect(Buffer.from(await file.arrayBuffer())).toEqual(bytes);
  expect(shared.scope).toContain(shared.choices[0].scopeKey);
  expect(JSON.stringify(shared)).not.toMatch(/Concert|Private original|live-code/);
  await sql("update wallet_tickets set revision=gen_random_uuid() where id=$1", [museum.id]);
  const updated = await read(guest, false);
  expect(stillAllowed(shared.scope, updated.scope)).toBe(false);
  await sql("delete from wallet_ticket_viewers where ticket_id=$1", [museum.id]);
  expect((await download("m-joel")).status).toBe(404);
  expect(stillAllowed(updated.scope, (await read(guest, false)).scope)).toBe(false);
});
