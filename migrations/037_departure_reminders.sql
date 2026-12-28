create table reminder_clock (
  singleton boolean primary key default true check (singleton),
  checked_at timestamptz not null,
  public_key text not null
);

create table reminder_devices (
  endpoint text primary key,
  user_id text not null references users(id) on delete cascade,
  session_id text not null,
  public_key text not null,
  p256dh text not null,
  auth text not null,
  unique(endpoint, user_id)
);

create table departure_reminders (
  id bigint generated always as identity primary key,
  endpoint text not null,
  user_id text not null,
  trip_id text not null,
  expires_at timestamptz not null,
  unique(endpoint, trip_id),
  foreign key(endpoint,user_id) references reminder_devices(endpoint,user_id) on delete cascade,
  foreign key(trip_id,user_id) references trip_members(trip_id,user_id) on delete cascade
);

create table reminder_attempts (
  reminder_id bigint references departure_reminders(id) on delete cascade,
  event_key text not null,
  attempts integer not null default 1,
  retry_at timestamptz,
  primary key(reminder_id,event_key)
);
