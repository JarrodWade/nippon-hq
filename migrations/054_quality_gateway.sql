-- Record only coarse availability. No provider responses or account details.
alter table quality_runs add column gateway_status text
  check(gateway_status in ('ready','access','unavailable'));
alter table quality_runs add column attempts int not null default 1;
-- The first probes did not record whether a usable score came back.
update quality_runs set gateway_status='unavailable',finished_at=now() where probe and finished_at is null;
