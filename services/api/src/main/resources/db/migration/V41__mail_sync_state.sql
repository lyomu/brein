-- Sync bookkeeping (ADR 0037): which worker currently owns a mailbox, and when it last tried.
alter table mailboxes add column sync_lease_until timestamptz;
alter table mailboxes add column last_attempt timestamptz;
