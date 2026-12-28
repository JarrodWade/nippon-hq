import { createECDH, ECDH } from "node:crypto";
import { z } from "zod";
import { sql } from "./db";
import { airportTimeZone } from "./airports";
import { parseFlightPlace, zonedLocalToUtcMs } from "./flight-display";
import { stationFor } from "./japan-transit";
import { isClockTime } from "./train-display";

function publicPoint(value: string) {
  try {
    const point = Buffer.from(value, "base64url");
    return point.length === 65 && point[0] === 4 &&
      ECDH.convertKey(point, "prime256v1").toString("base64url") === value;
  } catch {
    return false;
  }
}

// Intentionally Apple-only. No arbitrary URLs, credentials, ports or redirects.
export const endpoint = z.string().max(1500).regex(/^https:\/\/web\.push\.apple\.com\/[A-Za-z0-9_-]+$/);
export const subscription = z.object({
  endpoint,
  expirationTime: z.number().int().positive().nullable().optional(),
  keys: z.object({
    p256dh: z.string().refine(publicPoint),
    auth: z.string().regex(/^[\w-]{22}$/).refine(v => Buffer.from(v, "base64url").toString("base64url") === v),
  }),
});

export function pushConfig() {
  const { REMINDERS_ENABLED, VAPID_PUBLIC_KEY: publicKey, VAPID_PRIVATE_KEY: privateKey,
    VAPID_SUBJECT: subject, CRON_SECRET: secret } = process.env;
  if (REMINDERS_ENABLED !== "1" || !secret || secret.length < 32 || !subject ||
      !/^mailto:[^\s@]+@[^\s@]+\.[^\s@]+$/.test(subject) || !publicKey || !privateKey ||
      !/^[\w-]{43}$/.test(privateKey)) return null;
  try {
    const pair = createECDH("prime256v1");
    pair.setPrivateKey(Buffer.from(privateKey, "base64url"));
    if (pair.getPublicKey().toString("base64url") !== publicKey) return null;
    return { publicKey, privateKey, subject };
  } catch {
    return null;
  }
}

export async function activeKey() {
  const key = pushConfig()?.publicKey;
  if (!key) return null;
  const [clock] = await sql("select 1 from reminder_clock where public_key=$1 and checked_at > now()-interval '5 minutes'", [key]);
  return clock ? key : null;
}

export type Booking = { kind: "flight" | "train"; id: string; origin: string; local: string };

// Flights use airport local time. Booked Japanese rail uses JST, like selectNextTransit.
export function reminderTime({ kind, origin, local }: Booking) {
  const match = /^(\d{4}-\d\d-\d\d)[T ](\d\d:\d\d)(?::00)?$/.exec(local);
  const zone = kind === "train" ? (stationFor(origin) ? "Asia/Tokyo" : undefined) : airportTimeZone(parseFlightPlace(origin).code);
  if (!match || !zone || !origin.trim() || !isClockTime(match[2])) return null;
  const [, date, time] = match;
  const instant = zonedLocalToUtcMs(date, time, zone);
  if (instant === null) return null;
  // Round trip to reject calendar overflow, spring gaps and repeated fall clocks.
  const fmt = new Intl.DateTimeFormat("sv-SE", { timeZone: zone, year: "numeric",
    month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
  const matches = (minutes: number) => fmt.format(instant + minutes * 60000) === date + " " + time;
  if (!matches(0) || [30,60,90,120].some(n => matches(n) || matches(-n))) return null;
  return instant - (kind === "flight" ? 180 : 45) * 60000;
}
