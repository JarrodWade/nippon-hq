-- Forwarded booking mail. One shared address. Unmatched mail waits until a member picks a trip.
-- Member emails let a forward from a known sender land on that person's only trip.

alter table users add column if not exists email text;

create unique index if not exists users_email_unique
  on users (lower(email))
  where email is not null and btrim(email) <> '';

create table if not exists inbound_mail (
  id text primary key,
  resend_email_id text not null unique,
  from_email text not null default '',
  subject text not null default '',
  body text not null default '',
  trip_id text references trips (id),
  status text not null check (status in ('unmatched', 'placed', 'discarded')),
  created_at timestamptz not null default now()
);

create index if not exists inbound_mail_status on inbound_mail (status, created_at);

create table if not exists inbound_files (
  id text primary key,
  inbound_id text not null references inbound_mail (id),
  name text not null,
  mime text not null,
  bytes bytea not null
);

create index if not exists inbound_files_mail on inbound_files (inbound_id);
