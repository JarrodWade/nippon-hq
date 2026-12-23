import type { Member, Trip } from "./contract";
import { sql, transaction } from "./db";
import { newId } from "./ids";
import { MAY_TRIP_ID } from "./trip-context";

export type TripSummary = Trip & {
  id: string;
  role: "owner" | "member";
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
    `select t.id, t.name, t.window_note as "windowNote", t.month, m.role
     from trips t
     join trip_members m on m.trip_id = t.id
     where m.user_id = $1
     order by t.created_at, t.id`,
    [userId],
  );
}

export async function getTripMembership(tripId: string, userId: string): Promise<TripMembership | null> {
  const rows = await sql<TripMembership>(
    `select trip_id as "tripId", user_id as "userId", role
     from trip_members where trip_id = $1 and user_id = $2`,
    [tripId, userId],
  );
  return rows[0] ?? null;
}

export async function listTripMembers(tripId: string): Promise<(Member & { role: "owner" | "member" })[]> {
  return sql<Member & { role: "owner" | "member" }>(
    `select u.id, u.name, m.role
     from trip_members m
     join users u on u.id = m.user_id
     where m.trip_id = $1
     order by u.name`,
    [tripId],
  );
}

export async function createTrip(
  owner: Member,
  input: { name: string; windowNote?: string; month?: number | null },
): Promise<TripSummary> {
  const name = input.name.trim();
  if (!name) throw badRequest("Trip name is required");
  if (name.length > 80) throw badRequest("Trip name is too long");
  const month = input.month ?? null;
  if (month !== null && (month < 1 || month > 12)) throw badRequest("Month must be 1 to 12");
  const id = newId();
  await transaction(async (q) => {
    await q("insert into trips (id, name, window_note, month, owner_id) values ($1, $2, $3, $4, $5)", [
      id,
      name,
      input.windowNote?.trim() ?? "",
      month,
      owner.id,
    ]);
    await q("insert into trip_members (trip_id, user_id, role) values ($1, $2, 'owner')", [id, owner.id]);
    await q(
      `insert into chat_messages (id, trip_id, role, text, actions, is_demo)
       values ($1, $2, 'assistant', $3, '[]'::jsonb, false)`,
      [newId(), id, "Welcome to Nippon HQ. Ask about a city, add an idea, or send a receipt when you have one."],
    );
  });
  return { id, name, windowNote: input.windowNote?.trim() ?? "", month, role: "owner" };
}

export async function addTripMember(tripId: string, userId: string, role: "owner" | "member" = "member"): Promise<void> {
  await sql(
    `insert into trip_members (trip_id, user_id, role) values ($1, $2, $3)
     on conflict (trip_id, user_id) do nothing`,
    [tripId, userId, role],
  );
}

export async function removeTripMember(tripId: string, userId: string): Promise<void> {
  const trip = await sql<{ owner_id: string }>("select owner_id from trips where id = $1", [tripId]);
  if (!trip[0]) throw Object.assign(new Error("Trip not found"), { status: 404 });
  if (trip[0].owner_id === userId) throw badRequest("The owner stays on the trip");
  await sql("delete from trip_members where trip_id = $1 and user_id = $2", [tripId, userId]);
}

export async function mayTripId(): Promise<string> {
  const rows = await sql<{ id: string }>("select id from trips where id = $1", [MAY_TRIP_ID]);
  return rows[0]?.id ?? MAY_TRIP_ID;
}
