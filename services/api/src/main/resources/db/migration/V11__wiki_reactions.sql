-- Emoji reactions on wiki pages and their comments (p1-24). One of each emoji per person per target.
create table wiki_reactions (
  id         uuid primary key,
  tenant_id  uuid not null references tenants (id),
  page_id    uuid not null,
  comment_id uuid,
  member_id  uuid not null,
  emoji      text not null check (length(emoji) between 1 and 16),
  created_at timestamptz not null default now(),
  unique (tenant_id, id),
  foreign key (tenant_id, page_id) references wiki_pages (tenant_id, id) on delete cascade,
  foreign key (tenant_id, comment_id) references wiki_comments (tenant_id, id) on delete cascade,
  foreign key (tenant_id, member_id) references memberships (tenant_id, id)
);
create unique index wiki_reactions_once
  on wiki_reactions (page_id, coalesce(comment_id, '00000000-0000-0000-0000-000000000000'::uuid), member_id, emoji);
create index wiki_reactions_page on wiki_reactions (page_id);

alter table wiki_reactions enable row level security;
create policy tenant_isolation on wiki_reactions
  using (tenant_id = cb_current_tenant()) with check (tenant_id = cb_current_tenant());
grant select, insert, delete on wiki_reactions to ${app_role};
