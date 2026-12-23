create table member_notes_tokens (
  member_id text primary key references members (id) on delete cascade,
  token text not null,
  updated_at timestamptz not null default now()
);
