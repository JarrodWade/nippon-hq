-- A ticket owns its own copy. Clearing private chat drops only the source link.
alter table wallet_tickets
  add column chat_message_id text references chat_messages(id) on delete set null,
  add unique (trip_id, owner_id, chat_message_id),
  add check (chat_message_id is null or
    (document_id is null and url is null and mime in ('image/jpeg', 'image/png', 'image/webp')));
