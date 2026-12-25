-- Optional hotel clocks so checkout and check-in can sit in the day's time order.

alter table stays add column if not exists check_in_time text;
alter table stays add column if not exists check_out_time text;
