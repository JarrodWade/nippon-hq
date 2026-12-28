import { basename, join } from "node:path";
import sharp from "sharp";
import { bundledAvatar } from "./bundled-avatar";
import { profileIdForAllowlistedEmail } from "./allowlist";
import { sql, transaction, type Query } from "./db";
import { newId } from "./ids";

export type PersonCard = { id: string; name: string; avatar: string | null };
export type Pending = PersonCard & { outgoing: boolean };
type Row = { id: string; name: string; person: string };

export function unavailable(): never {
  throw Object.assign(new Error("This invitation or connection is no longer available."), { status: 404 });
}

// Resolve current admission from the local account binding, never just a name
// or membership. Old placeholders and slots reassigned in configuration stay hidden.
export async function activeIds() {
  const users = await sql<{ id: string; auth_email: string }>(
    `select u.id, u.auth_email from users u
     where u.profile_ready_at <= now() and nullif(btrim(u.auth_sub),'') is not null
       and nullif(btrim(u.auth_email),'') is not null and u.name not like '%@%'
       and u.name <> u.auth_sub and nullif(btrim(u.name),'') is not null
       and not exists (select 1 from users other where other.id <> u.id and
         (other.grok_sub = u.auth_sub or lower(btrim(other.auth_email)) = lower(btrim(u.auth_email))
          or lower(btrim(other.grok_email)) = lower(btrim(u.auth_email))))`);
  return users.filter(u => profileIdForAllowlistedEmail(u.auth_email) === u.id).map(u => u.id);
}

// Never grant access to the original shared-trip photo route. Return a small
// re-encoded image with no original metadata, or let the client show an initial.
export async function cards<T extends Row>(rows: T[]) {
  const photos = new Map<string, string>();
  if (rows.length) {
    // Read current uploads in one batch. A cleared photo returns to the same
    // bundled portrait as the trip roster, or to an initial for other accounts.
    const records = await sql<{ id: string; photo_bytes: Uint8Array | null }>(
      "select id, case when photo_mime is not null then photo_bytes end as photo_bytes from users where id=any($1::text[])",
      [rows.map(row => row.person)]);
    for (const photo of records) {
      const portrait = bundledAvatar(photo.id);
      const source = photo.photo_bytes ? Buffer.from(photo.photo_bytes)
        : portrait ? join(process.cwd(), "public", "avatars", basename(portrait)) : null;
      if (!source) continue;
      try {
        const bytes = await sharp(source, { limitInputPixels: 25_000_000 })
          .rotate().resize(80, 80).webp({quality: 76}).toBuffer();
        photos.set(photo.id, "data:image/webp;base64," + bytes.toString("base64"));
      } catch { /* A missing or unreadable thumbnail never blocks consent. */ }
    }
  }
  return rows.map(({person, ...rest}) => ({...rest, avatar:photos.get(person) ?? null}));
}

export async function pendingFor(me: string, active: string[], inbox = false) {
  return cards(await sql<Row & {outgoing:boolean}>(
    `select r.id, u.name, u.id as person, r.sender=$1 as outgoing from friend_requests r
     join users u on u.id = case when r.sender=$1 then r.recipient else r.sender end
     where (r.recipient=$1 or (r.sender=$1 and not $3)) and r.expires_at>now() and u.id=any($2::text[])
     order by r.expires_at`, [me, active, inbox]));
}

// Atomic, bounded per-account counters. A rejected/stale match also costs an attempt.
async function reserve(me: string, action: "search" | "requestFriend") {
  const rows = await sql(
    `insert into friend_limits as l (actor, action) values ($1,$2)
     on conflict (actor, action) do update set
       started_at=case when l.started_at <= now()-interval '15 minutes' then now() else l.started_at end,
       attempts=case when l.started_at <= now()-interval '15 minutes' then 1 else l.attempts+1 end
     where l.started_at <= now()-interval '15 minutes' or l.attempts < $3 returning actor`,
    [me, action, action === "search" ? 40 : 10]);
  if (!rows.length) throw Object.assign(new Error("Please wait a few minutes before trying again."), { status:429 });
}

// The group is small. Serialize short pair changes, including crossed requests,
// and release the transaction before decoding any images.
async function lock(q: Query) {
  await q("select pg_advisory_xact_lock(7272743)");
  await q("delete from friend_matches where expires_at <= now()");
  await q("delete from friend_requests where expires_at <= now()");
}

export async function searchPeople(me: string, name: string) {
  await reserve(me, "search");
  const rows = await transaction(async q => {
    await lock(q);
    return q<Row>(
      `with hits as (
         insert into friend_matches (viewer,person,revision)
         select $1,u.id,u.xmin::text from users u
         where u.id<>$1 and u.id=any($2::text[]) and strpos(lower(u.name),lower($3)) > 0
           and not exists (select 1 from friendships f where $1 in (f.first_user,f.second_user) and u.id in (f.first_user,f.second_user))
           and not exists (select 1 from friend_requests r where $1 in (r.sender,r.recipient) and u.id in (r.sender,r.recipient))
         order by lower(u.name)=lower($3) desc, lower(u.name), u.id limit 8
         on conflict (viewer,person) do update set id=excluded.id, revision=excluded.revision, expires_at=excluded.expires_at
         returning id, person
       ) select h.id,h.person,u.name from hits h join users u on u.id=h.person
         order by lower(u.name)=lower($3) desc, lower(u.name)`, [me, await activeIds(), name]);
  });
  return { matches: await cards(rows) };
}

type Decision = "requestFriend" | "acceptFriend" | "declineFriend" | "cancelFriend";

export async function decideFriend(me: string, action: Decision, id: string) {
  if (action === "requestFriend") await reserve(me, action);
  return transaction(async q => {
    await lock(q);
    if (action === "requestFriend") {
      const [hit] = await q<{person:string}>(
        `select m.person from friend_matches m join users u on u.id=m.person
         where m.viewer=$1 and m.id=$2 and m.expires_at>clock_timestamp() and u.xmin::text=m.revision
           and not exists (select 1 from friendships f where $1 in (f.first_user,f.second_user) and u.id in (f.first_user,f.second_user))
         for share of u`, [me,id]);
      if (!hit || !(await activeIds()).includes(hit.person)) unavailable();
      // Invalidate both directions. Decline, cancellation or unfriend requires a fresh search.
      await q("delete from friend_matches where (viewer=$1 and person=$2) or (viewer=$2 and person=$1)", [me,hit.person]);
      const [sent] = await q("insert into friend_requests (sender,recipient) values ($1,$2) on conflict do nothing returning id", [me,hit.person]);
      if (!sent) unavailable();
    } else {
      const role = action === "cancelFriend" ? "sender" : "recipient";
      const [row] = await q<{sender:string}>(
        `delete from friend_requests where id=$1 and ${role}=$2 and expires_at>clock_timestamp() returning sender`, [id,me]);
      if (!row) unavailable();
      if (action === "acceptFriend") {
        if (!(await activeIds()).includes(row.sender)) unavailable();
        await q(`insert into friendships (id, first_user, second_user)
           values ($1, least($2::text,$3::text), greatest($2,$3)) on conflict (first_user, second_user) do nothing`,
          [newId(),me,row.sender]);
      }
    }
    return { ok:true };
  });
}
