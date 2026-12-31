import { sql } from "./db";
import { sha256 } from "./auth";
import { currentTrip } from "./trip-context";
import type { WalletTicket } from "./wallet-ticket";

// Every read, including thumbnails and offline downloads, uses this scope.
// Never load the original bytes for the Wallet list or Offline essentials.
const visible = `t.trip_id=$1 and exists (
  select 1 from trip_members m join trips trip on trip.id=m.trip_id
  where m.trip_id=$1 and m.user_id=$2 and trip.deleted_at is null
) and (t.owner_id=$2 or exists (
  select 1 from wallet_ticket_viewers v where v.ticket_id=t.id and v.viewer_id=$2
))`;

export async function walletSummary() {
  const { tripId, user } = currentTrip();
  const rows = await sql<{ idea_id: string | null; revision: string }>(
    `select t.idea_id, t.revision from wallet_tickets t where ${visible} order by t.id`,
    [tripId, user.id],
  );
  return {
    walletIdeaIds: [...new Set(rows.flatMap(t => t.idea_id ? [t.idea_id] : []))],
    walletRevision: sha256(JSON.stringify(rows)),
  };
}

export function listWalletTickets(id?: string): Promise<WalletTicket[]> {
  const { tripId, user } = currentTrip();
  return sql<WalletTicket>(
    `select t.id, t.name, t.ticket_date::text as date, t.mime, t.url, t.idea_id as "ideaId",
       t.owner_id as "ownerId", t.revision,
       case when t.owner_id=$2 then t.document_id end as "documentId",
       case when t.owner_id=$2 then array(
         select viewer_id from wallet_ticket_viewers where ticket_id=t.id order by viewer_id
       ) else '{}'::text[] end as "viewerIds"
     from wallet_tickets t where ${visible} and ($3::uuid is null or t.id=$3)
     order by t.ticket_date nulls last, t.created_at, t.id`,
    [tripId, user.id, id ?? null],
  );
}

export async function ticketFile(id: string, preview: boolean) {
  const { tripId, user } = currentTrip();
  const [file] = await sql<{ mime: string; bytes: Uint8Array }>(
    `select ${preview ? "'image/jpeg' as mime, t.preview" : "t.mime, t.bytes"} as bytes
     from wallet_tickets t where ${visible} and t.id=$3 and ${preview ? "t.preview" : "t.bytes"} is not null`,
    [tripId, user.id, id],
  );
  return file;
}
