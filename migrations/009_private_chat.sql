-- Private chat per person per trip. Existing rows stay as the shared archive.

alter table chat_messages add column thread_user_id text references users (id);

create index chat_messages_thread on chat_messages (trip_id, thread_user_id, created_at);

create table chat_summaries (
  trip_id text not null references trips (id),
  user_id text not null references users (id),
  summary text not null default '',
  compacted_through text,
  updated_at timestamptz not null default now(),
  primary key (trip_id, user_id)
);

create table trip_memory (
  id text primary key,
  trip_id text not null references trips (id),
  fact text not null,
  said_by text not null,
  said_by_id text references users (id),
  created_at timestamptz not null default now()
);

create index trip_memory_trip on trip_memory (trip_id, created_at);
