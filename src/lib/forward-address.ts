import { sql } from "./db";

const ADDRESS_KEY = "booking_forward_address";
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function normalizeEmailAddress(value: string): string | null {
  const trimmed = value.trim().toLowerCase();
  if (!trimmed || trimmed.length > 200 || !EMAIL_RE.test(trimmed)) return null;
  return trimmed;
}

export function extractEmailAddress(value: string): string {
  const angled = value.match(/<([^>]+)>/);
  return normalizeEmailAddress(angled?.[1] ?? value) ?? "";
}

/** Configured shared forwarding address. Never invent one. */
export async function getForwardingAddress(): Promise<string | null> {
  const fromEnv = normalizeEmailAddress(process.env.BOOKING_FORWARD_ADDRESS ?? "");
  if (fromEnv) return fromEnv;
  const rows = await sql<{ value: string }>("select value from app_kv where key = $1", [ADDRESS_KEY]);
  return normalizeEmailAddress(rows[0]?.value ?? "");
}

export async function setForwardingAddress(value: string): Promise<string> {
  const address = normalizeEmailAddress(value);
  if (!address) throw Object.assign(new Error("Enter the forwarding email address"), { status: 400 });
  await sql(
    `insert into app_kv (key, value) values ($1, $2)
     on conflict (key) do update set value = excluded.value`,
    [ADDRESS_KEY, address],
  );
  return address;
}
