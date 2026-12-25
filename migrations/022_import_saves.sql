-- Keep a receipt for a reviewed batch, including imports with no plan changes.
create table if not exists import_saves (
  trip_id text not null references trips(id) on delete cascade,
  request_hash text not null,
  change_id bigint,
  primary key (trip_id, request_hash)
);
