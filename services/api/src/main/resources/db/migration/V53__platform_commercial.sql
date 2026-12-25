-- ADR 0041, stage 3: the plan catalogue, overrides, feature flags, kill switches, credits, late payment and limit warnings.

-- Plans as settings, not code. Changing a price applies to a workspace only when it is next put on the plan:
-- the price it pays is kept on the workspace.
create table platform.plans (
  key                 text primary key check (key ~ '^[a-z0-9-]{1,30}$'),
  name                text not null check (length(name) between 1 and 60),
  summary             text not null default '' check (length(summary) <= 300),
  seat_price_cents    bigint not null default 0 check (seat_price_cents >= 0),
  seat_limit          integer check (seat_limit is null or seat_limit > 0),
  storage_gb          integer check (storage_gb is null or storage_gb > 0),
  ai_allowance_micros bigint check (ai_allowance_micros is null or ai_allowance_micros >= 0),
  features            jsonb not null default '{}',
  self_serve          boolean not null default false,
  sort_order          integer not null default 0,
  archived_at         timestamptz,
  updated_at          timestamptz not null default now()
);
insert into platform.plans (key, name, summary, seat_price_cents, ai_allowance_micros, self_serve, sort_order) values
  ('trial', 'Trial', 'Up to the seats your operator allows. Small AI allowance.', 0, 5000000, false, 1),
  ('team', 'Team', 'Everything in one workspace, per seat per month.', 800, 10000000, true, 2),
  ('business', 'Business', 'Adds higher AI allowance and priority support, per seat per month.', 1500, 25000000, true, 3),
  ('enterprise', 'Enterprise', 'Single sign-on, custom roles and your own terms. Talk to us.', 0, null, false, 4);
-- Plans named on a workspace before the catalogue existed join it, so every workspace's plan is in the catalogue.
insert into platform.plans (key, name, sort_order)
select distinct plan, initcap(plan), 99 from tenants where plan ~ '^[a-z0-9-]{1,30}$' on conflict (key) do nothing;

-- One workspace's exception to its plan: a feature on or off, or a higher limit. It ends by itself.
create table platform.overrides (
  id           uuid primary key,
  workspace_id uuid not null references tenants (id) on delete cascade,
  kind         text not null check (kind in ('feature', 'seats', 'storage_gb', 'ai_allowance_micros')),
  feature      text,
  enabled      boolean,
  amount       bigint,
  reason       text not null,
  ends_at      timestamptz,
  created_by   text not null,
  created_at   timestamptz not null default now(),
  ended_at     timestamptz,
  check ((kind = 'feature') = (feature is not null and enabled is not null)),
  check ((kind = 'feature') = (amount is null))
);
create index platform_overrides_workspace on platform.overrides (workspace_id) where ended_at is null;

-- A feature flag: on for everyone, for some plans, for chosen workspaces, or for a percentage of workspaces.
-- With no flag, the plan decides.
create table platform.flags (
  key         text primary key check (key ~ '^[a-z0-9_]{1,40}$'),
  description text not null default '',
  everyone    boolean not null default false,
  plans       text[] not null default '{}',
  workspaces  uuid[] not null default '{}',
  percent     integer not null default 0 check (percent between 0 and 100),
  updated_by  text not null,
  updated_at  timestamptz not null default now()
);

-- Off everywhere, at once, without a release: a feature ("feature:studio") or an AI model ("model:anthropic:claude-x").
create table platform.kill_switches (
  target     text primary key check (target ~ '^(feature|model):'),
  reason     text not null,
  created_by text not null,
  created_at timestamptz not null default now()
);

create table platform.credits (
  id           uuid primary key,
  workspace_id uuid not null references tenants (id) on delete cascade,
  amount_cents bigint not null check (amount_cents > 0),
  reason       text not null,
  created_by   text not null,
  created_at   timestamptz not null default now()
);
create index platform_credits_workspace on platform.credits (workspace_id, created_at desc);

-- Which limit warnings each workspace's owners have had this month, so each goes once.
create table platform.limit_alerts (
  workspace_id uuid not null references tenants (id) on delete cascade,
  kind         text not null,
  level        integer not null,
  month        date not null,
  sent_at      timestamptz not null default now(),
  primary key (workspace_id, kind, level, month)
);

-- Late payment (ADR 0041 decision 8). Day 0 is when the payment failed; staff can push every step back.
alter table tenants
  add column seat_price_cents bigint,
  add column payment_failed_at timestamptz,
  add column payment_grace_days integer not null default 0 check (payment_grace_days between 0 and 365),
  add column payment_reminders integer not null default 0,
  add column access_mode text not null default 'full' check (access_mode in ('full', 'read_only')),
  add column suspended_for text check (suspended_for in ('payment'));
update tenants t set seat_price_cents = p.seat_price_cents from platform.plans p where p.key = t.plan;

