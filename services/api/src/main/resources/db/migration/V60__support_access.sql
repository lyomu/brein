-- Platform admin stage 5 (ADR 0041 decisions 9 and 29-35): support access a workspace grants, read-only support sessions, and a
-- record of every page support opened. Staff never get a membership: a session is its own identity.

-- ---------------------------------------------------------------------------------------------
-- Grants: a request from staff or an offer from the workspace, approved by an owner or admin.
-- ---------------------------------------------------------------------------------------------
alter table support_grants
  alter column platform_admin_id drop not null,   -- an offer can be used by any support staff
  alter column granted_by drop not null,          -- a request has no approver yet
  alter column expires_at drop not null,          -- set when approved
  add column status          text not null default 'requested' check (status in ('requested', 'active', 'declined', 'revoked', 'expired')),
  add column areas           text[] not null default '{}' check (areas <@ array['work', 'settings']::text[]),
  add column hours           int check (hours between 1 and 72),
  add column offered         boolean not null default false,
  add column requested_by    text,                -- the staff member's name, kept as a plain value
  add column decided_at      timestamptz,
  add column revoked_at      timestamptz,
  add column revoked_by      uuid,
  add constraint support_grants_active_has_areas check (status <> 'active' or (cardinality(areas) > 0 and expires_at is not null)),
  add foreign key (tenant_id, revoked_by) references memberships (tenant_id, id),
  add unique (tenant_id, id);
create index support_grants_tenant on support_grants (tenant_id, created_at desc);
-- History stays: grants are never deleted.
revoke delete on support_grants from ${app_role};

-- One support session: a staff member inside the workspace, read-only, until they leave, access is revoked or time runs out.
create table support_sessions (
  id          uuid primary key,
  tenant_id   uuid not null references tenants (id),
  grant_id    uuid not null,
  staff_id    uuid not null references platform.staff (id),
  staff_name  text not null,
  areas       text[] not null,
  started_at  timestamptz not null default now(),
  entered_at  timestamptz,
  ends_at     timestamptz not null,
  ended_at    timestamptz,
  end_reason  text check (end_reason in ('left', 'revoked', 'expired')),
  check (cardinality(areas) > 0),
  unique (tenant_id, id),
  foreign key (tenant_id, grant_id) references support_grants (tenant_id, id)
);
create index support_sessions_tenant on support_sessions (tenant_id, started_at desc);
create index support_sessions_open on support_sessions (ends_at) where ended_at is null;

-- Every page (API read) support opened during a session.
create table support_views (
  id          uuid primary key,
  tenant_id   uuid not null references tenants (id),
  session_id  uuid not null,
  path        text not null,
  viewed_at   timestamptz not null default now(),
  foreign key (tenant_id, session_id) references support_sessions (tenant_id, id)
);
create index support_views_session on support_views (session_id, viewed_at);

alter table support_sessions enable row level security;
create policy tenant_isolation on support_sessions
  using (tenant_id = cb_current_tenant()) with check (tenant_id = cb_current_tenant());
alter table support_views enable row level security;
create policy tenant_isolation on support_views
  using (tenant_id = cb_current_tenant()) with check (tenant_id = cb_current_tenant());
grant select, insert, update on support_sessions to ${app_role};
grant select, insert on support_views to ${app_role};

-- ---------------------------------------------------------------------------------------------
-- For the console. Grants, sessions and the paths opened: never what was on those pages.
-- ---------------------------------------------------------------------------------------------
create function cb_support_grants(p_tenant uuid)
  returns table (id uuid, status text, areas text[], hours int, reason text, staff_id uuid, requested_by text, offered boolean,
                 decided_by text, created_at timestamptz, decided_at timestamptz, expires_at timestamptz, revoked_at timestamptz)
  language sql stable security definer set search_path = public
  as $$
    select g.id,
           case when g.status = 'active' and g.expires_at <= now() then 'expired' else g.status end,
           g.areas, g.hours, g.reason, g.platform_admin_id, g.requested_by, g.offered, u.name, g.created_at, g.decided_at, g.expires_at, g.revoked_at
    from support_grants g
    left join memberships m on m.tenant_id = g.tenant_id and m.id = g.granted_by
    left join users u on u.id = m.user_id
    where g.tenant_id = p_tenant
    order by g.created_at desc
    limit 50
  $$;

