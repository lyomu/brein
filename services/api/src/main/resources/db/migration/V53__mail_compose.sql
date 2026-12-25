-- Writing mail in Brain (ADR 0037, update "a full mail client"): Bcc, formatted bodies, files and
-- forwarding on the outbound queue; drafts of new messages beside reply drafts; uploaded files.

alter table mail_outbound
  add column bcc_addrs  text[] not null default '{}',
  add column body_html  text check (body_html is null or length(body_html) <= 500000),
  add column forward_of uuid;

-- A draft with no conversation is a new message. Several are allowed per person (nulls are distinct
-- in the (thread_id, author_id) unique key).
alter table mail_reply_drafts
  alter column thread_id drop not null,
  add column cc_addrs   text[] not null default '{}',
  add column bcc_addrs  text[] not null default '{}',
  add column body_html  text check (body_html is null or length(body_html) <= 500000),
  add column forward_of uuid,
  add column upload_ids uuid[] not null default '{}';

-- Files attached while writing. Stored in the file store at upload (or in `content` when no file
-- store is configured), tied to the outbound message
-- when it is queued; ones never sent are removed after a day unless a draft still holds them.
create table mail_uploads (
  id           uuid primary key,
  tenant_id    uuid not null references tenants (id),
  mailbox_id   uuid not null,
  uploaded_by  uuid not null,
  file_name    text not null check (length(file_name) between 1 and 255),
  content_type text not null default 'application/octet-stream',
  size_bytes   bigint not null check (size_bytes >= 0),
  storage_key  text,
  content      bytea,
  check ((storage_key is null) <> (content is null)),
  outbound_id  uuid,
  created_at   timestamptz not null default now(),
  unique (tenant_id, id),
  foreign key (tenant_id, mailbox_id) references mailboxes (tenant_id, id) on delete cascade,
  foreign key (tenant_id, uploaded_by) references memberships (tenant_id, id) on delete cascade,
  foreign key (tenant_id, outbound_id) references mail_outbound (tenant_id, id) on delete set null (outbound_id)
);
create index mail_uploads_outbound on mail_uploads (outbound_id);

alter table mail_uploads enable row level security;
create policy tenant_isolation on mail_uploads using (tenant_id = cb_current_tenant()) with check (tenant_id = cb_current_tenant());
grant select, insert, update, delete on mail_uploads to ${app_role};
