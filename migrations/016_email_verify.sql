-- A saved forwarding address is unused for auto-filing until the member confirms it.

alter table users add column if not exists email_verified_at timestamptz;
alter table users add column if not exists email_verify_token_hash text;
alter table users add column if not exists email_verify_expires_at timestamptz;
