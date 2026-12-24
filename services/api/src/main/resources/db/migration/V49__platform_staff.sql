-- ADR 0041: the platform console gets its own schema and its own database login.
-- ${platform_role} reaches staff data, the tenants table and narrow functions; never workspace content.
do $$
begin
  if not exists (select 1 from pg_roles where rolname = '${platform_role}') then
    raise exception 'The database login "${platform_role}" does not exist. Create it before upgrading: see "Upgrading" in docs/self-hosting.md.';
  end if;
end $$;

create schema platform;

alter table platform_admins set schema platform;
alter table platform.platform_admins rename to staff;
alter table platform.staff add column role text not null default 'read_only' check (role in ('owner', 'support', 'billing', 'read_only'));
alter table platform.staff add column disabled_at timestamptz;
-- Sessions signed in before this moment are over (password change, role change, "end sessions").
alter table platform.staff add column sessions_valid_from timestamptz;
update platform.staff set role = 'owner';

create table platform.staff_invitations (
  id          uuid primary key,
  email       text not null,
  role        text not null check (role in ('owner', 'support', 'billing', 'read_only')),
  token_hash  text not null unique,
  invited_by  text not null,
  created_at  timestamptz not null default now(),
  expires_at  timestamptz not null,
  accepted_at timestamptz,
  revoked_at  timestamptz
);

create table platform.staff_recovery_codes (
  staff_id  uuid not null references platform.staff (id) on delete cascade,
  code_hash text not null,
  used_at   timestamptz,
  primary key (staff_id, code_hash)
);

create table platform.staff_password_resets (
  id         uuid primary key,
  staff_id   uuid not null references platform.staff (id) on delete cascade,
  token_hash text not null unique,
  expires_at timestamptz not null,
  used_at    timestamptz
);

-- Append-only, and with no foreign keys, so rows outlive both the workspace and the staff account.
create table platform.audit (
  id             uuid primary key,
  occurred_at    timestamptz not null default now(),
  actor_id       uuid,
  actor_name     text not null,
  actor_role     text,
  action         text not null,
  workspace_id   uuid,
  workspace_slug text,
  workspace_name text,
  target         text,
  reason         text,
  before         jsonb,
  after          jsonb,
  ip             text
);
create index platform_audit_time on platform.audit (occurred_at desc);
create index platform_audit_workspace on platform.audit (workspace_id, occurred_at desc);

-- Writes one row into a workspace's own audit log, so a workspace sees what the platform team changed.
create function cb_platform_audit(p_tenant uuid, p_actor uuid, p_name text, p_action text, p_details jsonb)
  returns void
  language sql security definer set search_path = public
  as $$
    insert into audit_log (id, tenant_id, actor_type, actor_id, actor_name, action, target_type, target_id, details)
    values (gen_random_uuid(), p_tenant, 'platform', p_actor, p_name, p_action, 'workspace', p_tenant::text, coalesce(p_details, '{}'))
  $$;
revoke all on function cb_platform_audit(uuid, uuid, text, text, jsonb) from public;

-- People who take a seat across the whole install, for the self-hosted licence check. Guests don't count.
create function cb_seats_used()
  returns bigint
  language sql stable security definer set search_path = public
  as $$ select count(*) from memberships where status = 'active' and kind = 'member' $$;
revoke all on function cb_seats_used() from public;
grant execute on function cb_seats_used() to ${app_role};

grant usage on schema platform, public to ${platform_role};
grant select, insert, update, delete on platform.staff, platform.staff_invitations, platform.staff_recovery_codes, platform.staff_password_resets to ${platform_role};
grant select, insert on platform.audit to ${platform_role};
grant select, update on tenants to ${platform_role};
grant execute on function cb_tenant_usage(), cb_tenant_member_counts(), cb_schema_version(), cb_delete_tenant(uuid),
  cb_platform_audit(uuid, uuid, text, text, jsonb) to ${platform_role};

-- What the app's own login no longer needs.
revoke all on platform.staff from ${app_role};
revoke delete on tenants from ${app_role};
revoke execute on function cb_tenant_usage(), cb_schema_version(), cb_delete_tenant(uuid) from ${app_role};
