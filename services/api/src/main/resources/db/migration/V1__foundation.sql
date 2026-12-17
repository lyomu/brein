-- Company Brain foundation: tenancy, identity, organisation structure, access, audit, outbox, platform.
--
-- Two database roles (see infra/compose/postgres/init.sql):
--   * the owner runs these migrations and owns every table and function;
--   * ${app_role} is what the API connects as. It is not an owner and cannot bypass row-level
--     security, so every tenant-owned table only shows rows of the tenant set for the current
--     transaction (app.tenant_id). No tenant set means no rows.

create extension if not exists vector;

-- The tenant of the current transaction, or null when none is set.
create function cb_current_tenant() returns uuid
  language sql stable
  as $$ select nullif(current_setting('app.tenant_id', true), '')::uuid $$;

-- ---------------------------------------------------------------------------------------------
-- Global tables (no tenant_id): routing, login identities, platform administration.
-- ---------------------------------------------------------------------------------------------

create table tenants (
  id           uuid primary key,
  slug         text not null unique check (slug ~ '^[a-z0-9]([a-z0-9-]{0,38}[a-z0-9])?$'),
  name         text not null,
  plan         text not null default 'growth',
  status       text not null default 'active' check (status in ('active', 'suspended')),
  created_at   timestamptz not null default now(),
  suspended_at timestamptz
);

-- One login identity can belong to several tenants (see memberships).
create table users (
  id                     uuid primary key,
  email                  text not null,
  name                   text not null,
  password_hash          text not null,
  mfa_enabled            boolean not null default false,
  mfa_secret_enc         text,
  mfa_pending_secret_enc text,
  created_at             timestamptz not null default now(),
  last_login_at          timestamptz
);
create unique index users_email_key on users (lower(email));

create table platform_admins (
  id                     uuid primary key,
  email                  text not null,
  name                   text not null,
  password_hash          text not null,
  mfa_enabled            boolean not null default false,
  mfa_secret_enc         text,
  mfa_pending_secret_enc text,
  created_at             timestamptz not null default now(),
  last_login_at          timestamptz
);
create unique index platform_admins_email_key on platform_admins (lower(email));

-- ---------------------------------------------------------------------------------------------
-- Tenant-owned tables. Every one carries tenant_id and is protected by RLS below.
--
-- References between tenant tables include tenant_id ("composite foreign keys"). Foreign-key
-- checks ignore row-level security, so a plain reference would let one tenant point at another
-- tenant's row by id; with tenant_id in the key the database refuses that outright.
-- ---------------------------------------------------------------------------------------------

create table memberships (
  id         uuid primary key,
  tenant_id  uuid not null references tenants (id),
  user_id    uuid not null references users (id),
  kind       text not null default 'member' check (kind in ('member', 'guest')),
  status     text not null default 'active' check (status in ('active', 'deactivated')),
  created_at timestamptz not null default now(),
  unique (tenant_id, user_id),
  unique (tenant_id, id)
);

create table organisations (
  id         uuid primary key,
  tenant_id  uuid not null references tenants (id),
  name       text not null,
  is_default boolean not null default false,
  created_at timestamptz not null default now(),
  unique (tenant_id, id)
);
-- Exactly one default organisation per tenant.
create unique index organisations_one_default on organisations (tenant_id) where is_default;

create table departments (
  id              uuid primary key,
  tenant_id       uuid not null references tenants (id),
  organisation_id uuid not null,
  parent_id       uuid,
  name            text not null,
  created_at      timestamptz not null default now(),
  unique (tenant_id, id),
  foreign key (tenant_id, organisation_id) references organisations (tenant_id, id),
  foreign key (tenant_id, parent_id) references departments (tenant_id, id)
);

create table teams (
  id            uuid primary key,
  tenant_id     uuid not null references tenants (id),
  department_id uuid not null,
  name          text not null,
  created_at    timestamptz not null default now(),
  unique (tenant_id, id),
  foreign key (tenant_id, department_id) references departments (tenant_id, id)
);

create table team_members (
  tenant_id     uuid not null references tenants (id),
  team_id       uuid not null,
  membership_id uuid not null,
  created_at    timestamptz not null default now(),
  primary key (team_id, membership_id),
  foreign key (tenant_id, team_id) references teams (tenant_id, id),
  foreign key (tenant_id, membership_id) references memberships (tenant_id, id)
);

