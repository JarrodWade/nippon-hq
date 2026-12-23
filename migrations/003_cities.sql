-- Cities with a backlog, plus a log of every change.
-- itinerary_items, recommendations and recommendation_votes are copied, never altered,
-- so the v1 rows stay readable exactly as they were.

create table cities (
  id text primary key,
  name text not null,
  region text not null default '',
  latitude double precision,
  longitude double precision,
  time_zone text not null default 'Asia/Tokyo',
  start_date date,
  day_count integer not null default 0 check (day_count >= 0),
  notes text not null default '',
  sort_order integer not null default 0,
  is_sample boolean not null default false,
  updated_by text,
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table stays (
  id text primary key,
  city_id text not null references cities (id),
  name text not null,
  check_in date,
  check_out date,
  url text,
  map_url text,
  notes text not null default '',
  updated_by text,
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index stays_city on stays (city_id);

create table ideas (
  id text primary key,
  city_id text references cities (id),
  category text not null,
  title text not null,
  area text not null default '',
  notes text not null default '',
  url text,
  map_url text,
  reservation_url text,
  ticket_url text,
  day integer check (day >= 1),
  start_time text,
  sort_order integer not null default 0,
  is_sample boolean not null default false,
  created_by text,
  updated_by text,
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (city_id is not null or day is null)
);
create index ideas_city on ideas (city_id);

create table idea_votes (
  id text primary key,
  idea_id text not null references ideas (id),
  member_id text not null references members (id),
  vote smallint not null check (vote in (-1, 0, 1)),
  unique (idea_id, member_id)
);

create table change_sets (
  id bigserial primary key,
  at timestamptz not null default now(),
  actor text,
  via text not null,
  kind text not null,
  summary text not null,
  undoes bigint references change_sets (id)
);
create index change_sets_undoes on change_sets (undoes);

create table change_rows (
  id bigserial primary key,
  set_id bigint not null references change_sets (id),
  entity text not null,
  entity_id text not null,
  before jsonb,
  after jsonb
);
create index change_rows_set on change_rows (set_id);
create index change_rows_entity on change_rows (entity, entity_id, set_id);

alter table trip add column month integer check (month between 1 and 12);
update trip set month = 5, window_note = 'May, about two weeks, Hokkaido down to Tokyo'
where id = 1 and window_note = 'May or July, not decided';

-- One city per name used in v1. Spelling and case differences collapse into the first use.
insert into cities (id, name, latitude, longitude, region, start_date, day_count, sort_order, is_sample, deleted_at)
select
  'city-' || md5(v.key),
  v.name,
  known.latitude,
  known.longitude,
  coalesce(known.region, ''),
  (select t.start_date from trip t where t.id = 1) + (v.first_day - 1),
  coalesce(v.last_day - v.first_day + 1, 0),
  coalesce(v.first_day, 1000) * 10,
  v.all_sample,
  case when v.any_live then null else now() end
from (
  select
    lower(trim(city)) as key,
    (array_agg(trim(city) order by is_live desc, is_sample, created_at, id))[1] as name,
    min(day_number) filter (where is_live) as first_day,
    max(day_number) filter (where is_live) as last_day,
    bool_and(is_sample) as all_sample,
    bool_or(is_live) as any_live
  from (
    select id, city, day_number, is_sample, deleted_at is null as is_live, created_at from itinerary_items
    union all
    select id, city, null, is_sample, deleted_at is null, created_at from recommendations
  ) used
  where trim(city) <> ''
  group by lower(trim(city))
) v
left join (values
  ('tokyo', 35.6895::double precision, 139.6917::double precision, 'Tokyo'),
  ('kyoto', 35.0116, 135.7681, 'Kyoto'),
  ('osaka', 34.6937, 135.5023, 'Osaka'),
  ('sapporo', 43.0667, 141.3500, 'Hokkaido')
) as known (key, latitude, longitude, region) on known.key = v.key;

insert into ideas (
  id, city_id, category, title, notes, map_url, reservation_url, ticket_url, day, start_time,
  sort_order, is_sample, updated_by, deleted_at, created_at, updated_at
)
select
  i.id,
  c.id,
  case when i.category in ('food', 'sight', 'activity', 'travel') then i.category else 'activity' end,
  i.title,
  i.notes,
  i.map_url,
  i.reservation_url,
  i.ticket_url,
  case
    when c.id is null then null
    else greatest(i.day_number - coalesce(first_day.n, i.day_number) + 1, 1)
  end,
  i.start_time,
  i.sort_order,
  i.is_sample,
  i.updated_by,
  i.deleted_at,
  i.created_at,
  i.updated_at
from itinerary_items i
left join cities c on c.id = 'city-' || md5(lower(trim(i.city)))
left join (
  select lower(trim(city)) as key, min(day_number) as n
  from itinerary_items where deleted_at is null group by 1
) first_day on first_day.key = lower(trim(i.city))
where i.category <> 'stay' or trim(i.city) = '';

insert into stays (id, city_id, name, check_in, url, map_url, notes, updated_by, deleted_at, created_at, updated_at)
select
  i.id,
  c.id,
  i.title,
  (select t.start_date from trip t where t.id = 1) + (i.day_number - 1),
  coalesce(i.reservation_url, i.ticket_url),
  i.map_url,
  concat_ws(
    E'\n',
    nullif(i.notes, ''),
    'Day ' || i.day_number || coalesce(', ' || i.start_time, ''),
    case when i.reservation_url is not null then i.ticket_url end
  ),
  i.updated_by,
  i.deleted_at,
  i.created_at,
  i.updated_at
from itinerary_items i
join cities c on c.id = 'city-' || md5(lower(trim(i.city)))
where i.category = 'stay';

insert into ideas (
  id, city_id, category, title, notes, url, sort_order, is_sample, created_by, deleted_at, created_at, updated_at
)
select
  r.id,
  c.id,
  case r.kind when 'restaurant' then 'food' when 'spot' then 'sight' else 'activity' end,
  r.title,
  r.note,
  r.url,
  0,
  r.is_sample,
  r.created_by,
  r.deleted_at,
  r.created_at,
  r.updated_at
from recommendations r
left join cities c on c.id = 'city-' || md5(lower(trim(r.city)));

insert into idea_votes (id, idea_id, member_id, vote)
select recommendation_id || ':' || member_id, recommendation_id, member_id, vote
from recommendation_votes;

-- Sapporo is the likely base, so it exists from the start, with a few well-known places to edit or remove.
insert into cities (id, name, region, latitude, longitude, sort_order, is_sample)
values ('city-' || md5('sapporo'), 'Sapporo', 'Hokkaido', 43.0667, 141.3500, 0, false)
on conflict (id) do update set name = 'Sapporo', sort_order = 0, deleted_at = null;

insert into ideas (id, city_id, category, title, area, notes, map_url, sort_order, is_sample)
select v.id, 'city-' || md5('sapporo'), v.category, v.title, v.area, v.notes, v.map_url, v.sort_order, true
from (values
  ('seed-spk-odori', 'sight', 'Odori Park', 'Odori', 'Sample. The long park through the middle of the city.',
    'https://www.google.com/maps/search/?api=1&query=Odori+Park+Sapporo', 0),
  ('seed-spk-nijo', 'food', 'Nijo Market', 'Odori', 'Sample. Seafood market, good for a kaisendon breakfast.',
    'https://www.google.com/maps/search/?api=1&query=Nijo+Market+Sapporo', 1),
  ('seed-spk-ramen', 'food', 'Ganso Ramen Yokocho', 'Susukino', 'Sample. Alley of small miso ramen counters.',
    'https://www.google.com/maps/search/?api=1&query=Ganso+Ramen+Yokocho+Sapporo', 2),
  ('seed-spk-beer', 'sight', 'Sapporo Beer Museum', 'Higashi', 'Sample. Red-brick museum next to the beer garden.',
    'https://www.google.com/maps/search/?api=1&query=Sapporo+Beer+Museum', 3),
  ('seed-spk-moiwa', 'activity', 'Mount Moiwa Ropeway', 'Moiwa', 'Sample. Night view over the city.',
    'https://www.google.com/maps/search/?api=1&query=Mount+Moiwa+Ropeway+Sapporo', 4)
) as v (id, category, title, area, notes, map_url, sort_order);

-- Tidy up v1 sample cities nobody has touched: every row is still a sample and has no votes.
-- Kyoto and Osaka are off the route, so they are hidden. The trip ends in Tokyo, so Tokyo stays,
-- last and undated, with its samples in the backlog. All of it is logged, so the group can undo it.
create temporary table untouched_cities on commit drop as
select c.id, c.name, to_jsonb(c) as before
from cities c
where c.is_sample
  and c.deleted_at is null
  and c.id in ('city-' || md5('tokyo'), 'city-' || md5('kyoto'), 'city-' || md5('osaka'))
  and not exists (select 1 from ideas i where i.city_id = c.id and not i.is_sample)
  and not exists (select 1 from ideas i where i.city_id = c.id and i.deleted_at is not null)
  and not exists (select 1 from stays s where s.city_id = c.id)
  and not exists (
    select 1 from idea_votes v join ideas i on i.id = v.idea_id where i.city_id = c.id and v.vote <> 0
  );

create temporary table untouched_tokyo_ideas on commit drop as
select i.id, to_jsonb(i) as before
from ideas i join untouched_cities u on u.id = i.city_id
where u.name = 'Tokyo';

update cities set deleted_at = now() where id in (select id from untouched_cities where name <> 'Tokyo');
update cities set day_count = 0, start_date = null, sort_order = 900, is_sample = false
where id in (select id from untouched_cities where name = 'Tokyo');
update ideas set
  day = null,
  start_time = null,
  deleted_at = case when id = 'seed-tky-1-travel' then now() end
where id in (select id from untouched_tokyo_ideas);

create temporary table tidy_set on commit drop as
select nextval(pg_get_serial_sequence('change_sets', 'id')) as id
where exists (select 1 from untouched_cities);

insert into change_sets (id, actor, via, kind, summary)
select id, null, 'system', 'plan', 'Tidied the untouched sample plans for a Hokkaido to Tokyo route' from tidy_set;

insert into change_rows (set_id, entity, entity_id, before, after)
select t.id, 'city', c.id, u.before, to_jsonb(c)
from tidy_set t cross join untouched_cities u join cities c on c.id = u.id
union all
select t.id, 'idea', i.id, u.before, to_jsonb(i)
from tidy_set t cross join untouched_tokyo_ideas u join ideas i on i.id = u.id;
