-- One independently shareable file or live link per ticket. Copying a source
-- keeps the grant separate from the original and the rest of the email.
create table wallet_tickets (
  id uuid primary key default gen_random_uuid(),
  trip_id text not null references trips(id),
  owner_id text not null references users(id),
  name text not null,
  ticket_date date,
  idea_id text references ideas(id) on delete set null,
  document_id text references trip_documents(id) on delete set null,
  url text,
  mime text check (mime in ('image/jpeg', 'image/png', 'image/webp', 'application/pdf')),
  bytes bytea,
  preview bytea,
  revision uuid not null default gen_random_uuid(),
  created_at timestamptz not null default now(),
  unique (trip_id, owner_id, document_id),
  unique (trip_id, owner_id, id),
  check ((url is not null and mime is null and bytes is null and preview is null)
      or (url is null and mime is not null and bytes is not null and octet_length(bytes) between 1 and 8388608))
);

-- Removing either member revokes access. Rejoining cannot restore a grant.
create table wallet_ticket_viewers (
  ticket_id uuid not null,
  trip_id text not null,
  owner_id text not null,
  viewer_id text not null check (viewer_id <> owner_id),
  primary key (ticket_id, viewer_id),
  foreign key (trip_id, owner_id, ticket_id) references wallet_tickets(trip_id, owner_id, id) on delete cascade,
  foreign key (trip_id, owner_id) references trip_members(trip_id, user_id) on delete cascade,
  foreign key (trip_id, viewer_id) references trip_members(trip_id, user_id) on delete cascade
);

-- Invalidate open editors when membership revokes a share, too.
create function bump_ticket_revision_on_leave() returns trigger language plpgsql as $$
begin
  update wallet_tickets set revision = gen_random_uuid() where id in (
    select ticket_id from wallet_ticket_viewers
    where trip_id = old.trip_id and old.user_id in (owner_id, viewer_id)
  );
  return old;
end;
$$;
create trigger revoke_ticket_access before delete on trip_members
  for each row execute function bump_ticket_revision_on_leave();
