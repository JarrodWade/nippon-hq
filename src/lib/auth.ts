import { createHash, timingSafeEqual } from "node:crypto";
import { sql } from "./db";
import { newToken } from "./ids";
import type { Member } from "./contract";

export const SESSION_COOKIE = "nhq_session";
const SESSION_DAYS = 180;
const WINDOW_MS = 15 * 60 * 1000;
const PER_CLIENT_FAILS = 20;
const GLOBAL_FAILS = 1000;
const UNLOCK_LOCK = 87231401;

export type Session = {
  tokenHash: string;
  member: Member | null;
};

export function passwordConfigured(): boolean {
  return (process.env.ADMIN_PASSWORD ?? "").length > 0;
}

export function passwordFingerprint(): string {
  return sha256(process.env.ADMIN_PASSWORD ?? "");
}

export function sha256(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

export function passwordsMatch(given: string, expected: string): boolean {
  const a = createHash("sha256").update(given).digest();
  const b = createHash("sha256").update(expected).digest();
  return timingSafeEqual(a, b);
}

export function groupClientAddress(raw: string): string {
  const value = raw.trim().replace(/^\[|\]$/g, "").split("%")[0] ?? "";
  if (!value) return "local";
  if (value.includes(":")) {
    const halves = value.split("::");
    const head = halves[0] ? halves[0].split(":") : [];
    const tail = halves[1] ? halves[1].split(":") : [];
    const filled = [...head, ...Array(Math.max(0, 8 - head.length - tail.length)).fill("0"), ...tail]
      .slice(0, 8)
      .map((part) => part.padStart(4, "0").toLowerCase());
    return `${filled.slice(0, 4).join(":")}::/64`;
  }
  return value;
}

export function clientKey(request: Request): string {
  // Host docs at https://docs.grok.com/llms.txt do not name a trusted client-IP header
  // for published apps. Do not use X-Forwarded-For or X-Real-IP.
  void request;
  return "local";
}

export function readCookie(request: Request, name: string): string | null {
  const header = request.headers.get("cookie");
  if (!header) return null;
  for (const part of header.split(";")) {
    const [key, ...rest] = part.trim().split("=");
    if (key === name) return decodeURIComponent(rest.join("="));
  }
  return null;
}

export function sessionCookie(token: string, request: Request): string {
  const secure = new URL(request.url).protocol === "https:" || process.env.NODE_ENV === "production";
  const parts = [
    `${SESSION_COOKIE}=${encodeURIComponent(token)}`,
    "Path=/",
    "HttpOnly",
    "SameSite=Lax",
    `Max-Age=${SESSION_DAYS * 24 * 60 * 60}`,
  ];
  if (secure) parts.push("Secure");
  return parts.join("; ");
}

export function clearSessionCookie(request: Request): string {
  const secure = new URL(request.url).protocol === "https:" || process.env.NODE_ENV === "production";
  const parts = [`${SESSION_COOKIE}=`, "Path=/", "HttpOnly", "SameSite=Lax", "Max-Age=0"];
  if (secure) parts.push("Secure");
  return parts.join("; ");
}

export function assertSameSite(request: Request): void {
  const site = request.headers.get("sec-fetch-site");
  if (site === "same-origin" || site === "none") return;
  if (site) {
    throw Object.assign(new Error("Forbidden"), { status: 403 });
  }
  const origin = request.headers.get("origin");
  if (!origin || origin === "null") {
    throw Object.assign(new Error("Forbidden"), { status: 403 });
  }
}

async function failureCounts(key: string): Promise<{ client: number; global: number }> {
  const since = new Date(Date.now() - WINDOW_MS).toISOString();
  const client = await sql<{ n: string }>(
    "select count(*)::text as n from unlock_attempts where success = false and client_key = $1 and attempted_at > $2",
    [key, since],
  );
  const global = await sql<{ n: string }>(
    "select count(*)::text as n from unlock_attempts where success = false and attempted_at > $1",
    [since],
  );
  return { client: Number(client[0]?.n ?? 0), global: Number(global[0]?.n ?? 0) };
}

export async function reserveUnlockAttempt(key: string): Promise<string | null> {
  await sql("select pg_advisory_lock($1)", [UNLOCK_LOCK]);
  try {
    const inserted = await sql<{ id: string }>(
      "insert into unlock_attempts (client_key, success) values ($1, false) returning id::text",
      [key],
    );
    const id = inserted[0]?.id;
    if (!id) return null;
    const counts = await failureCounts(key);
    if (counts.client > PER_CLIENT_FAILS || counts.global > GLOBAL_FAILS) {
      await sql("delete from unlock_attempts where id = $1", [id]);
      return null;
    }
    return id;
  } finally {
    await sql("select pg_advisory_unlock($1)", [UNLOCK_LOCK]);
  }
}

export async function markUnlockSuccess(id: string): Promise<void> {
  await sql("update unlock_attempts set success = true where id = $1", [id]);
}

export async function createSession(): Promise<string> {
  const token = newToken();
  const expires = new Date(Date.now() + SESSION_DAYS * 24 * 60 * 60 * 1000).toISOString();
  await sql(
    "insert into sessions (token_hash, password_fingerprint, expires_at) values ($1, $2, $3)",
    [sha256(token), passwordFingerprint(), expires],
  );
  return token;
}

export async function destroySession(request: Request): Promise<void> {
  const token = readCookie(request, SESSION_COOKIE);
  if (!token) return;
  await sql("delete from sessions where token_hash = $1", [sha256(token)]);
}

async function sessionFromToken(token: string | null): Promise<Session | null> {
  if (!passwordConfigured()) return null;
  if (!token) return null;
  const rows = await sql<{
    token_hash: string;
    password_fingerprint: string;
    expires_at: string;
    member_id: string | null;
    member_name: string | null;
  }>(
    `select s.token_hash, s.password_fingerprint, s.expires_at::text, s.member_id, m.name as member_name
     from sessions s
     left join members m on m.id = s.member_id
     where s.token_hash = $1`,
    [sha256(token)],
  );
  const row = rows[0];
  if (!row) return null;
  if (row.password_fingerprint !== passwordFingerprint()) {
    await sql("delete from sessions where token_hash = $1", [row.token_hash]);
    return null;
  }
  if (new Date(row.expires_at).getTime() <= Date.now()) {
    await sql("delete from sessions where token_hash = $1", [row.token_hash]);
    return null;
  }
  return {
    tokenHash: row.token_hash,
    member: row.member_id && row.member_name ? { id: row.member_id, name: row.member_name } : null,
  };
}

export async function getSession(request: Request): Promise<Session | null> {
  return sessionFromToken(readCookie(request, SESSION_COOKIE));
}

export async function getPageSession(): Promise<Session | null> {
  const { cookies } = await import("next/headers");
  const token = (await cookies()).get(SESSION_COOKIE)?.value ?? null;
  return sessionFromToken(token);
}

export async function requireSession(request: Request): Promise<Session> {
  const session = await getSession(request);
  if (!session) {
    throw Object.assign(new Error("Locked"), { status: 401 });
  }
  return session;
}

export async function setSessionMember(tokenHash: string, memberId: string): Promise<void> {
  await sql("update sessions set member_id = $1 where token_hash = $2", [memberId, tokenHash]);
}
