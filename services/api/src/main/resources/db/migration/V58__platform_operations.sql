-- ADR 0041, stage 4: operations. Job runs, incidents, banners, pauses, abuse reports, terms, platform settings and staff alerts.

-- When each scheduled job last ran, saved by every instance every half minute. A job that stops shows here and raises an alert.
create table platform.job_runs (
  job              text primary key,
  last_started_at  timestamptz not null,
  last_finished_at timestamptz,
  last_ok          boolean not null default true,
  last_error       text,
  last_gap_seconds integer,
  runs             bigint not null default 0,
  instance         text not null default '',
  updated_at       timestamptz not null default now()
);

create table platform.incidents (
  id          uuid primary key,
  title       text not null check (length(title) between 1 and 120),
  severity    integer not null check (severity between 1 and 3),
  status      text not null default 'investigating' check (status in ('investigating', 'identified', 'monitoring', 'resolved')),
  started_at  timestamptz not null default now(),
  resolved_at timestamptz,
  review      text not null default '' check (length(review) <= 20000),
  created_by  text not null,
  updated_at  timestamptz not null default now()
);

create table platform.incident_updates (
  id          uuid primary key,
  incident_id uuid not null references platform.incidents (id) on delete cascade,
  status      text not null,
  message     text not null check (length(message) between 1 and 2000),
  created_by  text not null,
  created_at  timestamptz not null default now()
);
create index platform_incident_updates_incident on platform.incident_updates (incident_id, created_at);

create table platform.incident_workspaces (
  incident_id  uuid not null references platform.incidents (id) on delete cascade,
  workspace_id uuid not null references tenants (id) on delete cascade,
  primary key (incident_id, workspace_id)
);

-- A notice shown in the product: to everyone, to some plans or to chosen workspaces, between two times.
create table platform.banners (
  id         uuid primary key,
  message    text not null check (length(message) between 1 and 300),
  tone       text not null default 'info' check (tone in ('info', 'warning')),
  audience   text not null default 'everyone' check (audience in ('everyone', 'plans', 'workspaces')),
  plans      text[] not null default '{}',
  workspaces uuid[] not null default '{}',
  starts_at  timestamptz not null default now(),
  ends_at    timestamptz,
  created_by text not null,
  created_at timestamptz not null default now(),
  ended_at   timestamptz,
  check (ends_at is null or ends_at > starts_at)
);

-- AI or outgoing mail held for one workspace, or for every workspace when workspace_id is null.
create table platform.pauses (
  id           uuid primary key,
  workspace_id uuid references tenants (id) on delete cascade,
  kind         text not null check (kind in ('ai', 'mail')),
  source       text not null default 'manual' check (source in ('manual', 'auto')),
  reason       text not null,
  created_by   text not null,
  created_at   timestamptz not null default now(),
  ended_at     timestamptz,
  ended_by     text
);
create unique index platform_pauses_one_open on platform.pauses (coalesce(workspace_id, '00000000-0000-0000-0000-000000000000'::uuid), kind)
  where ended_at is null;

-- Reports from anyone, through a public form. The reporter's address is kept for a reply; nothing else about them.
create table platform.abuse_reports (
  id                uuid primary key,
  reporter_email    text not null check (length(reporter_email) between 3 and 254),
  workspace_address text not null check (length(workspace_address) between 1 and 300),
  workspace_id      uuid references tenants (id) on delete set null,
  category          text not null check (category in ('spam', 'phishing', 'malware', 'illegal', 'harassment', 'other')),
  details           text not null check (length(details) between 1 and 4000),
  status            text not null default 'open' check (status in ('open', 'closed')),
  action            text check (action in ('dismissed', 'warned', 'suspended', 'other')),
  handled_by        text,
  handled_at        timestamptz,
  created_at        timestamptz not null default now(),
  check ((status = 'closed') = (action is not null))
);
create index platform_abuse_reports_open on platform.abuse_reports (created_at) where status = 'open';

-- Terms of service. The newest published version is the one owners are asked to accept.
create table platform.terms_versions (
  version      text primary key check (version ~ '^[a-z0-9.-]{1,40}$'),
  summary      text not null default '' check (length(summary) <= 500),
  body         text not null check (length(body) between 1 and 100000),
  published_at timestamptz not null default now(),
  published_by text not null
);
insert into platform.terms_versions (version, summary, body, published_by) values ('2026-12-draft',
  'Draft terms. A lawyer has not reviewed these yet.',
  'DRAFT. These terms are a placeholder until reviewed terms are published. By using Company Brain you agree to use it lawfully, keep your sign-in details safe, and not send spam or harmful content through it. The service is provided as it is while it is in early access.',
  'Company Brain');

