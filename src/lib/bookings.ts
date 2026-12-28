import { reservationInputSchema, type Reservation, type ReservationInput, type TripDocument } from "./contract";
import { sql, type Query } from "./db";
import { firstImageId, parseDocuments } from "./documents";
import { newId } from "./ids";
import { currentTripId, currentUser } from "./trip-context";
import { assertShareableImages } from "./chat-images";

type Row = Record<string, unknown>;
type Stored = Omit<Reservation, "canManage" | "canView" | "originals"> & {
  compatibility?: boolean;
  url?: string | null; ticketUrl?: string | null; reservationUrl?: string | null;
};
type Data = { participantIds?: string[] | null; reservations: Stored[] };
export type BookingInput = { participantIds?: string[] | null; reservation?: ReservationInput };
export const privateColumns = new Set(["notes","confirmation","confirmation_url","documents","confirmation_image_id","url","reservation_url","ticket_url"]);
export function bookingRow(entity: string, row: Row) {
  return ["flight","train","stay"].includes(entity) || (entity === "idea" && row.category === "travel");
}
function fail(message: string, status = 400): never {
  throw Object.assign(new Error(message), { status });
}

function legacy(row: Row): Partial<Stored> {
  return {
    confirmation: row.confirmation as string | undefined,
    confirmationUrl: row.confirmation_url as string | null | undefined,
    documents: parseDocuments(row.documents, row.confirmation_image_id as string | null),
    notes: row.notes as string | undefined,
    url: row.url as string | null | undefined,
    ticketUrl: row.ticket_url as string | null | undefined,
    reservationUrl: row.reservation_url as string | null | undefined,
  };
}
function nonempty(value: unknown) {
  return Array.isArray(value) ? value.length > 0 : !!value;
}
function dataOf(row: Row): Data {
  const data = row.booking_data as (Data & {legacyOwner?:string}) | null;
  if (data?.reservations) return data;
  const old = legacy(row);
  if (!data?.legacyOwner || !Object.values(old).some(nonempty)) return { reservations: [] };
  return { reservations: [{ ...old, compatibility:true, bookerId: data.legacyOwner, id: String(row.id), revision: "legacy", riders: [] }] };
}
export function attachedFileIds(row: Row | null) {
  if (!row) return [];
  const documents = row.booking_data ? dataOf(row).reservations.flatMap(r => r.documents ?? []) : parseDocuments(row.documents);
  return [...new Set(documents.map(d => d.id))];
}

function canView(r: Stored, user: string) {
  return r.bookerId === user || !!r.holderIds?.includes(user) || !!r.grantIds?.includes(user);
}

// Whitelist public fields. Never spread stored metadata into the response.
export function projectBooking(row: Row) {
  const user = currentUser().id;
  const { participantIds, reservations } = dataOf(row);
  const visible: Reservation[] = reservations.map(r => {
    const { id, revision, riders, bookerId } = r;
    const canManage = user === bookerId;
    const result = { id, revision, riders, bookerId, canManage, canView: canView(r,user) };
    if (!result.canView) return result;
    return {
      ...result, notes: r.notes, confirmation: r.confirmation, confirmationUrl: r.confirmationUrl,
      documents: r.documents,
      ...(canManage ? { holderIds: r.holderIds ?? [], grantIds: r.grantIds ?? [] } : {}),
    };
  });
  const first = reservations.find(r => r.bookerId === user) ?? reservations.find(r => canView(r,user));
  const documents = first?.documents ?? [];
  return {
    participantIds, reservations: visible, canDelete: visible.every(r => r.canManage),
    confirmation: first?.confirmation ?? "", confirmationUrl: first?.confirmationUrl ?? null,
    documents, confirmationImageId: firstImageId(documents), notes: first?.notes ?? "",
    url: first?.url ?? null, ticketUrl: first?.ticketUrl ?? null, reservationUrl: first?.reservationUrl ?? null,
  };
}

function unique(ids: string[], members: Map<string,string>) {
  if (ids.some(id => !members.has(id)) || new Set(ids).size !== ids.length)
    fail("Choose current trip members once each.");
}

