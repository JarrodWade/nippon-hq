import { createHash } from "node:crypto";
import { sql, transaction, type Query } from "./db";
import type { Member } from "./contract";
import { emailIsAllowed } from "./allowlist";
import { clerkConfigured } from "./clerk-keys";
import { getProfileBySub } from "./profile";

export const TEST_SUB_COOKIE = "nhq_test_sub";
export const TEST_EMAIL_COOKIE = "nhq_test_email";
const WINDOW_MS = 15 * 60 * 1000;
const SIGNIN_LIMIT = 40;
const SESSION_LIMIT = 40;
const UNLOCK_LOCK = 87231401;
const SIGNIN_KEY = "signin";
const SESSION_KEY = "session";

export type Session = {
  weather?: { enabled: boolean; unit: "c" | "f" };
  tokenHash: string;
  member: Member | null;
};

export type Person = {
  sub: string;
  email: string;
  name: string;
};

export function sha256(value: string): string {
  return createHash("sha256").update(value).digest("hex");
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

export function assertSameSite(request: Request): void {
  const site = request.headers.get("sec-fetch-site");
  if (site === "same-origin" || site === "none") return;
  if (site) {
    throw Object.assign(new Error("Forbidden"), { status: 403 });
  }
  const origin = request.headers.get("origin");
  if (!origin || origin === "null" || origin !== new URL(request.url).origin) {
    throw Object.assign(new Error("Forbidden"), { status: 403 });
  }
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

function closedError(): Error {
  return Object.assign(new Error("Closed"), { status: 403 });
}

function assertAllowlisted(person: Person): void {
  if (!emailIsAllowed(person.email)) throw closedError();
}

export function speculative(request: Request) {
  return request.headers.has("next-router-prefetch") || request.headers.has("x-middleware-prefetch") ||
    ["purpose", "sec-purpose"].some(key => /prefetch|prerender/i.test(request.headers.get(key) ?? ""));
}

export async function requirePerson(request: Request): Promise<Person> {
  if (process.env.NODE_ENV === "test" && process.env.VITEST === "true") {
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
  const sessionId = session.sessionId;
  if (!userId || !sessionId) {
    throw Object.assign(new Error("Locked"), { status: 401 });
  }
  const user = await currentUser();
  if (user?.id !== userId) throw closedError();
  const primaryEmail = user.primaryEmailAddress ??
    (user.primaryEmailAddressId && user.emailAddresses?.find(address => address.id === user.primaryEmailAddressId));
  if (!primaryEmail || (user.primaryEmailAddressId !== undefined &&
      (!user.primaryEmailAddressId || primaryEmail.id !== user.primaryEmailAddressId))) throw closedError();
  const email = primaryEmail?.verification?.status === "verified" ? primaryEmail.emailAddress : "";
  const name = [user?.firstName, user?.lastName].filter(Boolean).join(" ").trim();
  const person = { sub: userId, email, name };
  assertAllowlisted(person);
  // Never let a speculative request consume a session slot or bypass
  // the first-session limit. A normal navigation can retry when active.
  if (speculative(request)) {
    const [seen] = await sql("select 1 from clerk_sessions_seen where session_id = $1", [sessionId]);
    if (!seen) throw Object.assign(new Error("Locked"), { status: 401 });
  } else {
    await noteClerkSession(sessionId);
  }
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
    const profile = await getProfileBySub(person.sub, person.email);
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
  | { status: "ok"; member: Member | null };

export async function readPageAccess(): Promise<PageAccess> {
  const { headers } = await import("next/headers");
  const request = new Request("http://local/", { headers: await headers() });
  try {
    // Resolve the profile inside the same boundary as the Clerk identity.
    // A valid address mapped to a different account must also land on /closed.
    const session = await getSession(request);
    return session ? { status: "ok", member: session.member } : { status: "signed-out" };
  } catch (error) {
    const status = typeof error === "object" && error && "status" in error ? Number((error as { status: number }).status) : 500;
    if (status === 401) return { status: "signed-out" };
    if (status === 403) return { status: "closed" };
    throw error;
  }
}

export async function requireSession(request: Request): Promise<Session> {
  const person = await requirePerson(request);
  const profile = await getProfileBySub(person.sub, person.email);
  if (!profile?.ready) {
    throw Object.assign(new Error("Finish your profile first"), { status: 401 });
  }
  return {
    tokenHash: person.sub,
    member: memberFromProfile(profile),
    weather: { enabled: profile.journeyWeather, unit: profile.temperatureUnit },
  };
}
