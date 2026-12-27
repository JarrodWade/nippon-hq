-- Keep photo privacy independent of message lifetime, including old photos
-- whose original private message has already been cleared.
alter table images add column private_owner_id text references users(id);
alter table images add column private_chat boolean not null default false;

-- Standalone editor uploads have a filename. Unattributed, unnamed bytes
-- stay quarantined unless already shared, including historical plan files.
update images i
set private_chat = true,
    private_owner_id = (select min(m.thread_user_id) from chat_messages m
                        where m.image_id = i.id and m.trip_id = i.trip_id)
where (i.filename is null or exists (
    select 1 from chat_messages m where m.image_id = i.id and m.thread_user_id is not null))
  and not exists (select 1 from chat_messages m where m.image_id = i.id and m.thread_user_id is null)
  and not exists (select 1 from trip_documents d where d.image_id = i.id)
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

-- During rollout, older workers still insert the image and its private
-- message together without setting the new columns. Tag it in that same
-- transaction, before the old worker or a later clear can orphan the bytes.
create function mark_private_chat_photo() returns trigger language plpgsql as $$
begin
  update images set private_chat = true, private_owner_id = new.thread_user_id
    where id = new.image_id and trip_id = new.trip_id and not private_chat;
  return new;
end;
$$;
create trigger private_chat_photo_on_insert after insert on chat_messages
  for each row when (new.image_id is not null and new.thread_user_id is not null)
  execute function mark_private_chat_photo();
