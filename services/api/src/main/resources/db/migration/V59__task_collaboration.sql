-- Tasks in the style of Jira and Linear (ADR 0016 update): people who follow a task, saved views of a
-- project's tasks, the agent runs a task handed to an AI agent, and comments that can be edited and
-- hold formatted text.

-- Who hears about a task: its creator, assignee, commenters and mentioned people join on their own;
-- anyone who can open the task can follow or stop following it.
create table task_followers (
  tenant_id     uuid not null references tenants (id),
  task_id       uuid not null,
  membership_id uuid not null,
  created_at    timestamptz not null default now(),
  primary key (task_id, membership_id),
  foreign key (tenant_id, task_id) references tasks (tenant_id, id) on delete cascade,
  foreign key (tenant_id, membership_id) references memberships (tenant_id, id)
);
create index task_followers_member on task_followers (membership_id);

-- Existing tasks keep telling the people they told before: their creator and assignee.
insert into task_followers (tenant_id, task_id, membership_id)
select t.tenant_id, t.id, t.created_by from tasks t where exists (select 1 from memberships m where m.id = t.created_by)
on conflict do nothing;
insert into task_followers (tenant_id, task_id, membership_id)
select t.tenant_id, t.id, t.assignee_id from tasks t
where t.assignee_type = 'membership' and exists (select 1 from memberships m where m.id = t.assignee_id)
on conflict do nothing;

-- A named set of filters, grouping and view type. Personal unless shared with the project's members.
create table task_saved_views (
  id         uuid primary key,
  tenant_id  uuid not null references tenants (id),
  project_id uuid not null,
  owner_id   uuid not null,
  name       text not null check (length(name) between 1 and 80),
  query      jsonb not null default '{}' check (length(query::text) <= 4000),
  shared     boolean not null default false,
  position   double precision not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, id),
  foreign key (tenant_id, project_id) references projects (tenant_id, id) on delete cascade,
  foreign key (tenant_id, owner_id) references memberships (tenant_id, id)
);
create index task_saved_views_project on task_saved_views (project_id, position);

-- The runs started by giving a task to an agent, so the task can show how the work is going.
create table task_agent_runs (
  tenant_id  uuid not null references tenants (id),
  task_id    uuid not null,
  run_id     uuid not null,
  created_at timestamptz not null default now(),
  primary key (task_id, run_id),
  foreign key (tenant_id, task_id) references tasks (tenant_id, id) on delete cascade,
  foreign key (tenant_id, run_id) references agent_runs (tenant_id, id) on delete cascade
);
create index task_agent_runs_run on task_agent_runs (run_id);

alter table agent_runs drop constraint agent_runs_trigger_check;
alter table agent_runs add constraint agent_runs_trigger_check check (trigger in ('manual', 'schedule', 'workflow', 'delegation', 'task'));

-- Comments hold formatted text (Markdown) now, so they may be as long as a description, and their
-- authors may correct them.
alter table task_comments drop constraint task_comments_body_check;
alter table task_comments add constraint task_comments_body_check check (length(body) between 1 and 20000);
alter table task_comments add column edited_at timestamptz;
grant update on task_comments to ${app_role};

do $$
declare t text;
begin
  foreach t in array array['task_followers', 'task_saved_views', 'task_agent_runs'] loop
    execute format('alter table %I enable row level security', t);
    execute format('create policy tenant_isolation on %I using (tenant_id = cb_current_tenant()) with check (tenant_id = cb_current_tenant())', t);
    execute format('grant select, insert, update, delete on %I to ${app_role}', t);
  end loop;
end $$;
