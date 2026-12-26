import { z } from "zod";
import { sql } from "@/lib/db";
import { error, json, readJson, withTrip } from "@/lib/http";
import { currentTripId, currentUser } from "@/lib/trip-context";

const observations = z.array(z.strictObject({
  id: z.uuid(),
  surface: z.enum(["review", "folder", "idea", "stay", "flight", "train"]),
  kind: z.enum(["hotel", "idea", "flight", "train", "stay", "activity"]).optional(),
  index: z.number().int().min(0).max(1000).optional(),
})).min(1).max(50);

export async function POST(request: Request) {
  return withTrip(request, { mutate: true }, async () => {
    const parsed = observations.safeParse(await readJson(request, 8192));
    if (!parsed.success) return error("Invalid observation", 400);
    // A mount is a client claim. Resolve its provenance on the server, without
    // revealing which IDs matched or allowing the client to specify a trace.
    await sql(
      `with seen as (
         select * from jsonb_to_recordset($1::jsonb) as s(id text, surface text, kind text, index int)
       )
       insert into document_audit(trip_id, trace_id, document_id, actor_id, event, target_kind, target_id, details)
       select distinct a.trip_id, a.trace_id, a.document_id, $3::text, 'client_rendered',
         a.target_kind, a.target_id, jsonb_strip_nulls(jsonb_build_object(
           'surface', s.surface, 'kind', s.kind, 'index', s.index))
       from seen s join document_audit a on a.trip_id=$2 and (
         (s.surface in ('review','folder') and a.event='uploaded' and a.document_id=s.id)
         or ((a.event in ('created','reused','attached') or
           (a.event='file_attached' and not exists (
             select 1 from document_audit d where d.trip_id=a.trip_id and d.target_kind=a.target_kind
               and d.target_id=a.target_id and d.file_id=a.file_id and d.event='file_detached' and d.seq>a.seq
           ))) and a.target_kind=s.surface and a.target_id=s.id)
       )`,
      [JSON.stringify(parsed.data), currentTripId(), currentUser().id],
    );
    return json({ ok: true });
  });
}
