-- Advanced reporting (ADR 0034, p5-09): saved reports built from a fixed catalogue, and schedules.

create table saved_reports (
  id         uuid primary key,
  tenant_id  uuid not null references tenants (id),
  name       text not null check (length(name) between 1 and 120),
  dataset    text not null check (dataset in ('tasks', 'requests', 'expenses', 'purchase_orders', 'opportunities')),
  group_by   text not null,
  measure    text not null default 'count' check (measure in ('count', 'sum_cents', 'avg_hours')),
  from_date  date,
  to_date    date,
  owner_id   uuid not null,
  shared     boolean not null default false,
  created_at timestamptz not null default now(),
  unique (tenant_id, id),
  foreign key (tenant_id, owner_id) references memberships (tenant_id, id)
);

create table report_schedules (
  id          uuid primary key,
  tenant_id   uuid not null references tenants (id),
  report_id   uuid not null,
  frequency   text not null check (frequency in ('daily', 'weekly', 'monthly')),
  next_run_at timestamptz not null,
  last_run_at timestamptz,
  created_by  uuid not null,
  unique (tenant_id, id),
  unique (tenant_id, report_id, created_by),
  foreign key (tenant_id, report_id) references saved_reports (tenant_id, id) on delete cascade,
  foreign key (tenant_id, created_by) references memberships (tenant_id, id)
);

do $$
declare t text;
begin
  foreach t in array array['saved_reports', 'report_schedules'] loop
    execute format('alter table %I enable row level security', t);
    execute format('create policy tenant_isolation on %I using (tenant_id = cb_current_tenant()) with check (tenant_id = cb_current_tenant())', t);
    execute format('grant select, insert, update, delete on %I to ${app_role}', t);
  end loop;
end $$;
