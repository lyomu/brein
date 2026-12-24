-- ADR 0041, stage 2: daily usage history, staff notes, old addresses, messages to admins, and one activity mark per person per day.

-- One mark per person per day that they used the workspace. Never what they opened.
create table daily_activity (
  tenant_id     uuid not null references tenants (id),
  membership_id uuid not null,
  day           date not null,
  primary key (tenant_id, membership_id, day),
  foreign key (tenant_id, membership_id) references memberships (tenant_id, id) on delete cascade
);
alter table daily_activity enable row level security;
alter table daily_activity force row level security;
create policy tenant_isolation on daily_activity using (tenant_id = cb_current_tenant()) with check (tenant_id = cb_current_tenant());
grant select, insert on daily_activity to ${app_role};

-- Figures saved each night, so the console reads history instead of counting live. Null: not recorded that day.
create table platform.usage_daily (
  workspace_id   uuid not null references tenants (id) on delete cascade,
  day            date not null,
  people         bigint,
  active_people  bigint,
  storage_bytes  bigint,
  mail_sent      bigint,
  ai_calls       bigint not null default 0,
  ai_cost_micros bigint not null default 0,
  errors         bigint not null default 0,
  primary key (workspace_id, day)
);
create index platform_usage_day on platform.usage_daily (day);

create table platform.workspace_notes (
  id           uuid primary key,
  workspace_id uuid not null references tenants (id) on delete cascade,
  author_id    uuid,
  author_name  text not null,
  body         text not null check (length(body) between 1 and 4000),
  created_at   timestamptz not null default now()
);
create index platform_notes_workspace on platform.workspace_notes (workspace_id, created_at desc);

-- A workspace's previous address keeps sending people to the new one for 90 days, and nobody else can take it.
create table platform.old_addresses (
  slug         text primary key,
  workspace_id uuid not null references tenants (id) on delete cascade,
  expires_at   timestamptz not null
);

create table platform.admin_messages (
  id           uuid primary key,
  workspace_id uuid,
  plan         text,
  subject      text not null,
  body         text not null,
  recipients   int not null,
  sent_by      text not null,
  sent_at      timestamptz not null default now()
);

-- The current address of a workspace that used to be at this one, while the old address still points at it.
create function cb_moved_workspace(p_slug text)
  returns text
  language sql stable security definer set search_path = public
  as $$
    select t.slug from platform.old_addresses o join tenants t on t.id = o.workspace_id
    where o.slug = p_slug and o.expires_at > now()
  $$;

-- Counts for one day, for every workspace. Run again for the same day, it replaces that day.
create function cb_usage_snapshot(p_day date)
  returns int
  language plpgsql security definer set search_path = public
  as $$
declare
  n int;
  -- Days are UTC days, whatever time zone the caller's session uses.
  v_from timestamptz := p_day::timestamp at time zone 'UTC';
  v_to timestamptz := (p_day + 1)::timestamp at time zone 'UTC';
begin
  insert into platform.usage_daily (workspace_id, day, people, active_people, storage_bytes, mail_sent, ai_calls, ai_cost_micros, errors)
  select t.id, p_day,
    (select count(*) from memberships m where m.tenant_id = t.id and m.status = 'active'),
    (select count(*) from daily_activity d where d.tenant_id = t.id and d.day = p_day),
    (select coalesce(sum(size), 0) from chat_files f where f.tenant_id = t.id)
      + (select coalesce(sum(size_bytes), 0) from mail_attachments a where a.tenant_id = t.id)
      + (select coalesce(sum(size), 0) from record_files r where r.tenant_id = t.id),
    (select count(*) from mail_outbound o where o.tenant_id = t.id and o.status = 'sent' and o.created_at >= v_from and o.created_at < v_to),
    (select count(*) from ai_usage u where u.tenant_id = t.id and u.created_at >= v_from and u.created_at < v_to),
    (select coalesce(sum(cost_micros), 0) from ai_usage u where u.tenant_id = t.id and u.created_at >= v_from and u.created_at < v_to),
    (select count(*) from ai_usage u where u.tenant_id = t.id and u.status = 'error' and u.created_at >= v_from and u.created_at < v_to)
      + (select count(*) from outbox_events e where e.tenant_id = t.id and e.status = 'dead' and e.created_at >= v_from and e.created_at < v_to)
  from tenants t
  on conflict (workspace_id, day) do update set people = excluded.people, active_people = excluded.active_people, storage_bytes = excluded.storage_bytes,
    mail_sent = excluded.mail_sent, ai_calls = excluded.ai_calls, ai_cost_micros = excluded.ai_cost_micros, errors = excluded.errors;
  get diagnostics n = row_count;
  return n;
end $$;

