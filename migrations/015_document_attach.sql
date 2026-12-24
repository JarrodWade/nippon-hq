-- Record a clear attach target. Files stay in Documents either way.
-- stay, flight, and idea also receive the file on that item.

alter table trip_documents add column if not exists attached_kind text;
alter table trip_documents add column if not exists attached_id text;
alter table trip_documents add column if not exists attached_label text;

alter table trip_documents drop constraint if exists trip_documents_attached_kind_check;
alter table trip_documents add constraint trip_documents_attached_kind_check
  check (attached_kind is null or attached_kind in ('stay', 'flight', 'idea', 'city', 'day'));
