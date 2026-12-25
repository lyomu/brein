-- ADR 0043: platform admin extensions that could start before their outside dependencies: the revenue view, self-hosted
-- tools (licences, installs, check-ins, releases), custom domains up to proving ownership, and the self-hosted console.

-- Revenue: one row a day per plan, saved by the console, so a month's figure survives later price or plan changes.
create table platform.revenue_daily (
  day           date not null,
  plan          text not null,
  subscriptions integer not null,
  seats         integer not null,
  mrr_cents     bigint not null,
  trials        integer not null,
  primary key (day, plan)
);

-- Subscription events from every workspace's own audit log: kind and time only, never anything else.
create function cb_billing_events(p_from timestamptz)
  returns table (tenant_id uuid, action text, occurred_at timestamptz)
  language sql stable security definer set search_path = public
  as $$
    select a.tenant_id, a.action, a.occurred_at from audit_log a
    where a.occurred_at >= p_from and a.action in ('billing.subscribed', 'billing.cancelled')
  $$;

-- Licences issued by the offline licence tool, recorded here so staff can see who has one. The signing key never
-- comes here. An install checks in with the licence's check-in token, of which only a hash is kept.
create table platform.licences (
  id                 uuid primary key,
  fingerprint        text not null unique,
  customer           text not null,
  seats              integer,
  expires_at         timestamptz not null,
  notes              text not null default '',
  check_in_token_hash text not null unique,
  recorded_by        text not null,
  recorded_at        timestamptz not null default now(),
  retired_at         timestamptz
);

-- What each self-hosted install last said about itself: version and counts only.
create table platform.installs (
  id          uuid primary key,
  licence_id  uuid not null references platform.licences (id) on delete cascade,
  install_id  text not null check (install_id ~ '^[A-Za-z0-9-]{8,64}$'),
  version     text not null,
  workspaces  integer not null,
  people      integer not null,
  first_seen  timestamptz not null default now(),
  last_seen   timestamptz not null default now(),
  check_ins   integer not null default 1,
  unique (licence_id, install_id)
);

-- Upgrade notes, newest first. A check-in is answered with the latest.
create table platform.releases (
  version      text primary key check (version ~ '^[0-9A-Za-z.+-]{1,40}$'),
  notes        text not null,
  published_by text not null,
  published_at timestamptz not null default now()
);

-- On a self-hosted install: who this install is, and what its last check-in heard back.
create table platform.install_identity (
  only_row        boolean primary key default true check (only_row),
  install_id      text not null,
  last_attempt_at timestamptz,
  last_ok_at      timestamptz,
  last_error      text,
  latest_version  text,
  latest_notes    text
);

-- A workspace's own domain, while ownership is being proven with a DNS record. Certificates and using the domain
-- for sign-in and links wait for production hosting.
create table platform.custom_domains (
  id              uuid primary key,
  workspace_id    uuid not null references tenants (id) on delete cascade,
  domain          text not null unique check (domain ~ '^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$'),
  token           text not null,
  status          text not null default 'pending' check (status in ('pending', 'verified', 'failed')),
  created_by      text not null,
  created_at      timestamptz not null default now(),
  verified_at     timestamptz,
  last_checked_at timestamptz,
  last_error      text
);
create index platform_custom_domains_workspace on platform.custom_domains (workspace_id);

revoke all on function cb_billing_events(timestamptz) from public;
grant execute on function cb_billing_events(timestamptz) to ${platform_role};
grant select, insert, update, delete on platform.revenue_daily to ${platform_role};
grant select, insert, update on platform.licences, platform.installs, platform.install_identity to ${platform_role};
grant select, insert, update, delete on platform.releases, platform.custom_domains to ${platform_role};
