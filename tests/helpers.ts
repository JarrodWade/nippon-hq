import { MAY_TRIP_ID } from "../src/lib/trip-context";
import { ALLOWED_EMAILS } from "../src/lib/allowlist";
import { createReadyTestProfile, markProfilesReadyForTests } from "../src/lib/profile";
import { randomBytes, scryptSync } from "node:crypto";
import { sql } from "../src/lib/db";

export const TEST_PASSWORD = "throwaway-gate-password";
export const TEST_PIN = "13572468";
export const TEST_TRIP = MAY_TRIP_ID;

// Only fixtures still need a historical PIN hash.
const KEY_LEN = 32;
export function hashPin(pin: string): string {
  const salt = randomBytes(16).toString("hex");
  const hash = scryptSync(pin, salt, KEY_LEN).toString("hex");
  return `${salt}:${hash}`;
}

const SEED: Record<string, { id: string; sub: string; email: string }> = {
  Jarrod: { id: "m-jarrod", sub: "user:test-jarrod", email: ALLOWED_EMAILS[0] },
  Joel: { id: "m-joel", sub: "user:test-joel", email: ALLOWED_EMAILS[1] },
  Robby: { id: "m-robby", sub: "user:test-robby", email: ALLOWED_EMAILS[2] },
  Sam: { id: "m-sam", sub: "user:test-sam", email: ALLOWED_EMAILS[3] },
};

export function mutateHeaders(cookie?: string, tripId = TEST_TRIP): HeadersInit {
  return {
    "content-type": "application/json",
    "sec-fetch-site": "same-origin",
    "x-nippon-trip": tripId,
    ...(cookie ? { cookie } : {}),
  };
}

export function readHeaders(cookie?: string, tripId = TEST_TRIP): HeadersInit {
  return {
    "x-nippon-trip": tripId,
    ...(cookie ? { cookie } : {}),
  };
}

export function cookieFrom(response: Response): string {
  const raw = response.headers.get("set-cookie") ?? "";
  return raw.split(";")[0] ?? "";
}

export async function openTestSession(name = "Jarrod", pin = TEST_PIN): Promise<string> {
  const seed = SEED[name];
  if (seed) {
    await sql("update users set pin_hash = coalesce(pin_hash, $2) where id = $1", [seed.id, hashPin(pin)]);
    await markProfilesReadyForTests(seed.id, seed.sub);
    return `nhq_test_sub=${seed.sub}; nhq_test_email=${seed.email}`;
  }
  return (await registerTestUser(name)).cookie;
}

export async function registerTestUser(name: string): Promise<{ cookie: string; id: string }> {
  const sub = `user:test-${name.trim().toLowerCase().replace(/[^a-z0-9]+/g, "-")}`;
  const user = await createReadyTestProfile(name, sub);
  return { cookie: `nhq_test_sub=${sub}`, id: user.id };
}

export function strangerCookie(sub = "user:test-stranger"): string {
  return `nhq_test_sub=${sub}; nhq_test_email=stranger@example.com`;
}
