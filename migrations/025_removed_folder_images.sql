-- Only removed folder entries can nominate bytes for deletion. Standalone
-- editor uploads need no folder row. Hidden plan rows and both sides of
-- history entries remain available to Undo and Restore.
create view reclaimable_folder_images as
select i.id, i.trip_id
from images i
where exists (
  select 1 from trip_documents d
  where d.image_id = i.id and d.trip_id = i.trip_id and d.deleted_at is not null
)
and not exists (
  select 1 from trip_documents d where d.image_id = i.id and d.deleted_at is null
)
and not exists (select 1 from chat_messages m where m.image_id = i.id)
and not exists (
  select 1 from (
    select trip_id, confirmation_image_id, documents from stays
    union all select trip_id, confirmation_image_id, documents from ideas
    union all select trip_id, null, documents from flights
    union all select trip_id, null, documents from trains
    union all
    select s.trip_id, snapshot->>'confirmation_image_id', snapshot->'documents'
    from change_sets s join change_rows r on r.set_id = s.id
    cross join lateral (values (r.before), (r.after)) history(snapshot)
    where r.entity in ('stay', 'idea', 'flight', 'train')
  ) refs
  where refs.trip_id = i.trip_id
    and (refs.confirmation_image_id = i.id
         or refs.documents @> jsonb_build_array(jsonb_build_object('id', i.id)))
);

-- Include removals made before this migration.
select pg_advisory_xact_lock(87231403);
delete from images where id in (select id from reclaimable_folder_images);
