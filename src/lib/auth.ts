import { createHash, timingSafeEqual } from "node:crypto";
import { sql, transaction, type Query } from "./db";
import { newToken } from "./ids";
import type { Member } from "./contract";

export const SESSION_COOKIE = "nhq_session";
const SESSION_DAYS = 180;
const WINDOW_MS = 15 * 60 * 1000;
const GLOBAL_FAILS = 1000;
const CLIENT_FAILS = 80;
const UNLOCK_LOCK = 87231401;

export type Session = {
  tokenHash: string;
  member: Member | null;
};

export function passwordConfigured(): boolean {
  return (process.env.ADMIN_PASSWORD ?? "").length > 0;
}

/** The unlock page shows a number pad when the secret is 8 digits, and a password field otherwise. */
export function unlockIsPin(): boolean {
  return /^\d{8}$/.test(process.env.ADMIN_PASSWORD ?? "");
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

export function readCookie(request: Request, name: string): string | null {
  const header = request.headers.get("cookie");
  if (!header) return null;
  for (const part of header.split(";")) {
    const [key, ...rest] = part.trim().split("=");
    if (key === name) return decodeURIComponent(rest.join("="));
  }
  return null;
}

export function requestIsHttps(request: Request): boolean {
  if (new URL(request.url).protocol === "https:") return true;
  const forwarded = request.headers.get("x-forwarded-proto")?.split(",")[0]?.trim().toLowerCase();
  return forwarded === "https";
}

export function cookieSecure(request: Request): boolean {
  if ((process.env.CURSOR_APP_ID ?? "").trim() !== "") return true;
  return requestIsHttps(request);
}

export function sessionCookie(token: string, request: Request): string {
  const parts = [
    `${SESSION_COOKIE}=${encodeURIComponent(token)}`,
    "Path=/",
    "HttpOnly",
    "SameSite=Lax",
    `Max-Age=${SESSION_DAYS * 24 * 60 * 60}`,
  ];
  if (cookieSecure(request)) parts.push("Secure");
  return parts.join("; ");
}

export function clearSessionCookie(request: Request): string {
  const parts = [`${SESSION_COOKIE}=`, "Path=/", "HttpOnly", "SameSite=Lax", "Max-Age=0"];
  if (cookieSecure(request)) parts.push("Secure");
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

/** Hash the caller so one visitor cannot spend the whole group's unlock budget. The raw address is not stored. */
export function unlockClientKey(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "";
  const realIp = request.headers.get("x-real-ip")?.trim() ?? "";
  const raw = forwarded || realIp || "unknown";
  return sha256(raw).slice(0, 32);
}

async function failureCount(q: Query, clientKey?: string): Promise<number> {
  const since = new Date(Date.now() - WINDOW_MS).toISOString();
  const rows = clientKey
    ? await q<{ n: string }>(
        "select count(*)::text as n from unlock_attempts where success = false and attempted_at > $1 and client_key = $2",
        [since, clientKey],
      )
    : await q<{ n: string }>(
        "select count(*)::text as n from unlock_attempts where success = false and attempted_at > $1",
        [since],
      );
  return Number(rows[0]?.n ?? 0);
}

export async function reserveUnlockAttempt(clientKey: string): Promise<string | null> {
  return transaction(async (q) => {
    await q("select pg_advisory_xact_lock($1)", [UNLOCK_LOCK]);
    if ((await failureCount(q)) >= GLOBAL_FAILS) return null;
    if ((await failureCount(q, clientKey)) >= CLIENT_FAILS) return null;
    const inserted = await q<{ id: string }>(
      "insert into unlock_attempts (client_key, success) values ($1, false) returning id::text",
      [clientKey],
    );
    return inserted[0]?.id ?? null;
  });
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