-- One row: who may sign up, and what a new workspace starts on.
create table platform.settings (
  id                 boolean primary key default true check (id),
  signup_open        boolean not null default false,
  default_plan       text not null default 'trial' references platform.plans (key),
  trial_days         integer not null default 14 check (trial_days between 1 and 365),
  reserved_addresses text[] not null default '{}',
  updated_by         text not null default 'Company Brain',
  updated_at         timestamptz not null default now()
);
-- Sign-up starts closed (only workspaces staff create) unless the install says otherwise; tests open it to sign workspaces up.
insert into platform.settings (signup_open) values (${signup_open});

-- Staff alerts, grouped: the same key sends at most once an hour and counts what it held back.
create table platform.alerts (
  key          text primary key,
  detail       text not null default '',
  first_at     timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  last_sent_at timestamptz,
  held         integer not null default 0
);

-- When a trial ends. A workspace past it becomes read-only until it moves to a paid plan or staff extend it; read_only_for
-- marks that it was the trial, so ending the trial's read-only never lifts one a late payment set.
alter table tenants
  add column trial_ends_at timestamptz,
  add column read_only_for text check (read_only_for in ('trial'));

-- Which terms version each owner accepted, and when.
create table terms_acceptances (
  tenant_id     uuid not null references tenants (id),
  membership_id uuid not null,
  version       text not null,
  accepted_at   timestamptz not null default now(),
  primary key (tenant_id, membership_id, version),
  foreign key (tenant_id, membership_id) references memberships (tenant_id, id)
);
alter table terms_acceptances enable row level security;
create policy tenant_isolation on terms_acceptances
  using (tenant_id = cb_current_tenant()) with check (tenant_id = cb_current_tenant());
grant select, insert on terms_acceptances to ${app_role};

-- ---------------------------------------------------------------------------------------------
-- For the console: never an event's contents, never mail or integration content.
-- ---------------------------------------------------------------------------------------------

create function cb_dead_events(p_limit int, p_tenant uuid)
  returns table (id uuid, tenant_id uuid, type text, created_at timestamptz, attempts int, last_error text)
  language sql stable security definer set search_path = public
  as $$
    select e.id, e.tenant_id, e.type, e.created_at, e.attempts, left(e.last_error, 500) from outbox_events e
    where e.status = 'dead' and (p_tenant is null or e.tenant_id = p_tenant)
    order by e.created_at desc limit greatest(1, least(p_limit, 500))
  $$;

-- Puts dead events back in the queue with their retries reset. Null workspace and null ids mean every dead event.
create function cb_retry_events(p_tenant uuid, p_ids uuid[])
  returns integer
  language sql volatile security definer set search_path = public
  as $$
    with retried as (
      update outbox_events set status = 'pending', attempts = 0, next_attempt_at = now(), last_error = null
      where status = 'dead' and (p_tenant is null or tenant_id = p_tenant) and (p_ids is null or id = any (p_ids))
      returning 1)
    select count(*)::int from retried
  $$;

create function cb_mail_health(p_tenant uuid)
  returns table (mailboxes int, needing_attention int, worst_lag_seconds bigint, queued bigint, oldest_queued_seconds bigint, sent_day bigint,
    failed_day bigint, bounces_week bigint, complaints_week bigint, broken_domains int, own_server_mailboxes int)
  language sql stable security definer set search_path = public
  as $$
    select
      (select count(*)::int from mailboxes b where b.tenant_id = p_tenant and b.disconnected_at is null),
      (select count(*)::int from mailboxes b where b.tenant_id = p_tenant and b.disconnected_at is null and b.health = 'needs_attention'),
      (select max(extract(epoch from now() - b.last_sync))::bigint from mailboxes b where b.tenant_id = p_tenant and b.disconnected_at is null),
      (select count(*) from mail_outbound o where o.tenant_id = p_tenant and o.status in ('queued', 'sending')),
      (select extract(epoch from now() - min(o.created_at))::bigint from mail_outbound o where o.tenant_id = p_tenant and o.status in ('queued', 'sending')),
      (select count(*) from mail_outbound o where o.tenant_id = p_tenant and o.route is not null and o.created_at > now() - interval '1 day'),
      (select count(*) from mail_outbound o where o.tenant_id = p_tenant and o.status = 'failed' and o.created_at > now() - interval '1 day'),
      (select count(*) from mail_suppressions s where s.tenant_id = p_tenant and s.reason = 'bounce' and s.created_at > now() - interval '7 days'),
      (select count(*) from mail_suppressions s where s.tenant_id = p_tenant and s.reason = 'complaint' and s.created_at > now() - interval '7 days'),
      (select count(*)::int from mail_domains d where d.tenant_id = p_tenant and d.status = 'broken'),
      (select count(*)::int from mailboxes b where b.tenant_id = p_tenant and b.disconnected_at is null and b.send_via = 'own_smtp')
  $$;

