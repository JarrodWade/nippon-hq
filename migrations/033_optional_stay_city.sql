-- A hotel may be booked before any city is saved. Keep the FK for linked cities.
alter table stays alter column city_id drop not null;
