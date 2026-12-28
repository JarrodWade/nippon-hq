import { timingSafeEqual } from "node:crypto";
import { clerkClient } from "@clerk/nextjs/server";
import * as webpush from "web-push";
import { profileIdForAllowlistedEmail } from "@/lib/allowlist";
import { participates } from "@/lib/flight-people";
import { listTripMembers } from "@/lib/trips";
import { sha256 } from "@/lib/auth";
import { sql } from "@/lib/db";
import { json } from "@/lib/http";
import { pushConfig, reminderTime, subscription, type Booking } from "@/lib/reminders";

type Device = {
  id: string; endpoint: string; user_id: string; session_id: string; auth_sub: string;
  auth_email: string; p256dh: string; auth: string;
};

async function stillActive(device: Device) {
  if (!device.auth_email || profileIdForAllowlistedEmail(device.auth_email) !== device.user_id) return false;
  try {
    const session = await (await clerkClient()).sessions.getSession(device.session_id);
    return session.status === "active" && session.userId === device.auth_sub;
  } catch (err) {
    if ((err as { status?: number })?.status === 404) return false;
    throw err;
  }
}

async function dispatch(config: NonNullable<ReturnType<typeof pushConfig>>) {
  await sql(`delete from departure_reminders where expires_at<=now()
    or trip_id in (select id from trips where deleted_at is not null)`);
  await sql(`delete from reminder_devices d where public_key<>$1 or not exists
    (select 1 from departure_reminders r where r.endpoint=d.endpoint)`, [config.publicKey]);

  // Only read nearby local dates for trips with opt-ins. No booking details in the payload.
  const bookings = await sql<Booking & { trip_id: string; travelers: string; participant_ids: string[] | null }>(
    `with opted as (select distinct trip_id from departure_reminders)
     select 'flight' as kind,id,trip_id,from_place as origin,depart_at as local,travelers,booking_data->'participantIds' as participant_ids
       from flights join opted using(trip_id) where deleted_at is null
       and left(depart_at,10) between $1 and $2
     union all
     select 'train',id,trip_id,origin,ride_date::text || 'T' || depart_time,travelers,booking_data->'participantIds'
       from trains join opted using(trip_id) where deleted_at is null
       and ride_date::text between $1 and $2`,
    [-1,1].map(n => new Date(Date.now()+n*86400000).toISOString().slice(0,10)));
  let accepted = 0;
  let failed = 0;
  for (const booking of bookings) {
    const due = reminderTime(booking);
    if (due === null || due > Date.now() || Date.now()-due >= 15*60000) continue;
    const event = sha256(JSON.stringify([booking.kind, booking.id, due]));
    const devices = await sql<Device>(
      `select r.id,d.*,u.auth_sub,u.auth_email from departure_reminders r
       join reminder_devices d using(endpoint,user_id) join users u on u.id=r.user_id
       join trip_members m on m.trip_id=r.trip_id and m.user_id=r.user_id
       join trips t on t.id=r.trip_id where r.trip_id=$1 and r.expires_at>now()
       and t.deleted_at is null and u.profile_ready_at is not null`, [booking.trip_id]);
    const members = await listTripMembers(booking.trip_id);
    for (const device of devices) {
      const me = members.find(m => m.id === device.user_id);
      if (!me || !participates({ travelers: booking.travelers, participantIds: booking.participant_ids ?? undefined }, { me, members })) continue;
      const params = [device.id, event];
      const [claim] = await sql<{ attempts: number }>(
        `insert into reminder_attempts(reminder_id,event_key,retry_at)
         select id,$2,now()+interval '2 minutes' from departure_reminders where id=$1 and expires_at>now()
         on conflict(reminder_id,event_key) do update set attempts=reminder_attempts.attempts+1,
         retry_at=excluded.retry_at where reminder_attempts.retry_at<=now() and reminder_attempts.attempts<3
         returning attempts`, params);
      if (!claim) continue;
      const remove = () => sql("delete from reminder_devices where endpoint=$1 and session_id=$2",
        [device.endpoint, device.session_id]);
      const sub = subscription.safeParse({ endpoint: device.endpoint, keys: device });
      try {
        if (!sub.success || !await stillActive(device)) {
          await remove();
          continue;
        }
      } catch {
        failed++;
        continue;
      }
      // Membership or the booking can change during session verification.
      const table = booking.kind === "flight" ? "flights" : "trains";
      const [live] = await sql(`select 1 from departure_reminders r join trips t on t.id=r.trip_id
        join trip_members m on m.trip_id=r.trip_id and m.user_id=r.user_id
        join ${table} b on b.trip_id=r.trip_id and b.id=$2 and b.deleted_at is null
        where r.id=$1 and r.expires_at>now() and t.deleted_at is null
          and b.travelers is not distinct from $3
          and nullif(b.booking_data->'participantIds', 'null'::jsonb) is not distinct from $4::jsonb`,
        [device.id, booking.id, booking.travelers, booking.participant_ids ? JSON.stringify(booking.participant_ids) : null]);
      const TTL = Math.min(300, Math.floor((due + 15*60000 - Date.now())/1000));
      if (!live || TTL <= 0) continue;
      let retry: Date | null = null;
      try {
        const tag = sha256(device.id + event).slice(0,32);
        await webpush.sendNotification(sub.data, JSON.stringify({ tag }),
          { vapidDetails: config, TTL, topic: tag, timeout: 5000, urgency: "high" });
        accepted++;
      } catch (err) {
        failed++;
        const { statusCode, headers } = err as Partial<webpush.WebPushError>;
        if (statusCode === 404 || statusCode === 410) {
          await remove();
          continue;
        }
        if (!statusCode || statusCode === 408 || statusCode === 429 || statusCode >= 500) {
          const after = String(headers?.["retry-after"] ?? "");
          const until = /^\d+$/.test(after) ? Date.now()+Number(after)*1000 : Date.parse(after);
          retry = new Date(Math.min(due+15*60000, Math.max(until || 0, Date.now()+claim.attempts*60000)));
        }
      }
      await sql(`update reminder_attempts set retry_at=$3 where reminder_id=$1 and event_key=$2
        and attempts=$4`, [...params, retry, claim.attempts]);
    }
  }
  await sql(`insert into reminder_clock(checked_at,public_key) values(now(),$1)
    on conflict(singleton) do update set checked_at=now(),public_key=excluded.public_key`, [config.publicKey]);
  return { accepted, failed };
}

export async function GET(request: Request) {
  const config = pushConfig();
  if (!config || request.method !== "GET") return json({}, 404);
  const actual = Buffer.from(request.headers.get("authorization") ?? "");
  const expected = Buffer.from("Bearer " + process.env.CRON_SECRET);
  if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) return json({}, 401);
  try {
    return json(await dispatch(config));
  } catch {
    return json({}, 503);
  }
}
