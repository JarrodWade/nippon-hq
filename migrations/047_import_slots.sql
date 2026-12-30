-- Shared by itinerary section workers across processes. No source or user data.
create table import_slots (
  slot smallint primary key check (slot in (1, 2)),
  token uuid,
  expires_at timestamptz
);
insert into import_slots (slot) values (1), (2);