-- The four switches move onto overrides: a workspace that had one off keeps it off until someone removes it.
insert into platform.overrides (id, workspace_id, kind, feature, enabled, reason, created_by)
select gen_random_uuid(), t.id, 'feature', f.key, false, 'Switched off before plans had features', 'Company Brain'
from tenants t, jsonb_each_text(t.feature_flags) f where f.value = 'false';

-- What the app needs to decide "can this workspace do this?", without the staff's reasons.
create function cb_entitlement_rules()
  returns table (kind text, key text, plans text[], workspaces uuid[], everyone boolean, percent integer, features jsonb,
    seat_limit integer, storage_gb integer, ai_allowance_micros bigint, seat_price_cents bigint, name text, summary text, self_serve boolean, archived boolean, sort_order integer)
  language sql stable security definer set search_path = public
  as $$
    select 'plan', p.key, null, null, null, null, p.features, p.seat_limit, p.storage_gb, p.ai_allowance_micros, p.seat_price_cents, p.name, p.summary, p.self_serve,
           p.archived_at is not null, p.sort_order from platform.plans p
    union all
    select 'flag', f.key, f.plans, f.workspaces, f.everyone, f.percent, null, null, null, null, null, null, null, null, null, null from platform.flags f
    union all
    select 'kill', k.target, null, null, null, null, null, null, null, null, null, null, null, null, null, null from platform.kill_switches k
  $$;

create function cb_workspace_overrides(p_tenant uuid)
  returns table (kind text, feature text, enabled boolean, amount bigint, ends_at timestamptz)
  language sql stable security definer set search_path = public
  as $$
    select o.kind, o.feature, o.enabled, o.amount, o.ends_at from platform.overrides o
    where o.workspace_id = p_tenant and o.ended_at is null and (o.ends_at is null or o.ends_at > now())
    order by o.created_at
  $$;

-- Storage a workspace holds now, for its limit.
create function cb_storage_used(p_tenant uuid)
  returns bigint
  language sql stable security definer set search_path = public
  as $$
    select (select coalesce(sum(size), 0) from chat_files where tenant_id = p_tenant)
         + (select coalesce(sum(size_bytes), 0) from mail_attachments where tenant_id = p_tenant)
         + (select coalesce(sum(size), 0) from record_files where tenant_id = p_tenant)
  $$;

-- The console's billing view of one workspace: subscription and invoices, never anything else.
create function cb_workspace_billing(p_tenant uuid)
  returns table (status text, plan text, seats_billed integer, current_period_end timestamptz, provider_subscription boolean)
  language sql stable security definer set search_path = public
  as $$
    select a.status, a.plan, a.seats_billed, a.current_period_end, a.provider_subscription_id is not null from billing_accounts a where a.tenant_id = p_tenant
  $$;

create function cb_workspace_invoices(p_tenant uuid)
  returns table (id uuid, description text, amount_cents bigint, status text, created_at timestamptz)
  language sql stable security definer set search_path = public
  as $$
    select i.id, i.description, i.amount_cents, i.status, i.created_at from billing_invoices i where i.tenant_id = p_tenant order by i.created_at desc limit 24
  $$;

-- AI spend, grouped, for the console and its CSV. The agent's name is its setting, not workspace content.
create function cb_ai_cost(p_from date, p_to date, p_tenant uuid)
  returns table (tenant_id uuid, month date, model text, feature text, agent_id uuid, agent_name text, calls bigint, cost_micros bigint)
  language sql stable security definer set search_path = public
  as $$
    select u.tenant_id, date_trunc('month', u.created_at at time zone 'UTC')::date, u.provider || ':' || u.model, u.feature, u.agent_id, a.name,
           count(*), coalesce(sum(u.cost_micros), 0)::bigint
    from ai_usage u left join agents a on a.id = u.agent_id and a.tenant_id = u.tenant_id
    where u.created_at >= p_from::timestamp at time zone 'UTC' and u.created_at < (p_to + 1)::timestamp at time zone 'UTC'
      and (p_tenant is null or u.tenant_id = p_tenant)
    group by 1, 2, 3, 4, 5, 6
  $$;

revoke all on function cb_entitlement_rules(), cb_workspace_overrides(uuid), cb_storage_used(uuid), cb_workspace_billing(uuid), cb_workspace_invoices(uuid),
  cb_ai_cost(date, date, uuid) from public;
grant execute on function cb_entitlement_rules(), cb_workspace_overrides(uuid), cb_storage_used(uuid) to ${app_role}, ${platform_role};
grant execute on function cb_workspace_billing(uuid), cb_workspace_invoices(uuid), cb_ai_cost(date, date, uuid) to ${platform_role};
grant select, insert, update, delete on platform.plans, platform.overrides, platform.flags, platform.kill_switches to ${platform_role};
grant select, insert on platform.credits to ${platform_role};
grant select, insert, delete on platform.limit_alerts to ${platform_role};
