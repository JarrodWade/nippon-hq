import type { Member } from "./contract";
import { sql } from "./db";
import { newId, newToken } from "./ids";
import { sha256 } from "./auth";
import { isPin, pinMatches } from "./pins";
import { assertImage } from "./photos";
import { isTemperatureUnit, parseTemperatureUnit, type TemperatureUnit } from "./temperature";
import { findUserByName } from "./users";
import { OPTIONAL_PROFILE, profileIdForAllowlistedEmail } from "./allowlist";

const EMAIL_CAP = 8;
const VERIFY_MS = 24 * 60 * 60 * 1000;

export type Profile = Member & {
  grokSub: string | null;
  grokEmail: string | null;
  authSub: string | null;
  authEmail: string | null;
  ready: boolean;
  hasPhoto: boolean;
  temperatureUnit: TemperatureUnit;
};

export type ProfileEmail = {
  id: string;
  email: string;
  verified: boolean;
};

export type UnboundProfile = {
  id: string;
  name: string;
  needsPin: boolean;
};

function badRequest(message: string): Error {
  return Object.assign(new Error(message), { status: 400 });
}

function asProfile(row: {
  id: string;
  name: string;
  grok_sub: string | null;
  grok_email: string | null;
  auth_sub: string | null;
  auth_email: string | null;
  profile_ready_at: string | null;
  photo_mime: string | null;
  temperature_unit: string | null;
}): Profile {
  return {
    id: row.id,
    name: row.name,
    grokSub: row.grok_sub,
    grokEmail: row.grok_email,
    authSub: row.auth_sub,
    authEmail: row.auth_email,
    ready: Boolean(row.profile_ready_at),
    hasPhoto: Boolean(row.photo_mime),
    temperatureUnit: parseTemperatureUnit(row.temperature_unit),
  };
}

const PROFILE_SELECT = `id, name, grok_sub, grok_email, auth_sub, auth_email, profile_ready_at::text, photo_mime, temperature_unit`;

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
};

export async function getProfileBySub(sub: string, verifiedEmail?: string): Promise<Profile | null> {
  const rows = await sql<ProfileRow>(
    `select ${PROFILE_SELECT} from users where auth_sub = $1 or grok_sub = $1`,
    [sub],
  );
  if (rows.length > 1 || (rows[0] && verifiedEmail && profileIdForAllowlistedEmail(verifiedEmail) !== rows[0].id)) {
    throw Object.assign(new Error("Closed"), { status: 403 });
  }
  return rows[0] ? asProfile(rows[0]) : null;
}

export async function getProfile(id: string): Promise<Profile | null> {
  const rows = await sql<ProfileRow>(`select ${PROFILE_SELECT} from users where id = $1`, [id]);
  return rows[0] ? asProfile(rows[0]) : null;
}

export async function listUnboundProfiles(email = ""): Promise<UnboundProfile[]> {
  const profileId = profileIdForAllowlistedEmail(email);
  if (!profileId) return [];
  const rows = await sql<{ id: string; name: string; pin_hash: string | null }>(
    "select id, name, pin_hash from users where id = $1 and auth_sub is null",
    [profileId],
  );
  return rows.map((row) => ({ id: row.id, name: row.name, needsPin: Boolean(row.pin_hash) }));
}

function cleanName(name: string): string {
  const trimmed = name.trim();
  if (!trimmed) throw badRequest("Name is required");
  if (trimmed.length > 40) throw badRequest("Name is too long");
  return trimmed;
}

export async function canSetUpFifthProfile(email: string): Promise<boolean> {
  return profileIdForAllowlistedEmail(email) === OPTIONAL_PROFILE && !(await getProfile(OPTIONAL_PROFILE));
}

export async function createProfileForSub(input: {
  sub: string;
  grokEmail: string;
  name: string;
}): Promise<Profile> {
  // Only the explicitly configured fifth slot can be created, once, by its
  // verified Clerk identity. No seeded trip or existing identity is inherited.
  if (!input.sub || !(await canSetUpFifthProfile(input.grokEmail)) || await getProfileBySub(input.sub)) {
    throw Object.assign(new Error("This app does not take new accounts"), { status: 403 });
  }
  const name = cleanName(input.name);
  const [created] = await sql<ProfileRow>(
    `insert into users (id, name, auth_sub, auth_email, grok_sub, grok_email, profile_ready_at)
       select $1, $2, $3, $4, $3, $4, now()
       where not exists (select 1 from users where lower(name) = lower($2))
       on conflict do nothing returning ${PROFILE_SELECT}`,
    [OPTIONAL_PROFILE, name, input.sub, input.grokEmail],
  );
  if (!created) throw Object.assign(new Error("That name or profile is already in use"), { status: 409 });
  return asProfile(created);
}

export async function bindProfileToSub(input: {
  sub: string;
  grokEmail: string;
  userId: string;
  pin?: string;
}): Promise<Profile> {
  const existing = await getProfileBySub(input.sub);
  if (existing) throw Object.assign(new Error("This account already has a Nippon HQ profile"), { status: 409 });
  const allowedId = profileIdForAllowlistedEmail(input.grokEmail);
  if (!allowedId || allowedId !== input.userId) {
    throw Object.assign(new Error("That profile is not yours to claim"), { status: 403 });
  }
  const rows = await sql<{ id: string; name: string; pin_hash: string | null; auth_sub: string | null }>(
    "select id, name, pin_hash, auth_sub from users where id = $1",
    [input.userId],
  );
  const row = rows[0];
  if (!row) throw Object.assign(new Error("Unknown profile"), { status: 404 });
  if (row.auth_sub) throw Object.assign(new Error("That profile is already bound"), { status: 409 });
  if (row.pin_hash) {
    if (!input.pin || !isPin(input.pin) || !pinMatches(input.pin, row.pin_hash)) {
      throw Object.assign(new Error("Enter that profile's 8-digit PIN to keep its trips"), { status: 401 });
    }
  }
  const email = input.grokEmail.trim() || null;
  const [bound] = await sql<ProfileRow>(
    `update users set auth_sub = $2, auth_email = $3, grok_sub = coalesce(grok_sub, $2), grok_email = coalesce(grok_email, $3)
     where id = $1 and auth_sub is null and pin_hash is not distinct from $4 returning ${PROFILE_SELECT}`,
    [row.id, input.sub, email, row.pin_hash],
  );
  if (!bound) throw Object.assign(new Error("That profile is already bound"), { status: 409 });
  return asProfile(bound);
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
  await sql("update users set name = $2, profile_ready_at = coalesce(profile_ready_at, now()) where id = $1", [userId, next]);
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

export async function findVerifiedEmailOwner(email: string): Promise<Member | null> {
  const rows = await sql<{ id: string; name: string }>(
    `select u.id, u.name
     from profile_emails p
     join users u on u.id = p.user_id
     where lower(p.email) = $1 and p.verified_at is not null`,
    [email],
  );
  return rows[0] ?? null;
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
