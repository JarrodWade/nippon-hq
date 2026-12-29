-- Existing stays retain their prior (unspecified) booking status.
-- Only an affirmative flag designates a proposed itinerary stay.
alter table stays add column proposed_stay boolean;
