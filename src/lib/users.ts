import type { Member } from "./contract";
import { sql } from "./db";
import { newId, newToken } from "./ids";
import { destroyUserSessions, sha256 } from "./auth";
import { hashPin, isPin, pinMatches } from "./pins";

export type User = Member & { claimed: boolean };

function badRequest(message: string): Error {
  return Object.assign(new Error(message), { status: 400 });
}

export async function listUsers(): Promise<User[]> {
  const rows = await sql<{ id: string; name: string; pin_hash: string | null }>(
    "select id, name, pin_hash from users order by name",
  );
  return rows.map((row) => ({ id: row.id, name: row.name, claimed: Boolean(row.pin_hash) }));
}

export async function findUserByName(name: string): Promise<(User & { pinHash: string | null }) | null> {
  const rows = await sql<{ id: string; name: string; pin_hash: string | null }>(
    "select id, name, pin_hash from users where lower(name) = lower($1)",
    [name.trim()],
  );
  const row = rows[0];
  return row ? { id: row.id, name: row.name, claimed: Boolean(row.pin_hash), pinHash: row.pin_hash } : null;
}

export async function getUser(id: string): Promise<User | null> {
  const rows = await sql<{ id: string; name: string; pin_hash: string | null }>(
    "select id, name, pin_hash from users where id = $1",
    [id],
  );
  const row = rows[0];
  return row ? { id: row.id, name: row.name, claimed: Boolean(row.pin_hash) } : null;
}

export async function getUserEmail(id: string): Promise<string | null> {
  const state = await getUserEmailState(id);
  return state.email;
}

export async function getUserEmailState(id: string): Promise<{ email: string | null; verified: boolean }> {
  const rows = await sql<{ email: string | null; email_verified_at: string | null }>(
    "select email, email_verified_at::text from users where id = $1",
    [id],
  );
  const email = rows[0]?.email?.trim() ?? "";
  return { email: email || null, verified: Boolean(email && rows[0]?.email_verified_at) };
}

export async function setUserEmail(
  id: string,
  email: string | null,
): Promise<{ email: string | null; verified: boolean; token: string | null }> {
  const next = email?.trim().toLowerCase() || null;
  if (!next) {
    await sql(
      "update users set email = null, email_verified_at = null, email_verify_token_hash = null, email_verify_expires_at = null where id = $1",
      [id],
    );
    return { email: null, verified: false, token: null };
  }
  const taken = await sql<{ id: string }>("select id from users where lower(email) = $1 and id <> $2", [next, id]);
  if (taken[0]) throw Object.assign(new Error("That email is already saved for someone else"), { status: 409 });
  const current = await getUserEmailState(id);
  if (current.email === next && current.verified) {
    return { email: next, verified: true, token: null };
  }
  const token = newToken();
  const expires = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
  await sql(
    `update users
     set email = $2, email_verified_at = null, email_verify_token_hash = $3, email_verify_expires_at = $4
     where id = $1`,
    [id, next, sha256(token), expires],
  );
  return { email: next, verified: false, token };
}

export async function confirmUserEmail(token: string): Promise<string> {
  const trimmed = token.trim();
  if (!trimmed) throw badRequest("That confirmation link is not valid");
  const rows = await sql<{ id: string; email: string | null }>(
    `update users
     set email_verified_at = now(), email_verify_token_hash = null, email_verify_expires_at = null
     where email_verify_token_hash = $1
       and email_verify_expires_at > now()
       and email is not null
     returning id, email`,
    [sha256(trimmed)],
  );
  const email = rows[0]?.email?.trim() ?? "";
  if (!email) throw Object.assign(new Error("That confirmation link is not valid"), { status: 404 });
  return email;
}

const USER_CAP = 40;

export async function createUser(name: string, pin: string): Promise<Member> {
  const trimmed = name.trim();
  if (!trimmed) throw badRequest("Name is required");
  if (trimmed.length > 40) throw badRequest("Name is too long");
  if (!isPin(pin)) throw badRequest("PIN must be 8 digits");
  const existing = await findUserByName(trimmed);
  if (existing) throw badRequest("That name is already taken");
  const count = await sql<{ n: string }>("select count(*)::text as n from users");
  if (Number(count[0]?.n ?? 0) >= USER_CAP) {
    throw Object.assign(new Error("This trip app is not taking new accounts right now"), { status: 429 });
  }
  const user = { id: newId(), name: trimmed };
  await sql("insert into users (id, name, pin_hash) values ($1, $2, $3)", [user.id, user.name, hashPin(pin)]);
  return user;
}

export async function setUserPin(userId: string, pin: string): Promise<void> {
  if (!isPin(pin)) throw badRequest("PIN must be 8 digits");
  await sql("update users set pin_hash = $2 where id = $1", [userId, hashPin(pin)]);
  await destroyUserSessions(userId);
}

export async function verifyUserPin(name: string, pin: string): Promise<Member | null> {
  if (!isPin(pin)) return null;
  const user = await findUserByName(name);
  if (!user || !pinMatches(pin, user.pinHash)) return null;
  return { id: user.id, name: user.name };
}

export async function claimWindowOpen(): Promise<boolean> {
  const rows = await sql<{ value: string }>("select value from app_kv where key = 'claim_until'");
  const until = rows[0]?.value;
  if (!until) return false;
  return new Date(until).getTime() > Date.now();
}

export async function listUnclaimedUsers(): Promise<Member[]> {
  return sql<Member>("select id, name from users where pin_hash is null order by name");
}
