alter table stays add column confirmation_url text;
alter table stays add column confirmation_image_id text;
alter table ideas add column confirmation_image_id text;

create table flights (
  id text primary key,
  airline text not null default '',
  flight_number text not null default '',
  from_place text not null,
  to_place text not null,
  depart_at text,
  arrive_at text,
  confirmation text not null default '',
  confirmation_url text,
  notes text not null default '',
  travelers text not null default '',
  updated_by text,
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
