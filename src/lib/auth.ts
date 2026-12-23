import { createHash, timingSafeEqual } from "node:crypto";
import { sql } from "./db";
import { newToken } from "./ids";
import type { Member } from "./contract";

export const SESSION_COOKIE = "nhq_session";
const SESSION_DAYS = 180;
const WINDOW_MS = 15 * 60 * 1000;
const GLOBAL_FAILS = 1000;
const UNLOCK_LOCK = 87231401;
const ATTEMPT_KEY = "global";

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

async function globalFailures(): Promise<number> {
  const since = new Date(Date.now() - WINDOW_MS).toISOString();
  const global = await sql<{ n: string }>(
    "select count(*)::text as n from unlock_attempts where success = false and attempted_at > $1",
    [since],
  );
  return Number(global[0]?.n ?? 0);
}

const lockState = globalThis as unknown as { unlockGate?: Promise<void> };

async function withUnlockGate<T>(fn: () => Promise<T>): Promise<T> {
  let release: () => void = () => undefined;
  const next = new Promise<void>((resolve) => {
    release = resolve;
  });
  const previous = lockState.unlockGate ?? Promise.resolve();
  lockState.unlockGate = previous.then(() => next);
  await previous;
  try {
    return await fn();
  } finally {
    release();
  }
}

export async function reserveUnlockAttempt(): Promise<string | null> {
  return withUnlockGate(async () => {
    await sql("select pg_advisory_lock($1)", [UNLOCK_LOCK]);
    try {
      const inserted = await sql<{ id: string }>(
        "insert into unlock_attempts (client_key, success) values ($1, false) returning id::text",
        [ATTEMPT_KEY],
      );
      const id = inserted[0]?.id;
      if (!id) return null;
      if ((await globalFailures()) > GLOBAL_FAILS) {
        await sql("delete from unlock_attempts where id = $1", [id]);
        return null;
      }
      return id;
    } finally {
      await sql("select pg_advisory_unlock($1)", [UNLOCK_LOCK]);
    }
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
