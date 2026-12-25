import { createHash, timingSafeEqual } from "node:crypto";
import { sql, transaction, type Query } from "./db";
import { newToken } from "./ids";
import type { Member } from "./contract";
import { getProfileBySub } from "./profile";
import { requireIdentity } from "../../cursor/identity";

export const SESSION_COOKIE = "nhq_session";
export const TEST_SUB_COOKIE = "nhq_test_sub";
const SESSION_DAYS = 180;
const WINDOW_MS = 15 * 60 * 1000;
const GLOBAL_FAILS = 1000;
const UNLOCK_LOCK = 87231401;
const ATTEMPT_KEY = "global";

export type Session = {
  tokenHash: string;
  member: Member | null;
};

export type Person = {
  sub: string;
  email: string;
  name: string;
};

export function passwordConfigured(): boolean {
  return (process.env.ADMIN_PASSWORD ?? "").length > 0;
}

/** The claim window still uses the old group secret. Personal sign-in always uses an 8-digit PIN. */
export function unlockIsPin(): boolean {
  return true;
}

export function groupSecretIsPin(): boolean {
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

async function globalFailures(q: Query): Promise<number> {
  const since = new Date(Date.now() - WINDOW_MS).toISOString();
  const global = await q<{ n: string }>(
    "select count(*)::text as n from unlock_attempts where success = false and attempted_at > $1",
    [since],
  );
  return Number(global[0]?.n ?? 0);
}

export async function reserveUnlockAttempt(): Promise<string | null> {
  return transaction(async (q) => {
    await q("select pg_advisory_xact_lock($1)", [UNLOCK_LOCK]);
    if ((await globalFailures(q)) >= GLOBAL_FAILS) return null;
    const inserted = await q<{ id: string }>(
      "insert into unlock_attempts (client_key, success) values ($1, false) returning id::text",
      [ATTEMPT_KEY],
    );
    return inserted[0]?.id ?? null;
  });
}

export async function markUnlockSuccess(id: string): Promise<void> {
  await sql("update unlock_attempts set success = true where id = $1", [id]);
}

export async function createSession(userId: string): Promise<string> {
  const token = newToken();
  const expires = new Date(Date.now() + SESSION_DAYS * 24 * 60 * 60 * 1000).toISOString();
  await sql(
    "insert into sessions (token_hash, password_fingerprint, expires_at, member_id, user_id) values ($1, $2, $3, $4, $4)",
    [sha256(token), passwordFingerprint() || "personal-pin", expires, userId],
  );
  return token;
}

export async function destroySession(request: Request): Promise<void> {
  const token = readCookie(request, SESSION_COOKIE);
  if (!token) return;
  await sql("delete from sessions where token_hash = $1", [sha256(token)]);
}

export async function destroyUserSessions(userId: string): Promise<void> {
  await sql("delete from sessions where user_id = $1 or member_id = $1", [userId]);
}

async function sessionFromToken(token: string | null): Promise<Session | null> {
  if (!token) return null;
  const rows = await sql<{
    token_hash: string;
    expires_at: string;
    member_id: string | null;
    member_name: string | null;
  }>(
    `select s.token_hash, s.expires_at::text, coalesce(s.user_id, s.member_id) as member_id, u.name as member_name
     from sessions s
     left join users u on u.id = coalesce(s.user_id, s.member_id)
     where s.token_hash = $1`,
    [sha256(token)],
  );
  const row = rows[0];
  if (!row) return null;
  if (new Date(row.expires_at).getTime() <= Date.now()) {
    await sql("delete from sessions where token_hash = $1", [row.token_hash]);
    return null;
  }
  if (!row.member_id || !row.member_name) {
    await sql("delete from sessions where token_hash = $1", [row.token_hash]);
    return null;
  }
  return {
    tokenHash: row.token_hash,
    member: { id: row.member_id, name: row.member_name },
  };
}

export async function requirePerson(request: Request): Promise<Person> {
  if (process.env.VITEST === "true") {
    const sub = readCookie(request, TEST_SUB_COOKIE);
    if (!sub) throw Object.assign(new Error("Locked"), { status: 401 });
    return { sub, email: "", name: "" };
  }
  const identity = await requireIdentity(request);
  if (identity instanceof Response) {
    throw Object.assign(new Error("Locked"), { status: 401 });
  }
  if (identity.kind !== "person") {
    throw Object.assign(new Error("Forbidden"), { status: 403 });
  }
  return { sub: identity.sub, email: identity.email, name: identity.name };
}

function memberFromProfile(profile: { id: string; name: string; hasPhoto: boolean }): Member {
  return {
    id: profile.id,
    name: profile.name,
    photoUrl: profile.hasPhoto ? `/api/profile-photos/${profile.id}` : null,
  };
}

export async function getSession(request: Request): Promise<Session | null> {
  try {
    const person = await requirePerson(request);
    const profile = await getProfileBySub(person.sub);
    return {
      tokenHash: person.sub,
      member: profile?.ready ? memberFromProfile(profile) : null,
    };
  } catch (error) {
    const status = typeof error === "object" && error && "status" in error ? Number((error as { status: number }).status) : 500;
    if (status === 401) return null;
    throw error;
  }
}

export async function getPagePerson(): Promise<Person | null> {
  const { headers } = await import("next/headers");
  const request = new Request("http://local/", { headers: await headers() });
  try {
    return await requirePerson(request);
  } catch (error) {
    const status = typeof error === "object" && error && "status" in error ? Number((error as { status: number }).status) : 500;
    if (status === 401 || status === 403) return null;
    throw error;
  }
}

export async function getPageSession(): Promise<Session | null> {
  const person = await getPagePerson();
  if (!person) return null;
  const profile = await getProfileBySub(person.sub);
  return {
    tokenHash: person.sub,
    member: profile?.ready ? memberFromProfile(profile) : null,
  };
}

export async function requireSession(request: Request): Promise<Session> {
  const person = await requirePerson(request);
  const profile = await getProfileBySub(person.sub);
  if (!profile?.ready) {
    throw Object.assign(new Error("Finish your profile first"), { status: 401 });
  }
  return {
    tokenHash: person.sub,
    member: memberFromProfile(profile),
  };
}

export async function requirePageMember(): Promise<Member> {
  const session = await getPageSession();
  if (!session?.member) {
    throw Object.assign(new Error("Locked"), { status: 401 });
  }
  return session.member;
}

export async function setSessionMember(tokenHash: string, memberId: string): Promise<void> {
  await sql("update sessions set member_id = $1 where token_hash = $2", [memberId, tokenHash]);
}
