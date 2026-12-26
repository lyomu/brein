-- Workspace settings and security policy (ADR 0033 update): one row per workspace, made on first save.
-- Time and calendar defaults, defaults for new people, a small logo, and the owner's security rules:
-- require two-factor sign-in (after a grace date), how long a session lasts, an idle sign-out, sign
-- everyone out, and an IP allow list. The workspace name stays on tenants.name.

create table tenant_settings (
  tenant_id           uuid primary key references tenants (id),
  time_zone           text not null default 'UTC' check (length(time_zone) between 1 and 60),
  week_start          text not null default 'mon' check (week_start in ('mon', 'sun', 'sat')),
  working_days        smallint[] not null default '{1,2,3,4,5}',
  day_start           time not null default '09:00',
  day_end             time not null default '17:00',
  default_role        text not null default 'member' check (length(default_role) between 1 and 60),
  default_location_id uuid,
  default_language    text not null default 'en-GB' check (default_language in ('en-GB', 'en-US')),
  logo                bytea check (logo is null or length(logo) <= 262144),
  logo_type           text check (logo_type in ('image/png', 'image/jpeg', 'image/webp')),
  logo_version        int not null default 0,
  require_mfa         boolean not null default false,
  mfa_grace_until     timestamptz,
  session_hours       int not null default 12 check (session_hours between 1 and 720),
  idle_minutes        int check (idle_minutes between 5 and 1440),
  ip_allow            text[] not null default '{}' check (cardinality(ip_allow) <= 50),
  sessions_revoked_at timestamptz,
  updated_at          timestamptz not null default now(),
  updated_by          uuid,
  check (day_end > day_start),
  check ((logo is null) = (logo_type is null)),
  check (working_days <@ '{1,2,3,4,5,6,7}'::smallint[] and cardinality(working_days) between 1 and 7),
  foreign key (tenant_id, default_location_id) references locations (tenant_id, id) on delete set null (default_location_id),
  foreign key (tenant_id, updated_by) references memberships (tenant_id, id) on delete set null (updated_by)
);

alter table tenant_settings enable row level security;
create policy tenant_isolation on tenant_settings using (tenant_id = cb_current_tenant()) with check (tenant_id = cb_current_tenant());
grant select, insert, update, delete on tenant_settings to ${app_role};

-- The way back in for an owner who locked themselves out: platform staff can lift the IP allow list and
-- the two-factor requirement of one workspace (from the console, audited there). Nothing else.
create function cb_reset_workspace_security(p_tenant uuid)
  returns boolean
  language sql volatile security definer set search_path = public
  as $$
    with reset as (
      update tenant_settings set ip_allow = '{}', require_mfa = false, mfa_grace_until = null, updated_at = now(), updated_by = null
      where tenant_id = p_tenant returning 1)
    select count(*) > 0 from reset
  $$;
revoke all on function cb_reset_workspace_security(uuid) from public;
grant execute on function cb_reset_workspace_security(uuid) to ${platform_role};

-- An owner or admin renames their own workspace (the app role cannot write tenants). Only the workspace
-- the request belongs to, never another.
create function cb_rename_own_workspace(p_name text)
  returns boolean
  language sql volatile security definer set search_path = public
  as $$
    with renamed as (
      update tenants set name = btrim(p_name)
      where id = cb_current_tenant() and length(btrim(p_name)) between 1 and 80 returning 1)
    select count(*) > 0 from renamed
  $$;
revoke all on function cb_rename_own_workspace(text) from public;
grant execute on function cb_rename_own_workspace(text) to ${app_role};
