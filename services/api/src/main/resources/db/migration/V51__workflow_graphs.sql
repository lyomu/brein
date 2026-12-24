-- Workflows become versioned graphs of steps (condition, action, approval, wait), with schedules (ADR 0042).
-- Existing rules keep their conditions and actions; they are read as a straight-line graph until first edited.

alter table automation_rules drop constraint automation_rules_trigger_type_check;
alter table automation_rules add constraint automation_rules_trigger_type_check
  check (trigger_type in ('task.created', 'task.status_changed', 'request.created', 'webhook.received', 'schedule'));
alter table automation_rules
  add column published_version integer,
  -- {frequency: daily|weekly|monthly, time: "HH:mm", weekday: 1-7, day: 1-28, timeZone}
  add column schedule          jsonb,
  add column next_run_at       timestamptz,
  -- whose rights a scheduled run uses: the manager who last published it
  add column run_as            uuid,
  add foreign key (tenant_id, run_as) references memberships (tenant_id, id);
create index automation_rules_due on automation_rules (next_run_at) where enabled and trigger_type = 'schedule';

create table automation_rule_versions (
  id           uuid primary key,
  tenant_id    uuid not null references tenants (id),
  rule_id      uuid not null,
  version      integer not null check (version >= 1),
  graph        jsonb not null,
  status       text not null check (status in ('draft', 'published', 'retired')),
  created_by   uuid not null,
  created_at   timestamptz not null default now(),
  published_at timestamptz,
  unique (tenant_id, id),
  unique (rule_id, version),
  foreign key (tenant_id, rule_id) references automation_rules (tenant_id, id) on delete cascade,
  foreign key (tenant_id, created_by) references memberships (tenant_id, id)
);
create unique index automation_rule_versions_one_draft on automation_rule_versions (rule_id) where status = 'draft';

alter table automation_runs drop constraint automation_runs_status_check;
alter table automation_runs add constraint automation_runs_status_check
  check (status in ('succeeded', 'failed', 'waiting', 'rejected', 'skipped', 'cancelled'));
alter table automation_runs
  add column version      integer,
  add column current_node text,
  add column wake_at      timestamptz,
  add column slot         timestamptz,
  add column steps        integer not null default 0;
-- a scheduled time runs once, however many workers look at it
create unique index automation_runs_one_per_slot on automation_runs (rule_id, slot) where slot is not null;
create index automation_runs_wake on automation_runs (wake_at) where status = 'waiting' and wake_at is not null;

alter table automation_approvals add column node_id text;

do $$
declare t text;
begin
  foreach t in array array['automation_rule_versions'] loop
    execute format('alter table %I enable row level security', t);
    execute format('create policy tenant_isolation on %I using (tenant_id = cb_current_tenant()) with check (tenant_id = cb_current_tenant())', t);
    execute format('grant select, insert, update, delete on %I to ${app_role}', t);
  end loop;
end $$;
