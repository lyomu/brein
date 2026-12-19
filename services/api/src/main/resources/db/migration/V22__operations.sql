-- Bundle D (ADR 0023): workflow builder, forms and service desk, employee lifecycle, assets and budgets.

create table automation_rules (
  id            uuid primary key,
  tenant_id     uuid not null references tenants (id),
  name          text not null check (length(name) between 1 and 120),
  enabled       boolean not null default true,
  trigger_type  text not null check (trigger_type in ('task.created', 'task.status_changed', 'request.created', 'webhook.received')),
  conditions    jsonb not null default '[]',
  actions       jsonb not null default '[]',
  webhook_token text,
  created_by    uuid not null,
  created_at    timestamptz not null default now(),
  unique (tenant_id, id),
  foreign key (tenant_id, created_by) references memberships (tenant_id, id)
);

create table automation_runs (
  id           uuid primary key,
  tenant_id    uuid not null references tenants (id),
  rule_id      uuid not null,
  trigger_type text not null,
  payload      jsonb not null default '{}',
  status       text not null check (status in ('succeeded', 'failed', 'waiting', 'rejected', 'skipped')),
  log          jsonb not null default '[]',
  next_action  integer not null default 0,
  actor_id     uuid,
  started_at   timestamptz not null default now(),
  finished_at  timestamptz,
  unique (tenant_id, id),
  foreign key (tenant_id, rule_id) references automation_rules (tenant_id, id) on delete cascade
);
create index automation_runs_rule on automation_runs (rule_id, started_at desc);

create table automation_approvals (
  id          uuid primary key,
  tenant_id   uuid not null references tenants (id),
  run_id      uuid not null,
  approver_id uuid not null,
  title       text not null,
  status      text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  comment     text not null default '',
  decided_at  timestamptz,
  created_at  timestamptz not null default now(),
  unique (tenant_id, id),
  foreign key (tenant_id, run_id) references automation_runs (tenant_id, id) on delete cascade,
  foreign key (tenant_id, approver_id) references memberships (tenant_id, id)
);
create index automation_approvals_approver on automation_approvals (approver_id, status);

create table forms (
  id              uuid primary key,
  tenant_id       uuid not null references tenants (id),
  name            text not null check (length(name) between 1 and 120),
  category        text not null check (category in ('hr', 'it', 'leave', 'procurement', 'other')),
  description     text not null default '' check (length(description) <= 2000),
  fields          jsonb not null default '[]',
  sla_hours       integer check (sla_hours is null or sla_hours between 1 and 8760),
  handler_team_id uuid,
  published       boolean not null default false,
  created_by      uuid not null,
  created_at      timestamptz not null default now(),
  unique (tenant_id, id),
  foreign key (tenant_id, handler_team_id) references teams (tenant_id, id) on delete set null (handler_team_id),
  foreign key (tenant_id, created_by) references memberships (tenant_id, id)
);

create table requests (
  id           uuid primary key,
  tenant_id    uuid not null references tenants (id),
  form_id      uuid not null,
  title        text not null check (length(title) between 1 and 200),
  requester_id uuid not null,
  data         jsonb not null default '{}',
  status       text not null default 'open' check (status in ('open', 'in_progress', 'resolved', 'closed')),
  assignee_id  uuid,
  due_at       timestamptz,
  escalated_at timestamptz,
  created_at   timestamptz not null default now(),
  resolved_at  timestamptz,
  unique (tenant_id, id),
  foreign key (tenant_id, form_id) references forms (tenant_id, id),
  foreign key (tenant_id, requester_id) references memberships (tenant_id, id),
  foreign key (tenant_id, assignee_id) references memberships (tenant_id, id)
);
create index requests_requester on requests (requester_id, created_at desc);
create index requests_form on requests (form_id, status);

