-- AI controls (AC-1, AC-3, AC-2): abilities by role, switches for single AI features, and monthly limits per person and agent.

-- AC-1: five new abilities. Every existing role gets what its holders can do today, so nobody gains or loses access.
-- Use AI, Studio and running agents: every role, built-in and custom.
insert into role_permissions (tenant_id, role_id, permission)
select r.tenant_id, r.id, p.permission
from roles r cross join (values ('ai.use'), ('ai.studio'), ('agents.run')) as p (permission)
on conflict do nothing;

-- Creating agents came with managing them.
insert into role_permissions (tenant_id, role_id, permission)
select rp.tenant_id, rp.role_id, 'agents.create' from role_permissions rp where rp.permission = 'agents.manage'
on conflict do nothing;

-- Connecting outside tools (MCP servers) came with managing the workspace.
insert into role_permissions (tenant_id, role_id, permission)
select rp.tenant_id, rp.role_id, 'ai.tools' from role_permissions rp where rp.permission = 'org.manage'
on conflict do nothing;

-- AC-1: one switch for every guest. It starts on, because guests can use some AI today.
alter table tenant_settings add column guests_ai boolean not null default true;

-- AC-3: an administrator's switch per feature. No row means on. A feature that is off on the server (decision d-06)
-- stays off whatever is stored here.
create table ai_feature_settings (
  tenant_id  uuid not null references tenants (id),
  feature    text not null check (feature ~ '^[a-z_]{2,40}$'),
  enabled    boolean not null,
  updated_by uuid,
  updated_at timestamptz not null default now(),
  primary key (tenant_id, feature),
  foreign key (tenant_id, updated_by) references memberships (tenant_id, id) on delete set null (updated_by)
);

-- AC-2: monthly limits in millionths of a US dollar, per UTC calendar month.
-- kind 'default' covers every person (subject_id null); 'person' is an exception for one membership, where a null
-- amount means no limit; 'agent' is an amount for one agent.
create table ai_limits (
  id            uuid primary key,
  tenant_id     uuid not null references tenants (id),
  kind          text not null check (kind in ('default', 'person', 'agent')),
  subject_id    uuid,
  limit_micros  bigint check (limit_micros is null or limit_micros > 0),
  updated_by    uuid,
  updated_at    timestamptz not null default now(),
  check ((kind = 'default') = (subject_id is null)),
  check (kind = 'person' or limit_micros is not null),
  foreign key (tenant_id, updated_by) references memberships (tenant_id, id) on delete set null (updated_by)
);
create unique index ai_limits_default on ai_limits (tenant_id) where kind = 'default';
create unique index ai_limits_subject on ai_limits (tenant_id, kind, subject_id) where subject_id is not null;

-- One 80% warning per person or agent per month.
create table ai_limit_warnings (
  tenant_id  uuid not null references tenants (id),
  kind       text not null check (kind in ('person', 'agent')),
  subject_id uuid not null,
  month      date not null,
  sent_at    timestamptz not null default now(),
  primary key (tenant_id, kind, subject_id, month)
);

-- Spend per person and per agent this month is summed from ai_usage; these make that cheap.
create index if not exists ai_usage_member_month on ai_usage (tenant_id, membership_id, created_at) where status = 'ok';
create index if not exists ai_usage_agent_month on ai_usage (tenant_id, agent_id, created_at) where status = 'ok' and agent_id is not null;

do $$
declare t text;
begin
  foreach t in array array['ai_feature_settings', 'ai_limits', 'ai_limit_warnings'] loop
    execute format('alter table %I enable row level security', t);
    execute format('create policy tenant_isolation on %I using (tenant_id = cb_current_tenant()) with check (tenant_id = cb_current_tenant())', t);
  end loop;
end $$;

grant select, insert, update, delete on ai_feature_settings, ai_limits to ${app_role};
grant select, insert on ai_limit_warnings to ${app_role};
