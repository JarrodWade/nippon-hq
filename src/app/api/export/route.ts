import { listFlights } from "@/lib/flights";
import { listTrains } from "@/lib/trains";
import { listIdeas, listStays } from "@/lib/plan";
import { sql } from "@/lib/db";
import { withTrip } from "@/lib/http";
import { currentTripId } from "@/lib/trip-context";

/** A copy of the open trip. Sessions, unlock attempts, chat, photos, and sign-in secrets stay out of it. */
export async function GET(request: Request) {
  return withTrip(request, {}, async () => {
    const tripId = currentTripId();
    const copy: Record<string, unknown> = { exportedAt: new Date().toISOString(), tripId };
    copy.trip = (await sql<{ row: unknown }>("select to_jsonb(t) as row from trips t where t.id = $1", [tripId])).map(
      (r) => r.row,
    );
    copy.members = (
      await sql<{ row: unknown }>(
        `select jsonb_build_object('id', u.id, 'name', u.name, 'created_at', u.created_at) as row
         from users u
         join trip_members m on m.user_id = u.id
         where m.trip_id = $1 order by u.id`,
        [tripId],
      )
    ).map((r) => r.row);
    for (const table of ["cities", "expenses", "change_sets"] as const) {
      copy[table] = (
        await sql<{ row: unknown }>(`select to_jsonb(t) as row from ${table} t where t.trip_id = $1 order by t.id`, [tripId])
      ).map((r) => r.row);
    }
    copy.idea_votes = (
      await sql<{ row: unknown }>(
        `select to_jsonb(v) as row from idea_votes v join ideas i on i.id = v.idea_id where i.trip_id = $1 order by v.id`,
        [tripId],
      )
    ).map((r) => r.row);
    // History snapshots include previous ticket grants and removed documents.
    // Export the same live projections the caller can see on screen.
    copy.flights = await listFlights();
    copy.trains = await listTrains();
    copy.stays = await listStays();
    copy.ideas = await listIdeas(null);
    copy.change_rows = [];
    return new Response(JSON.stringify(copy, null, 2), {
      headers: {
        "content-type": "application/json",
        "content-disposition": `attachment; filename="nippon-hq-${new Date().toISOString().slice(0, 10)}.json"`,
        "cache-control": "no-store",
      },
    });
  });
}
