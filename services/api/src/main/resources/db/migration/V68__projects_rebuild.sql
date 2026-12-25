-- Work → Projects rebuild (ADR 0016 update, December 2026): projects in Linear's style. Priority, an icon and a
-- colour, a one-line summary, drafts only their creator sees, a visible members list, an initiative (goal) link,
-- comments for the project's activity, and a snapshot of milestone progress on each project update.

alter table projects
  add column priority smallint not null default 0 check (priority between 0 and 4),
  add column icon     text check (icon is null or icon ~ '^[a-z_]{2,40}$'),
  add column color    text check (color is null or color in ('gray', 'blue', 'indigo', 'violet', 'pink', 'red', 'orange', 'amber', 'green', 'teal')),
  add column summary  text not null default '' check (length(summary) <= 255),
  add column draft    boolean not null default false;

create index projects_drafts on projects (created_by) where draft;

create table project_members (
  tenant_id     uuid not null references tenants (id),
  project_id    uuid not null,
  membership_id uuid not null,
  added_by      uuid not null,
  added_at      timestamptz not null default now(),
  primary key (project_id, membership_id),
  foreign key (tenant_id, project_id) references projects (tenant_id, id) on delete cascade,
  foreign key (tenant_id, membership_id) references memberships (tenant_id, id) on delete cascade,
  foreign key (tenant_id, added_by) references memberships (tenant_id, id)
);

create table project_goals (
  tenant_id  uuid not null references tenants (id),
  project_id uuid not null,
  goal_id    uuid not null,
  linked_by  uuid not null,
  linked_at  timestamptz not null default now(),
  primary key (project_id, goal_id),
  foreign key (tenant_id, project_id) references projects (tenant_id, id) on delete cascade,
  foreign key (tenant_id, goal_id) references goals (tenant_id, id) on delete cascade,
  foreign key (tenant_id, linked_by) references memberships (tenant_id, id)
);
create index project_goals_goal on project_goals (goal_id);

create table project_comments (
  id         uuid primary key,
  tenant_id  uuid not null references tenants (id),
  project_id uuid not null,
  author_id  uuid not null,
  body       text not null check (length(body) between 1 and 10000),
  created_at timestamptz not null default now(),
  edited_at  timestamptz,
  unique (tenant_id, id),
  foreign key (tenant_id, project_id) references projects (tenant_id, id) on delete cascade,
  foreign key (tenant_id, author_id) references memberships (tenant_id, id)
);
create index project_comments_project on project_comments (project_id, created_at desc);

alter table project_status_reports add column milestone_progress jsonb not null default '[]';

do $$
declare t text;
begin
  foreach t in array array['project_members', 'project_goals', 'project_comments'] loop
    execute format('alter table %I enable row level security', t);
    execute format('create policy tenant_isolation on %I using (tenant_id = cb_current_tenant()) with check (tenant_id = cb_current_tenant())', t);
    execute format('grant select, insert, update, delete on %I to ${app_role}', t);
  end loop;
end $$;
