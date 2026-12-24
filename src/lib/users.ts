import type { Member } from "./contract";
import { sql } from "./db";
import { newId } from "./ids";
import { destroyUserSessions } from "./auth";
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
  const rows = await sql<{ email: string | null }>("select email from users where id = $1", [id]);
  const email = rows[0]?.email?.trim() ?? "";
  return email || null;
}

export async function setUserEmail(id: string, email: string | null): Promise<string | null> {
  const next = email?.trim().toLowerCase() || null;
  if (next) {
    const taken = await sql<{ id: string }>("select id from users where lower(email) = $1 and id <> $2", [next, id]);
    if (taken[0]) throw Object.assign(new Error("That email is already saved for someone else"), { status: 409 });
  }
  await sql("update users set email = $2 where id = $1", [id, next]);
  return next;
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
