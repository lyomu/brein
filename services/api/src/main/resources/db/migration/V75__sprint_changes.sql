-- Sprint scope over time (Insights dashboards): every time a task joins or leaves a sprint, so a burndown
-- can say what was in the sprint on any past day and when scope was added or taken out.

create table sprint_changes (
  id         uuid primary key,
  tenant_id  uuid not null references tenants (id),
  sprint_id  uuid not null,
  task_id    uuid not null,
  added      boolean not null,
  created_at timestamptz not null default now(),
  unique (tenant_id, id),
  foreign key (tenant_id, sprint_id) references sprints (tenant_id, id) on delete cascade,
  foreign key (tenant_id, task_id) references tasks (tenant_id, id) on delete cascade
);
create index sprint_changes_sprint on sprint_changes (sprint_id, created_at);

-- Backfill from the task history, which named the sprint a task left and the one it joined.
insert into sprint_changes (id, tenant_id, sprint_id, task_id, added, created_at)
select gen_random_uuid(), e.tenant_id, s.id, e.task_id, false, e.created_at
from task_events e join tasks t on t.id = e.task_id join sprints s on s.project_id = t.project_id and s.name = e.old_value
where e.field = 'sprint' and e.old_value is not null;
insert into sprint_changes (id, tenant_id, sprint_id, task_id, added, created_at)
select gen_random_uuid(), e.tenant_id, s.id, e.task_id, true, e.created_at
from task_events e join tasks t on t.id = e.task_id join sprints s on s.project_id = t.project_id and s.name = e.new_value
where e.field = 'sprint' and e.new_value is not null;
-- Tasks in a sprint now with no recorded arrival joined it when the later of the two was created.
insert into sprint_changes (id, tenant_id, sprint_id, task_id, added, created_at)
select gen_random_uuid(), t.tenant_id, t.sprint_id, t.id, true, greatest(t.created_at, s.created_at)
from tasks t join sprints s on s.id = t.sprint_id
where not exists (select 1 from sprint_changes c where c.task_id = t.id and c.sprint_id = t.sprint_id and c.added);

alter table sprint_changes enable row level security;
create policy tenant_isolation on sprint_changes using (tenant_id = cb_current_tenant()) with check (tenant_id = cb_current_tenant());
grant select, insert, delete on sprint_changes to ${app_role};
