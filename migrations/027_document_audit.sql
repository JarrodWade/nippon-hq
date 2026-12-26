-- No cascading references to mutable documents, receipts or History.
create table document_audit (
  seq bigint generated always as identity primary key,
  recorded_at timestamptz not null default clock_timestamp(),
  trip_id text not null,
  trace_id text not null,
  document_id text,
  file_id text,
  actor_id text not null,
  event text not null,
  target_kind text,
  target_id text,
  details jsonb not null default '{}'
);
create index document_audit_trace on document_audit(trip_id, trace_id, seq);
create index document_audit_doc on document_audit(trip_id, document_id, seq);
create index document_audit_file on document_audit(trip_id, file_id) where event='uploaded';
create index document_audit_target on document_audit(trip_id, target_kind, target_id)
  where event in ('created', 'reused', 'attached', 'file_attached', 'file_detached');

-- Only the migration owner can read evidence by default. No application read API.
create table document_decision_evidence (
  event_seq bigint primary key references document_audit(seq),
  event_signal boolean not null,
  rail_signal boolean not null,
  explicit_rail boolean not null,
  hotel_signal boolean not null,
  flight_pairs integer not null,
  truncated boolean not null
);
revoke all on document_audit, document_decision_evidence from public;
alter table document_decision_evidence enable row level security;
create policy evidence_append on document_decision_evidence for insert with check (true);

create function reject_audit_mutation() returns trigger language plpgsql as $$
begin
  raise exception 'Document audit records are append-only';
end;
$$;
create trigger immutable_document_audit before update or delete or truncate on document_audit
  for each statement execute function reject_audit_mutation();
create trigger immutable_document_evidence before update or delete or truncate on document_decision_evidence
  for each statement execute function reject_audit_mutation();
