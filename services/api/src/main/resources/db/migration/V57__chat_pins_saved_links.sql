-- Chat, the full interface (ADR 0024 update): pinned messages per conversation, each person's saved
-- messages, and previews of the links people post.

create table chat_pins (
  tenant_id  uuid not null references tenants (id),
  message_id uuid not null primary key,
  channel_id uuid not null,
  pinned_by  uuid not null,
  pinned_at  timestamptz not null default now(),
  foreign key (tenant_id, message_id) references chat_messages (tenant_id, id) on delete cascade,
  foreign key (tenant_id, channel_id) references chat_channels (tenant_id, id) on delete cascade,
  foreign key (tenant_id, pinned_by) references memberships (tenant_id, id)
);
create index chat_pins_channel on chat_pins (channel_id, pinned_at desc);

-- Saved for later: private to the person who saved it.
create table chat_saved (
  tenant_id     uuid not null references tenants (id),
  membership_id uuid not null,
  message_id    uuid not null,
  saved_at      timestamptz not null default now(),
  primary key (membership_id, message_id),
  foreign key (tenant_id, message_id) references chat_messages (tenant_id, id) on delete cascade,
  foreign key (tenant_id, membership_id) references memberships (tenant_id, id)
);

-- One row per link per workspace: fetched once (only public https addresses), kept for reuse.
-- 'pending' until the fetch runs; 'none' when there is nothing to show (refused, failed, no title).
create table chat_link_previews (
  id          uuid primary key,
  tenant_id   uuid not null references tenants (id),
  url         text not null check (length(url) <= 2000),
  status      text not null default 'pending' check (status in ('pending', 'ok', 'none')),
  title       text not null default '' check (length(title) <= 300),
  description text not null default '' check (length(description) <= 500),
  site_name   text not null default '' check (length(site_name) <= 100),
  image_url   text check (length(image_url) <= 2000),
  fetched_at  timestamptz,
  created_at  timestamptz not null default now(),
  unique (tenant_id, id),
  unique (tenant_id, url)
);

-- The links in a message, in the order they appear (up to three get a preview).
create table chat_message_links (
  tenant_id  uuid not null references tenants (id),
  message_id uuid not null,
  preview_id uuid not null,
  position   smallint not null,
  primary key (message_id, preview_id),
  foreign key (tenant_id, message_id) references chat_messages (tenant_id, id) on delete cascade,
  foreign key (tenant_id, preview_id) references chat_link_previews (tenant_id, id) on delete cascade
);
create index chat_message_links_preview on chat_message_links (preview_id);

do $$
declare t text;
begin
  foreach t in array array['chat_pins', 'chat_saved', 'chat_link_previews', 'chat_message_links'] loop
    execute format('alter table %I enable row level security', t);
    execute format('create policy tenant_isolation on %I using (tenant_id = cb_current_tenant()) with check (tenant_id = cb_current_tenant())', t);
    execute format('grant select, insert, update, delete on %I to ${app_role}', t);
  end loop;
end $$;
