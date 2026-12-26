create table if not exists visit_japan_passes (
  trip_id text not null references trips (id) on delete cascade,
  user_id text not null references users (id) on delete cascade,
  qr_mime text,
  qr_bytes bytea,
  tax_free_mime text,
  tax_free_bytes bytea,
  updated_at timestamptz not null default now(),
  primary key (trip_id, user_id)
);
