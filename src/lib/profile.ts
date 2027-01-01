import { z } from "zod";
import type { Member } from "./contract";
import { sql, transaction, type Query } from "./db";
import { newId, newToken } from "./ids";
import { sha256 } from "./auth";
import { assertImage } from "./photos";
import { isTemperatureUnit, parseTemperatureUnit, type TemperatureUnit } from "./temperature";
import { findUserByName } from "./users";
import { normalizeAllowlistEmail, isSelfSetupId, profileIdForAllowlistedEmail } from "./allowlist";

const EMAIL_CAP = 8;
const VERIFY_MS = 24 * 60 * 60 * 1000;

export type Profile = Member & {
  ready: boolean;
  hasPhoto: boolean;
  temperatureUnit: TemperatureUnit;
  journeyWeather: boolean;
};

export type ProfileEmail = {
  id: string;
  email: string;
  verified: boolean;
};

function badRequest(message: string): Error {
  return Object.assign(new Error(message), { status: 400 });
}

function asProfile(row: ProfileRow): Profile {
  return {
    id: row.id,
    name: row.name,
    ready: Boolean(row.profile_ready_at),
    hasPhoto: Boolean(row.photo_mime),
    temperatureUnit: parseTemperatureUnit(row.temperature_unit),
    journeyWeather: row.journey_weather,
  };
}

const PROFILE_SELECT = `id, name, grok_sub, grok_email, auth_sub, auth_email, profile_ready_at::text, photo_mime, temperature_unit, journey_weather`;

type ProfileRow = {
  id: string;
  name: string;
  grok_sub: string | null;
  grok_email: string | null;
  auth_sub: string | null;
  auth_email: string | null;
  profile_ready_at: string | null;
  photo_mime: string | null;
  temperature_unit: string | null;
  journey_weather: boolean;
};

function closed(): never {
  throw Object.assign(new Error("Closed"), { status: 403 });
}

// Look up the assigned slot AND possible conflicts. Never use a legacy
// subject in place of a Clerk session, even on an already migrated row.
async function assignedRow(sub: string, email: string, lock = false) {
  const id = profileIdForAllowlistedEmail(email);
  if (!id || !sub.trim()) return closed();
  const rows = await sql<ProfileRow>(
    `select ${PROFILE_SELECT} from users
     where id = $1 or auth_sub = $2 or grok_sub = $2
        or lower(btrim(auth_email)) = $3 or lower(btrim(grok_email)) = $3
     ${lock ? "for update" : ""}`,
    [id, sub, normalizeAllowlistEmail(email)],
  );
  const row = rows[0];
  if (!row) return isSelfSetupId(id) ? null : closed();
  if (rows.length !== 1 || row.id !== id) return closed();
  const mismatched = (stored: string | null) =>
    stored !== null && normalizeAllowlistEmail(stored) !== normalizeAllowlistEmail(email);
  if (row.auth_sub !== null) {
    // A migrated profile can retain a different historical Grok subject.
    if (row.auth_sub !== sub || mismatched(row.auth_email)) return closed();
  } else {
    if (mismatched(row.auth_email) || mismatched(row.grok_email) ||
        (row.grok_sub !== null && row.grok_sub !== sub) ||
        (row.profile_ready_at && !row.grok_sub && !row.auth_email && !row.grok_email)) return closed();
    if (isSelfSetupId(id)) return closed();
  }
  return row;
}

export async function getProfileBySub(sub: string, verifiedEmail: string): Promise<Profile | null> {
  if (process.env.NODE_ENV === "test" && process.env.VITEST === "true" && !verifiedEmail) {
    // Synthetic test accounts outside the invitation list.
    const [test] = await sql<ProfileRow>(`select ${PROFILE_SELECT} from users where auth_sub = $1`, [sub]);
    return test ? asProfile(test) : null;
  }
  const row = await assignedRow(sub, verifiedEmail);
  return row?.auth_sub === sub ? asProfile(row) : null;
}

export async function getProfile(id: string): Promise<Profile | null> {
  const rows = await sql<ProfileRow>(`select ${PROFILE_SELECT} from users where id = $1`, [id]);
  return rows[0] ? asProfile(rows[0]) : null;
}

