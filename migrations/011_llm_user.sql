alter table llm_usage add column if not exists user_id text;
create index if not exists llm_usage_user_time on llm_usage (user_id, used_at);
