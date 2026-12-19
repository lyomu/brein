-- Bundle E (ADR 0025): integrations, calendar sync mapping, meeting transcripts with consent.

-- One row per connected account. Tokens are sealed (AES-GCM through SecretBox) and never leave the API.
create table integrations (
  id              uuid primary key,
  tenant_id       uuid not null references tenants (id),
  provider        text not null check (provider in ('google', 'microsoft', 'github', 'slack', 'teams')),
  connected_by    uuid not null,
  account_label   text not null default '',
  scopes          text not null default '',
  access_token    text,
  refresh_token   text,
  expires_at      timestamptz,
  -- Slack's signing secret, GitHub's webhook secret, a Teams incoming-webhook URL, or a Google/Microsoft channel token.
  signing_secret  text,
  status          text not null default 'connected' check (status in ('connected', 'degraded', 'error')),
  failures        integer not null default 0,
  last_sync_at    timestamptz,
  last_webhook_at timestamptz,
  last_error      text,
  created_at      timestamptz not null default now(),
  unique (tenant_id, id),
  unique (tenant_id, provider, connected_by),
  foreign key (tenant_id, connected_by) references memberships (tenant_id, id)
);

-- A pending sign-in to a provider: single use, ten minutes, tied to the person who started it.
create table integration_states (
  state         text primary key,
  tenant_id     uuid not null references tenants (id),
  membership_id uuid not null,
  provider      text not null,
  verifier      text not null,
  created_at    timestamptz not null default now(),
  foreign key (tenant_id, membership_id) references memberships (tenant_id, id)
);

-- Sync runs and webhook deliveries, newest first on the health screen.
create table integration_log (
  id             uuid primary key,
  tenant_id      uuid not null references tenants (id),
  integration_id uuid not null,
  kind           text not null check (kind in ('connect', 'sync', 'webhook', 'message')),
  ok             boolean not null,
  detail         text not null default '' check (length(detail) <= 500),
  at             timestamptz not null default now(),
  unique (tenant_id, id),
  foreign key (tenant_id, integration_id) references integrations (tenant_id, id) on delete cascade
);
create index integration_log_recent on integration_log (integration_id, at desc);

-- Which local event is which outside event. The hashes say who changed it since the last sync.
create table external_events (
  tenant_id      uuid not null references tenants (id),
  integration_id uuid not null,
  external_id    text not null,
  event_id       uuid not null,
  direction      text not null check (direction in ('in', 'out')),
  etag           text not null default '',
  local_hash     text not null default '',
  primary key (integration_id, external_id),
  unique (integration_id, event_id),
  -- No foreign key on event_id on purpose: a deleted local event must leave its mapping behind so the
  -- next sync knows to delete the outside copy instead of pulling it back in.
  foreign key (tenant_id, integration_id) references integrations (tenant_id, id) on delete cascade
);

-- Meeting transcripts exist only with every attendee's consent (ADR 0025).
create table transcript_consents (
  tenant_id     uuid not null references tenants (id),
  meeting_id    uuid not null,
  membership_id uuid not null,
  granted       boolean not null,
  decided_at    timestamptz not null default now(),
  primary key (meeting_id, membership_id),
  foreign key (tenant_id, meeting_id) references meetings (tenant_id, id) on delete cascade,
  foreign key (tenant_id, membership_id) references memberships (tenant_id, id)
);

create table meeting_transcripts (
  id         uuid primary key,
  tenant_id  uuid not null references tenants (id),
  meeting_id uuid not null,
  body       text not null check (length(body) between 1 and 200000),
  summary    text,
  source     text not null default 'upload' check (source in ('upload', 'provider')),
  created_by uuid not null,
  created_at timestamptz not null default now(),
  unique (tenant_id, id),
  unique (meeting_id),
  foreign key (tenant_id, meeting_id) references meetings (tenant_id, id) on delete cascade,
  foreign key (tenant_id, created_by) references memberships (tenant_id, id)
);

do $$
declare t text;
begin
  foreach t in array array['integrations', 'integration_states', 'integration_log', 'external_events', 'transcript_consents', 'meeting_transcripts'] loop
    execute format('alter table %I enable row level security', t);
    execute format('create policy tenant_isolation on %I using (tenant_id = cb_current_tenant()) with check (tenant_id = cb_current_tenant())', t);
    execute format('grant select, insert, update, delete on %I to ${app_role}', t);
  end loop;
end $$;
