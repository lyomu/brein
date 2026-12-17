-- Search (ADR 0011): one row per searchable item, kept current by the modules that own the item.
-- Every row says who may see it, so the permission check runs inside the query, before ranking.

create table search_documents (
  id                  uuid primary key,
  tenant_id           uuid not null references tenants (id),
  source_type         text not null,
  source_id           uuid not null,
  title               text not null,
  subtitle            text,
  body                text not null default '',
  link                text not null,
  -- 'permission': anyone holding required_permission across the workspace.
  -- 'grants': only those with a resource grant on (source_type, source_id), directly or via a team.
  access              text not null check (access in ('permission', 'grants')),
  required_permission text,
  updated_at          timestamptz not null default now(),
  document            tsvector generated always as (
    setweight(to_tsvector('simple', title), 'A') ||
    setweight(to_tsvector('simple', coalesce(subtitle, '')), 'B') ||
    setweight(to_tsvector('simple', body), 'C')) stored,
  content_hash        text generated always as (md5(title || chr(10) || coalesce(subtitle, '') || chr(10) || body)) stored,
  unique (tenant_id, id),
  unique (tenant_id, source_type, source_id),
  check ((access = 'permission') = (required_permission is not null))
);
create index search_documents_text on search_documents using gin (document);

-- Meaning-based vectors, one per document and model. Dimensions vary by model, so the column is
-- untyped; queries always filter on one model. Rows go stale when content_hash no longer matches.
create table search_embeddings (
  tenant_id    uuid not null references tenants (id),
  document_id  uuid not null,
  model        text not null,
  content_hash text not null,
  embedding    vector not null,
  created_at   timestamptz not null default now(),
  primary key (document_id, model),
  foreign key (tenant_id, document_id) references search_documents (tenant_id, id) on delete cascade
);

-- Which version of the index each workspace has; a lower version is rebuilt on start-up.
create table search_index_state (
  tenant_id  uuid primary key references tenants (id),
  version    int not null,
  rebuilt_at timestamptz not null default now()
);

do $$
declare t text;
begin
  foreach t in array array['search_documents', 'search_embeddings', 'search_index_state'] loop
    execute format('alter table %I enable row level security', t);
    execute format(
      'create policy tenant_isolation on %I using (tenant_id = cb_current_tenant()) with check (tenant_id = cb_current_tenant())',
      t);
  end loop;
end $$;

-- Workspaces whose index is older than p_version (ids only).
create function cb_search_rebuild_due(p_version int)
  returns setof uuid
  language sql stable security definer set search_path = public
  as $$
    select t.id from tenants t
    where not exists (select 1 from search_index_state s where s.tenant_id = t.id and s.version >= p_version)
  $$;

-- Workspaces with documents that have no current vector for p_model (ids only).
create function cb_search_embedding_due(p_model text)
  returns setof uuid
  language sql stable security definer set search_path = public
  as $$
    select distinct d.tenant_id from search_documents d
    where not exists (
      select 1 from search_embeddings e
      where e.document_id = d.id and e.model = p_model and e.content_hash = d.content_hash)
  $$;

revoke all on function cb_search_rebuild_due(int), cb_search_embedding_due(text) from public;
grant execute on function cb_search_rebuild_due(int), cb_search_embedding_due(text) to ${app_role};
grant select, insert, update, delete on search_documents, search_embeddings, search_index_state to ${app_role};