-- A staff member asks for access. One open request per staff member and workspace.
create function cb_support_request(p_tenant uuid, p_id uuid, p_staff uuid, p_staff_name text, p_reason text)
  returns void
  language plpgsql volatile security definer set search_path = public
  as $$
  begin
    if exists (select 1 from support_grants where tenant_id = p_tenant and platform_admin_id = p_staff and status = 'requested') then
      raise exception 'already_requested' using errcode = 'P0001';
    end if;
    insert into support_grants (id, tenant_id, platform_admin_id, reason, status, requested_by)
    values (p_id, p_tenant, p_staff, p_reason, 'requested', p_staff_name);
  end
  $$;

-- Starts a session on an active grant meant for this staff member (or offered to support in general). It ends when the grant does.
create function cb_support_start(p_tenant uuid, p_grant uuid, p_session uuid, p_staff uuid, p_staff_name text)
  returns table (ends_at timestamptz, areas text[])
  language plpgsql volatile security definer set search_path = public
  as $$
  declare g support_grants;
  begin
    select * into g from support_grants s where s.id = p_grant and s.tenant_id = p_tenant for update;
    if g.id is null or g.status <> 'active' or g.expires_at <= now() or (g.platform_admin_id is not null and g.platform_admin_id <> p_staff) then
      raise exception 'no_active_grant' using errcode = 'P0001';
    end if;
    -- One open session per staff member and workspace: starting again ends the old one.
    update support_sessions s set ended_at = now(), end_reason = 'left'
    where s.tenant_id = p_tenant and s.staff_id = p_staff and s.ended_at is null;
    insert into support_sessions (id, tenant_id, grant_id, staff_id, staff_name, areas, ends_at)
    values (p_session, p_tenant, p_grant, p_staff, p_staff_name, g.areas, g.expires_at);
    return query select g.expires_at, g.areas;
  end
  $$;

create function cb_support_sessions(p_tenant uuid)
  returns table (id uuid, grant_id uuid, staff_name text, areas text[], started_at timestamptz, entered_at timestamptz, ends_at timestamptz,
                 ended_at timestamptz, end_reason text, views bigint)
  language sql stable security definer set search_path = public
  as $$
    select s.id, s.grant_id, s.staff_name, s.areas, s.started_at, s.entered_at, s.ends_at,
           coalesce(s.ended_at, case when s.ends_at <= now() then s.ends_at end),
           coalesce(s.end_reason, case when s.ends_at <= now() then 'expired' end),
           (select count(*) from support_views v where v.session_id = s.id)
    from support_sessions s where s.tenant_id = p_tenant
    order by s.started_at desc
    limit 50
  $$;

create function cb_support_views(p_tenant uuid, p_session uuid)
  returns table (path text, first_at timestamptz, times bigint)
  language sql stable security definer set search_path = public
  as $$
    select v.path, min(v.viewed_at), count(*) from support_views v
    where v.tenant_id = p_tenant and v.session_id = p_session
    group by v.path order by min(v.viewed_at)
  $$;

revoke all on function cb_support_grants(uuid), cb_support_request(uuid, uuid, uuid, text, text), cb_support_start(uuid, uuid, uuid, uuid, text),
  cb_support_sessions(uuid), cb_support_views(uuid, uuid) from public;
grant execute on function cb_support_grants(uuid), cb_support_request(uuid, uuid, uuid, text, text), cb_support_start(uuid, uuid, uuid, uuid, text),
  cb_support_sessions(uuid), cb_support_views(uuid, uuid) to ${platform_role};

-- ---------------------------------------------------------------------------------------------
-- For the app, each doing one narrow thing.
-- ---------------------------------------------------------------------------------------------
-- The staff audit log entry for something a support session did. Only for a session that exists.
create function cb_support_audit(p_session uuid, p_action text, p_target text, p_details jsonb)
  returns void
  language sql volatile security definer set search_path = public
  as $$
    insert into platform.audit (id, actor_id, actor_name, actor_role, action, workspace_id, workspace_slug, workspace_name, target, after)
    select gen_random_uuid(), s.staff_id, s.staff_name, 'support', p_action, t.id, t.slug, t.name, p_target, coalesce(p_details, '{}')
    from support_sessions s join tenants t on t.id = s.tenant_id
    where s.id = p_session
  $$;

-- Workspaces with a session or grant whose time has run out but that nobody has closed yet, for the job that closes them and says so.
create function cb_support_due()
  returns table (tenant_id uuid)
  language sql stable security definer set search_path = public
  as $$
    select s.tenant_id from support_sessions s where s.ended_at is null and s.ends_at <= now()
    union
    select g.tenant_id from support_grants g where g.status = 'active' and g.expires_at <= now()
  $$;

revoke all on function cb_support_audit(uuid, text, text, jsonb), cb_support_due() from public;
grant execute on function cb_support_audit(uuid, text, text, jsonb), cb_support_due() to ${app_role};