create table request_comments (
  id         uuid primary key,
  tenant_id  uuid not null references tenants (id),
  request_id uuid not null,
  author_id  uuid not null,
  body       text not null check (length(body) between 1 and 4000),
  created_at timestamptz not null default now(),
  foreign key (tenant_id, request_id) references requests (tenant_id, id) on delete cascade,
  foreign key (tenant_id, author_id) references memberships (tenant_id, id)
);

create table lifecycle_processes (
  id         uuid primary key,
  tenant_id  uuid not null references tenants (id),
  person_id  uuid not null,
  kind       text not null check (kind in ('onboarding', 'offboarding')),
  start_date date not null,
  status     text not null default 'open' check (status in ('open', 'done')),
  created_by uuid not null,
  created_at timestamptz not null default now(),
  unique (tenant_id, id),
  foreign key (tenant_id, person_id) references memberships (tenant_id, id),
  foreign key (tenant_id, created_by) references memberships (tenant_id, id)
);

create table lifecycle_items (
  id          uuid primary key,
  tenant_id   uuid not null references tenants (id),
  process_id  uuid not null,
  title       text not null check (length(title) between 1 and 200),
  assignee_id uuid,
  due_date    date,
  done        boolean not null default false,
  done_at     timestamptz,
  unique (tenant_id, id),
  foreign key (tenant_id, process_id) references lifecycle_processes (tenant_id, id) on delete cascade,
  foreign key (tenant_id, assignee_id) references memberships (tenant_id, id)
);

create table leave_types (
  id            uuid primary key,
  tenant_id     uuid not null references tenants (id),
  name          text not null check (length(name) between 1 and 60),
  days_per_year integer not null check (days_per_year between 0 and 366),
  unique (tenant_id, id)
);
create unique index leave_types_name on leave_types (tenant_id, lower(name));

create table leave_requests (
  id            uuid primary key,
  tenant_id     uuid not null references tenants (id),
  person_id     uuid not null,
  leave_type_id uuid not null,
  from_date     date not null,
  to_date       date not null,
  days          integer not null check (days between 1 and 366),
  reason        text not null default '' check (length(reason) <= 1000),
  status        text not null default 'pending' check (status in ('pending', 'approved', 'rejected', 'cancelled')),
  approver_id   uuid,
  decided_at    timestamptz,
  created_at    timestamptz not null default now(),
  unique (tenant_id, id),
  check (to_date >= from_date),
  foreign key (tenant_id, person_id) references memberships (tenant_id, id),
  foreign key (tenant_id, leave_type_id) references leave_types (tenant_id, id),
  foreign key (tenant_id, approver_id) references memberships (tenant_id, id)
);
create index leave_person on leave_requests (person_id, from_date);

create table review_cycles (
  id        uuid primary key,
  tenant_id uuid not null references tenants (id),
  name      text not null check (length(name) between 1 and 80),
  starts_on date not null,
  ends_on   date not null,
  status    text not null default 'open' check (status in ('open', 'closed')),
  unique (tenant_id, id)
);

create table reviews (
  id          uuid primary key,
  tenant_id   uuid not null references tenants (id),
  cycle_id    uuid not null,
  reviewee_id uuid not null,
  reviewer_id uuid not null,
  rating      smallint check (rating is null or rating between 1 and 5),
  notes       text not null default '' check (length(notes) <= 10000),
  status      text not null default 'pending' check (status in ('pending', 'submitted')),
  unique (tenant_id, id),
  unique (cycle_id, reviewee_id),
  foreign key (tenant_id, cycle_id) references review_cycles (tenant_id, id) on delete cascade,
  foreign key (tenant_id, reviewee_id) references memberships (tenant_id, id),
  foreign key (tenant_id, reviewer_id) references memberships (tenant_id, id)
);

create table one_on_ones (
  id            uuid primary key,
  tenant_id     uuid not null references tenants (id),
  manager_id    uuid not null,
  report_id     uuid not null,
  scheduled_for date not null,
  agenda        text not null default '' check (length(agenda) <= 5000),
  notes         text not null default '' check (length(notes) <= 10000),
  created_at    timestamptz not null default now(),
  unique (tenant_id, id),
  foreign key (tenant_id, manager_id) references memberships (tenant_id, id),
  foreign key (tenant_id, report_id) references memberships (tenant_id, id)
);

