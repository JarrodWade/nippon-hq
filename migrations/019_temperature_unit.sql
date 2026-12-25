-- Each profile stores a default weather unit. The trip weather card can still override it for the session.

alter table users add column if not exists temperature_unit text not null default 'c'
  check (temperature_unit in ('c', 'f'));
