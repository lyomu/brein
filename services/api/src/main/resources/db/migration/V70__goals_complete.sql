-- Goals completed (ADR 0021 update, December 2026): key results measured by a number (from a start value to a
-- target, e.g. 0 to 50 customers), personal goals, and check-ins (a health, the progress at the time and a note).

alter table key_results
  add column kind          text not null default 'percent' check (kind in ('percent', 'metric')),
  add column start_value   numeric(18, 4),
  add column target_value  numeric(18, 4),
  add column current_value numeric(18, 4),
  add column unit          text not null default '' check (length(unit) <= 20);
alter table key_results add constraint key_results_metric_shape
  check (kind = 'percent' or (start_value is not null and target_value is not null and start_value <> target_value));

alter table goals drop constraint goals_level_check;
alter table goals add constraint goals_level_check check (level in ('company', 'department', 'team', 'individual'));

create table goal_updates (
  id         uuid primary key,
  tenant_id  uuid not null references tenants (id),
  goal_id    uuid not null,
  author_id  uuid not null,
  health     text not null check (health in ('on_track', 'at_risk', 'off_track')),
  progress   smallint not null check (progress between 0 and 100),
  body       text not null default '' check (length(body) <= 5000),
  created_at timestamptz not null default now(),
  unique (tenant_id, id),
  foreign key (tenant_id, goal_id) references goals (tenant_id, id) on delete cascade,
  foreign key (tenant_id, author_id) references memberships (tenant_id, id)
);
create index goal_updates_goal on goal_updates (goal_id, created_at desc);

do $$
declare t text;
begin
  foreach t in array array['goal_updates'] loop
    execute format('alter table %I enable row level security', t);
    execute format('create policy tenant_isolation on %I using (tenant_id = cb_current_tenant()) with check (tenant_id = cb_current_tenant())', t);
    execute format('grant select, insert, update, delete on %I to ${app_role}', t);
  end loop;
end $$;
