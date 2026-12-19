-- Email module (ADR 0037): company domains, mailboxes synced over IMAP, threads and messages, an outbound
-- queue, internal notes and links to other records. Credentials are stored sealed (never plain).

create table mail_domains (
  id             uuid primary key,
  tenant_id      uuid not null references tenants (id),
  domain         text not null check (domain ~ '^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$'),
  token          text not null,
  status         text not null default 'pending' check (status in ('pending', 'verified', 'broken')),
  records        jsonb not null default '[]',
  last_checked   timestamptz,
  verified_at    timestamptz,
  created_by     uuid not null,
  created_at     timestamptz not null default now(),
  unique (tenant_id, id),
  unique (tenant_id, domain),
  foreign key (tenant_id, created_by) references memberships (tenant_id, id)
);

create table mailboxes (
  id             uuid primary key,
  tenant_id      uuid not null references tenants (id),
  address        text not null check (address ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  kind           text not null check (kind in ('personal', 'shared')),
  owner_id       uuid,
  display_name   text not null default '',
  imap_host      text not null,
  imap_port      integer not null check (imap_port between 1 and 65535),
  imap_tls       text not null default 'tls' check (imap_tls in ('tls', 'starttls', 'none')),
  smtp_host      text,
  smtp_port      integer check (smtp_port is null or smtp_port between 1 and 65535),
  smtp_tls       text not null default 'starttls' check (smtp_tls in ('tls', 'starttls', 'none')),
  auth_type      text not null default 'password' check (auth_type in ('password', 'oauth')),
  username       text not null,
  credentials    text not null,
  send_via       text not null default 'brain' check (send_via in ('brain', 'own_smtp')),
  health         text not null default 'new' check (health in ('new', 'ok', 'needs_attention')),
  health_detail  text not null default '',
  last_sync      timestamptz,
  backfill_days  integer not null default 90 check (backfill_days between 0 and 3650),
  signature      text not null default '',
  disconnected_at timestamptz,
  created_by     uuid not null,
  created_at     timestamptz not null default now(),
  unique (tenant_id, id),
  unique (tenant_id, address),
  check ((kind = 'personal') = (owner_id is not null)),
  foreign key (tenant_id, owner_id) references memberships (tenant_id, id),
  foreign key (tenant_id, created_by) references memberships (tenant_id, id)
);

create table mailbox_members (
  tenant_id     uuid not null references tenants (id),
  mailbox_id    uuid not null,
  membership_id uuid not null,
  role          text not null default 'member' check (role in ('member', 'manager')),
  primary key (mailbox_id, membership_id),
  foreign key (tenant_id, mailbox_id) references mailboxes (tenant_id, id) on delete cascade,
  foreign key (tenant_id, membership_id) references memberships (tenant_id, id) on delete cascade
);

create table mail_folders (
  id           uuid primary key,
  tenant_id    uuid not null references tenants (id),
  mailbox_id   uuid not null,
  name         text not null,
  role         text not null default 'other' check (role in ('inbox', 'sent', 'drafts', 'trash', 'archive', 'junk', 'other')),
  uid_validity bigint,
  highest_uid  bigint not null default 0,
  highest_modseq bigint,
  last_polled  timestamptz,
  unique (tenant_id, id),
  unique (mailbox_id, name),
  foreign key (tenant_id, mailbox_id) references mailboxes (tenant_id, id) on delete cascade
);

create table mail_threads (
  id            uuid primary key,
  tenant_id     uuid not null references tenants (id),
  mailbox_id    uuid not null,
  subject       text not null default '',
  participants  text[] not null default '{}',
  last_message_at timestamptz not null default now(),
  message_count integer not null default 0,
  status        text not null default 'open' check (status in ('open', 'waiting', 'closed')),
  assignee_id   uuid,
  unique (tenant_id, id),
  foreign key (tenant_id, mailbox_id) references mailboxes (tenant_id, id) on delete cascade,
  foreign key (tenant_id, assignee_id) references memberships (tenant_id, id)
);
create index mail_threads_box on mail_threads (mailbox_id, last_message_at desc);

create table mail_messages (
  id            uuid primary key,
  tenant_id     uuid not null references tenants (id),
  mailbox_id    uuid not null,
  thread_id     uuid not null,
  folder_id     uuid,
  uid           bigint,
  message_id    text,
  in_reply_to   text,
  refs          text[] not null default '{}',
  from_addr     text not null default '',
  from_name     text not null default '',
  to_addrs      text[] not null default '{}',
  cc_addrs      text[] not null default '{}',
  subject       text not null default '',
  sent_at       timestamptz not null default now(),
  snippet       text not null default '',
  body_text     text not null default '',
  has_html      boolean not null default false,
  flags         text[] not null default '{}',
  direction     text not null default 'in' check (direction in ('in', 'out')),
  raw_key       text,
  search        tsvector generated always as (to_tsvector('simple', coalesce(subject, '') || ' ' || coalesce(body_text, '') || ' ' || coalesce(from_addr, ''))) stored,
  unique (tenant_id, id),
  foreign key (tenant_id, mailbox_id) references mailboxes (tenant_id, id) on delete cascade,
  foreign key (tenant_id, thread_id) references mail_threads (tenant_id, id) on delete cascade,
  foreign key (tenant_id, folder_id) references mail_folders (tenant_id, id) on delete set null (folder_id)
);
create index mail_messages_thread on mail_messages (thread_id, sent_at);
create index mail_messages_msgid on mail_messages (mailbox_id, message_id);
create index mail_messages_search on mail_messages using gin (search);
create unique index mail_messages_uid on mail_messages (folder_id, uid) where folder_id is not null and uid is not null;

create table mail_attachments (
  id          uuid primary key,
  tenant_id   uuid not null references tenants (id),
  message_id  uuid not null,
  file_name   text not null,
  content_type text not null default 'application/octet-stream',
  size_bytes  bigint not null default 0,
  storage_key text,
  content_id  text,
  unique (tenant_id, id),
  foreign key (tenant_id, message_id) references mail_messages (tenant_id, id) on delete cascade
);

create table mail_outbound (
  id            uuid primary key,
  tenant_id     uuid not null references tenants (id),
  mailbox_id    uuid not null,
  thread_id     uuid,
  to_addrs      text[] not null,
  cc_addrs      text[] not null default '{}',
  subject       text not null,
  body_text     text not null,
  in_reply_to   text,
  idempotency_key text not null,
  status        text not null default 'queued' check (status in ('queued', 'sending', 'sent', 'failed', 'cancelled')),
  route         text,
  attempts      integer not null default 0,
  provider_id   text,
  last_error    text,
  send_after    timestamptz not null default now(),
  created_by    uuid not null,
  created_at    timestamptz not null default now(),
  unique (tenant_id, id),
  unique (mailbox_id, idempotency_key),
  foreign key (tenant_id, mailbox_id) references mailboxes (tenant_id, id) on delete cascade,
  foreign key (tenant_id, thread_id) references mail_threads (tenant_id, id) on delete set null (thread_id),
  foreign key (tenant_id, created_by) references memberships (tenant_id, id)
);

create table mail_suppressions (
  tenant_id  uuid not null references tenants (id),
  address    text not null,
  reason     text not null default 'bounce',
  created_at timestamptz not null default now(),
  primary key (tenant_id, address)
);

create table mail_thread_notes (
  id         uuid primary key,
  tenant_id  uuid not null references tenants (id),
  thread_id  uuid not null,
  author_id  uuid not null,
  body       text not null check (length(body) between 1 and 5000),
  created_at timestamptz not null default now(),
  unique (tenant_id, id),
  foreign key (tenant_id, thread_id) references mail_threads (tenant_id, id) on delete cascade,
  foreign key (tenant_id, author_id) references memberships (tenant_id, id)
);

create table mail_entity_links (
  id          uuid primary key,
  tenant_id   uuid not null references tenants (id),
  thread_id   uuid not null,
  entity_type text not null check (entity_type in ('contact', 'deal', 'task', 'ticket', 'page')),
  entity_id   uuid not null,
  source      text not null default 'manual' check (source in ('auto', 'manual')),
  created_by  uuid,
  created_at  timestamptz not null default now(),
  unique (tenant_id, id),
  unique (thread_id, entity_type, entity_id),
  foreign key (tenant_id, thread_id) references mail_threads (tenant_id, id) on delete cascade
);

do $$
declare t text;
begin
  foreach t in array array['mail_domains', 'mailboxes', 'mailbox_members', 'mail_folders', 'mail_threads', 'mail_messages',
      'mail_attachments', 'mail_outbound', 'mail_suppressions', 'mail_thread_notes', 'mail_entity_links'] loop
    execute format('alter table %I enable row level security', t);
    execute format('create policy tenant_isolation on %I using (tenant_id = cb_current_tenant()) with check (tenant_id = cb_current_tenant())', t);
    execute format('grant select, insert, update, delete on %I to ${app_role}', t);
  end loop;
end $$;
