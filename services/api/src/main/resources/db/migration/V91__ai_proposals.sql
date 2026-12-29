-- ADR 0054: one proposal model for AI actions from the assistant and from agents. The person who
-- asked approves first, then the owner of the record it touches if that's someone else. Each edit
-- makes a new version and clears earlier approvals; the change runs once, as the person who asked.
create table ai_proposals (
  id            uuid primary key,
  tenant_id     uuid not null references tenants (id),
  source        text not null check (source in ('assistant', 'agent')),
  asker_id      uuid not null,
  agent_id      uuid,
  run_id        uuid,
  conversation_id uuid,
  summary       text not null check (length(summary) <= 400),
  version       int not null default 1,
  fingerprint   text not null,
  -- False for proposals copied from agent_approvals: the record's owner is added at the first decision.
  routed        boolean not null default true,
  status        text not null default 'waiting'
                check (status in ('waiting', 'approved', 'running', 'done', 'failed', 'rejected', 'expired', 'withdrawn')),
  outcome       text check (outcome is null or length(outcome) <= 2000),
  started_at    timestamptz,
  finished_at   timestamptz,
  reminded_at   timestamptz,
  created_at    timestamptz not null default now(),
  expires_at    timestamptz not null,
  legacy_id     uuid,
  unique (tenant_id, id),
  foreign key (tenant_id, asker_id) references memberships (tenant_id, id),
  foreign key (tenant_id, agent_id) references agents (tenant_id, id) on delete set null (agent_id),
  foreign key (tenant_id, run_id) references agent_runs (tenant_id, id) on delete set null (run_id),
  foreign key (tenant_id, conversation_id) references ai_conversations (tenant_id, id) on delete set null (conversation_id)
);
create index ai_proposals_asker on ai_proposals (tenant_id, asker_id, created_at desc);
create index ai_proposals_open on ai_proposals (tenant_id, expires_at) where status in ('waiting', 'running');

-- One action each, in order. A step left out before approval is skipped, never run.
create table ai_proposal_steps (
  id          uuid primary key,
  tenant_id   uuid not null references tenants (id),
  proposal_id uuid not null,
  position    int not null check (position between 1 and 10),
  tool        text not null,
  input       jsonb not null check (length(input::text) <= 40000),
  included    boolean not null default true,
  status      text not null default 'waiting' check (status in ('waiting', 'done', 'failed', 'skipped', 'unknown')),
  outcome     text check (outcome is null or length(outcome) <= 2000),
  result      jsonb,
  unique (tenant_id, id),
  unique (proposal_id, position),
  foreign key (tenant_id, proposal_id) references ai_proposals (tenant_id, id) on delete cascade
);

-- Who must approve, in order, and why. A decision names the version and fingerprint it approved.
create table ai_proposal_approvals (
  id          uuid primary key,
  tenant_id   uuid not null references tenants (id),
  proposal_id uuid not null,
  position    int not null check (position between 1 and 5),
  -- Null for an owner's turn until someone decides it: any current owner of the record may.
  approver_id uuid,
  -- The record whose owners decide this turn, such as "project:<id>"; null for the person who asked.
  scope       text check (scope is null or length(scope) <= 100),
  reason      text not null check (length(reason) <= 200),
  decision    text check (decision in ('approved', 'rejected')),
  version     int,
  fingerprint text,
  decided_at  timestamptz,
  comment     text check (comment is null or length(comment) <= 500),
  unique (proposal_id, position),
  foreign key (tenant_id, proposal_id) references ai_proposals (tenant_id, id) on delete cascade,
  foreign key (tenant_id, approver_id) references memberships (tenant_id, id) on delete set null (approver_id)
);
create index ai_proposal_approvals_waiting on ai_proposal_approvals (tenant_id, approver_id) where decision is null;

-- A card in a conversation: the assistant's message that proposed it.
alter table ai_messages add column proposal_id uuid,
  add foreign key (tenant_id, proposal_id) references ai_proposals (tenant_id, id) on delete set null (proposal_id);

do $$
declare t text;
begin
  foreach t in array array['ai_proposals', 'ai_proposal_steps', 'ai_proposal_approvals'] loop
    execute format('alter table %I enable row level security', t);
    execute format('create policy tenant_isolation on %I using (tenant_id = cb_current_tenant()) with check (tenant_id = cb_current_tenant())', t);
  end loop;
end $$;

grant select, insert, update on ai_proposals, ai_proposal_steps, ai_proposal_approvals to ${app_role};
grant delete on ai_proposal_approvals to ${app_role};

-- Copy every agent proposal, decided ones too, so one list shows the whole history. agent_approvals
-- stays as it is, unused, until a later release drops it.
insert into ai_proposals (id, tenant_id, source, asker_id, agent_id, run_id, summary, fingerprint, routed, status, outcome,
                          started_at, finished_at, created_at, expires_at, legacy_id)
select p.id, p.tenant_id, 'agent', r.acting_id, p.agent_id, p.run_id, p.summary, md5(p.tool || p.input::text),
       p.status <> 'pending',
       case p.status when 'pending' then case when p.expires_at < now() then 'expired' else 'waiting' end
                     when 'approved' then 'done' else p.status end,
       p.outcome, p.decided_at, p.decided_at, p.created_at, p.expires_at, p.id
from agent_approvals p join agent_runs r on r.id = p.run_id;

insert into ai_proposal_steps (id, tenant_id, proposal_id, position, tool, input, status, outcome)
select gen_random_uuid(), p.tenant_id, p.id, 1, p.tool, p.input,
       case p.status when 'approved' then 'done' when 'failed' then 'failed' when 'pending' then 'waiting' else 'skipped' end, p.outcome
from agent_approvals p join agent_runs r on r.id = p.run_id;

insert into ai_proposal_approvals (id, tenant_id, proposal_id, position, approver_id, reason, decision, version, fingerprint, decided_at, comment)
select gen_random_uuid(), p.tenant_id, p.id, 1,
       case when p.status = 'pending' then r.acting_id else coalesce(p.decided_by, r.acting_id) end,
       case when p.status = 'pending' then 'Asked for it' else 'Decided it' end,
       case p.status when 'approved' then 'approved' when 'failed' then 'approved' when 'rejected' then 'rejected' end,
       case when p.status in ('approved', 'failed', 'rejected') then 1 end,
       case when p.status in ('approved', 'failed', 'rejected') then md5(p.tool || p.input::text) end,
       p.decided_at, p.comment
from agent_approvals p join agent_runs r on r.id = p.run_id;
