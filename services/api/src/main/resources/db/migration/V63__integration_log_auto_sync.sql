-- Automatic calendar sync (ADR 0025 update) logs its runs as 'auto-sync', so the Integrations page can show the last one.
alter table integration_log drop constraint if exists integration_log_kind_check;
alter table integration_log add constraint integration_log_kind_check check (kind in ('connect', 'sync', 'auto-sync', 'webhook', 'message'));
