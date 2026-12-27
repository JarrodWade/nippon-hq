-- Keep existing links valid and let reviewed rail tickets link to a train.
alter table trip_documents drop constraint if exists trip_documents_attached_kind_check;
alter table trip_documents add constraint trip_documents_attached_kind_check
  check (attached_kind is null or attached_kind in ('stay', 'flight', 'train', 'idea', 'city', 'day'));
