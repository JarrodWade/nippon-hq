import { z } from "zod";
import { sql, transaction, type Query } from "./db";
import { newId } from "./ids";
import { addTripMember, getTripMembership } from "./trips";
import { activeIds, cards, decideFriend, pendingFor, searchPeople, unavailable, type Pending, type PersonCard } from "./friend-directory";

export type Friend = PersonCard & { inviteId?: string | null };
export type TripInvitation = { id: string; tripName: string; sender: string };
export type FriendList = { friends: Friend[]; requests: Pending[] };

const id = z.string().uuid();
export const friendRequest = z.discriminatedUnion("action", [
  z.strictObject({ action: z.literal("search"), name: z.string().trim().min(1).max(40).regex(/^[^@\p{C}]+$/u) }),
  z.strictObject({ action: z.literal("requestFriend"), id }),
  z.strictObject({ action: z.literal("cancelFriend"), id }),
  z.strictObject({ action: z.literal("acceptFriend"), id }),
  z.strictObject({ action: z.literal("declineFriend"), id }),
  z.strictObject({ action: z.literal("remove"), id }),
  z.strictObject({ action: z.literal("invite"), trip: z.string().min(1).max(100), id }),
  z.strictObject({ action: z.literal("cancel"), id }),
  z.strictObject({ action: z.literal("accept"), id }),
  z.strictObject({ action: z.literal("decline"), id }),
]);
export type FriendRequest = z.infer<typeof friendRequest>;

async function lockOwnedTrip(q: Query, trip: string, owner: string) {
  const [row] = await q(
    `select t.id from trips t join trip_members m on m.trip_id = t.id and m.user_id = t.owner_id
     where t.id = $1 and t.owner_id = $2 and m.role = 'owner' and t.deleted_at is null for update of t`,
    [trip, owner],
  );
  if (!row) unavailable();
}

export async function friendsFor(me: string, trip: string | null): Promise<FriendList> {
  if (trip !== null && (await getTripMembership(trip, me))?.role !== "owner") unavailable();
  const active = await activeIds();
  const friends = await sql<{ id:string; name:string; person:string; inviteId:string | null }>(
    `select f.id, u.name, u.id as person, i.id as "inviteId" from friendships f
     join users u on u.id = case when f.first_user = $1 then f.second_user else f.first_user end
     left join friend_trip_invites i on i.friendship_id = f.id and i.trip_id = $2
       and i.sender = $1 and i.state = 'pending' and i.expires_at > now()
     where $1 in (f.first_user, f.second_user) and u.id = any($3::text[])
       and not exists (select 1 from trip_members where trip_id = $2 and user_id = u.id)
     order by lower(u.name)`, [me, trip, active]);
  return { friends: await cards(friends), requests: trip === null ? await pendingFor(me,active) : [] };
}

export async function friendInbox(me: string) {
  const active = await activeIds();
  const invitations = await sql<TripInvitation>(
    `select i.id, t.name as "tripName", u.name as sender from friend_trip_invites i
     join trips t on t.id = i.trip_id and t.owner_id = i.sender and t.deleted_at is null
     join users u on u.id = i.sender
     join trip_members m on m.trip_id = t.id and m.user_id = i.sender and m.role = 'owner'
     where i.recipient = $1 and i.sender=any($2::text[]) and i.state = 'pending' and i.expires_at > now()
       and not exists (select 1 from trip_members where trip_id = i.trip_id and user_id = $1)
     order by lower(t.name)`, [me, active]);
  return { invitations, requests: await pendingFor(me,active,true) };
}

export async function changeFriends(me: string, request: FriendRequest) {
  if (request.action === "search") return searchPeople(me, request.name);
  if (request.action === "requestFriend" || request.action === "cancelFriend" ||
    request.action === "acceptFriend" || request.action === "declineFriend") {
    return decideFriend(me, request.action, request.id);
  }
  return transaction(async q => {
    switch (request.action) {
      case "remove":
        // Pending invitations cascade away. Existing trip membership is independent.
        await q("delete from friendships where id = $1 and $2 in (first_user, second_user)", [request.id, me]);
        return { ok: true };
      case "invite": {
        await lockOwnedTrip(q, request.trip, me);
        const [friend] = await q<{ recipient: string }>(
          `select case when first_user = $1 then second_user else first_user end as recipient
           from friendships where id = $2 and $1 in (first_user, second_user) for update`, [me, request.id]);
        if (!friend || !(await activeIds()).includes(friend.recipient) || await getTripMembership(request.trip, friend.recipient)) unavailable();
        await q(`update friend_trip_invites set state = 'cancelled' where trip_id = $1 and recipient = $2
          and state = 'pending' and expires_at <= now()`, [request.trip, friend.recipient]);
        await q(`insert into friend_trip_invites (id, friendship_id, trip_id, sender, recipient)
          values ($1,$2,$3,$4,$5) on conflict do nothing`, [newId(), request.id, request.trip, me, friend.recipient]);
        return { ok: true };
      }
      case "accept":
      case "decline":
      case "cancel": {
        const cancel = request.action === "cancel";
        const actor = cancel ? "sender" : "recipient";
        const [ref] = await q<{ trip_id: string; sender: string }>(
          `select trip_id, sender from friend_trip_invites where id = $1 and ${actor} = $2`, [request.id, me]);
        if (!ref || (request.action === "accept" && !(await activeIds()).includes(ref.sender))) unavailable();
        // Serialize with member removal, deletion, link redemption and other decisions.
        await lockOwnedTrip(q, ref.trip_id, ref.sender);
        const [invite] = await q<{ state: string }>(
          `select state from friend_trip_invites where id = $1 and ${actor} = $2
           and expires_at > clock_timestamp() for update`, [request.id, me]);
        const state = cancel ? "cancelled" : request.action === "accept" ? "accepted" : "declined";
        if (!invite || (invite.state !== "pending" && invite.state !== state)) unavailable();
        if (invite.state === "pending") {
          await q("update friend_trip_invites set state = $2 where id = $1", [request.id, state]);
          if (state === "accepted") await addTripMember(ref.trip_id, me);
        }
        if (state === "accepted") {
          if (!await getTripMembership(ref.trip_id, me)) unavailable();
          return { tripId: ref.trip_id };
        }
        return { ok: true };
      }
    }
  });
}
