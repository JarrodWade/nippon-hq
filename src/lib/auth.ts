import { createHash, timingSafeEqual } from "node:crypto";
import { sql, transaction, type Query } from "./db";
import { newToken } from "./ids";
import type { Member } from "./contract";
import { emailIsAllowed } from "./allowlist";
import { clerkConfigured } from "./clerk-keys";
import { getProfileBySub } from "./profile";

export const SESSION_COOKIE = "nhq_session";
export const TEST_SUB_COOKIE = "nhq_test_sub";
export const TEST_EMAIL_COOKIE = "nhq_test_email";
const SESSION_DAYS = 180;
const WINDOW_MS = 15 * 60 * 1000;
const GLOBAL_FAILS = 1000;
const SIGNIN_LIMIT = 40;
const SESSION_LIMIT = 40;
const UNLOCK_LOCK = 87231401;
const ATTEMPT_KEY = "global";
const SIGNIN_KEY = "signin";
const SESSION_KEY = "session";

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

async function keyedAttempts(q: Query, key: string): Promise<number> {
  const since = new Date(Date.now() - WINDOW_MS).toISOString();
  const rows = await q<{ n: string }>(
    "select count(*)::text as n from unlock_attempts where client_key = $1 and attempted_at > $2",
    [key, since],
  );
  return Number(rows[0]?.n ?? 0);
}

async function reserveKeyedAttempt(key: string, limit: number): Promise<string | null> {
  return transaction(async (q) => {
    await q("select pg_advisory_xact_lock($1)", [UNLOCK_LOCK]);
    if ((await keyedAttempts(q, key)) >= limit) return null;
    const inserted = await q<{ id: string }>(
      "insert into unlock_attempts (client_key, success) values ($1, false) returning id::text",
      [key],
    );
    return inserted[0]?.id ?? null;
  });
}

/** Light global cap on sign-in starts. Not keyed by IP or location. */
export async function reserveSignInAttempt(): Promise<string | null> {
  return reserveKeyedAttempt(SIGNIN_KEY, SIGNIN_LIMIT);
}

async function noteClerkSession(sessionId: string): Promise<void> {
  if (!sessionId) return;
  const existing = await sql<{ session_id: string }>(
    "select session_id from clerk_sessions_seen where session_id = $1",
    [sessionId],
  );
  if (existing[0]) return;
  const reserved = await reserveKeyedAttempt(SESSION_KEY, SESSION_LIMIT);
  if (!reserved) {
    throw Object.assign(new Error("Too many sign-in attempts. Try again later."), { status: 429 });
  }
  await sql(
    "insert into clerk_sessions_seen (session_id) values ($1) on conflict (session_id) do nothing",
    [sessionId],
  );
  await markUnlockSuccess(reserved);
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

function closedError(): Error {
  return Object.assign(new Error("Closed"), { status: 403 });
}

function assertAllowlisted(person: Person): void {
  if (!emailIsAllowed(person.email)) throw closedError();
}

export async function requirePerson(request: Request): Promise<Person> {
  if (process.env.VITEST === "true") {
    const sub = readCookie(request, TEST_SUB_COOKIE);
    if (!sub) throw Object.assign(new Error("Locked"), { status: 401 });
    const email = readCookie(request, TEST_EMAIL_COOKIE) ?? "";
    const person = { sub, email, name: "" };
    if (email) assertAllowlisted(person);
    return person;
  }
  if (!clerkConfigured()) {
    throw Object.assign(new Error("Locked"), { status: 401 });
  }
  const { auth, currentUser } = await import("@clerk/nextjs/server");
  const session = await auth();
  const userId = typeof session.userId === "string" ? session.userId : "";
  if (!userId) {
    throw Object.assign(new Error("Locked"), { status: 401 });
  }
  const user = await currentUser();
  const email =
    user?.primaryEmailAddress?.emailAddress ??
    user?.emailAddresses.find((row) => row.id === user.primaryEmailAddressId)?.emailAddress ??
    user?.emailAddresses[0]?.emailAddress ??
    "";
  const name = [user?.firstName, user?.lastName].filter(Boolean).join(" ").trim();
  const person = { sub: userId, email, name };
  assertAllowlisted(person);
  const sessionId = typeof session.sessionId === "string" ? session.sessionId : userId;
  await noteClerkSession(sessionId);
  return person;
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

export type PageAccess =
  | { status: "signed-out" }
  | { status: "closed" }
  | { status: "ok"; person: Person };

export async function readPageAccess(): Promise<PageAccess> {
  const { headers } = await import("next/headers");
  const request = new Request("http://local/", { headers: await headers() });
  try {
    return { status: "ok", person: await requirePerson(request) };
  } catch (error) {
    const status = typeof error === "object" && error && "status" in error ? Number((error as { status: number }).status) : 500;
    if (status === 401) return { status: "signed-out" };
    if (status === 403) return { status: "closed" };
    throw error;
  }
}

export async function getPagePerson(): Promise<Person | null> {
  const access = await readPageAccess();
  return access.status === "ok" ? access.person : null;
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
