-- Bundle C (ADR 0024): native chat. Channels, groups and direct messages, threads, reactions, files.

create table chat_channels (
  id           uuid primary key,
  tenant_id    uuid not null references tenants (id),
  kind         text not null check (kind in ('channel', 'group', 'dm')),
  name         text not null default '' check (length(name) <= 80),
  topic        text not null default '' check (length(topic) <= 300),
  is_private   boolean not null default false,
  -- Only people who manage the workspace, and the channel's admins, may post.
  announcement boolean not null default false,
  -- For a direct message: the two member ids, sorted, so a pair has exactly one conversation.
  dm_key       text,
  created_by   uuid not null,
  archived_at  timestamptz,
  created_at   timestamptz not null default now(),
  unique (tenant_id, id),
  unique (tenant_id, dm_key),
  foreign key (tenant_id, created_by) references memberships (tenant_id, id),
  check (kind <> 'dm' or (dm_key is not null and is_private)),
  check (kind <> 'group' or is_private)
);
create unique index chat_channels_name on chat_channels (tenant_id, lower(name)) where kind = 'channel' and archived_at is null;

create table chat_members (
  tenant_id     uuid not null references tenants (id),
  channel_id    uuid not null,
  membership_id uuid not null,
  role          text not null default 'member' check (role in ('member', 'admin')),
  last_read_at  timestamptz not null default now(),
  muted         boolean not null default false,
  joined_at     timestamptz not null default now(),
  primary key (channel_id, membership_id),
  foreign key (tenant_id, channel_id) references chat_channels (tenant_id, id) on delete cascade,
  foreign key (tenant_id, membership_id) references memberships (tenant_id, id)
);
create index chat_members_person on chat_members (membership_id);

create table chat_messages (
  id         uuid primary key,
  tenant_id  uuid not null references tenants (id),
  channel_id uuid not null,
  author_id  uuid not null,
  -- A reply belongs to a thread: the id of the message that started it. One level only.
  parent_id  uuid,
  body       text not null default '' check (length(body) <= 4000),
  edited_at  timestamptz,
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  document   tsvector generated always as (to_tsvector('simple', body)) stored,
  unique (tenant_id, id),
  foreign key (tenant_id, channel_id) references chat_channels (tenant_id, id) on delete cascade,
  foreign key (tenant_id, author_id) references memberships (tenant_id, id),
  foreign key (tenant_id, parent_id) references chat_messages (tenant_id, id) on delete cascade
);
create index chat_messages_channel on chat_messages (channel_id, created_at desc);
create index chat_messages_thread on chat_messages (parent_id, created_at);
create index chat_messages_text on chat_messages using gin (document);

create table chat_reactions (
  tenant_id     uuid not null references tenants (id),
  message_id    uuid not null,
  membership_id uuid not null,
  emoji         text not null check (length(emoji) between 1 and 16),
  created_at    timestamptz not null default now(),
  primary key (message_id, membership_id, emoji),
  foreign key (tenant_id, message_id) references chat_messages (tenant_id, id) on delete cascade,
  foreign key (tenant_id, membership_id) references memberships (tenant_id, id)
);

-- Files live in the database for now behind a small store interface (ADR 0024); a file is
-- uploaded to a channel first and attached to a message when that is posted.
create table chat_files (
  id           uuid primary key,
  tenant_id    uuid not null references tenants (id),
  channel_id   uuid not null,
  message_id   uuid,
  uploaded_by  uuid not null,
  name         text not null check (length(name) between 1 and 200),
  content_type text not null,
  size         integer not null check (size between 1 and 10485760),
  data         bytea not null,
  created_at   timestamptz not null default now(),
  unique (tenant_id, id),
  foreign key (tenant_id, channel_id) references chat_channels (tenant_id, id) on delete cascade,
  foreign key (tenant_id, message_id) references chat_messages (tenant_id, id) on delete cascade,
  foreign key (tenant_id, uploaded_by) references memberships (tenant_id, id)
);
create index chat_files_message on chat_files (message_id);

do $$
declare t text;
begin
  foreach t in array array['chat_channels', 'chat_members', 'chat_messages', 'chat_reactions', 'chat_files'] loop
    execute format('alter table %I enable row level security', t);
    execute format('create policy tenant_isolation on %I using (tenant_id = cb_current_tenant()) with check (tenant_id = cb_current_tenant())', t);
    execute format('grant select, insert, update, delete on %I to ${app_role}', t);
  end loop;
end $$;
