-- Every received attachment is scanned for viruses before anyone can download it (ADR 0037).
alter table mail_attachments add column scan_status text not null default 'pending'
  check (scan_status in ('pending', 'clean', 'infected', 'skipped'));
alter table mail_attachments add column scan_detail text not null default '';
alter table mail_attachments add column scanned_at timestamptz;
-- attachments whose bytes were never kept (too large, or no file store) can't be downloaded or scanned
update mail_attachments set scan_status = 'skipped' where storage_key is null;
