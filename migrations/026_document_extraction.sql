-- Per-document background extraction state, inbound grouping, and content hashing.
-- Folder status (waiting/kept/placed) stays decoupled from extraction_status.

alter table trip_documents
  add column if not exists source_inbound_id text references inbound_mail(id) on delete set null,
  add column if not exists content_hash text,
  add column if not exists extraction_status text not null default 'idle'
    check (extraction_status in ('idle', 'queued', 'reading', 'ready', 'needs_attention', 'failed', 'applied', 'skipped')),
  add column if not exists extracted_items jsonb not null default '[]'::jsonb,
  add column if not exists extraction_meta jsonb,
  add column if not exists extraction_error text,
  add column if not exists extraction_attempts int not null default 0,
  add column if not exists extraction_started_at timestamptz,
  add column if not exists extracted_at timestamptz;

create index if not exists trip_documents_extraction_idx
  on trip_documents (trip_id, status, extraction_status);

create index if not exists trip_documents_hash_idx
  on trip_documents (trip_id, content_hash) where deleted_at is null;
