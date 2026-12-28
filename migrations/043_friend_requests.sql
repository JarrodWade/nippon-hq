-- Existing friendships and trip invitations survive the change of discovery UI.
-- Opaque, viewer-bound matches avoid exposing account ids or storing search terms.
create table friend_matches (
  id text primary key default gen_random_uuid()::text,
  viewer text not null references users(id),
  person text not null references users(id),
  revision text not null,
  expires_at timestamptz not null default now() + interval '10 minutes',
  check (viewer <> person),
  unique (viewer, person)
);

create table friend_requests (
  id text primary key default gen_random_uuid()::text,
  sender text not null references users(id),
  recipient text not null references users(id),
  expires_at timestamptz not null default now() + interval '14 days',
  check (sender <> recipient)
);
create unique index one_friend_request_per_pair
  on friend_requests (least(sender, recipient), greatest(sender, recipient));

create table friend_limits (
  actor text not null references users(id),
  action text not null check (action in ('search','requestFriend')),
  started_at timestamptz not null default now(),
  attempts integer not null default 1,
  primary key (actor, action)
);
