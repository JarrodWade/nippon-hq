import { auth } from "@clerk/nextjs/server";
import { z } from "zod";
import { sql, transaction } from "@/lib/db";
import { json, readJson, withSession, withTrip } from "@/lib/http";
import { currentTripId, currentUser } from "@/lib/trip-context";
import { activeKey, endpoint, subscription } from "@/lib/reminders";

const action = z.discriminatedUnion("action", [
  z.object({ action: z.literal("status"), endpoint: endpoint.nullable() }),
  z.object({ action: z.literal("off"), endpoint }),
  z.object({ action: z.literal("on"), subscription, publicKey: z.string() }),
]);

export function POST(request: Request) {
  return withTrip(request, { mutate: true }, async () => {
    const parsed = action.safeParse(await readJson(request, 4096));
    if (!parsed.success) return json({}, 400);
    const body = parsed.data;
    const user = currentUser().id;
    const trip = currentTripId();
    if (body.action === "off") {
      return transaction(async q => {
        const device = [body.endpoint, user];
        await q("select 1 from reminder_devices where endpoint=$1 and user_id=$2 for update", device);
        await q("delete from departure_reminders where endpoint=$1 and user_id=$2 and trip_id=$3",
          [...device, trip]);
        const removed = await q(`delete from reminder_devices where endpoint=$1 and user_id=$2
          and not exists(select 1 from departure_reminders where endpoint=$1) returning user_id`, device);
        return json({ enabled: false, unsubscribe: !!removed.length });
      });
    }
    const key = await activeKey();
    if (body.action === "status") {
      const [row] = body.endpoint ? await sql(
        `select expires_at from departure_reminders where endpoint=$1 and user_id=$2
          and trip_id=$3 and expires_at>now()`, [body.endpoint, user, trip]) : [];
      return json({ publicKey: key, enabled: !!row, expires: row?.expires_at });
    }
    const session = (await auth()).sessionId;
    if (!session || !key || body.publicKey !== key) return json({}, 409);
    const { endpoint: url, keys, expirationTime } = body.subscription;
    const expires = Math.min(expirationTime ?? Infinity, Date.now() + 90 * 86400000);
    if (expires <= Date.now()) return json({}, 400);
    return transaction(async q => {
      const [device] = await q(
        `insert into reminder_devices(endpoint,user_id,session_id,public_key,p256dh,auth)
         values($1,$2,$3,$4,$5,$6) on conflict(endpoint) do update set auth=excluded.auth
         where reminder_devices.user_id=excluded.user_id and reminder_devices.session_id=excluded.session_id
           and reminder_devices.public_key=excluded.public_key and reminder_devices.p256dh=excluded.p256dh
         returning user_id`, [url, user, session, key, keys.p256dh, keys.auth]);
      if (!device) return json({}, 409);
      await q(`insert into departure_reminders(endpoint,user_id,trip_id,expires_at)
        values($1,$2,$3,$4) on conflict(endpoint,trip_id) do update set expires_at=excluded.expires_at`,
        [url, user, trip, new Date(expires)]);
      return json({ enabled: true, expires: new Date(expires) });
    });
  });
}

// Sign-out also works after losing access to a trip or disabling delivery.
export function DELETE(request: Request) {
  return withSession(request, { mutate: true }, async ({ member }) => {
    const session = (await auth()).sessionId;
    if (session && member) await sql("delete from reminder_devices where session_id=$1 and user_id=$2", [session, member.id]);
    return json({});
  });
}
