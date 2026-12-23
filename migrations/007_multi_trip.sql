-- Real users, many trips, and invites. Existing rows keep their ids and move onto the May trip.

create table users (
  id text primary key,
  name text not null unique,
  pin_hash text,
  created_at timestamptz not null default now()
);

insert into users (id, name, created_at)
select id, name, created_at from members;

create table trips (
  id text primary key,
  name text not null,
  window_note text not null default '',
  month integer check (month between 1 and 12),
  owner_id text not null references users (id),
  created_at timestamptz not null default now()
);

insert into trips (id, name, window_note, month, owner_id)
select
  'trip-nippon-v3',
  t.name,
  t.window_note,
  t.month,
  coalesce(
    (select id from users where id = 'm-jarrod'),
    (select id from users order by created_at, id limit 1)
  )
from trip t
where t.id = 1;

create table trip_members (
  trip_id text not null references trips (id),
  user_id text not null references users (id),
  role text not null check (role in ('owner', 'member')),
  primary key (trip_id, user_id)
);

insert into trip_members (trip_id, user_id, role)
select
  'trip-nippon-v3',
  u.id,
  case when u.id = (select owner_id from trips where id = 'trip-nippon-v3') then 'owner' else 'member' end
from users u;

create table invites (
  id text primary key,
  trip_id text not null references trips (id),
  token_hash text not null unique,
  created_by text not null references users (id),
  expires_at timestamptz not null,
  revoked_at timestamptz,
  created_at timestamptz not null default now()
);
create index invites_trip on invites (trip_id);

create table pin_resets (
  id text primary key,
  user_id text not null references users (id),
  trip_id text not null references trips (id),
  token_hash text not null unique,
  created_by text not null references users (id),
  expires_at timestamptz not null,
  used_at timestamptz,
  revoked_at timestamptz,
  created_at timestamptz not null default now()
);

alter table sessions add column user_id text references users (id);
update sessions set user_id = member_id where member_id is not null;

alter table cities add column trip_id text references trips (id);
update cities set trip_id = 'trip-nippon-v3';
alter table cities alter column trip_id set not null;
create index cities_trip on cities (trip_id);

alter table stays add column trip_id text references trips (id);
update stays set trip_id = 'trip-nippon-v3';
alter table stays alter column trip_id set not null;

alter table ideas add column trip_id text references trips (id);
update ideas set trip_id = 'trip-nippon-v3';
alter table ideas alter column trip_id set not null;
create index ideas_trip on ideas (trip_id);

alter table flights add column trip_id text references trips (id);
update flights set trip_id = 'trip-nippon-v3';
alter table flights alter column trip_id set not null;

alter table chat_messages add column trip_id text references trips (id);
update chat_messages set trip_id = 'trip-nippon-v3';
alter table chat_messages alter column trip_id set not null;
create index chat_messages_trip on chat_messages (trip_id, created_at);

alter table expenses add column trip_id text references trips (id);
update expenses set trip_id = 'trip-nippon-v3';
alter table expenses alter column trip_id set not null;

alter table images add column trip_id text references trips (id);
update images set trip_id = 'trip-nippon-v3';
alter table images alter column trip_id set not null;

alter table change_sets add column trip_id text references trips (id);
update change_sets set trip_id = 'trip-nippon-v3';
alter table change_sets alter column trip_id set not null;
create index change_sets_trip on change_sets (trip_id, id);

alter table itinerary_items add column trip_id text references trips (id);
update itinerary_items set trip_id = 'trip-nippon-v3';

alter table recommendations add column trip_id text references trips (id);
update recommendations set trip_id = 'trip-nippon-v3';

alter table sessions drop constraint if exists sessions_member_id_fkey;
alter table sessions
  add constraint sessions_member_id_fkey foreign key (member_id) references users (id);

alter table chat_messages drop constraint if exists chat_messages_author_id_fkey;
alter table chat_messages
  add constraint chat_messages_author_id_fkey foreign key (author_id) references users (id);

alter table idea_votes drop constraint if exists idea_votes_member_id_fkey;
alter table idea_votes
  add constraint idea_votes_member_id_fkey foreign key (member_id) references users (id);

alter table member_notes_tokens drop constraint if exists member_notes_tokens_member_id_fkey;
alter table member_notes_tokens
  add constraint member_notes_tokens_member_id_fkey foreign key (member_id) references users (id);

alter table recommendation_votes drop constraint if exists recommendation_votes_member_id_fkey;
alter table recommendation_votes
  add constraint recommendation_votes_member_id_fkey foreign key (member_id) references users (id);

insert into app_kv (key, value)
values ('claim_until', to_char((now() + interval '30 days') at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'))
on conflict (key) do nothing;
