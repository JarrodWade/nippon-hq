-- Idempotency key for dedicated POST /api/expenses/draft submissions.
alter table expenses
  add column if not exists draft_request_id text,
  add column if not exists created_by text references users(id);

create unique index if not exists expenses_draft_request_unique
  on expenses (trip_id, created_by, draft_request_id)
  where draft_request_id is not null;
