-- Milestones (dated checkpoints in a project) and dependencies between tasks (this waits on that).

create table milestones (
  id          uuid primary key,
  tenant_id   uuid not null references tenants (id),
  project_id  uuid not null,
  name        text not null check (length(name) between 1 and 120),
  description text not null default '' check (length(description) <= 2000),
  due_date    date,
  status      text not null default 'open' check (status in ('open', 'reached')),
  reached_at  timestamptz,
  position    double precision not null default 0,
  created_by  uuid not null,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  unique (tenant_id, id),
  foreign key (tenant_id, project_id) references projects (tenant_id, id),
  foreign key (tenant_id, created_by) references memberships (tenant_id, id)
);
create index milestones_project on milestones (project_id, position);

alter table tasks add column milestone_id uuid;
alter table tasks add foreign key (tenant_id, milestone_id) references milestones (tenant_id, id) on delete set null (milestone_id);
create index tasks_milestone on tasks (milestone_id) where milestone_id is not null;

create table task_dependencies (
  id         uuid primary key,
  tenant_id  uuid not null references tenants (id),
  blocker_id uuid not null,
  blocked_id uuid not null,
  created_by uuid not null,
  created_at timestamptz not null default now(),
  unique (blocker_id, blocked_id),
  check (blocker_id <> blocked_id),
  foreign key (tenant_id, blocker_id) references tasks (tenant_id, id) on delete cascade,
  foreign key (tenant_id, blocked_id) references tasks (tenant_id, id) on delete cascade,
  foreign key (tenant_id, created_by) references memberships (tenant_id, id)
);
create index task_dependencies_blocked on task_dependencies (blocked_id);

do $$
declare t text;
begin
  foreach t in array array['milestones', 'task_dependencies'] loop
    execute format('alter table %I enable row level security', t);
    execute format(
      'create policy tenant_isolation on %I using (tenant_id = cb_current_tenant()) with check (tenant_id = cb_current_tenant())',
      t);
  end loop;
end $$;

grant select, insert, update, delete on milestones to ${app_role};
grant select, insert, delete on task_dependencies to ${app_role};
