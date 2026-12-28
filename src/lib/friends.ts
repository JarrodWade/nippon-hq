import { randomBytes } from "node:crypto";
import { z } from "zod";
import { sha256 } from "./auth";
import { sql, transaction, type Query } from "./db";
import { newId } from "./ids";
import { addTripMember, getTripMembership } from "./trips";

export type Friend = { id: string; name: string; inviteId?: string | null };
export type TripInvitation = { id: string; tripName: string; sender: string };
export type FriendList = { friends: Friend[]; codeId: string | null };

const id = z.string().uuid();
const code = z.string().trim().regex(/^[a-zA-Z0-9_-]{24}$/);
export const friendRequest = z.discriminatedUnion("action", [
  z.strictObject({ action: z.literal("createCode") }),
  z.strictObject({ action: z.literal("cancelCode"), id }),
  z.strictObject({ action: z.literal("previewCode"), code }),
  z.strictObject({ action: z.literal("acceptCode"), code }),
  z.strictObject({ action: z.literal("remove"), id }),
  z.strictObject({ action: z.literal("invite"), trip: z.string().min(1).max(100), id }),
  z.strictObject({ action: z.literal("cancel"), id }),
  z.strictObject({ action: z.literal("accept"), id }),
  z.strictObject({ action: z.literal("decline"), id }),
]);
export type FriendRequest = z.infer<typeof friendRequest>;

function unavailable(): never {
  throw Object.assign(new Error("This invitation or connection is no longer available."), { status: 404 });
}

async function lockOwnedTrip(q: Query, trip: string, owner: string) {
  const [row] = await q(
    `select t.id from trips t join trip_members m on m.trip_id = t.id and m.user_id = t.owner_id
     where t.id = $1 and t.owner_id = $2 and m.role = 'owner' and t.deleted_at is null for update of t`,
    [trip, owner],
  );
  if (!row) unavailable();
}

// Expose only the opaque friendship id and display name. No user ids, emails,
// photos, other friendships, existing memberships or trip details.
export async function friendsFor(me: string, trip: string | null): Promise<FriendList> {
  if (trip !== null && (await getTripMembership(trip, me))?.role !== "owner") unavailable();
  const friends = await sql<Friend>(
    `select f.id, u.name, i.id as "inviteId" from friendships f
     join users u on u.id = case when f.first_user = $1 then f.second_user else f.first_user end
     left join friend_trip_invites i on i.friendship_id = f.id and i.trip_id = $2
       and i.sender = $1 and i.state = 'pending' and i.expires_at > now()
     where $1 in (f.first_user, f.second_user)
       and not exists (select 1 from trip_members where trip_id = $2 and user_id = u.id)
     order by lower(u.name)`, [me, trip]);
  const [active] = trip === null ? await sql<{ id: string }>(
    "select id from friend_codes where sender = $1 and redeemed_by is null and expires_at > now()", [me]) : [];
  return { friends, codeId: active?.id ?? null };
}

export async function friendInbox(me: string) {
  return sql<TripInvitation>(
    `select i.id, t.name as "tripName", u.name as sender from friend_trip_invites i
     join trips t on t.id = i.trip_id and t.owner_id = i.sender and t.deleted_at is null
     join users u on u.id = i.sender
     join trip_members m on m.trip_id = t.id and m.user_id = i.sender and m.role = 'owner'
     where i.recipient = $1 and i.state = 'pending' and i.expires_at > now()
       and not exists (select 1 from trip_members where trip_id = i.trip_id and user_id = $1)
     order by lower(t.name)`, [me]);
}

export async function changeFriends(me: string, request: FriendRequest) {
  return transaction(async q => {
    switch (request.action) {
      case "createCode": {
        const token = randomBytes(18).toString("base64url");
        const codeId = newId();
        await q(`insert into friend_codes (id, sender, token_hash, expires_at)
          values ($1, $2, $3, now() + interval '48 hours')
          on conflict (sender) do update set id = excluded.id, token_hash = excluded.token_hash,
          expires_at = excluded.expires_at, redeemed_by = null`, [codeId, me, sha256(token)]);
        return { code: token, codeId };
      }
      case "cancelCode":
        await q("delete from friend_codes where id = $1 and sender = $2 and redeemed_by is null", [request.id, me]);
        return { ok: true };
      case "previewCode":
      case "acceptCode": {
        const [row] = await q<{ sender: string; name: string; redeemed_by: string | null }>(
          `select c.sender, u.name, c.redeemed_by from friend_codes c join users u on u.id = c.sender
           where c.token_hash = $1 and c.sender <> $2 and c.expires_at > clock_timestamp() for update of c`,
          [sha256(request.code), me]);
        if (!row || (row.redeemed_by && row.redeemed_by !== me)) unavailable();
        if (request.action === "previewCode") {
          if (row.redeemed_by) unavailable();
          return { name: row.name };
        }
        if (row.redeemed_by) {
          // A replay after removal must neither restore a friendship nor report a stale success.
          const [existing] = await q("select id from friendships where $1 in (first_user,second_user) and $2 in (first_user,second_user)", [me, row.sender]);
          if (!existing) unavailable();
        } else {
          await q("update friend_codes set redeemed_by = $2 where sender = $1", [row.sender, me]);
          await q(`insert into friendships (id, first_user, second_user) values ($1, least($2::text,$3::text), greatest($2,$3))
            on conflict (first_user, second_user) do nothing`, [newId(), me, row.sender]);
        }
        return { ok: true };
      }
      case "remove":
        // Pending invitations cascade away. Existing trip membership is independent.
        await q("delete from friendships where id = $1 and $2 in (first_user, second_user)", [request.id, me]);
        return { ok: true };
      case "invite": {
        await lockOwnedTrip(q, request.trip, me);
        const [friend] = await q<{ recipient: string }>(
          `select case when first_user = $1 then second_user else first_user end as recipient
           from friendships where id = $2 and $1 in (first_user, second_user) for update`, [me, request.id]);
        if (!friend || await getTripMembership(request.trip, friend.recipient)) unavailable();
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
        if (!ref) unavailable();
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
