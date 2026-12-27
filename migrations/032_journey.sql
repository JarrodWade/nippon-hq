-- Retain day for older clients and historical undo. Only freeze a date when
-- the existing placement names a real day in a dated city.
alter table ideas
  add column scheduled_date date,
  add column after_key text;

update ideas i
set scheduled_date = c.start_date + (i.day - 1)
from cities c
where i.city_id = c.id and i.trip_id = c.trip_id
  and c.start_date is not null and i.day between 1 and c.day_count;