function cleanName(name: string): string {
  const trimmed = name.trim();
  if (!trimmed) throw badRequest("Name is required");
  if (trimmed.length > 40) throw badRequest("Name is too long");
  return trimmed;
}

export async function canSetUpProfile(email: string): Promise<boolean> {
  const id = profileIdForAllowlistedEmail(email);
  return isSelfSetupId(id) && !(await getProfile(id));
}

// Serialize these rare first sign-ins across both identity columns and
// self-service profile creation. There is no write to trip_members or legacy PIN data.
const PROFILE_CLAIM_LOCK = 87231478;
type Identity = { sub: string; email: string };

export async function claimAssignedProfile({ sub, email }: Identity): Promise<Profile | null> {
  return transaction(async q => {
    await q("select pg_advisory_xact_lock($1)", [PROFILE_CLAIM_LOCK]);
    const row = await assignedRow(sub, email, true);
    if (!row) return null; // Only an explicitly configured, absent self-service profile.
    if (row.auth_sub === sub && row.profile_ready_at) return asProfile(row);
    const [claimed] = await q<ProfileRow>(
      `update users set auth_sub = $2, auth_email = coalesce(auth_email, $3),
         profile_ready_at = coalesce(profile_ready_at, now())
       where id = $1 and (auth_sub is null or auth_sub = $2) returning ${PROFILE_SELECT}`,
      [row.id, sub, normalizeAllowlistEmail(email)],
    );
    return claimed ? asProfile(claimed) : closed();
  });
}

// Optional operator-approved pair. Only a successful first profile insert can
// create it. A later claim or sign-in must never undo a friendship removal.
const signupFriend = z.strictObject({
  guestId: z.string(), guestEmail: z.string(), friendId: z.string(),
  friendEmail: z.string(), friendSub: z.string().startsWith("user_").min(10),
});

async function linkSignupFriend(q: Query, guestId: string, email: string) {
  const raw = process.env.SIGNUP_FRIEND;
  if (!raw) return;
  let config: unknown;
  try { config = JSON.parse(raw); } catch { return; }
  // Accept the original single pair as well as a list of pending introductions.
  // Never choose between conflicting assignments for the same guest.
  const pairs = z.array(signupFriend).safeParse(Array.isArray(config) ? config : [config]);
  if (!pairs.success) return;
  const matches = pairs.data.filter(pair => pair.guestId === guestId);
  if (matches.length !== 1 ||
      normalizeAllowlistEmail(matches[0].guestEmail) !== normalizeAllowlistEmail(email)) return;
  const { friendId, friendEmail, friendSub } = matches[0];
  if (friendId === guestId || profileIdForAllowlistedEmail(friendEmail) !== friendId) return;
  await q(`insert into friendships (id, first_user, second_user)
    select $1, least($2::text, id), greatest($2::text, id) from users
    where id = $3 and auth_sub = $4 and lower(btrim(auth_email)) = $5 and profile_ready_at <= now()
    on conflict (first_user, second_user) do nothing`,
    [newId(), guestId, friendId, friendSub, normalizeAllowlistEmail(friendEmail)]);
}

export async function createProfileForSub({ sub, email, name }: Identity & { name: string }): Promise<Profile> {
  return transaction(async q => {
    await q("select pg_advisory_xact_lock($1)", [PROFILE_CLAIM_LOCK]);
    const id = profileIdForAllowlistedEmail(email);
    if (!isSelfSetupId(id) || await assignedRow(sub, email, true)) return closed();
    const [created] = await q<ProfileRow>(
      `insert into users (id, name, auth_sub, auth_email, profile_ready_at)
       select $1, $2, $3, $4, now()
       where not exists (select 1 from users where lower(name) = lower($2))
       on conflict do nothing returning ${PROFILE_SELECT}`,
      [id, cleanName(name), sub, normalizeAllowlistEmail(email)],
    );
    if (!created) throw Object.assign(new Error("That name or profile is already in use"), { status: 409 });
    await linkSignupFriend(q, id, email);
    return asProfile(created);
  });
}

