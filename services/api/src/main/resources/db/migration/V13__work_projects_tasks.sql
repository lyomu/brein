-- Work management, slice 1 (p2-01, p2-02, p2-04): projects, tasks with subtasks, comments, history,
-- and idempotency keys for retried creates. Access is the wiki's model (ADR 0016).
create table projects (
  id              uuid primary key,
  tenant_id       uuid not null references tenants (id),
  organisation_id uuid not null,
  department_id   uuid,
  key             text not null check (key ~ '^[A-Z][A-Z0-9]{1,5}$'),
  name            text not null check (length(name) between 1 and 120),
  description     text not null default '' check (length(description) <= 5000),
  status          text not null default 'active' check (status in ('planned', 'active', 'paused', 'done', 'cancelled')),
  owner_id        uuid not null,
  workspace_access text not null default 'editor' check (workspace_access in ('none', 'viewer', 'commenter', 'editor')),
  start_date      date,
  target_date     date,
  next_number     integer not null default 1,
  created_by      uuid not null,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  archived_at     timestamptz,
  unique (tenant_id, id),
  unique (tenant_id, key),
  foreign key (tenant_id, organisation_id) references organisations (tenant_id, id),
  foreign key (tenant_id, department_id) references departments (tenant_id, id),
  foreign key (tenant_id, owner_id) references memberships (tenant_id, id),
  foreign key (tenant_id, created_by) references memberships (tenant_id, id)
);

create table tasks (
  id            uuid primary key,
  tenant_id     uuid not null references tenants (id),
  project_id    uuid not null,
  parent_id     uuid,
  number        integer not null,
  title         text not null check (length(title) between 1 and 300),
  description   text not null default '' check (length(description) <= 20000),
  status        text not null default 'todo' check (status in ('backlog', 'todo', 'in_progress', 'in_review', 'done', 'cancelled')),
  priority      smallint not null default 0 check (priority between 0 and 4),
  assignee_type text check (assignee_type in ('membership', 'agent')),
  assignee_id   uuid,
  due_date      date,
  position      double precision not null default 0,
  labels        text[] not null default '{}',
  created_by    uuid not null,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  completed_at  timestamptz,
  unique (tenant_id, id),
  unique (project_id, number),
  check ((assignee_type is null) = (assignee_id is null)),
  foreign key (tenant_id, project_id) references projects (tenant_id, id),
  foreign key (tenant_id, parent_id) references tasks (tenant_id, id) on delete cascade,
  foreign key (tenant_id, created_by) references memberships (tenant_id, id)
);
create index tasks_project on tasks (project_id, status, position);
create index tasks_parent on tasks (parent_id);
create index tasks_assignee on tasks (assignee_type, assignee_id) where assignee_id is not null;

create table task_comments (
  id         uuid primary key,
  tenant_id  uuid not null references tenants (id),
  task_id    uuid not null,
  author_id  uuid not null,
  body       text not null check (length(body) between 1 and 4000),
  created_at timestamptz not null default now(),
  unique (tenant_id, id),
  foreign key (tenant_id, task_id) references tasks (tenant_id, id) on delete cascade,
  foreign key (tenant_id, author_id) references memberships (tenant_id, id)
);
create index task_comments_task on task_comments (task_id, created_at);

-- Append-only history of changes to a task.
create table task_events (
  id         uuid primary key,
  tenant_id  uuid not null references tenants (id),
  task_id    uuid not null,
  actor_id   uuid not null,
  field      text not null check (length(field) <= 40),
  old_value  text,
  new_value  text,
  created_at timestamptz not null default now(),
  foreign key (tenant_id, task_id) references tasks (tenant_id, id) on delete cascade,
  foreign key (tenant_id, actor_id) references memberships (tenant_id, id)
);
create index task_events_task on task_events (task_id, created_at);

-- A retried create (same key from the same person) returns the first answer instead of duplicating.
create table idempotency_keys (
  tenant_id     uuid not null references tenants (id),
  membership_id uuid not null,
  key           text not null check (length(key) between 8 and 100),
  request_hash  text not null,
  resource_id   uuid not null,
  created_at    timestamptz not null default now(),
  primary key (tenant_id, membership_id, key),
  foreign key (tenant_id, membership_id) references memberships (tenant_id, id)
);

do $$
declare t text;
begin
  foreach t in array array['projects', 'tasks', 'task_comments', 'task_events', 'idempotency_keys'] loop
    execute format('alter table %I enable row level security', t);
    execute format(
      'create policy tenant_isolation on %I using (tenant_id = cb_current_tenant()) with check (tenant_id = cb_current_tenant())',
      t);
  end loop;
end $$;

grant select, insert, update, delete on projects, tasks to ${app_role};
grant select, insert, delete on task_comments to ${app_role};
grant select, insert on task_events, idempotency_keys to ${app_role};
