-- Counts only. No routes, parameters, trip identifiers or content.
create table quality_activity (
  user_id text not null references users(id) on delete cascade,
  day date not null default (now() at time zone 'utc')::date,
  feature text not null,
  interactions integer not null default 1,
  seen_at timestamptz not null default now(),
  primary key(user_id, day, feature)
);
create table quality_metrics (
  user_id text not null references users(id) on delete cascade,
  recorded_at timestamptz not null default now(),
  metric jsonb not null check (jsonb_typeof(metric)='object' and octet_length(metric::text) <= 1024)
);
create index quality_metrics_time on quality_metrics(recorded_at);

-- Consent starts at this instant. No backfill, including after re-enabling.
create table quality_consent (
  user_id text primary key references users(id) on delete cascade,
  since timestamptz not null default clock_timestamp()
);
-- The owner requested review of their own future text exchanges.
insert into quality_consent(user_id) select id from users where id='m-jarrod';

-- No second copy of a message. Clearing a chat or opting out removes its evaluations.
create table quality_reviews (
  message_id text primary key references chat_messages(id) on delete cascade,
  user_id text not null references quality_consent(user_id) on delete cascade,
  queued_at timestamptz not null default now(),
  context jsonb not null check (jsonb_typeof(context)='object' and octet_length(context::text) <= 512),
  status text not null default 'pending' check(status in ('pending','running','scored','skipped','failed')),
  reviewed_at timestamptz,
  result jsonb check (jsonb_typeof(result)='object' and octet_length(result::text) <= 2048)
);
create index quality_review_pending on quality_reviews(status,queued_at);
create table quality_runs (
  probe boolean not null default false,
  primary key (day,probe),
  day date not null default (now() at time zone 'utc')::date,
  started_at timestamptz not null default now(),
  finished_at timestamptz
);
revoke all on quality_activity, quality_metrics, quality_consent, quality_reviews, quality_runs from public;
