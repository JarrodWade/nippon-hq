-- Legacy messages and the shared archive have no request ID.
alter table chat_messages
  add column request_id text,
  add column turn_status text check (turn_status in ('pending', 'completed', 'failed')),
  add column reply_deadline timestamptz,
  add column failed_at timestamptz,
  add column tool_results jsonb not null default '[]'::jsonb,
  add constraint chat_request_role unique (trip_id, thread_user_id, request_id, role);

-- An existing unanswered private message has no resumable worker.
update chat_messages m set turn_status = 'failed', failed_at = now()
where m.role = 'user' and m.thread_user_id is not null and not exists (
  select 1 from chat_messages later
  where later.trip_id = m.trip_id and later.thread_user_id = m.thread_user_id
    and (later.created_at, later.id) > (m.created_at, m.id)
);
