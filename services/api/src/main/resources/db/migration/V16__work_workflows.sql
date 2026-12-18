-- Configurable statuses: workflows (a workspace default, optionally one per department) and their statuses.

create table workflows (
  id            uuid primary key,
  tenant_id     uuid not null references tenants (id),
  name          text not null check (length(name) between 1 and 80),
  department_id uuid,
  is_default    boolean not null default false,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  unique (tenant_id, id),
  check (not (is_default and department_id is not null)),
  foreign key (tenant_id, department_id) references departments (tenant_id, id) on delete cascade
);
create unique index workflows_one_default on workflows (tenant_id) where is_default;
create unique index workflows_one_per_department on workflows (tenant_id, department_id) where department_id is not null;

create table workflow_statuses (
  id          uuid primary key,
  tenant_id   uuid not null references tenants (id),
  workflow_id uuid not null,
  key         text not null check (key ~ '^[a-z][a-z0-9_]{0,39}$'),
  name        text not null check (length(name) between 1 and 40),
  kind        text not null check (kind in ('backlog', 'unstarted', 'started', 'completed', 'canceled')),
  position    integer not null,
  unique (workflow_id, key),
  foreign key (tenant_id, workflow_id) references workflows (tenant_id, id) on delete cascade
);
create index workflow_statuses_workflow on workflow_statuses (workflow_id, position);

alter table projects add column workflow_id uuid;
alter table tasks add column status_kind text;
alter table tasks drop constraint tasks_status_check;

-- Every existing workspace starts on a default workflow with the six statuses used until now.
insert into workflows (id, tenant_id, name, is_default)
select gen_random_uuid(), id, 'Default', true from tenants;

insert into workflow_statuses (id, tenant_id, workflow_id, key, name, kind, position)
select gen_random_uuid(), w.tenant_id, w.id, s.key, s.name, s.kind, s.position
from workflows w
cross join (values
  ('backlog', 'Backlog', 'backlog', 1),
  ('todo', 'To do', 'unstarted', 2),
  ('in_progress', 'In progress', 'started', 3),
  ('in_review', 'In review', 'started', 4),
  ('done', 'Done', 'completed', 5),
  ('cancelled', 'Cancelled', 'canceled', 6)) as s(key, name, kind, position)
where w.is_default;

update projects p set workflow_id = (select w.id from workflows w where w.tenant_id = p.tenant_id and w.is_default);
update tasks set status_kind = case status
  when 'backlog' then 'backlog' when 'todo' then 'unstarted' when 'in_progress' then 'started'
  when 'in_review' then 'started' when 'done' then 'completed' else 'canceled' end;

alter table tasks alter column status_kind set not null;
alter table tasks add check (status_kind in ('backlog', 'unstarted', 'started', 'completed', 'canceled'));
alter table projects alter column workflow_id set not null;
alter table projects add foreign key (tenant_id, workflow_id) references workflows (tenant_id, id);
create index tasks_status_kind on tasks (project_id, status_kind);

do $$
declare t text;
begin
  foreach t in array array['workflows', 'workflow_statuses'] loop
    execute format('alter table %I enable row level security', t);
    execute format(
      'create policy tenant_isolation on %I using (tenant_id = cb_current_tenant()) with check (tenant_id = cb_current_tenant())',
      t);
  end loop;
end $$;

grant select, insert, update, delete on workflows, workflow_statuses to ${app_role};
