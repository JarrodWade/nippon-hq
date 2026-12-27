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

async function pinResetAllowed(tripId: string, ownerId: string, userId: string): Promise<boolean> {
  const membership = await getTripMembership(tripId, ownerId);
  if (!membership || membership.role !== "owner") return false;
  const target = await getTripMembership(tripId, userId);
  if (!target) return false;
  const foreign = await sql<{ n: string }>(
    `select count(*)::text as n
     from trip_members m
     join trips t on t.id = m.trip_id
     where m.user_id = $1 and t.owner_id <> $2 and t.deleted_at is null`,
    [userId, ownerId],
  );
  return Number(foreign[0]?.n ?? 0) === 0;
}

export async function createPinReset(tripId: string, owner: Member, userId: string): Promise<{ token: string; expiresAt: string }> {
  const membership = await getTripMembership(tripId, owner.id);
  if (!membership || membership.role !== "owner") {
    throw Object.assign(new Error("Only the owner can reset a PIN"), { status: 403 });
  }
  const target = await getTripMembership(tripId, userId);
  if (!target) throw badRequest("That person is not on this trip");
  if (!(await pinResetAllowed(tripId, owner.id, userId))) {
    throw Object.assign(new Error("That person's PIN can only be reset by an owner of every trip they belong to"), {
      status: 403,
    });
  }
  const token = newToken();
  const expires = new Date(Date.now() + INVITE_DAYS * 24 * 60 * 60 * 1000).toISOString();
  await sql(
    `insert into pin_resets (id, user_id, trip_id, token_hash, created_by, expires_at)
     values ($1, $2, $3, $4, $5, $6)`,
    [newId(), userId, tripId, sha256(token), owner.id, expires],
  );
  return { token, expiresAt: expires };
}

export async function readPinReset(token: string): Promise<{ userId: string; name: string } | null> {
  const rows = await sql<{
    user_id: string;
    name: string;
    trip_id: string;
    created_by: string;
    expires_at: string;
    used_at: string | null;
    revoked_at: string | null;
  }>(
    `select r.user_id, u.name, r.trip_id, r.created_by, r.expires_at::text, r.used_at::text, r.revoked_at::text
     from pin_resets r join users u on u.id = r.user_id
     where r.token_hash = $1`,
    [sha256(token)],
  );
  const row = rows[0];
  if (!row || row.used_at || row.revoked_at) return null;
  if (new Date(row.expires_at).getTime() <= Date.now()) return null;
  if (!(await pinResetAllowed(row.trip_id, row.created_by, row.user_id))) return null;
  return { userId: row.user_id, name: row.name };
}

export async function consumePinReset(token: string): Promise<{ userId: string; name: string } | null> {
  const info = await readPinReset(token);
  if (!info) return null;
  const updated = await sql<{ id: string }>(
    "update pin_resets set used_at = now() where token_hash = $1 and used_at is null returning id",
    [sha256(token)],
  );
  return updated[0] ? info : null;
}
