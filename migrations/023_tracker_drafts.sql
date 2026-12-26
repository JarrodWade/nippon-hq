-- The old member-only tokens were saved when sending was disabled. They have
-- no reliable trip or consent information, so require the owner to choose a trip first.
create table trip_notes_connections (
  trip_id text not null,
  member_id text not null,
  connection_id text not null,
  sealed_token text not null,
  token_fingerprint text not null unique,
  retry_at timestamptz,
  primary key (trip_id, member_id),
  foreign key (trip_id, member_id) references trip_members (trip_id, user_id) on delete cascade
);

alter table expenses
  add column confirmed_by text references users(id),
  add column tracker_note text,
  add column tracker_request_id text,
  add column tracker_attempt text,
  add column tracker_retry_at timestamptz,
  add column tracker_error_code text;
