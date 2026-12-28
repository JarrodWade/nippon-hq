import type { Member, Trip, TripCreate } from "./contract";
import { sql, transaction } from "./db";
import { lockPlanChanges } from "./changes";
import { revokeReservationAccess } from "./bookings";
import { traveling } from "./flight-people";
import { journeyRange } from "./journey-range";
import { destination } from "./destination";
import { newId } from "./ids";

export type TripSummary = Trip & {
  id: string;
  role: "owner" | "member";
};

export type TripCardMember = {
  id: string;
  name: string;
  photoUrl: string | null;
  role: "owner" | "member";
};

export type TripCardSummary = TripSummary & {
  ownerName?: string;
  memberCount?: number;
  members?: TripCardMember[];
  cityNames?: string[];
  dayCount?: number;
  waitingDocCount?: number;
  readingDocCount?: number;
  readyDocCount?: number;
  backlogCount?: number;
};

export type TripMembership = {
  tripId: string;
  userId: string;
  role: "owner" | "member";
};

function badRequest(message: string): Error {
  return Object.assign(new Error(message), { status: 400 });
}

export async function listTripsForUser(userId: string): Promise<TripSummary[]> {
  return sql<TripSummary>(
    `select t.id, t.name, t.destination_country as "destinationCountry", t.transport_mode as "transportMode", t.currency, t.window_note as "windowNote", t.month, t.start_date as "startDate", t.end_date as "endDate", m.role
     from trips t
     join trip_members m on m.trip_id = t.id
     where m.user_id = $1 and t.deleted_at is null
     order by t.created_at, t.id`,
    [userId],
  );
}

export async function listTripCardsForUser(userId: string): Promise<TripCardSummary[]> {
  const trips = await listTripsForUser(userId);
  if (trips.length === 0) return [];
  const ids = trips.map((trip) => trip.id);
  const [members, cities, events, docCounts] = await Promise.all([
    sql<{ tripId: string; id: string; name: string; role: "owner" | "member"; photoUrl: string | null }>(
      `select m.trip_id as "tripId", u.id, u.name, m.role,
              case when u.photo_mime is not null then '/api/profile-photos/' || u.id else null end as "photoUrl"
       from trip_members m
       join users u on u.id = m.user_id
       where m.trip_id = any($1::text[])
       order by case when m.role = 'owner' then 0 else 1 end, u.name`,
      [ids],
    ),
    sql<{ tripId: string; name: string; start: string | null; end: string | null }>(
      `select trip_id as "tripId", name, start_date::text as start,
              (start_date + greatest(0, day_count - 1))::text as "end"
       from cities
       where trip_id = any($1::text[]) and deleted_at is null
       order by start_date nulls last, sort_order, created_at, id`,
      [ids],
    ),
    sql<{ tripId: string; start: string | null; end: string | null; activity: boolean; travelers: string | null; participantIds: string[] | null }>(
      `select i.trip_id as "tripId", coalesce(i.scheduled_date,
          case when i.day <= c.day_count then c.start_date + (i.day - 1) end)::text as start,
          null::text as "end", true as activity, null::text as travelers,
          case when i.category='travel' then i.booking_data->'participantIds' end as "participantIds"
       from ideas i left join cities c on c.id = i.city_id
       where i.trip_id = any($1::text[]) and i.deleted_at is null and c.deleted_at is null
       union all
       select s.trip_id, s.check_in::text, s.check_out::text, false, null, s.booking_data->'participantIds'
       from stays s left join cities c on c.id = s.city_id
       where s.trip_id = any($1::text[]) and s.deleted_at is null and c.deleted_at is null
       union all
       select trip_id, left(trim(depart_at),10), left(trim(arrive_at),10), false, travelers, booking_data->'participantIds'
       from flights where trip_id = any($1::text[]) and deleted_at is null
       union all
       select trip_id, ride_date::text, coalesce(arrive_date, ride_date +
           case when arrive_time < depart_time then 1 else 0 end)::text, false, travelers, booking_data->'participantIds'
       from trains where trip_id = any($1::text[]) and deleted_at is null`,
      [ids],
    ),
    sql<{ tripId: string; waitingDocCount: number; readingDocCount: number; readyDocCount: number }>(
      `select trip_id as "tripId",
              count(*)::int as "waitingDocCount",
              (count(*) filter (where extraction_status in ('idle', 'queued', 'reading')))::int as "readingDocCount",
              (count(*) filter (where extraction_status in ('ready', 'needs_attention')))::int as "readyDocCount"
       from trip_documents
       where trip_id = any($1::text[]) and deleted_at is null and status = 'waiting' and created_by=$2
       group by trip_id`,
      [ids, userId],
    ),
  ]);

  const docsByTrip = new Map<string, { waitingDocCount: number; readingDocCount: number; readyDocCount: number }>();
  for (const row of docCounts) {
    docsByTrip.set(row.tripId, {
      waitingDocCount: Number(row.waitingDocCount) || 0,
      readingDocCount: Number(row.readingDocCount) || 0,
      readyDocCount: Number(row.readyDocCount) || 0,
    });
  }

  const membersByTrip = new Map<string, TripCardMember[]>();
  for (const row of members) {
    const list = membersByTrip.get(row.tripId) ?? [];
    list.push({ id: row.id, name: row.name, photoUrl: row.photoUrl, role: row.role });
    membersByTrip.set(row.tripId, list);
  }

  return trips.map((trip) => {
    const tripMembers = membersByTrip.get(trip.id) ?? [];
    const owner = tripMembers.find((m) => m.role === "owner") ?? tripMembers[0];
    const docInfo = docsByTrip.get(trip.id);
    const stops = cities.filter(c => c.tripId === trip.id);
    const viewer = { me: tripMembers.find(m => m.id === userId) ?? null, members: tripMembers };
    // Explicit Everyone clears the legacy label. An absent roster keeps name matching.
    const items = events.filter(e => e.tripId === trip.id &&
      traveling(e.travelers ?? "", viewer, e.participantIds ?? undefined));
    const span = journeyRange(trip, items.flatMap(e => [e.start, e.end]), stops.flatMap(c => [c.start, c.end]));
    return {
      ...trip,
      ownerName: owner?.name,
      memberCount: tripMembers.length,
      members: tripMembers,
      waitingDocCount: docInfo?.waitingDocCount ?? 0,
      readingDocCount: docInfo?.readingDocCount ?? 0,
      readyDocCount: docInfo?.readyDocCount ?? 0,
      cityNames: stops.map(c => c.name.trim()).filter(Boolean),
      ...span,
      backlogCount: items.filter(e => e.activity && !e.start).length,
    };
  });
}

