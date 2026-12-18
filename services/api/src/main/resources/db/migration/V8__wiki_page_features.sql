-- Wiki page features: locking, favourites, "notify me" and view analytics.

alter table wiki_pages
  add column locked_at timestamptz,
  add column locked_by uuid,
  add constraint wiki_pages_locked_by_fk foreign key (tenant_id, locked_by) references memberships (tenant_id, id),
  add constraint wiki_pages_lock_pair check ((locked_at is null) = (locked_by is null));

-- A person's starred pages. Private to them: nobody else can read the list.
create table wiki_favourites (
  tenant_id     uuid not null references tenants (id),
  membership_id uuid not null,
  page_id       uuid not null,
  created_at    timestamptz not null default now(),
  primary key (membership_id, page_id),
  foreign key (tenant_id, membership_id) references memberships (tenant_id, id) on delete cascade,
  foreign key (tenant_id, page_id) references wiki_pages (tenant_id, id) on delete cascade
);

-- "Notify me" per person and page. No row means the default: comments only.
create table wiki_subscriptions (
  tenant_id     uuid not null references tenants (id),
  membership_id uuid not null,
  page_id       uuid not null,
  mode          text not null check (mode in ('all', 'none')),
  primary key (membership_id, page_id),
  foreign key (tenant_id, membership_id) references memberships (tenant_id, id) on delete cascade,
  foreign key (tenant_id, page_id) references wiki_pages (tenant_id, id) on delete cascade
);
create index wiki_subscriptions_page on wiki_subscriptions (page_id);

-- How often each person has opened a page.
create table wiki_page_views (
  tenant_id      uuid not null references tenants (id),
  page_id        uuid not null,
  membership_id  uuid not null,
  views          integer not null default 1,
  last_viewed_at timestamptz not null default now(),
  primary key (page_id, membership_id),
  foreign key (tenant_id, page_id) references wiki_pages (tenant_id, id) on delete cascade,
  foreign key (tenant_id, membership_id) references memberships (tenant_id, id) on delete cascade
);

do $$
declare t text;
begin
  foreach t in array array['wiki_favourites', 'wiki_subscriptions', 'wiki_page_views'] loop
    execute format('alter table %I enable row level security', t);
    execute format(
      'create policy tenant_isolation on %I using (tenant_id = cb_current_tenant()) with check (tenant_id = cb_current_tenant())',
      t);
  end loop;
end $$;

grant select, insert, update, delete on wiki_favourites, wiki_subscriptions, wiki_page_views to ${app_role};
