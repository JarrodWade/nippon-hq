-- Grok identity profiles, confirmed forwarding addresses, and mail approval.
-- Existing PIN rows stay. One Grok viewer maps to one Nippon HQ profile.

alter table users add column if not exists grok_sub text;
alter table users add column if not exists grok_email text;
alter table users add column if not exists photo_mime text;
alter table users add column if not exists photo_bytes bytea;
alter table users add column if not exists profile_ready_at timestamptz;

create unique index if not exists users_grok_sub_unique
  on users (grok_sub)
  where grok_sub is not null and btrim(grok_sub) <> '';

create table if not exists profile_emails (
  id text primary key,
  user_id text not null references users (id),
  email text not null,
  verified_at timestamptz,
  verify_token_hash text,
  verify_expires_at timestamptz,
  created_at timestamptz not null default now()
);

create unique index if not exists profile_emails_email_unique
  on profile_emails (lower(email));

create index if not exists profile_emails_user on profile_emails (user_id);

insert into profile_emails (id, user_id, email, verified_at, verify_token_hash, verify_expires_at)
select
  'pe-' || u.id,
  u.id,
  lower(u.email),
  u.email_verified_at,
  u.email_verify_token_hash,
  u.email_verify_expires_at
from users u
where u.email is not null
  and btrim(u.email) <> ''
  and not exists (
    select 1 from profile_emails p where lower(p.email) = lower(u.email)
  );

alter table inbound_mail add column if not exists owner_user_id text references users (id);
alter table inbound_mail add column if not exists return_path text not null default '';
alter table inbound_mail add column if not exists header_from text not null default '';

alter table inbound_mail drop constraint if exists inbound_mail_status_check;
alter table inbound_mail
  add constraint inbound_mail_status_check
  check (status in ('unmatched', 'pending', 'placed', 'discarded'));

create index if not exists inbound_mail_owner on inbound_mail (owner_user_id, status, created_at);
