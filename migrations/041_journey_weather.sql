-- Personal display preference. Existing temperature choices remain authoritative.
alter table users add column if not exists journey_weather boolean not null default true;
