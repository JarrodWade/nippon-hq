alter table trips add column if not exists deleted_at timestamptz;
create index if not exists trips_owner_active_idx on trips (owner_id) where deleted_at is null;
