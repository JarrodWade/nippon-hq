alter table trips add column if not exists start_date text;
alter table trips add column if not exists end_date text;
alter table trips add constraint trip_date_order check (
  (start_date is null and end_date is null) or
  (start_date is not null and end_date is not null and start_date <= end_date)
);
