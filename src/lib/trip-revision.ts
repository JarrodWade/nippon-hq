import { sha256 } from "./auth";
import { sql } from "./db";
import { currentTrip } from "./trip-context";

// Read before loading the response, so an edit during a slow load is observed
// on the next check. PostgreSQL xmin is only an equality hint for live rows.
// Never expose transaction IDs, unrelated mail, document content or credentials.
export async function tripRevision(): Promise<string> {
  const { tripId, user } = currentTrip();
  const [stamp] = await sql(
    `select
      (select max(id) from change_sets where trip_id=$1) as plan,
      (select string_agg(t.revision::text, ',' order by t.id) from wallet_tickets t where t.trip_id=$1 and
        (t.owner_id=$2 or exists (select 1 from wallet_ticket_viewers v where v.ticket_id=t.id and v.viewer_id=$2))) as tickets,
      (select string_agg(d.id || ':' || d.xmin::text, ',' order by d.id)
       from trip_documents d where d.trip_id=$1 and d.created_by=$2 and d.deleted_at is null) as docs,
      (select string_agg(u.id || ':' || u.xmin::text || ':' || m.xmin::text, ',' order by u.id)
       from trip_members m join users u on m.user_id=u.id where m.trip_id=$1) as people,
      (select string_agg(id, ',' order by id) from inbound_mail
       where status='pending' and owner_user_id=$2) as mail,
      (select string_agg(j.xmin::text, ',' order by j.day, j.from_key)
       from journey_estimates j where j.trip_id=$1 and j.user_id=$2) as estimates,
      (select c.xmin::text from trip_notes_connections c where c.trip_id=$1 and c.member_id=$2) as tracker,
      (select string_agg(e.id || ':' || e.xmin::text || ':' || coalesce((e.tracker_retry_at <= now())::text,''), ',' order by e.id)
       from expenses e where e.trip_id=$1) as bills`,
    [tripId, user.id],
  );
  return sha256(JSON.stringify([tripId, user.id, stamp]));
}
