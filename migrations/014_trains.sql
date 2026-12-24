-- Booked trains are trip-level items, like flights. Station names stay as printed.

create table if not exists trains (
  id text primary key,
  trip_id text not null references trips (id),
  origin text not null,
  destination text not null,
  ride_date date,
  depart_time text,
  arrive_time text,
  arrive_date date,
  seat text not null default '',
  train_name text not null default '',
  train_number text not null default '',
  car text not null default '',
  confirmation text not null default '',
  confirmation_url text,
  documents jsonb not null default '[]'::jsonb,
  notes text not null default '',
  travelers text not null default '',
  updated_by text,
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists trains_trip on trains (trip_id);

alter table trip_documents drop constraint if exists trip_documents_category_check;
alter table trip_documents add constraint trip_documents_category_check
  check (category is null or category in ('stay', 'flight', 'activity', 'train'));
