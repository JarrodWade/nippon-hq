-- Wallet photos live only in private Blob. Never attach them to trip documents.
create table purchase_receipts (
  id uuid primary key,
  user_id text not null references users(id),
  trip_id text not null references trips(id),
  shop text not null,
  purchased date not null,
  currency text not null check (currency in ('JPY','USD')),
  amount integer check (amount >= 0),
  tax_free boolean not null,
  photos smallint not null check (photos between 1 and 4),
  revision uuid not null,
  created_at timestamptz not null default now(),
  ready boolean not null default false
);
create index purchase_wallet on purchase_receipts(user_id, trip_id, purchased desc);
