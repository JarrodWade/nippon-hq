-- Clerk identity beside the old Grok bind. Trip rows stay on users.id.

alter table users add column if not exists auth_sub text;
alter table users add column if not exists auth_email text;

create unique index if not exists users_auth_sub_unique
  on users (auth_sub)
  where auth_sub is not null and btrim(auth_sub) <> '';

create table if not exists clerk_sessions_seen (
  session_id text primary key,
  seen_at timestamptz not null default now()
);

create index if not exists clerk_sessions_seen_time on clerk_sessions_seen (seen_at);
