-- Preserve a forwarded ticket button separately from the email text used for extraction.
alter table inbound_mail add column ticket_url text;