-- Figures for one workspace, counted now (the detail page).
create function cb_workspace_figures(p_tenant uuid)
  returns table (members bigint, tasks bigint, ai_cost_micros bigint, ai_calls bigint, last_active timestamptz, outbox_pending bigint, outbox_dead bigint,
    integrations_failing bigint, owner_joined boolean)
  language sql stable security definer set search_path = public
  as $$
    select
      (select count(*) from memberships m where m.tenant_id = p_tenant and m.status = 'active'),
      (select count(*) from tasks k where k.tenant_id = p_tenant),
      (select coalesce(sum(u.cost_micros), 0)::bigint from ai_usage u where u.tenant_id = p_tenant and u.created_at >= date_trunc('month', now())),
      (select count(*) from ai_usage u where u.tenant_id = p_tenant and u.created_at >= date_trunc('month', now())),
      (select max(a.occurred_at) from audit_log a where a.tenant_id = p_tenant),
      (select count(*) from outbox_events o where o.tenant_id = p_tenant and o.status = 'pending'),
      (select count(*) from outbox_events o where o.tenant_id = p_tenant and o.status = 'dead'),
      (select count(*) from integrations i where i.tenant_id = p_tenant and i.status <> 'connected'),
      exists (select 1 from cb_tenant_owners(p_tenant))
  $$;

-- What needs attention across all workspaces, cheaply: failures, and workspaces whose owner never joined.
create function cb_workspace_health()
  returns table (tenant_id uuid, outbox_dead bigint, integrations_failing bigint, owner_joined boolean)
  language sql stable security definer set search_path = public
  as $$
    select t.id,
      (select count(*) from outbox_events o where o.tenant_id = t.id and o.status = 'dead'),
      (select count(*) from integrations i where i.tenant_id = t.id and i.status <> 'connected'),
      exists (select 1 from memberships m join role_assignments a on a.tenant_id = m.tenant_id and a.principal_type = 'membership' and a.principal_id = m.id
              and a.scope_type = 'tenant' join roles r on r.id = a.role_id and r.key = 'owner' where m.tenant_id = t.id and m.status = 'active')
    from tenants t
  $$;

-- Each workspace's owners' email addresses, for finding a workspace by its owner.
create function cb_owner_emails()
  returns table (tenant_id uuid, email text)
  language sql stable security definer set search_path = public
  as $$
    select distinct m.tenant_id, lower(u.email)
    from memberships m join users u on u.id = m.user_id
    join role_assignments a on a.tenant_id = m.tenant_id and a.principal_type = 'membership' and a.principal_id = m.id and a.scope_type = 'tenant'
    join roles r on r.id = a.role_id and r.key = 'owner'
    where m.status = 'active'
  $$;

-- Owners and admins to write to: of one workspace, or of every active workspace on a plan.
create function cb_workspace_admins(p_tenant uuid, p_plan text)
  returns table (tenant_id uuid, workspace_name text, name text, email text)
  language sql stable security definer set search_path = public
  as $$
    select distinct t.id, t.name, u.name, lower(u.email)
    from tenants t join memberships m on m.tenant_id = t.id and m.status = 'active' join users u on u.id = m.user_id
    join role_assignments a on a.tenant_id = m.tenant_id and a.principal_type = 'membership' and a.principal_id = m.id and a.scope_type = 'tenant'
      and (a.expires_at is null or a.expires_at > now())
    join roles r on r.id = a.role_id and r.key in ('owner', 'admin')
    where (p_tenant is not null and t.id = p_tenant) or (p_tenant is null and t.plan = p_plan and t.status = 'active')
  $$;

-- A login and the workspaces it belongs to, found by its exact email address. No content.
create function cb_find_login(p_email text)
  returns table (user_id uuid, email text, name text, mfa_enabled boolean, last_login_at timestamptz, created_at timestamptz,
    tenant_id uuid, slug text, workspace_name text, kind text, status text)
  language sql stable security definer set search_path = public
  as $$
    select u.id, u.email, u.name, u.mfa_enabled, u.last_login_at, u.created_at, t.id, t.slug, t.name, m.kind, m.status
    from users u left join memberships m on m.user_id = u.id left join tenants t on t.id = m.tenant_id
    where lower(u.email) = lower(trim(p_email))
  $$;

-- Ends every session of a login, in every workspace.
create function cb_end_login_sessions(p_user uuid)
  returns void
  language sql security definer set search_path = public
  as $$ update users set credentials_changed_at = now() where id = p_user $$;

-- AI usage already carries dates, so its history can start in the past.
insert into platform.usage_daily (workspace_id, day, ai_calls, ai_cost_micros, errors)
select tenant_id, (created_at at time zone 'UTC')::date, count(*), coalesce(sum(cost_micros), 0), count(*) filter (where status = 'error')
from ai_usage where created_at < (now() at time zone 'UTC')::date::timestamp at time zone 'UTC' group by 1, 2;

revoke all on function cb_moved_workspace(text), cb_usage_snapshot(date), cb_workspace_figures(uuid), cb_workspace_health(), cb_owner_emails(),
  cb_workspace_admins(uuid, text), cb_find_login(text), cb_end_login_sessions(uuid) from public;
grant execute on function cb_moved_workspace(text) to ${app_role}, ${platform_role};
grant execute on function cb_usage_snapshot(date), cb_workspace_figures(uuid), cb_workspace_health(), cb_owner_emails(), cb_workspace_admins(uuid, text),
  cb_find_login(text), cb_end_login_sessions(uuid) to ${platform_role};
grant select, insert, update on platform.usage_daily to ${platform_role};
grant select, insert, delete on platform.workspace_notes to ${platform_role};
grant select, insert, update, delete on platform.old_addresses to ${platform_role};
grant select, insert on platform.admin_messages to ${platform_role};
