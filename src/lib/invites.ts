import { sql, transaction } from "./db";
import { newId, newToken } from "./ids";
import { sha256 } from "./auth";
import { addTripMember, getTripMembership } from "./trips";
import type { Member } from "./contract";

const INVITE_DAYS = 14;

export type InviteInfo = {
  tripId: string;
  tripName: string;
  expiresAt: string;
};

function badRequest(message: string): Error {
  return Object.assign(new Error(message), { status: 400 });
}

export async function createInvite(tripId: string, owner: Member): Promise<{ token: string; expiresAt: string; id: string }> {
  const membership = await getTripMembership(tripId, owner.id);
  if (!membership || membership.role !== "owner") {
    throw Object.assign(new Error("Only the owner can invite"), { status: 403 });
  }
  const token = newToken();
  const id = newId();
  const expires = new Date(Date.now() + INVITE_DAYS * 24 * 60 * 60 * 1000).toISOString();
  await transaction(async (q) => {
    const [trip] = await q("select id from trips where id = $1 and owner_id = $2 and deleted_at is null for update", [tripId, owner.id]);
    if (!trip) throw badRequest("Trip unavailable");
    await q(
      "insert into invites (id, trip_id, token_hash, created_by, expires_at) values ($1, $2, $3, $4, $5)",
      [id, tripId, sha256(token), owner.id, expires],
    );
  });
  return { token, expiresAt: expires, id };
}

export async function listInvites(tripId: string, ownerId: string): Promise<{ id: string; expiresAt: string; revoked: boolean }[]> {
  const membership = await getTripMembership(tripId, ownerId);
  if (!membership || membership.role !== "owner") {
    throw Object.assign(new Error("Only the owner can see invites"), { status: 403 });
  }
  const rows = await sql<{ id: string; expires_at: string; revoked_at: string | null }>(
    "select id, expires_at::text, revoked_at::text from invites where trip_id = $1 order by created_at desc",
    [tripId],
  );
  return rows.map((row) => ({
    id: row.id,
    expiresAt: new Date(row.expires_at).toISOString(),
    revoked: Boolean(row.revoked_at),
  }));
}

export async function revokeInvite(tripId: string, inviteId: string, ownerId: string): Promise<void> {
  const membership = await getTripMembership(tripId, ownerId);
  if (!membership || membership.role !== "owner") {
    throw Object.assign(new Error("Only the owner can revoke an invite"), { status: 403 });
  }
  await sql("update invites set revoked_at = now() where id = $1 and trip_id = $2 and revoked_at is null", [
    inviteId,
    tripId,
  ]);
}

async function liveInvite(token: string): Promise<{ id: string; trip_id: string; trip_name: string; expires_at: string } | null> {
  const rows = await sql<{ id: string; trip_id: string; trip_name: string; expires_at: string; revoked_at: string | null }>(
    `select i.id, i.trip_id, t.name as trip_name, i.expires_at::text, i.revoked_at::text
     from invites i join trips t on t.id = i.trip_id
     where i.token_hash = $1 and t.deleted_at is null`,
    [sha256(token)],
  );
  const row = rows[0];
  if (!row || row.revoked_at) return null;
  if (new Date(row.expires_at).getTime() <= Date.now()) return null;
  return row;
}

export async function readInvite(token: string): Promise<InviteInfo | null> {
  const row = await liveInvite(token);
  if (!row) return null;
  return { tripId: row.trip_id, tripName: row.trip_name, expiresAt: new Date(row.expires_at).toISOString() };
}

export async function acceptInvite(token: string, user: Member): Promise<{ tripId: string }> {
  const row = await liveInvite(token);
  if (!row) throw badRequest("This invite is no longer valid");
  return transaction(async (q) => {
    await q("select id from trips where id = $1 for update", [row.trip_id]);
    const [valid] = await q(
      `select i.id from invites i join trips t on t.id = i.trip_id
       where i.id = $1 and i.trip_id = $2 and t.deleted_at is null
         and i.revoked_at is null and i.expires_at > clock_timestamp() for update of i`,
      [row.id, row.trip_id],
    );
    if (!valid) throw badRequest("This invite is no longer valid");
    await addTripMember(row.trip_id, user.id, "member");
    return { tripId: row.trip_id };
  });
}
