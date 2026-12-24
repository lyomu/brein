-- Reply drafts written in Brain's own composer (ADR 0038). One per person per conversation; it is
-- the author's alone, even in a shared inbox, and is removed when the reply is sent.
create table mail_reply_drafts (
  id                  uuid primary key,
  tenant_id           uuid not null references tenants (id),
  mailbox_id          uuid not null,
  thread_id           uuid not null,
  author_id           uuid not null,
  reply_to_message_id uuid,
  to_addrs            text[] not null default '{}',
  subject             text not null default '' check (length(subject) <= 300),
  body                text not null default '' check (length(body) <= 200000),
  updated_at          timestamptz not null default now(),
  unique (tenant_id, id),
  unique (thread_id, author_id),
  foreign key (tenant_id, mailbox_id) references mailboxes (tenant_id, id) on delete cascade,
  foreign key (tenant_id, thread_id) references mail_threads (tenant_id, id) on delete cascade,
  foreign key (tenant_id, author_id) references memberships (tenant_id, id) on delete cascade
);

alter table mail_reply_drafts enable row level security;
create policy tenant_isolation on mail_reply_drafts using (tenant_id = cb_current_tenant()) with check (tenant_id = cb_current_tenant());
grant select, insert, update, delete on mail_reply_drafts to ${app_role};
