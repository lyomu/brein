-- Wiki blocks (ADR 0046): who has been told about a mention, and reminders set on dates in a page.
--
-- Both are kept in step with the page's readable content each time an editor saves a snapshot.
-- Files on a page use the shared record files with subject type 'wiki_page' (no table here).

create table wiki_mentions (
  tenant_id     uuid not null references tenants (id),
  page_id       uuid not null,
  membership_id uuid not null,
  block_id      text not null default '' check (length(block_id) <= 64),
  first_seen    timestamptz not null default now(),
  primary key (tenant_id, page_id, membership_id),
  foreign key (tenant_id, page_id) references wiki_pages (tenant_id, id) on delete cascade,
  foreign key (tenant_id, membership_id) references memberships (tenant_id, id) on delete cascade
);

create table wiki_reminders (
  id            uuid primary key,
  tenant_id     uuid not null references tenants (id),
  page_id       uuid not null,
  -- the date chip's own id inside the page, so an edit moves the reminder instead of adding one
  node_id       text not null check (length(node_id) between 1 and 64),
  membership_id uuid not null,
  remind_at     timestamptz not null,
  label         text not null default '' check (length(label) <= 200),
  sent_at       timestamptz,
  created_at    timestamptz not null default now(),
  unique (tenant_id, page_id, node_id),
  foreign key (tenant_id, page_id) references wiki_pages (tenant_id, id) on delete cascade,
  foreign key (tenant_id, membership_id) references memberships (tenant_id, id) on delete cascade
);

create index wiki_reminders_due on wiki_reminders (remind_at) where sent_at is null;

do $$
declare t text;
begin
  foreach t in array array['wiki_mentions', 'wiki_reminders'] loop
    execute format('alter table %I enable row level security', t);
    execute format('create policy tenant_isolation on %I using (tenant_id = cb_current_tenant()) with check (tenant_id = cb_current_tenant())', t);
    execute format('grant select, insert, update, delete on %I to ${app_role}', t);
  end loop;
end $$;
