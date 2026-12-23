-- Imported files stay in Documents. Category groups them as Stay, Flight, or Activity.
-- placed files used to hide after review; keep them visible in the folder.

alter table trip_documents add column if not exists category text;

alter table trip_documents drop constraint if exists trip_documents_category_check;
alter table trip_documents add constraint trip_documents_category_check
  check (category is null or category in ('stay', 'flight', 'activity'));

update trip_documents set status = 'kept' where status = 'placed' and deleted_at is null;
