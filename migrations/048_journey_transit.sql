-- Only suggested connections are optional. This never changes shared bookings.
alter table trip_members add column if not exists show_transit boolean not null default false;
