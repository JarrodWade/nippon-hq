create table members (
  id text primary key,
  name text not null unique,
  created_at timestamptz not null default now()
);

create table trip (
  id integer primary key default 1 check (id = 1),
  name text not null,
  start_date date,
  window_note text not null default ''
);

insert into trip (id, name, start_date, window_note)
values (1, 'Nippon V3', null, 'May or July, not decided');

create table itinerary_items (
  id text primary key,
  day_number integer not null,
  city text not null,
  start_time text,
  title text not null,
  notes text not null default '',
  category text not null,
  map_url text,
  reservation_url text,
  ticket_url text,
  sort_order integer not null default 0,
  is_sample boolean not null default false,
  updated_by text,
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table recommendations (
  id text primary key,
  title text not null,
  kind text not null,
  city text not null,
  note text not null default '',
  url text,
  created_by text,
  is_sample boolean not null default false,
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table recommendation_votes (
  recommendation_id text not null references recommendations (id),
  member_id text not null references members (id),
  vote smallint not null check (vote in (-1, 0, 1)),
  primary key (recommendation_id, member_id)
);

create table images (
  id text primary key,
  mime text not null,
  bytes bytea not null,
  created_at timestamptz not null default now()
);

create table expenses (
  id text primary key,
  status text not null,
  payload jsonb not null,
  error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table chat_messages (
  id text primary key,
  author_id text references members (id),
  role text not null,
  text text not null default '',
  image_id text references images (id),
  expense_id text references expenses (id),
  actions jsonb not null default '[]'::jsonb,
  is_demo boolean not null default false,
  created_at timestamptz not null default now()
);

create table sessions (
  token_hash text primary key,
  member_id text references members (id),
  password_fingerprint text not null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null
);

create table unlock_attempts (
  id bigserial primary key,
  client_key text not null,
  attempted_at timestamptz not null default now(),
  success boolean not null default false
);

create index unlock_attempts_client_time on unlock_attempts (client_key, attempted_at);
create index unlock_attempts_time on unlock_attempts (attempted_at);

create table llm_usage (
  id bigserial primary key,
  session_hash text not null,
  used_at timestamptz not null default now()
);

create index llm_usage_session_time on llm_usage (session_hash, used_at);
create index llm_usage_time on llm_usage (used_at);

create table fx_cache (
  id integer primary key default 1 check (id = 1),
  rate numeric not null,
  source text not null,
  as_of date not null,
  fetched_at timestamptz not null default now()
);

create table app_kv (
  key text primary key,
  value text not null
);
