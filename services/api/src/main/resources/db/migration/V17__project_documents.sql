-- Wiki pages attached to a project (p2-07). The link is only a pointer: who can open the page is
-- still decided by the page's own access, and who can open the project by the project's.

create table project_documents (
  tenant_id  uuid not null references tenants (id),
  project_id uuid not null,
  page_id    uuid not null,
  added_by   uuid not null,
  created_at timestamptz not null default now(),
  primary key (project_id, page_id),
  foreign key (tenant_id, project_id) references projects (tenant_id, id) on delete cascade,
  foreign key (tenant_id, page_id) references wiki_pages (tenant_id, id) on delete cascade,
  foreign key (tenant_id, added_by) references memberships (tenant_id, id)
);
create index project_documents_page on project_documents (page_id);

alter table project_documents enable row level security;
create policy tenant_isolation on project_documents
  using (tenant_id = cb_current_tenant()) with check (tenant_id = cb_current_tenant());

grant select, insert, delete on project_documents to ${app_role};
