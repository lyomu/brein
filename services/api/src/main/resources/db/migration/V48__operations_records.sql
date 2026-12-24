-- Asset history and maintenance, renewal reminders, budget alerts, request priority and decision notes (ADR 0040).

alter table assets
  add column notes          text not null default '' check (length(notes) <= 5000),
  add column warranty_until date,
  add column reminded_on    date;

create table asset_events (
  id         uuid primary key,
  tenant_id  uuid not null references tenants (id),
  asset_id   uuid not null,
  kind       text not null check (kind in ('added', 'assigned', 'returned', 'status', 'edited', 'maintenance')),
  detail     text not null default '' check (length(detail) <= 500),
  person_id  uuid,
  actor_id   uuid not null,
  created_at timestamptz not null default now(),
  unique (tenant_id, id),
  foreign key (tenant_id, asset_id) references assets (tenant_id, id) on delete cascade,
  foreign key (tenant_id, person_id) references memberships (tenant_id, id) on delete set null (person_id),
  foreign key (tenant_id, actor_id) references memberships (tenant_id, id)
);
create index asset_events_asset on asset_events (asset_id, created_at desc);

create table asset_maintenance (
  id           uuid primary key,
  tenant_id    uuid not null references tenants (id),
  asset_id     uuid not null,
  title        text not null check (length(title) between 1 and 160),
  due_on       date not null,
  every_months integer check (every_months between 1 and 120),
  done_on      date,
  cost_cents   bigint check (cost_cents >= 0),
  note         text not null default '' check (length(note) <= 1000),
  reminded_on  date,
  created_by   uuid not null,
  created_at   timestamptz not null default now(),
  unique (tenant_id, id),
  foreign key (tenant_id, asset_id) references assets (tenant_id, id) on delete cascade,
  foreign key (tenant_id, created_by) references memberships (tenant_id, id)
);
create index asset_maintenance_asset on asset_maintenance (asset_id, due_on);

alter table licences
  add column notes       text not null default '' check (length(notes) <= 5000),
  add column reminded_on date;

-- The highest level (80 or 100 per cent) the owner has been told about.
alter table budgets add column alerted_percent integer not null default 0;

alter table requests add column priority text not null default 'normal' check (priority in ('low', 'normal', 'high', 'urgent'));
alter table leave_requests add column decision_note text not null default '' check (length(decision_note) <= 1000);

do $$
declare t text;
begin
  foreach t in array array['asset_events', 'asset_maintenance'] loop
    execute format('alter table %I enable row level security', t);
    execute format('create policy tenant_isolation on %I using (tenant_id = cb_current_tenant()) with check (tenant_id = cb_current_tenant())', t);
    execute format('grant select, insert, update, delete on %I to ${app_role}', t);
  end loop;
end $$;
