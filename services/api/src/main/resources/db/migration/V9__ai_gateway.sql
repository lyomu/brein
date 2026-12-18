-- AI gateway (ADR 0010, 0015): which providers a workspace allows, and a record of every model call.

-- One row per workspace that has limited its providers. No row means every configured provider is allowed.
create table ai_policy (
  tenant_id         uuid primary key references tenants (id),
  allowed_providers text[] not null,
  updated_at        timestamptz not null default now(),
  updated_by        uuid,
  foreign key (tenant_id, updated_by) references memberships (tenant_id, id) on delete set null (updated_by)
);

-- Usage metering: one row per attempt, failures and policy blocks included. Append-only: the API
-- may insert and read, never change or delete (like the audit log). Budgets and alerts build on this (p4-09).
create table ai_usage (
  id            uuid primary key,
  tenant_id     uuid not null references tenants (id),
  membership_id uuid,
  agent_id      uuid,
  feature       text not null,
  capability    text not null,
  provider      text not null,
  model         text not null,
  input_tokens  bigint not null default 0,
  output_tokens bigint not null default 0,
  latency_ms    integer not null default 0,
  -- Millionths of a US dollar, from the configured price of the model; null when it has no price.
  cost_micros   bigint,
  status        text not null check (status in ('ok', 'error', 'blocked')),
  error_code    text,
  created_at    timestamptz not null default now(),
  unique (tenant_id, id),
  foreign key (tenant_id, membership_id) references memberships (tenant_id, id) on delete set null (membership_id),
  foreign key (tenant_id, agent_id) references agents (tenant_id, id) on delete set null (agent_id)
);
create index ai_usage_tenant_time on ai_usage (tenant_id, created_at desc);

do $$
declare t text;
begin
  foreach t in array array['ai_policy', 'ai_usage'] loop
    execute format('alter table %I enable row level security', t);
    execute format(
      'create policy tenant_isolation on %I using (tenant_id = cb_current_tenant()) with check (tenant_id = cb_current_tenant())',
      t);
  end loop;
end $$;

grant select, insert, update, delete on ai_policy to ${app_role};
grant select, insert on ai_usage to ${app_role};
