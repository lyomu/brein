-- Suggested edits on wiki pages (p1-24): a quote and the text someone proposes instead. The page
-- itself is only changed when an editor accepts, through the editor in the browser.
create table wiki_suggestions (
  id          uuid primary key,
  tenant_id   uuid not null references tenants (id),
  page_id     uuid not null,
  author_id   uuid not null,
  original    text not null check (length(original) between 1 and 2000),
  proposed    text not null check (length(proposed) <= 4000),
  note        text check (length(note) <= 500),
  status      text not null default 'open' check (status in ('open', 'accepted', 'rejected')),
  decided_by  uuid,
  decided_at  timestamptz,
  created_at  timestamptz not null default now(),
  unique (tenant_id, id),
  foreign key (tenant_id, page_id) references wiki_pages (tenant_id, id) on delete cascade,
  foreign key (tenant_id, author_id) references memberships (tenant_id, id),
  foreign key (tenant_id, decided_by) references memberships (tenant_id, id),
  check ((status = 'open') = (decided_by is null))
);
create index wiki_suggestions_page on wiki_suggestions (page_id, created_at);

alter table wiki_suggestions enable row level security;
create policy tenant_isolation on wiki_suggestions
  using (tenant_id = cb_current_tenant()) with check (tenant_id = cb_current_tenant());
grant select, insert, update, delete on wiki_suggestions to ${app_role};
