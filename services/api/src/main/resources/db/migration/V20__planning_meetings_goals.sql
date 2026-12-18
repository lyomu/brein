-- Bundle A (ADR 0021): estimates and time, meetings, decisions, goals and key results.

-- Estimates and a start date on tasks (timeline, critical path, workload).
alter table tasks add column start_date date;
alter table tasks add column estimate_minutes integer check (estimate_minutes is null or estimate_minutes between 1 and 100000);

-- Manual time entries (no timer).
create table time_entries (
  id            uuid primary key,
  tenant_id     uuid not null references tenants (id),
  task_id       uuid not null,
  membership_id uuid not null,
  minutes       integer not null check (minutes between 1 and 1440),
  worked_on     date not null,
  note          text not null default '' check (length(note) <= 500),
  created_at    timestamptz not null default now(),
  unique (tenant_id, id),
  foreign key (tenant_id, task_id) references tasks (tenant_id, id) on delete cascade,
  foreign key (tenant_id, membership_id) references memberships (tenant_id, id)
);
create index time_entries_task on time_entries (task_id);
create index time_entries_person on time_entries (membership_id, worked_on);

-- A meeting is a calendar event with an agenda, notes (a wiki page), decisions and action items.
create table meetings (
  id            uuid primary key,
  tenant_id     uuid not null references tenants (id),
  event_id      uuid not null,
  notes_page_id uuid,
  created_by    uuid not null,
  created_at    timestamptz not null default now(),
  unique (tenant_id, id),
  unique (event_id),
  foreign key (tenant_id, event_id) references events (tenant_id, id) on delete cascade,
  foreign key (tenant_id, notes_page_id) references wiki_pages (tenant_id, id) on delete set null (notes_page_id),
  foreign key (tenant_id, created_by) references memberships (tenant_id, id)
);

create table meeting_agenda_items (
  id         uuid primary key,
  tenant_id  uuid not null references tenants (id),
  meeting_id uuid not null,
  position   double precision not null default 0,
  title      text not null check (length(title) between 1 and 300),
  minutes    integer check (minutes is null or minutes between 1 and 600),
  owner_id   uuid,
  done       boolean not null default false,
  unique (tenant_id, id),
  foreign key (tenant_id, meeting_id) references meetings (tenant_id, id) on delete cascade,
  foreign key (tenant_id, owner_id) references memberships (tenant_id, id)
);
create index meeting_agenda_meeting on meeting_agenda_items (meeting_id, position);

create table meeting_actions (
  id          uuid primary key,
  tenant_id   uuid not null references tenants (id),
  meeting_id  uuid not null,
  title       text not null check (length(title) between 1 and 300),
  assignee_id uuid,
  due_date    date,
  task_id     uuid,
  created_at  timestamptz not null default now(),
  unique (tenant_id, id),
  foreign key (tenant_id, meeting_id) references meetings (tenant_id, id) on delete cascade,
  foreign key (tenant_id, assignee_id) references memberships (tenant_id, id),
  foreign key (tenant_id, task_id) references tasks (tenant_id, id) on delete set null (task_id)
);
create index meeting_actions_meeting on meeting_actions (meeting_id);

-- The decision register: what, who, when, why, and the work that followed.
create table decisions (
  id          uuid primary key,
  tenant_id   uuid not null references tenants (id),
  title       text not null check (length(title) between 1 and 300),
  rationale   text not null default '' check (length(rationale) <= 10000),
  status      text not null default 'decided' check (status in ('proposed', 'decided', 'superseded')),
  decided_by  uuid not null,
  decided_on  date not null,
  meeting_id  uuid,
  supersedes  uuid,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  unique (tenant_id, id),
  foreign key (tenant_id, decided_by) references memberships (tenant_id, id),
  foreign key (tenant_id, meeting_id) references meetings (tenant_id, id) on delete set null (meeting_id),
  foreign key (tenant_id, supersedes) references decisions (tenant_id, id) on delete set null (supersedes)
);
create index decisions_date on decisions (decided_on desc);

create table decision_tasks (
  tenant_id   uuid not null references tenants (id),
  decision_id uuid not null,
  task_id     uuid not null,
  primary key (decision_id, task_id),
  foreign key (tenant_id, decision_id) references decisions (tenant_id, id) on delete cascade,
  foreign key (tenant_id, task_id) references tasks (tenant_id, id) on delete cascade
);

-- Goals and key results. Progress comes from linked projects, tasks and milestones unless overridden.
create table goals (
  id              uuid primary key,
  tenant_id       uuid not null references tenants (id),
  parent_id       uuid,
  level           text not null check (level in ('company', 'department', 'team')),
  department_id   uuid,
  team_id         uuid,
  owner_id        uuid not null,
  title           text not null check (length(title) between 1 and 200),
  description     text not null default '' check (length(description) <= 5000),
  period_start    date,
  period_end      date,
  manual_progress smallint check (manual_progress is null or manual_progress between 0 and 100),
  archived_at     timestamptz,
  created_at      timestamptz not null default now(),
  unique (tenant_id, id),
  foreign key (tenant_id, parent_id) references goals (tenant_id, id) on delete set null (parent_id),
  foreign key (tenant_id, department_id) references departments (tenant_id, id) on delete set null (department_id),
  foreign key (tenant_id, team_id) references teams (tenant_id, id) on delete set null (team_id),
  foreign key (tenant_id, owner_id) references memberships (tenant_id, id)
);

create table key_results (
  id              uuid primary key,
  tenant_id       uuid not null references tenants (id),
  goal_id         uuid not null,
  title           text not null check (length(title) between 1 and 200),
  manual_progress smallint check (manual_progress is null or manual_progress between 0 and 100),
  position        double precision not null default 0,
  unique (tenant_id, id),
  foreign key (tenant_id, goal_id) references goals (tenant_id, id) on delete cascade
);

create table key_result_links (
  tenant_id     uuid not null references tenants (id),
  key_result_id uuid not null,
  link_type     text not null check (link_type in ('project', 'task', 'milestone')),
  link_id       uuid not null,
  primary key (key_result_id, link_type, link_id),
  foreign key (tenant_id, key_result_id) references key_results (tenant_id, id) on delete cascade
);

do $$
declare t text;
begin
  foreach t in array array['time_entries', 'meetings', 'meeting_agenda_items', 'meeting_actions', 'decisions', 'decision_tasks',
                           'goals', 'key_results', 'key_result_links'] loop
    execute format('alter table %I enable row level security', t);
    execute format('create policy tenant_isolation on %I using (tenant_id = cb_current_tenant()) with check (tenant_id = cb_current_tenant())', t);
    execute format('grant select, insert, update, delete on %I to ${app_role}', t);
  end loop;
end $$;