create table assets (
  id           uuid primary key,
  tenant_id    uuid not null references tenants (id),
  name         text not null check (length(name) between 1 and 120),
  tag          text not null check (length(tag) between 1 and 40),
  category     text not null default 'device' check (length(category) <= 40),
  status       text not null default 'in_stock' check (status in ('in_use', 'in_stock', 'repair', 'retired')),
  assigned_to  uuid,
  purchased_on date,
  cost_cents   bigint check (cost_cents is null or cost_cents >= 0),
  created_at   timestamptz not null default now(),
  unique (tenant_id, id),
  foreign key (tenant_id, assigned_to) references memberships (tenant_id, id) on delete set null (assigned_to)
);
create unique index assets_tag on assets (tenant_id, lower(tag));

create table licences (
  id         uuid primary key,
  tenant_id  uuid not null references tenants (id),
  name       text not null check (length(name) between 1 and 120),
  vendor     text not null default '' check (length(vendor) <= 120),
  seats      integer not null check (seats between 1 and 100000),
  renews_on  date,
  cost_cents bigint check (cost_cents is null or cost_cents >= 0),
  unique (tenant_id, id)
);

create table licence_assignments (
  tenant_id     uuid not null references tenants (id),
  licence_id    uuid not null,
  membership_id uuid not null,
  primary key (licence_id, membership_id),
  foreign key (tenant_id, licence_id) references licences (tenant_id, id) on delete cascade,
  foreign key (tenant_id, membership_id) references memberships (tenant_id, id)
);

create table budgets (
  id            uuid primary key,
  tenant_id     uuid not null references tenants (id),
  name          text not null check (length(name) between 1 and 120),
  department_id uuid,
  year          integer not null check (year between 2000 and 2200),
  amount_cents  bigint not null check (amount_cents >= 0),
  owner_id      uuid not null,
  unique (tenant_id, id),
  foreign key (tenant_id, department_id) references departments (tenant_id, id) on delete set null (department_id),
  foreign key (tenant_id, owner_id) references memberships (tenant_id, id)
);

create table expense_requests (
  id            uuid primary key,
  tenant_id     uuid not null references tenants (id),
  requester_id  uuid not null,
  budget_id     uuid,
  amount_cents  bigint not null check (amount_cents > 0),
  category      text not null check (length(category) between 1 and 40),
  description   text not null default '' check (length(description) <= 1000),
  status        text not null default 'pending' check (status in ('pending', 'approved', 'rejected', 'paid')),
  decided_by    uuid,
  decided_at    timestamptz,
  decision_note text not null default '' check (length(decision_note) <= 1000),
  created_at    timestamptz not null default now(),
  unique (tenant_id, id),
  foreign key (tenant_id, requester_id) references memberships (tenant_id, id),
  foreign key (tenant_id, budget_id) references budgets (tenant_id, id) on delete set null (budget_id),
  foreign key (tenant_id, decided_by) references memberships (tenant_id, id)
);

do $$
declare t text;
begin
  foreach t in array array['automation_rules', 'automation_runs', 'automation_approvals', 'forms', 'requests', 'request_comments',
      'lifecycle_processes', 'lifecycle_items', 'leave_types', 'leave_requests', 'review_cycles', 'reviews', 'one_on_ones',
      'assets', 'licences', 'licence_assignments', 'budgets', 'expense_requests'] loop
    execute format('alter table %I enable row level security', t);
    execute format('create policy tenant_isolation on %I using (tenant_id = cb_current_tenant()) with check (tenant_id = cb_current_tenant())', t);
    execute format('grant select, insert, update, delete on %I to ${app_role}', t);
  end loop;
end $$;
