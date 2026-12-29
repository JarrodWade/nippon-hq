-- Single-account diagnostic pilot. No user, trip, message or document keys.
-- Mutable for retention. Keep separate from the immutable document audit.
create table ai_health_events (
  seq bigint generated always as identity primary key,
  recorded_at timestamptz not null default clock_timestamp(),
  event jsonb not null check (
    jsonb_typeof(event) = 'object' and octet_length(event::text) <= 4096
  )
);
create index ai_health_recent on ai_health_events(recorded_at desc, seq desc);
revoke all on ai_health_events from public;
