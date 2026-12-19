-- Phase 4 (ADR 0029): agent runtime, runs and approvals. The agents table itself dates from V1.

alter table agents
  add column role            text not null default '' check (length(role) <= 120),
  add column purpose         text not null default '' check (length(purpose) <= 500),
  add column instructions    text not null default 'You are a careful assistant.' check (length(instructions) between 1 and 4000),
  -- Names of the tools the agent may use, as a JSON array. Checked against the tool registry when saved.
  add column tools           jsonb not null default '[]',
  -- 1 reads and analyses; 2 may also propose changes, which wait for a person. Nothing changes without a person (d-11).
  add column action_level    integer not null default 1 check (action_level in (1, 2)),
  -- Whether any member may run it. A person who runs it gets the agent acting for them, never more than they can do.
  add column shared          boolean not null default false,
  add column schedule_hours  integer check (schedule_hours is null or schedule_hours between 1 and 720),
  add column last_scheduled_at timestamptz,
  add column daily_run_limit integer not null default 20 check (daily_run_limit between 1 and 500),
  add column max_steps       integer not null default 4 check (max_steps between 1 and 8),
  -- Other agents this one may hand work to, as a JSON array of agent ids.
  add column delegates       jsonb not null default '[]',
  add column updated_at      timestamptz not null default now();

create table agent_runs (
  id            uuid primary key,
  tenant_id     uuid not null references tenants (id),
  agent_id      uuid not null,
  parent_run_id uuid,
  depth         integer not null default 0 check (depth between 0 and 2),
  trigger       text not null check (trigger in ('manual', 'schedule', 'workflow', 'delegation')),
  -- The person the agent acted for. Their access is the most the run could reach.
  acting_id     uuid not null,
  input         text not null check (length(input) <= 8000),
  status        text not null check (status in ('queued', 'running', 'ok', 'invalid', 'failed', 'stopped')),
  result        text not null default '',
  problem       text,
  model_calls   integer not null default 0,
  steps         jsonb not null default '[]',
  proposals     integer not null default 0,
  created_at    timestamptz not null default now(),
  started_at    timestamptz,
  finished_at   timestamptz,
  unique (tenant_id, id),
  foreign key (tenant_id, agent_id) references agents (tenant_id, id) on delete cascade,
  foreign key (tenant_id, parent_run_id) references agent_runs (tenant_id, id) on delete cascade,
  foreign key (tenant_id, acting_id) references memberships (tenant_id, id)
);
create index agent_runs_agent on agent_runs (agent_id, created_at desc);
create index agent_runs_queue on agent_runs (created_at) where status = 'queued';

-- A change an agent wants to make. It happens only when a person approves it, and then as that person.
create table agent_approvals (
  id          uuid primary key,
  tenant_id   uuid not null references tenants (id),
  agent_id    uuid not null,
  run_id      uuid not null,
  tool        text not null,
  input       jsonb not null,
  summary     text not null check (length(summary) <= 400),
  status      text not null default 'pending' check (status in ('pending', 'approved', 'rejected', 'failed', 'expired')),
  decided_by  uuid,
  decided_at  timestamptz,
  comment     text check (comment is null or length(comment) <= 500),
  outcome     text,
  created_at  timestamptz not null default now(),
  expires_at  timestamptz not null,
  unique (tenant_id, id),
  foreign key (tenant_id, agent_id) references agents (tenant_id, id) on delete cascade,
  foreign key (tenant_id, run_id) references agent_runs (tenant_id, id) on delete cascade,
  foreign key (tenant_id, decided_by) references memberships (tenant_id, id)
);
create index agent_approvals_pending on agent_approvals (created_at desc) where status = 'pending';

do $$
declare t text;
begin
  foreach t in array array['agent_runs', 'agent_approvals'] loop
    execute format('alter table %I enable row level security', t);
    execute format('create policy tenant_isolation on %I using (tenant_id = cb_current_tenant()) with check (tenant_id = cb_current_tenant())', t);
    execute format('grant select, insert, update, delete on %I to ${app_role}', t);
  end loop;
end $$;

-- An agent's own actions (such as proposing a change) are recorded under its own name, not a person's.
alter table audit_log drop constraint audit_log_actor_type_check;
alter table audit_log add constraint audit_log_actor_type_check check (actor_type in ('user', 'platform', 'system', 'agent'));