async function writeReservation(q: Query, data: Data, input: ReservationInput, members: Map<string,string>) {
  const parsed = reservationInputSchema.parse(input);
  const user = currentUser().id;
  const current = data.reservations.find(r => r.id === parsed.id);
  if (parsed.id && current?.bookerId !== user) fail("Only the booker can edit this reservation.",403);
  if (parsed.revision !== current?.revision) fail("This reservation changed. Reopen it before saving.",409);
  const next: Stored = {
    ...current, ...parsed, compatibility:false, id: current?.id ?? newId(), bookerId: user, revision: newId(),
  };
  // Leaving a trip revokes access, but it must not strand the remaining
  // booker or silently discard a former passenger's seat on the ticket.
  const known = new Map(members);
  for (const old of current?.riders ?? []) known.set(old.memberId, "");
  unique(next.riders.map(r => r.memberId), known);
  unique(next.holderIds ?? [], members);
  unique(next.grantIds ?? [], members);
  if (next.holderIds?.some(id => !next.riders.some(r => r.memberId === id)))
    fail("Choose ticket holders from this reservation’s passengers.");
  if (next.documents) {
    next.documents = parseDocuments(next.documents);
    await assertShareableImages(q, {documents: next.documents}, "booking");
  }
  if (current) data.reservations[data.reservations.indexOf(current)] = next;
  else {
    if (data.reservations.length >= 100) fail("Too many reservations on this service.");
    data.reservations.push(next);
  }
}

/** Runs inside the serialized plan transaction, including imports and history.
 * Public edits have no authority to replace, replay or delegate private data. */
export async function prepareBooking(q: Query, entity: string, before: Row | null, patch: Row, input: BookingInput, via: string) {
  const old = before && bookingRow(entity,before);
  const active = bookingRow(entity,{ category: patch.category ?? before?.category });
  const history = via === "undo" || via === "restore";
  if (!active && !old) {
    if (input.reservation || input.participantIds !== undefined || patch.booking_data) fail("Choose a transport item first.");
    return;
  }
  const data = structuredClone(dataOf(before ?? {}));
  const user = currentUser().id;
  if (old && !active) {
    if (data.reservations.length) fail("A booked transport item must stay in Travel.");
    patch.booking_data = null;
    return;
  }
  if (patch.deleted_at !== undefined && patch.deleted_at !== before?.deleted_at &&
      data.reservations.some(r => r.bookerId !== user)) fail("Another traveler has a reservation here.",403);
  if (history) {
    // Restore schedules and rosters only. Even forced undo cannot resurrect a
    // previous grant or roll another passenger's ticket back to an older copy.
    for (const key of privateColumns) delete patch[key];
    if ("booking_data" in patch) {
      const prior = dataOf(patch);
      patch.booking_data = { ...data, participantIds: prior.participantIds };
    }
    return;
  }
  const hasPrivate = [...privateColumns].some(k => patch[k] !== undefined && (before || nonempty(patch[k])));
  if (input.reservation && hasPrivate) fail("Keep ticket details in one reservation.");
  if (via === "assistant" && (input.reservation || input.participantIds !== undefined)) fail("Edit reservations in the trip editor.",403);
  if (!before && !patch.travelers && input.participantIds === undefined) {
    const personal = entity === "flight" && !("travelers" in input);
    input = { ...input, participantIds:personal ? [user] : null };
  }
  if (before && !old && [...privateColumns].some(k => nonempty(before[k])))
    fail("Remove existing links, notes and files before converting this activity to travel.");
  const legacyRoster = before && data.participantIds !== undefined && input.participantIds === undefined &&
    typeof patch.travelers === "string" && patch.travelers !== before.travelers;
  if (before && !legacyRoster && !hasPrivate && !input.reservation && input.participantIds === undefined) {
    return;
  }
  const rows = await q<{id:string; name:string}>(
    "select u.id,u.name from trip_members m join users u on u.id=m.user_id where m.trip_id=$1 for share of m", [currentTripId()]);
  const members = new Map(rows.map(m => [m.id,m.name]));
  if (!members.has(user)) fail("Trip membership required.",403);
  if (legacyRoster) {
    // Older editors submit a comma-separated roster. Accept only exact,
    // unique member names once a service uses stable identities.
    const names = String(patch.travelers).split(",").map(n => n.trim()).filter(Boolean);
    const ids = names.map(name => {
      const matches = rows.filter(m => m.name.toLowerCase() === name.toLowerCase());
      if (matches.length !== 1) fail("Choose travelers in the booking editor.");
      return matches[0].id;
    });
    input = { ...input, participantIds: ids.length ? ids : null };
  }
  if (input.participantIds !== undefined) {
    if (input.participantIds) {
      if (!input.participantIds.length) fail("Choose at least one traveler.");
      unique(input.participantIds,members);
    }
    data.participantIds = input.participantIds;
    if (entity === "flight" || entity === "train")
      patch.travelers = input.participantIds?.map(id => members.get(id)).join(", ") ?? "";
  } else if (data.participantIds !== undefined) delete patch.travelers;
  if (input.reservation) await writeReservation(q,data,input.reservation,members);
  else if (hasPrivate) {
    // Compatibility for old clients. Never choose among several tickets.
    const existing = data.reservations[0];
    if (existing && (!existing.compatibility || existing.bookerId !== user || data.reservations.length > 1 || via === "assistant"))
      fail("Open the reservation to edit its private details.",403);
    const fields = legacy(patch);
    const next: Stored = {
      ...existing, compatibility:true, riders: existing?.riders ?? [], bookerId:user, id:existing?.id ?? newId(), revision:newId(),
    };
    if (patch.documents === undefined && patch.confirmation_image_id === undefined) delete fields.documents;
    Object.assign(next,Object.fromEntries(Object.entries(fields).filter(([,v]) => v !== undefined)));
    if (fields.documents) await assertShareableImages(q,{documents:fields.documents},"booking");
    data.reservations = [next];
  }
  for (const key of privateColumns) delete patch[key];
  patch.booking_data = data;
}

