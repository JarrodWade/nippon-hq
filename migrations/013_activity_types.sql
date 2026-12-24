-- Activity types are Food, Coffee, Sites, Events, and Travel.
-- Sight becomes Sites. Activity becomes Events. Reminder is flagged for review.

alter table ideas add column if not exists needs_type_review boolean not null default false;

update ideas set category = 'sites' where category = 'sight';
update ideas set category = 'events' where category = 'activity';
update ideas set category = 'events', needs_type_review = true where category = 'reminder';
update ideas
set category = 'events', needs_type_review = true
where category not in ('food', 'coffee', 'sites', 'events', 'travel');