create table employee_profiles (
  id            uuid primary key,
  tenant_id     uuid not null references tenants (id),
  membership_id uuid not null unique,
  job_title     text,
  department_id uuid,
  manager_id    uuid,
  created_at    timestamptz not null default now(),
  unique (tenant_id, id),
  foreign key (tenant_id, membership_id) references memberships (tenant_id, id),
  foreign key (tenant_id, department_id) references departments (tenant_id, id),
  foreign key (tenant_id, manager_id) references employee_profiles (tenant_id, id)
);

create table roles (
  id         uuid primary key,
  tenant_id  uuid not null references tenants (id),
  key        text not null,
  name       text not null,
  is_system  boolean not null default false,
  created_at timestamptz not null default now(),
  unique (tenant_id, key),
  unique (tenant_id, id)
);

create table role_permissions (
  tenant_id  uuid not null references tenants (id),
  role_id    uuid not null,
  permission text not null,
  primary key (role_id, permission),
  foreign key (tenant_id, role_id) references roles (tenant_id, id) on delete cascade
);

-- A role given to a person or an agent at a scope; it carries down the hierarchy
-- tenant > organisation > department > child department > team (> project, later).
create table role_assignments (
  id             uuid primary key,
  tenant_id      uuid not null references tenants (id),
  role_id        uuid not null,
  principal_type text not null check (principal_type in ('membership', 'agent')),
  principal_id   uuid not null,
  scope_type     text not null check (scope_type in ('tenant', 'organisation', 'department', 'team', 'project')),
  scope_id       uuid,
  created_at     timestamptz not null default now(),
  check ((scope_type = 'tenant') = (scope_id is null)),
  foreign key (tenant_id, role_id) references roles (tenant_id, id)
);
create index role_assignments_principal on role_assignments (principal_type, principal_id);

-- Item-level sharing: subject has relation on resource (Zanzibar-shaped tuples).
create table resource_grants (
  id            uuid primary key,
  tenant_id     uuid not null references tenants (id),
  subject_type  text not null check (subject_type in ('membership', 'team', 'agent')),
  subject_id    uuid not null,
  relation      text not null check (relation in ('viewer', 'commenter', 'editor', 'owner')),
  resource_type text not null,
  resource_id   uuid not null,
  created_at    timestamptz not null default now(),
  unique (subject_type, subject_id, resource_type, resource_id)
);
create index resource_grants_resource on resource_grants (resource_type, resource_id);

-- AI agents are their own principals with a human owner (blueprint §5.4).
create table agents (
  id                  uuid primary key,
  tenant_id           uuid not null references tenants (id),
  owner_membership_id uuid not null,
  name                text not null,
  status              text not null default 'active' check (status in ('active', 'paused')),
  created_at          timestamptz not null default now(),
  unique (tenant_id, id),
  foreign key (tenant_id, owner_membership_id) references memberships (tenant_id, id)
);

create table invitations (
  id          uuid primary key,
  tenant_id   uuid not null references tenants (id),
  email       text not null,
  kind        text not null default 'member' check (kind in ('member', 'guest')),
  role_key    text,
  token_hash  text not null unique,
  invited_by  text not null,
  status      text not null default 'pending' check (status in ('pending', 'accepted', 'revoked')),
  expires_at  timestamptz not null,
  created_at  timestamptz not null default now(),
  accepted_at timestamptz
);

-- Append-only: the API role may insert and read, never change or delete.
create table audit_log (
  id          uuid primary key,
  tenant_id   uuid not null references tenants (id),
  occurred_at timestamptz not null default now(),
  actor_type  text not null check (actor_type in ('user', 'platform', 'system')),
  actor_id    uuid,
  actor_name  text,
  action      text not null,
  target_type text,
  target_id   text,
  details     jsonb not null default '{}'
);
create index audit_log_tenant_time on audit_log (tenant_id, occurred_at desc);

-- Transactional outbox: written in the same transaction as the change it announces.
create table outbox_events (
  id              uuid primary key,
  tenant_id       uuid not null references tenants (id),
  type            text not null,
  payload         jsonb not null default '{}',
  status          text not null default 'pending' check (status in ('pending', 'published', 'dead')),
  attempts        int not null default 0,
  next_attempt_at timestamptz not null default now(),
  last_error      text,
  created_at      timestamptz not null default now(),
  published_at    timestamptz
);
create index outbox_events_due on outbox_events (next_attempt_at) where status = 'pending';

