-- Personal inputs only. Never store timetable responses or itinerary text here.
create table journey_estimates (
  trip_id text not null,
  user_id text not null,
  day date not null,
  from_key text not null,
  signature text not null,
  travel integer not null check (travel between 1 and 1440),
  buffer integer not null check (buffer >= 0 and travel + buffer <= 1440),
  confirmed boolean not null,
  primary key (trip_id, user_id, day, from_key),
  foreign key (trip_id, user_id) references trip_members (trip_id, user_id) on delete cascade
);

-- One global counter shared across serverless instances. No request data.
create table ekispert_budget (
  singleton boolean primary key default true check (singleton),
  day date not null,
  attempts integer not null
);
