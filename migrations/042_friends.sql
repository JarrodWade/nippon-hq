-- No automatic friendships or trip grants. The optional original group setup
-- can only include profiles that were already active when this shipped.
create table friend_setup (
  singleton boolean primary key default true check (singleton),
  installed_at timestamptz not null default now(),
  applied_at timestamptz
);
insert into friend_setup (singleton) values (true);

create table friendships (
  id text primary key,
  first_user text not null references users(id),
  second_user text not null references users(id),
  check (first_user < second_user),
  unique (first_user, second_user)
);

-- One outstanding, single-use code per sender. Never retain the plaintext.
create table friend_codes (
  sender text primary key references users(id),
  id text unique not null,
  token_hash text unique not null,
  expires_at timestamptz not null,
  redeemed_by text references users(id)
);

create table friend_trip_invites (
  id text primary key,
  friendship_id text not null references friendships(id) on delete cascade,
  trip_id text not null references trips(id),
  sender text not null references users(id),
  recipient text not null references users(id),
  check (sender <> recipient),
  expires_at timestamptz not null default now() + interval '14 days',
  state text not null default 'pending' check (state in ('pending','accepted','declined','cancelled'))
);
create unique index one_pending_friend_invite on friend_trip_invites (trip_id,recipient) where state = 'pending';
create index friend_inbox on friend_trip_invites (recipient) where state = 'pending';
