-- People ops rebuild (ADR 0023 update, December 2026): review forms answered step by step, self-reviews,
-- and one-to-ones with talking points both people keep and private notes only their writer sees.

alter table review_cycles
  add column questions    jsonb not null default '[]',
  add column self_reviews boolean not null default false;

alter table reviews
  add column kind         text not null default 'manager' check (kind in ('manager', 'self')),
  add column answers      jsonb not null default '{}',
  add column submitted_at timestamptz;

create table one_on_one_points (
  id             uuid primary key,
  tenant_id      uuid not null references tenants (id),
  one_on_one_id  uuid not null,
  author_id      uuid not null,
  body           text not null check (length(body) between 1 and 500),
  done           boolean not null default false,
  position       integer not null default 0,
  created_at     timestamptz not null default now(),
  unique (tenant_id, id),
  foreign key (tenant_id, one_on_one_id) references one_on_ones (tenant_id, id) on delete cascade,
  foreign key (tenant_id, author_id) references memberships (tenant_id, id)
);
create index one_on_one_points_meeting on one_on_one_points (one_on_one_id, position);

create table one_on_one_private_notes (
  id             uuid primary key,
  tenant_id      uuid not null references tenants (id),
  one_on_one_id  uuid not null,
  author_id      uuid not null,
  body           text not null default '' check (length(body) <= 10000),
  updated_at     timestamptz not null default now(),
  unique (tenant_id, id),
  unique (one_on_one_id, author_id),
  foreign key (tenant_id, one_on_one_id) references one_on_ones (tenant_id, id) on delete cascade,
  foreign key (tenant_id, author_id) references memberships (tenant_id, id)
);

create index leave_requests_dates on leave_requests (from_date, to_date) where status in ('pending', 'approved');

do $$
declare t text;
begin
  foreach t in array array['one_on_one_points', 'one_on_one_private_notes'] loop
    execute format('alter table %I enable row level security', t);
    execute format('create policy tenant_isolation on %I using (tenant_id = cb_current_tenant()) with check (tenant_id = cb_current_tenant())', t);
    execute format('grant select, insert, update, delete on %I to ${app_role}', t);
  end loop;
end $$;