-- How many events wait and how many gave up, across workspaces, for the staff alerts.
create function cb_outbox_counts()
  returns table (pending bigint, dead bigint)
  language sql stable security definer set search_path = public
  as $$ select count(*) filter (where status = 'pending'), count(*) filter (where status = 'dead') from outbox_events where status in ('pending', 'dead') $$;

-- Connections that are not working, across workspaces. "Since" is the last time it worked.
create function cb_integration_health(p_tenant uuid)
  returns table (tenant_id uuid, id uuid, provider text, status text, failures int, since timestamptz, last_error text)
  language sql stable security definer set search_path = public
  as $$
    select i.tenant_id, i.id, i.provider, i.status, i.failures, coalesce(i.last_sync_at, i.created_at), left(i.last_error, 300) from integrations i
    where i.status <> 'connected' and (p_tenant is null or i.tenant_id = p_tenant)
    order by coalesce(i.last_sync_at, i.created_at)
  $$;

-- Mail sent through the service's own providers (which report bounces) in the last day, with its bounces and complaints.
create function cb_mail_send_stats()
  returns table (tenant_id uuid, sent bigint, bounces bigint, complaints bigint)
  language sql stable security definer set search_path = public
  as $$
    select t.id,
      (select count(*) from mail_outbound o where o.tenant_id = t.id and o.route is not null and o.route <> 'own_smtp' and o.created_at > now() - interval '1 day'),
      (select count(*) from mail_suppressions s where s.tenant_id = t.id and s.reason = 'bounce' and s.created_at > now() - interval '1 day'),
      (select count(*) from mail_suppressions s where s.tenant_id = t.id and s.reason = 'complaint' and s.created_at > now() - interval '1 day')
    from tenants t where t.status = 'active'
  $$;

-- ---------------------------------------------------------------------------------------------
-- For the app: each does one narrow thing and returns nothing private.
-- ---------------------------------------------------------------------------------------------

create function cb_platform_pauses()
  returns table (workspace_id uuid, kind text)
  language sql stable security definer set search_path = public
  as $$ select p.workspace_id, p.kind from platform.pauses p where p.ended_at is null $$;

create function cb_active_banners(p_tenant uuid, p_plan text)
  returns table (id uuid, message text, tone text, starts_at timestamptz, ends_at timestamptz)
  language sql stable security definer set search_path = public
  as $$
    select b.id, b.message, b.tone, b.starts_at, b.ends_at from platform.banners b
    where b.ended_at is null and b.starts_at <= now() and (b.ends_at is null or b.ends_at > now())
      and (b.audience = 'everyone' or (b.audience = 'plans' and p_plan = any (b.plans)) or (b.audience = 'workspaces' and p_tenant = any (b.workspaces)))
    order by b.starts_at
  $$;

create function cb_platform_settings()
  returns table (signup_open boolean, default_plan text, trial_days integer, reserved_addresses text[])
  language sql stable security definer set search_path = public
  as $$ select s.signup_open, s.default_plan, s.trial_days, s.reserved_addresses from platform.settings s $$;

create function cb_current_terms()
  returns table (version text, summary text, body text, published_at timestamptz)
  language sql stable security definer set search_path = public
  as $$ select v.version, v.summary, v.body, v.published_at from platform.terms_versions v order by v.published_at desc, v.version desc limit 1 $$;

-- The public abuse form's one write. The workspace is matched by its address when it exists.
create function cb_file_abuse_report(p_id uuid, p_email text, p_address text, p_slug text, p_category text, p_details text)
  returns void
  language sql volatile security definer set search_path = public
  as $$
    insert into platform.abuse_reports (id, reporter_email, workspace_address, workspace_id, category, details)
    values (p_id, p_email, p_address, (select t.id from tenants t where t.slug = p_slug), p_category, p_details)
  $$;

revoke all on function cb_dead_events(int, uuid), cb_retry_events(uuid, uuid[]), cb_outbox_counts(), cb_mail_health(uuid), cb_integration_health(uuid), cb_mail_send_stats(),
  cb_platform_pauses(), cb_active_banners(uuid, text), cb_platform_settings(), cb_current_terms(), cb_file_abuse_report(uuid, text, text, text, text, text)
  from public;
grant execute on function cb_dead_events(int, uuid), cb_retry_events(uuid, uuid[]), cb_outbox_counts(), cb_mail_health(uuid), cb_integration_health(uuid), cb_mail_send_stats()
  to ${platform_role};
grant execute on function cb_platform_pauses(), cb_active_banners(uuid, text), cb_platform_settings(), cb_current_terms() to ${app_role}, ${platform_role};
grant execute on function cb_file_abuse_report(uuid, text, text, text, text, text) to ${app_role};
grant select, insert, update on platform.job_runs, platform.incidents, platform.banners, platform.pauses, platform.abuse_reports, platform.settings,
  platform.alerts to ${platform_role};
grant select, insert, delete on platform.incident_workspaces to ${platform_role};
grant select, insert on platform.incident_updates, platform.terms_versions to ${platform_role};