-- Time-limited support access a tenant admin grants to a platform admin (blueprint §10.6).
create table support_grants (
  id                uuid primary key,
  tenant_id         uuid not null references tenants (id),
  platform_admin_id uuid not null references platform_admins (id),
  granted_by        uuid not null,
  reason            text not null,
  expires_at        timestamptz not null,
  created_at        timestamptz not null default now(),
  foreign key (tenant_id, granted_by) references memberships (tenant_id, id)
);

-- ---------------------------------------------------------------------------------------------
-- Row-level security on every tenant-owned table.
-- ---------------------------------------------------------------------------------------------

do $$
declare t text;
begin
  foreach t in array array[
    'memberships', 'organisations', 'departments', 'teams', 'team_members', 'employee_profiles',
    'roles', 'role_permissions', 'role_assignments', 'resource_grants', 'agents', 'invitations',
    'audit_log', 'outbox_events', 'support_grants'
  ] loop
    execute format('alter table %I enable row level security', t);
    execute format(
      'create policy tenant_isolation on %I using (tenant_id = cb_current_tenant()) with check (tenant_id = cb_current_tenant())',
      t);
  end loop;
end $$;

-- ---------------------------------------------------------------------------------------------
-- Narrow cross-tenant operations, as owner-run functions (SECURITY DEFINER). Each one does one
-- thing and returns only what its caller needs.
-- ---------------------------------------------------------------------------------------------

-- The tenants a login belongs to, for the workspace menu and tenant switching.
create function cb_memberships_for_user(p_user uuid)
  returns table (tenant_id uuid, slug text, name text, kind text)
  language sql stable security definer set search_path = public
  as $$
    select t.id, t.slug, t.name, m.kind
    from memberships m join tenants t on t.id = m.tenant_id
    where m.user_id = p_user and m.status = 'active' and t.status = 'active'
    order by t.name
  $$;

-- Member counts per tenant, for the platform admin list (counts only, no content).
create function cb_tenant_member_counts()
  returns table (tenant_id uuid, members bigint)
  language sql stable security definer set search_path = public
  as $$ select tenant_id, count(*) from memberships where status = 'active' group by tenant_id $$;

-- Claims due outbox events across tenants for the publisher, with a short lease.
create function cb_claim_outbox(p_limit int)
  returns setof outbox_events
  language sql security definer set search_path = public
  as $$
    update outbox_events
    set attempts = attempts + 1, next_attempt_at = now() + interval '30 seconds'
    where id in (
      select id from outbox_events
      where status = 'pending' and next_attempt_at <= now()
      order by created_at
      limit p_limit
      for update skip locked)
    returning *
  $$;

create function cb_complete_outbox(p_id uuid) returns void
  language sql security definer set search_path = public
  as $$ update outbox_events set status = 'published', published_at = now(), last_error = null where id = p_id $$;

-- Retries with exponential backoff (2, 4, 8 ... seconds); after p_max attempts the event is dead.
create function cb_fail_outbox(p_id uuid, p_error text, p_max int) returns void
  language sql security definer set search_path = public
  as $$
    update outbox_events
    set last_error = left(p_error, 2000),
        status = case when attempts >= p_max then 'dead' else 'pending' end,
        next_attempt_at = now() + make_interval(secs => power(2, attempts))
    where id = p_id
  $$;

-- ---------------------------------------------------------------------------------------------
-- Privileges for the API role.
-- ---------------------------------------------------------------------------------------------

-- Only our own functions: pgvector's operators in the same schema must stay usable.
revoke all on function
  cb_current_tenant(), cb_memberships_for_user(uuid), cb_tenant_member_counts(),
  cb_claim_outbox(int), cb_complete_outbox(uuid), cb_fail_outbox(uuid, text, int)
  from public;

grant usage on schema public to ${app_role};
grant select, insert, update, delete on
  tenants, users, platform_admins, memberships, organisations, departments, teams, team_members,
  employee_profiles, roles, role_permissions, role_assignments, resource_grants, agents,
  invitations, support_grants
  to ${app_role};
grant select, insert on audit_log, outbox_events to ${app_role};
grant execute on function
  cb_current_tenant(), cb_memberships_for_user(uuid), cb_tenant_member_counts(),
  cb_claim_outbox(int), cb_complete_outbox(uuid), cb_fail_outbox(uuid, text, int)
  to ${app_role};
