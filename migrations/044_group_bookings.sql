-- Keep the service and its reservations under the existing plan write lock and
-- history transaction. NULL rosters retain legacy free-text traveler matching.
alter table flights add column booking_data jsonb;
alter table trains add column booking_data jsonb;
alter table stays add column booking_data jsonb;
alter table ideas add column booking_data jsonb;
alter table images add column uploaded_by text references users(id);
alter table images add column file_scope text not null default 'pending'
  check (file_scope in ('pending','shared','booking','original'));

-- No identity inference from editable names. Previously shared legacy details
-- have a single custodian, the existing trip owner. Keep the raw rows intact.
do $$
declare service text;
begin
  foreach service in array array['flights','trains','stays','ideas'] loop
    execute format($sql$
      update %I s set booking_data = jsonb_build_object('legacyOwner', t.owner_id)
      from trips t where t.id=s.trip_id and coalesce(to_jsonb(s)->>'category','travel')='travel'
    $sql$, service);
  end loop;
end $$;

update images i set file_scope='shared' where not private_chat and exists (
  select 1 from ideas a where a.trip_id=i.trip_id and a.category <> 'travel'
  and (a.confirmation_image_id=i.id or a.documents @> jsonb_build_array(jsonb_build_object('id',i.id)))
);
update images i set uploaded_by=t.owner_id, file_scope='booking'
from trips t where t.id=i.trip_id and not private_chat and exists (
  select 1 from (
    select trip_id,documents,null::text as photo from flights union all
    select trip_id,documents,null from trains union all
    select trip_id,documents,confirmation_image_id from stays union all
    select trip_id,documents,confirmation_image_id from ideas where category='travel'
  ) a where a.trip_id=i.trip_id and (a.photo=i.id or a.documents @> jsonb_build_array(jsonb_build_object('id',i.id)))
);
-- Older manually created folder rows may not have recorded an uploader.
-- Use the pre-upgrade custodian only for those records, never a future joiner.
update trip_documents d set created_by=t.owner_id
from trips t where d.trip_id=t.id and d.created_by is null;
update images i set uploaded_by=d.created_by, file_scope='original'
from trip_documents d where d.image_id=i.id and d.trip_id=i.trip_id and not i.private_chat;
create index trip_documents_by_uploader on trip_documents(trip_id,created_by) where deleted_at is null;
-- An original can describe many services and unrelated passengers. Its ACL
-- always remains the uploader's, independent of reservation viewers.
alter table trip_documents add column attachment_targets jsonb not null default '[]'::jsonb;

-- Retain every original association separately, even a single PDF spanning
-- unrelated reservations or a public activity. Keep old columns intact for
-- recovery, but exclude source documents when projecting legacy tickets.
with refs as (
  select 'flight' as kind, id, trip_id, documents, null::text as photo from flights union all
  select 'train', id, trip_id, documents, null from trains union all
  select 'stay', id, trip_id, documents, confirmation_image_id from stays union all
  select 'idea', id, trip_id, documents, confirmation_image_id from ideas
)
update trip_documents d set attachment_targets = coalesce((
  select jsonb_agg(jsonb_build_object('kind', r.kind, 'id', r.id, 'reservationId', r.id))
  from refs r where d.trip_id=r.trip_id and
    (r.photo=d.image_id or r.documents @> jsonb_build_array(jsonb_build_object('id',d.image_id)))
), '[]'::jsonb)
where d.image_id is not null;