export async function saveJourneyWeather(userId: string, enabled: unknown): Promise<Profile> {
  if (typeof enabled !== "boolean") throw badRequest("Choose whether to show weather");
  const [row] = await sql<ProfileRow>(
    `update users set journey_weather = $2 where id = $1 returning ${PROFILE_SELECT}`,
    [userId, enabled],
  );
  if (!row) throw Object.assign(new Error("Unknown profile"), { status: 404 });
  return asProfile(row);
}

export async function saveTemperatureUnit(userId: string, unit: unknown): Promise<Profile> {
  if (!isTemperatureUnit(unit)) throw badRequest("Pick Celsius or Fahrenheit");
  await sql("update users set temperature_unit = $2 where id = $1", [userId, unit]);
  const profile = await getProfile(userId);
  if (!profile) throw Object.assign(new Error("Unknown profile"), { status: 404 });
  return profile;
}

export async function finishProfile(userId: string, name: string): Promise<Profile> {
  const next = cleanName(name);
  const taken = await sql<{ id: string }>("select id from users where lower(name) = lower($1) and id <> $2", [next, userId]);
  if (taken[0]) throw badRequest("That name is already taken");
  await sql("update users set name = $2 where id = $1 and profile_ready_at is not null", [userId, next]);
  const profile = await getProfile(userId);
  if (!profile) throw Object.assign(new Error("Unknown profile"), { status: 404 });
  return profile;
}

export async function saveProfilePhoto(userId: string, bytes: Buffer): Promise<void> {
  const mime = assertImage(bytes);
  await sql("update users set photo_mime = $2, photo_bytes = $3 where id = $1", [userId, mime, bytes]);
}

export async function clearProfilePhoto(userId: string): Promise<void> {
  await sql("update users set photo_mime = null, photo_bytes = null where id = $1", [userId]);
}

export async function getProfilePhoto(userId: string): Promise<{ mime: string; bytes: Buffer } | null> {
  const rows = await sql<{ photo_mime: string | null; photo_bytes: Buffer | Uint8Array | null }>(
    "select photo_mime, photo_bytes from users where id = $1",
    [userId],
  );
  const row = rows[0];
  if (!row?.photo_mime || !row.photo_bytes) return null;
  return { mime: row.photo_mime, bytes: Buffer.from(row.photo_bytes) };
}

export async function canSeeProfilePhoto(viewerId: string, ownerId: string): Promise<boolean> {
  if (viewerId === ownerId) return true;
  const rows = await sql<{ ok: number }>(
    `select 1 as ok
     from trip_members mine
     join trip_members theirs on theirs.trip_id = mine.trip_id
     where mine.user_id = $1 and theirs.user_id = $2
     limit 1`,
    [viewerId, ownerId],
  );
  return Boolean(rows[0]);
}

export async function listProfileEmails(userId: string): Promise<ProfileEmail[]> {
  const rows = await sql<{ id: string; email: string; verified_at: string | null }>(
    "select id, email, verified_at::text from profile_emails where user_id = $1 order by created_at, id",
    [userId],
  );
  return rows.map((row) => ({ id: row.id, email: row.email, verified: Boolean(row.verified_at) }));
}

