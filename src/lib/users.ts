import type { Member } from "./contract";
import { sql } from "./db";

export async function findUserByName(name: string): Promise<Member | null> {
  const [row] = await sql<{ id: string; name: string }>(
    "select id, name from users where lower(name) = lower($1)",
    [name.trim()],
  );
  return row ?? null;
}

export async function getUserEmailState(id: string): Promise<{ email: string | null; verified: boolean }> {
  const { listProfileEmails } = await import("./profile");
  const emails = await listProfileEmails(id);
  const verified = emails.find((row) => row.verified);
  const first = verified ?? emails[0];
  return { email: first?.email ?? null, verified: Boolean(verified) };
}
