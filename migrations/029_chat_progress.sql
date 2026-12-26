alter table chat_messages add column progress_stage text
  check (progress_stage is null or (
    role = 'user' and thread_user_id is not null and request_id is not null
    and turn_status is not distinct from 'pending'
    and progress_stage in ('weather', 'updated')
  ));
