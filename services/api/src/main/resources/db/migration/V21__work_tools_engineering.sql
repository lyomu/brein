-- Bundle B (ADR 0022): recurring tasks, checklists, custom fields, engineering (epics, sprints,
-- bugs, releases) and links to GitHub and GitLab.

alter table tasks add column kind text not null default 'task' check (kind in ('task', 'story', 'bug', 'epic'));
alter table tasks add column severity text check (severity in ('low', 'medium', 'high', 'critical'));
alter table tasks add column epic_id uuid;
alter table tasks add column sprint_id uuid;
alter table tasks add column release_id uuid;
alter table tasks add column recur_freq text not null default 'none' check (recur_freq in ('none', 'daily', 'weekly', 'monthly'));
alter table tasks add column recur_interval integer not null default 1 check (recur_interval between 1 and 365);
alter table tasks add foreign key (tenant_id, epic_id) references tasks (tenant_id, id) on delete set null (epic_id);

create table sprints (
  id         uuid primary key,
  tenant_id  uuid not null references tenants (id),
  project_id uuid not null,
  name       text not null check (length(name) between 1 and 80),
  goal       text not null default '' check (length(goal) <= 500),
  starts_on  date,
  ends_on    date,
  status     text not null default 'planned' check (status in ('planned', 'active', 'completed')),
  created_at timestamptz not null default now(),
  unique (tenant_id, id),
  foreign key (tenant_id, project_id) references projects (tenant_id, id)
);
create index sprints_project on sprints (project_id);

create table releases (
  id          uuid primary key,
  tenant_id   uuid not null references tenants (id),
  project_id  uuid not null,
  name        text not null check (length(name) between 1 and 80),
  released_on date,
  status      text not null default 'planned' check (status in ('planned', 'released')),
  created_at  timestamptz not null default now(),
  unique (tenant_id, id),
  foreign key (tenant_id, project_id) references projects (tenant_id, id)
);
create index releases_project on releases (project_id);

alter table tasks add foreign key (tenant_id, sprint_id) references sprints (tenant_id, id) on delete set null (sprint_id);
alter table tasks add foreign key (tenant_id, release_id) references releases (tenant_id, id) on delete set null (release_id);

create table task_checklist_items (
  id        uuid primary key,
  tenant_id uuid not null references tenants (id),
  task_id   uuid not null,
  text      text not null check (length(text) between 1 and 300),
  done      boolean not null default false,
  position  double precision not null default 0,
  unique (tenant_id, id),
  foreign key (tenant_id, task_id) references tasks (tenant_id, id) on delete cascade
);
create index checklist_task on task_checklist_items (task_id, position);

create table custom_fields (
  id         uuid primary key,
  tenant_id  uuid not null references tenants (id),
  project_id uuid not null,
  name       text not null check (length(name) between 1 and 60),
  field_type text not null check (field_type in ('text', 'number', 'date', 'select')),
  options    text[] not null default '{}',
  position   double precision not null default 0,
  unique (tenant_id, id),
  foreign key (tenant_id, project_id) references projects (tenant_id, id)
);
create unique index custom_fields_name on custom_fields (project_id, lower(name));

create table task_field_values (
  tenant_id uuid not null references tenants (id),
  task_id   uuid not null,
  field_id  uuid not null,
  value     text not null check (length(value) <= 500),
  primary key (task_id, field_id),
  foreign key (tenant_id, task_id) references tasks (tenant_id, id) on delete cascade,
  foreign key (tenant_id, field_id) references custom_fields (tenant_id, id) on delete cascade
);

-- A repository connected to a project. The secret verifies webhooks; it is shown once.
create table code_repos (
  id         uuid primary key,
  tenant_id  uuid not null references tenants (id),
  project_id uuid not null,
  provider   text not null check (provider in ('github', 'gitlab')),
  repo       text not null check (length(repo) between 3 and 200),
  secret     text not null,
  created_by uuid not null,
  created_at timestamptz not null default now(),
  unique (tenant_id, id),
  foreign key (tenant_id, project_id) references projects (tenant_id, id),
  foreign key (tenant_id, created_by) references memberships (tenant_id, id)
);

create table code_links (
  id         uuid primary key,
  tenant_id  uuid not null references tenants (id),
  task_id    uuid not null,
  repo_id    uuid,
  provider   text not null check (provider in ('github', 'gitlab')),
  kind       text not null check (kind in ('pull_request', 'commit', 'branch')),
  url        text not null check (length(url) <= 500),
  title      text not null default '' check (length(title) <= 300),
  state      text not null default 'open' check (state in ('open', 'merged', 'closed')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, id),
  unique (task_id, url),
  foreign key (tenant_id, task_id) references tasks (tenant_id, id) on delete cascade,
  foreign key (tenant_id, repo_id) references code_repos (tenant_id, id) on delete set null (repo_id)
);

do $$
declare t text;
begin
  foreach t in array array['sprints', 'releases', 'task_checklist_items', 'custom_fields', 'task_field_values', 'code_repos', 'code_links'] loop
    execute format('alter table %I enable row level security', t);
    execute format('create policy tenant_isolation on %I using (tenant_id = cb_current_tenant()) with check (tenant_id = cb_current_tenant())', t);
    execute format('grant select, insert, update, delete on %I to ${app_role}', t);
  end loop;
end $$;
