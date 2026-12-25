-- Platform admin stage 6 (ADR 0045): break-glass access, repairs a workspace can let support make, and the public status page.

-- ---------------------------------------------------------------------------------------------
-- Grants and sessions learn their kind and the repairs they allow.
-- ---------------------------------------------------------------------------------------------
alter table support_grants
  add column kind        text not null default 'grant' check (kind in ('grant', 'break_glass')),
  add column repairs     text[] not null default '{}' check (repairs <@ array['restore', 'workflow', 'sharing', 'integrations']::text[]),
  add column approval_id uuid,
  -- Break-glass is read-only and lasts one hour.
  add constraint support_grants_break_glass check (kind <> 'break_glass' or (cardinality(repairs) = 0 and hours = 1)),
  -- Repairs only with the areas they touch: work for restore, workflow and sharing; settings for integrations.
  add constraint support_grants_repair_areas check (
    (not (repairs && array['restore', 'workflow', 'sharing']::text[]) or 'work' = any(areas))
    and (not ('integrations' = any(repairs)) or 'settings' = any(areas)));

alter table support_sessions
  add column kind    text not null default 'grant' check (kind in ('grant', 'break_glass')),
  add column repairs text[] not null default '{}';

-- Each repair support made, with what it was before and after.
create table support_repairs (
  id          uuid primary key,
  tenant_id   uuid not null references tenants (id),
  session_id  uuid not null,
  repair      text not null check (repair in ('restore', 'workflow', 'sharing', 'integrations')),
  action      text not null check (length(action) <= 60),
  target_type text not null check (length(target_type) <= 30),
  target_id   uuid,
  label       text not null check (length(label) <= 300),
  before      jsonb not null default '{}',
  after       jsonb not null default '{}',
  made_at     timestamptz not null default now(),
  foreign key (tenant_id, session_id) references support_sessions (tenant_id, id)
);
create index support_repairs_session on support_repairs (session_id, made_at);
alter table support_repairs enable row level security;
create policy tenant_isolation on support_repairs
  using (tenant_id = cb_current_tenant()) with check (tenant_id = cb_current_tenant());
grant select, insert on support_repairs to ${app_role};

-- A task's history can show a change support made: no person in the workspace made it.
alter table task_events alter column actor_id drop not null;

-- ---------------------------------------------------------------------------------------------
-- The console's functions, now with kind, repairs and the changes made.
-- ---------------------------------------------------------------------------------------------
drop function cb_support_grants(uuid);
create function cb_support_grants(p_tenant uuid)
  returns table (id uuid, status text, areas text[], hours int, reason text, staff_id uuid, requested_by text, offered boolean,
                 decided_by text, created_at timestamptz, decided_at timestamptz, expires_at timestamptz, revoked_at timestamptz,
                 kind text, repairs text[])
  language sql stable security definer set search_path = public
  as $$
    select g.id,
           case when g.status = 'active' and g.expires_at <= now() then 'expired' else g.status end,
           g.areas, g.hours, g.reason, g.platform_admin_id, g.requested_by, g.offered, u.name, g.created_at, g.decided_at, g.expires_at, g.revoked_at,
           g.kind, g.repairs
    from support_grants g
    left join memberships m on m.tenant_id = g.tenant_id and m.id = g.granted_by
    left join users u on u.id = m.user_id
    where g.tenant_id = p_tenant
    order by g.created_at desc
    limit 50
  $$;

drop function cb_support_start(uuid, uuid, uuid, uuid, text);
create function cb_support_start(p_tenant uuid, p_grant uuid, p_session uuid, p_staff uuid, p_staff_name text)
  returns table (ends_at timestamptz, areas text[], repairs text[], kind text)
  language plpgsql volatile security definer set search_path = public
  as $$
  declare g support_grants;
  begin
    select * into g from support_grants s where s.id = p_grant and s.tenant_id = p_tenant for update;
    if g.id is null or g.status <> 'active' or g.expires_at <= now() or (g.platform_admin_id is not null and g.platform_admin_id <> p_staff) then
      raise exception 'no_active_grant' using errcode = 'P0001';
    end if;
    update support_sessions s set ended_at = now(), end_reason = 'left'
    where s.tenant_id = p_tenant and s.staff_id = p_staff and s.ended_at is null;
    insert into support_sessions (id, tenant_id, grant_id, staff_id, staff_name, areas, ends_at, kind, repairs)
    values (p_session, p_tenant, p_grant, p_staff, p_staff_name, g.areas, g.expires_at, g.kind, g.repairs);
    return query select g.expires_at, g.areas, g.repairs, g.kind;
  end
  $$;

