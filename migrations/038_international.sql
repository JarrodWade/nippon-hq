alter table trips
  add column destination_country text not null default 'JP' check (destination_country ~ '^[A-Z]{2}$'),
  add column transport_mode text not null default 'transit' check (transport_mode in ('transit','driving','walking')),
  add column currency text default 'JPY' check (currency in ('JPY','USD'));
alter table cities add column country_code text check (country_code ~ '^[A-Z]{2}$');
