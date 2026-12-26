import type { Member } from "./contract";
import { sql } from "./db";
import { hashPin, isPin, pinMatches } from "./pins";

export type User = Member & { claimed: boolean };

function badRequest(message: string): Error {
  return Object.assign(new Error(message), { status: 400 });
}

export async function findUserByName(name: string): Promise<(User & { pinHash: string | null }) | null> {
  const rows = await sql<{ id: string; name: string; pin_hash: string | null }>(
    "select id, name, pin_hash from users where lower(name) = lower($1)",
    [name.trim()],
  );
  const row = rows[0];
  return row ? { id: row.id, name: row.name, claimed: Boolean(row.pin_hash), pinHash: row.pin_hash } : null;
}

export async function getUserEmailState(id: string): Promise<{ email: string | null; verified: boolean }> {
  const { listProfileEmails } = await import("./profile");
  const emails = await listProfileEmails(id);
  const verified = emails.find((row) => row.verified);
  const first = verified ?? emails[0];
  return { email: first?.email ?? null, verified: Boolean(verified) };
}

export async function setUserPin(userId: string, pin: string): Promise<void> {
  if (!isPin(pin)) throw badRequest("PIN must be 8 digits");
  await sql("update users set pin_hash = $2 where id = $1", [userId, hashPin(pin)]);
}

export async function verifyUserPin(name: string, pin: string): Promise<Member | null> {
  if (!isPin(pin)) return null;
  const user = await findUserByName(name);
  if (!user || !pinMatches(pin, user.pinHash)) return null;
  return { id: user.id, name: user.name };
}