drop function cb_support_sessions(uuid);
create function cb_support_sessions(p_tenant uuid)
  returns table (id uuid, grant_id uuid, staff_name text, areas text[], started_at timestamptz, entered_at timestamptz, ends_at timestamptz,
                 ended_at timestamptz, end_reason text, views bigint, kind text, repairs text[], changes bigint)
  language sql stable security definer set search_path = public
  as $$
    select s.id, s.grant_id, s.staff_name, s.areas, s.started_at, s.entered_at, s.ends_at,
           coalesce(s.ended_at, case when s.ends_at <= now() then s.ends_at end),
           coalesce(s.end_reason, case when s.ends_at <= now() then 'expired' end),
           (select count(*) from support_views v where v.session_id = s.id),
           s.kind, s.repairs,
           (select count(*) from support_repairs r where r.session_id = s.id)
    from support_sessions s where s.tenant_id = p_tenant
    order by s.started_at desc
    limit 50
  $$;

-- The changes a session made: what kind, to what, and before and after. Values like a status or an access level, never content.
create function cb_support_changes(p_tenant uuid, p_session uuid)
  returns table (id uuid, repair text, action text, target_type text, target_id uuid, label text, before jsonb, after jsonb, made_at timestamptz)
  language sql stable security definer set search_path = public
  as $$
    select r.id, r.repair, r.action, r.target_type, r.target_id, r.label, r.before, r.after, r.made_at from support_repairs r
    where r.tenant_id = p_tenant and r.session_id = p_session order by r.made_at
  $$;

-- Break-glass: an active one-hour grant for one staff member, made only by an approval two Owners agreed to.
create function cb_support_break_glass(p_tenant uuid, p_id uuid, p_staff uuid, p_staff_name text, p_reason text, p_areas text[], p_approval uuid)
  returns timestamptz
  language plpgsql volatile security definer set search_path = public
  as $$
  declare ends timestamptz := now() + interval '1 hour';
  begin
    if not exists (select 1 from tenants where id = p_tenant and status = 'active') then
      raise exception 'workspace_inactive' using errcode = 'P0001';
    end if;
    insert into support_grants (id, tenant_id, platform_admin_id, reason, status, areas, hours, offered, requested_by, decided_at, expires_at,
                                kind, approval_id)
    values (p_id, p_tenant, p_staff, p_reason, 'active', p_areas, 1, false, p_staff_name, now(), ends, 'break_glass', p_approval);
    insert into audit_log (id, tenant_id, actor_type, actor_id, actor_name, action, target_type, target_id, details)
    values (gen_random_uuid(), p_tenant, 'platform', p_staff, 'Company Brain support (' || p_staff_name || ')', 'support.break_glass',
            'support_grant', p_id::text,
            jsonb_build_object('areas', p_areas, 'reason', p_reason, 'endsAt', ends));
    return ends;
  end
  $$;

revoke all on function cb_support_grants(uuid), cb_support_start(uuid, uuid, uuid, uuid, text), cb_support_sessions(uuid),
  cb_support_changes(uuid, uuid), cb_support_break_glass(uuid, uuid, uuid, text, text, text[], uuid) from public;
grant execute on function cb_support_grants(uuid), cb_support_start(uuid, uuid, uuid, uuid, text), cb_support_sessions(uuid),
  cb_support_changes(uuid, uuid), cb_support_break_glass(uuid, uuid, uuid, text, text, text[], uuid) to ${platform_role};

-- Break-glass waits for a second Owner like the other actions one person can't do alone.
alter table platform.approvals drop constraint approvals_action_check;
alter table platform.approvals add constraint approvals_action_check
  check (action in ('delete_workspace', 'make_owner', 'invite_owner', 'remove_owner', 'disable_owner', 'lift_hold', 'break_glass'));

-- ---------------------------------------------------------------------------------------------
-- The public status page: which incidents it shows, and the last time it was published.
-- ---------------------------------------------------------------------------------------------
alter table platform.incidents add column on_status_page boolean not null default false;

create table platform.status_page (
  id            int primary key default 1 check (id = 1),
  published_at  timestamptz,
  ok            boolean not null default false,
  detail        text not null default '',
  html          text not null default '',
  json          text not null default '{}'
);
insert into platform.status_page (id) values (1);
grant select, insert, update on platform.status_page to ${platform_role};