export async function revokeReservationAccess(q: Query, tripId: string, member: string) {
  for (const table of ["flights","trains","stays","ideas"]) {
    const rows = await q<{id:string; booking_data:Data}>(
      `select id,booking_data from ${table} where trip_id=$1 and booking_data ? 'reservations' for update`,[tripId]);
    for (const {id,booking_data: data} of rows) {
      let changed = false;
      for (const r of data.reservations) {
        if (!r.grantIds?.includes(member) && !r.holderIds?.includes(member)) continue;
        r.grantIds = r.grantIds?.filter(id => id !== member);
        r.holderIds = r.holderIds?.filter(id => id !== member);
        r.revision = newId();
        changed = true;
      }
      if (changed) await q(`update ${table} set booking_data=$3::jsonb where trip_id=$1 and id=$2`,[tripId,id,JSON.stringify(data)]);
    }
  }
}

// Join originals only after permission projection. A mixed document is never
// part of the reservation's shareable documents, even when a viewer is granted.
export async function withOriginals<T extends {id:string; documents:TripDocument[]; reservations?:Reservation[]}>(
  kind:string, rows:T[],
): Promise<T[]> {
  if (!rows.length) return rows;
  // Pre-upgrade raw document columns can also name a private source or
  // a ticket copied to an activity. Filter both names and ids before sending.
  const ids = [...new Set(rows.flatMap(row=>[...row.documents,...(row.reservations ?? []).flatMap(r=>r.documents ?? [])].map(d=>d.id)))];
  if (ids.length) {
    const files = await sql<{id:string; file_scope:string}>(
      "select id,file_scope from images where trip_id=$1 and id=any($2::text[]) and not private_chat",
      [currentTripId(),ids]);
    const domains = new Map(files.map(f=>[f.id,f.file_scope]));
    for (const row of rows) {
      const domain = row.reservations ? "booking" : "shared";
      row.documents = row.documents.filter(d=>domains.get(d.id)===domain);
      if ("confirmationImageId" in row) row.confirmationImageId = firstImageId(row.documents);
      for (const ticket of row.reservations ?? []) {
        if (ticket.documents) ticket.documents = ticket.documents.filter(d=>
          domains.get(d.id)==="booking");
      }
    }
  }
  const files = await sql<TripDocument & {target:string; reservation:string|null}>(
    `select d.image_id as id,d.name,d.mime,t->>'id' as target,t->>'reservationId' as reservation
     from trip_documents d cross join lateral jsonb_array_elements(d.attachment_targets) t
     where d.trip_id=$1 and d.created_by=$2 and d.deleted_at is null and d.image_id is not null
       and t->>'kind'=$3 and t->>'id'=any($4::text[]) order by d.created_at`,
    [currentTripId(), currentUser().id,kind,rows.map(r=>r.id)]);
  for (const {target,reservation,id,name,mime} of files) {
    const row = rows.find(r=>r.id===target);
    if (!row) continue;
    const r = row.reservations?.find(r=>r.id===reservation && r.canManage);
    if (r) r.originals = parseDocuments([...(r.originals ?? []),{id,name,mime}]);
    if (row.documents.length < 30 && !row.documents.some(d=>d.id===id))
      row.documents = [...row.documents,{id,name,mime,original:true}];
  }
  return rows;
}
