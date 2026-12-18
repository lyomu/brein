-- The wiki (ADR 0009, ADR 0012): nested pages edited together in real time.
--
-- A page's content is a Yjs document. The API never interprets it: it numbers each edit (seq),
-- stores it, and relays it. Editors periodically send a snapshot (the merged state plus readable
-- JSON and plain text) that replaces the edits it covers. Current content = state + later edits.

create table wiki_pages (
  id               uuid primary key,
  tenant_id        uuid not null references tenants (id),
  parent_id        uuid,
  title            text not null default '' check (length(title) <= 300),
  position         double precision not null default 0,
  -- What every member (not guests) may do; 'none' makes the page private to its grants.
  workspace_access text not null default 'editor'
                   check (workspace_access in ('none', 'viewer', 'commenter', 'editor')),
  state            bytea,
  state_seq        bigint not null default 0,
  last_seq         bigint not null default 0,
  content          jsonb,
  content_text     text not null default '',
  created_by       uuid not null,
  created_at       timestamptz not null default now(),
  updated_by       uuid,
  updated_at       timestamptz not null default now(),
  archived_at      timestamptz,
  archived_by      uuid,
  unique (tenant_id, id),
  check (parent_id is null or parent_id <> id),
  check (state_seq <= last_seq),
  foreign key (tenant_id, parent_id) references wiki_pages (tenant_id, id),
  foreign key (tenant_id, created_by) references memberships (tenant_id, id),
  foreign key (tenant_id, updated_by) references memberships (tenant_id, id),
  foreign key (tenant_id, archived_by) references memberships (tenant_id, id)
);
create index wiki_pages_children on wiki_pages (parent_id, position);

create table wiki_page_updates (
  tenant_id  uuid not null references tenants (id),
  page_id    uuid not null,
  seq        bigint not null,
  data       bytea not null,
  author_id  uuid not null,
  created_at timestamptz not null default now(),
  primary key (page_id, seq),
  foreign key (tenant_id, page_id) references wiki_pages (tenant_id, id) on delete cascade,
  foreign key (tenant_id, author_id) references memberships (tenant_id, id)
);

create table wiki_page_versions (
  id           uuid primary key,
  tenant_id    uuid not null references tenants (id),
  page_id      uuid not null,
  title        text not null,
  content      jsonb not null,
  content_text text not null,
  created_by   uuid not null,
  created_at   timestamptz not null default now(),
  unique (tenant_id, id),
  foreign key (tenant_id, page_id) references wiki_pages (tenant_id, id) on delete cascade,
  foreign key (tenant_id, created_by) references memberships (tenant_id, id)
);
create index wiki_page_versions_page on wiki_page_versions (page_id, created_at desc);

create table wiki_comments (
  id          uuid primary key,
  tenant_id   uuid not null references tenants (id),
  page_id     uuid not null,
  parent_id   uuid,
  author_id   uuid not null,
  body        text not null check (length(body) between 1 and 4000),
  quote       text check (length(quote) <= 500),
  created_at  timestamptz not null default now(),
  resolved_at timestamptz,
  resolved_by uuid,
  unique (tenant_id, id),
  foreign key (tenant_id, page_id) references wiki_pages (tenant_id, id) on delete cascade,
  foreign key (tenant_id, parent_id) references wiki_comments (tenant_id, id) on delete cascade,
  foreign key (tenant_id, author_id) references memberships (tenant_id, id),
  foreign key (tenant_id, resolved_by) references memberships (tenant_id, id)
);
create index wiki_comments_page on wiki_comments (page_id, created_at);

do $$
declare t text;
begin
  foreach t in array array['wiki_pages', 'wiki_page_updates', 'wiki_page_versions', 'wiki_comments'] loop
    execute format('alter table %I enable row level security', t);
    execute format(
      'create policy tenant_isolation on %I using (tenant_id = cb_current_tenant()) with check (tenant_id = cb_current_tenant())',
      t);
  end loop;
end $$;

grant select, insert, update, delete on wiki_pages, wiki_page_updates, wiki_page_versions, wiki_comments to ${app_role};