export async function addProfileEmail(
  userId: string,
  email: string,
): Promise<{ email: ProfileEmail; token: string | null }> {
  const next = email.trim().toLowerCase();
  const assigned = profileIdForAllowlistedEmail(next);
  if (assigned && assigned !== userId) throw Object.assign(new Error("Choose another forwarding address"), { status: 409 });
  const taken = await sql<{ id: string; user_id: string }>(
    "select id, user_id from profile_emails where lower(email) = $1",
    [next],
  );
  if (taken[0] && taken[0].user_id !== userId) {
    throw Object.assign(new Error("That email is already saved for someone else"), { status: 409 });
  }
  if (taken[0]) {
    const current = (await listProfileEmails(userId)).find((row) => row.id === taken[0]!.id);
    if (current?.verified) return { email: current, token: null };
    const token = newToken();
    const expires = new Date(Date.now() + VERIFY_MS).toISOString();
    await sql(
      "update profile_emails set verify_token_hash = $2, verify_expires_at = $3, verified_at = null where id = $1",
      [taken[0].id, sha256(token), expires],
    );
    return { email: { id: taken[0].id, email: next, verified: false }, token };
  }
  const count = await sql<{ n: string }>("select count(*)::text as n from profile_emails where user_id = $1", [userId]);
  if (Number(count[0]?.n ?? 0) >= EMAIL_CAP) {
    throw Object.assign(new Error("You can save up to 8 forwarding addresses"), { status: 429 });
  }
  const id = newId();
  const token = newToken();
  const expires = new Date(Date.now() + VERIFY_MS).toISOString();
  await sql(
    `insert into profile_emails (id, user_id, email, verify_token_hash, verify_expires_at)
     values ($1, $2, $3, $4, $5)`,
    [id, userId, next, sha256(token), expires],
  );
  return { email: { id, email: next, verified: false }, token };
}

export async function removeProfileEmail(userId: string, emailId: string): Promise<void> {
  const rows = await sql<{ id: string }>(
    "delete from profile_emails where id = $1 and user_id = $2 returning id",
    [emailId, userId],
  );
  if (!rows[0]) throw Object.assign(new Error("That address is not on your profile"), { status: 404 });
}

export async function confirmProfileEmail(token: string, userId: string): Promise<string> {
  const trimmed = token.trim();
  if (!trimmed) throw badRequest("That confirmation link is not valid");
  const rows = await sql<{ email: string }>(
    `update profile_emails
     set verified_at = now(), verify_token_hash = null, verify_expires_at = null
     where verify_token_hash = $1
       and verify_expires_at > now()
       and user_id = $2
     returning email`,
    [sha256(trimmed), userId],
  );
  const email = rows[0]?.email?.trim() ?? "";
  if (!email) throw Object.assign(new Error("That confirmation link is not valid"), { status: 404 });
  return email;
}

// A verified forwarding alias belongs to a single active account. Never
// route a newly allowlisted primary address to a different historical alias.
export async function findVerifiedEmailOwner(email: string, receivedAt = "", lock = false): Promise<Member | null> {
  // A provider retry can arrive after a different person verifies the address.
  const delivered = receivedAt ? new Date(receivedAt) : null;
  if (delivered && !Number.isFinite(delivered.getTime())) return null;
  const rows = await sql<{ id: string; name: string; auth_email: string }>(
    `select u.id, u.name, u.auth_email
     from profile_emails p join users u on u.id = p.user_id
     where lower(p.email) = $1 and p.verified_at is not null
       and ($2::timestamptz is null or p.verified_at <= $2)
       and u.profile_ready_at is not null and nullif(btrim(u.auth_sub),'') is not null and u.auth_email is not null
     ${lock ? "for share of p, u" : ""}`,
    [email, delivered?.toISOString() ?? null],
  );
  const row = rows[0];
  if (rows.length !== 1 || profileIdForAllowlistedEmail(row.auth_email) !== row.id) return null;
  const primaryOwner = profileIdForAllowlistedEmail(email);
  if (primaryOwner && primaryOwner !== row.id) return null;
  return { id: row.id, name: row.name };
}

export async function markProfilesReadyForTests(userId: string, sub: string): Promise<void> {
  await sql(
    "update users set grok_sub = $2, auth_sub = $2, profile_ready_at = coalesce(profile_ready_at, now()) where id = $1",
    [userId, sub],
  );
}

export async function createReadyTestProfile(name: string, sub: string): Promise<Member> {
  const trimmed = cleanName(name);
  const existing = await findUserByName(trimmed);
  if (existing) {
    await markProfilesReadyForTests(existing.id, sub);
    return { id: existing.id, name: existing.name };
  }
  const id = newId();
  await sql(
    "insert into users (id, name, grok_sub, auth_sub, profile_ready_at) values ($1, $2, $3, $3, now())",
    [id, trimmed, sub],
  );
  return { id, name: trimmed };
}