export async function getTripMembership(tripId: string, userId: string): Promise<TripMembership | null> {
  const rows = await sql<TripMembership>(
    `select m.trip_id as "tripId", m.user_id as "userId", m.role
     from trip_members m
     join trips t on t.id = m.trip_id
     where m.trip_id = $1 and m.user_id = $2 and t.deleted_at is null`,
    [tripId, userId],
  );
  return rows[0] ?? null;
}

export async function listTripMembers(tripId: string): Promise<(Member & { role: "owner" | "member"; photoUrl?: string | null })[]> {
  return sql<Member & { role: "owner" | "member"; photoUrl?: string | null }>(
    `select u.id, u.name, m.role,
            case when u.photo_mime is not null then '/api/profile-photos/' || u.id else null end as "photoUrl"
     from trip_members m
     join users u on u.id = m.user_id
     where m.trip_id = $1
     order by u.name`,
    [tripId],
  );
}

export async function createTrip(
  owner: Member,
  input: TripCreate,
): Promise<TripSummary> {
  const name = input.name.trim();
  if (!name) throw badRequest("Trip name is required");
  if (name.length > 80) throw badRequest("Trip name is too long");
  const { startDate = null, endDate = null } = input;
  const month = startDate ? Number(startDate.slice(5, 7)) : input.month ?? null;
  if (month !== null && (month < 1 || month > 12)) throw badRequest("Month must be 1 to 12");
  const owned = await sql<{ n: string }>(
    "select count(*)::text as n from trips where owner_id = $1 and deleted_at is null",
    [owner.id],
  );
  if (Number(owned[0]?.n ?? 0) >= 8) {
    throw Object.assign(new Error("You already have as many trips as this app allows"), { status: 429 });
  }
  const id = newId();
  const settings = destination(input);
  await transaction(async (q) => {
    await q("insert into trips (id, name, window_note, month, owner_id, start_date, end_date, destination_country, transport_mode, currency) values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)", [
      id,
      name,
      input.windowNote?.trim() ?? "",
      month,
      owner.id,
      startDate,
      endDate, settings.destinationCountry, settings.transportMode, settings.currency,
    ]);
    await q("insert into trip_members (trip_id, user_id, role) values ($1, $2, 'owner')", [id, owner.id]);
  });
  return { id, name, ...settings, windowNote: input.windowNote?.trim() ?? "", month, startDate, endDate, role: "owner" };
}

export async function addTripMember(tripId: string, userId: string, role: "owner" | "member" = "member"): Promise<void> {
  await sql(
    `insert into trip_members (trip_id, user_id, role) values ($1, $2, $3)
     on conflict (trip_id, user_id) do nothing`,
    [tripId, userId, role],
  );
}

export async function removeTripMember(tripId: string, userId: string): Promise<void> {
  await transaction(async (q) => {
    await lockPlanChanges();
    const [trip] = await q<{ owner_id: string }>(
      "select owner_id from trips where id = $1 and deleted_at is null for update", [tripId],
    );
    if (!trip) throw Object.assign(new Error("Trip not found"), { status: 404 });
    if (trip.owner_id === userId) throw badRequest("The owner stays on the trip");
    // Links are reusable and not addressed to a particular person. Revoke all
    // outstanding links before removal, serializing with redemption on the trip.
    const target = await getTripMembership(tripId, userId);
    if (!target) return;
    await q("update invites set revoked_at = now() where trip_id = $1 and revoked_at is null", [tripId]);
    // Joining through a reusable link must not leave an older direct invite usable after removal.
    await q("delete from friend_trip_invites where trip_id = $1 and recipient = $2", [tripId, userId]);
    await revokeReservationAccess(q, tripId, userId);
    await q("delete from trip_members where trip_id = $1 and user_id = $2", [tripId, userId]);
  });
}

export async function deleteTrip(tripId: string, ownerId: string): Promise<void> {
  const membership = await getTripMembership(tripId, ownerId);
  if (!membership) throw Object.assign(new Error("Trip not found"), { status: 404 });
  if (membership.role !== "owner") {
    throw Object.assign(new Error("Only the owner can delete a trip"), { status: 403 });
  }
  await transaction(async (q) => {
    await q("update trips set deleted_at = now() where id = $1 and deleted_at is null", [tripId]);
    await q("delete from friend_trip_invites where trip_id = $1", [tripId]);
    await q("update invites set revoked_at = now() where trip_id = $1 and revoked_at is null", [tripId]);
  });
}
