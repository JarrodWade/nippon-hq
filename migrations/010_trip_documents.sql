-- Trip Documents folder. Files reuse images. Emails keep their text on the row.
-- waiting: review on trip open. kept: left in Documents. placed: attached to a stay, flight, or place.

create table trip_documents (
  id text primary key,
  trip_id text not null references trips (id),
  image_id text,
  name text not null,
  mime text not null,
  kind text not null check (kind in ('file', 'email')),
  body text not null default '',
  status text not null check (status in ('waiting', 'kept', 'placed')),
  created_by text references users (id),
  created_at timestamptz not null default now(),
  deleted_at timestamptz
);

create index trip_documents_trip on trip_documents (trip_id, status);
create index trip_documents_image on trip_documents (image_id);
