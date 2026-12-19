-- Phase 4 (ADR 0031): proactive alerts, executive briefings, and the writing and creation studio.

-- Things the system noticed. One open alert per kind and subject; a cleared one is marked resolved and, if it returns, opens again.
create table alerts (
  id           uuid primary key,
  tenant_id    uuid not null references tenants (id),
  kind         text not null check (kind in ('project_overdue', 'person_overload', 'bottleneck', 'approval_waiting', 'decision_waiting')),
  subject_type text not null,
  subject_id   uuid not null,
  -- Who may see it: people who can open the project; the recipient and managers; or the recipient alone.
  audience     text not null check (audience in ('project', 'person', 'recipient')),
  project_id   uuid,
  recipient_id uuid,
  severity     text not null check (severity in ('info', 'warning', 'critical')),
  title        text not null check (length(title) <= 300),
  detail       text not null check (length(detail) <= 1000),
  status       text not null default 'open' check (status in ('open', 'dismissed', 'resolved')),
  first_seen   timestamptz not null default now(),
  last_seen    timestamptz not null default now(),
  resolved_at  timestamptz,
  dismissed_by uuid,
  dismissed_at timestamptz,
  unique (tenant_id, id),
  foreign key (tenant_id, project_id) references projects (tenant_id, id) on delete cascade,
  foreign key (tenant_id, recipient_id) references memberships (tenant_id, id) on delete cascade,
  foreign key (tenant_id, dismissed_by) references memberships (tenant_id, id) on delete set null (dismissed_by),
  check ((audience = 'project') = (project_id is not null))
);
create unique index alerts_one_live on alerts (tenant_id, kind, subject_id) where status in ('open', 'dismissed');
create index alerts_open on alerts (last_seen desc) where status = 'open';

-- A briefing a leader asked for, kept so it can be read again. Private to the person who asked.
create table briefings (
  id         uuid primary key,
  tenant_id  uuid not null references tenants (id),
  created_by uuid not null,
  period     text not null check (period in ('daily', 'weekly')),
  body       text not null,
  facts      text not null,
  ai         boolean not null,
  created_at timestamptz not null default now(),
  unique (tenant_id, id),
  foreign key (tenant_id, created_by) references memberships (tenant_id, id) on delete cascade
);
create index briefings_owner on briefings (created_by, created_at desc);

-- Studio drafts. Each regeneration is a new version of the same root. Private to the person who made it.
create table studio_drafts (
  id         uuid primary key,
  tenant_id  uuid not null references tenants (id),
  owner_id   uuid not null,
  root_id    uuid not null,
  version    integer not null check (version >= 1),
  kind       text not null check (kind in ('sop', 'policy', 'brief', 'email', 'announcement', 'agenda', 'report', 'rewrite', 'translate', 'deck', 'tracker')),
  title      text not null check (length(title) <= 200),
  prompt     text not null check (length(prompt) <= 4000),
  content    text not null,
  sources    jsonb not null default '[]',
  created_at timestamptz not null default now(),
  unique (tenant_id, id),
  unique (root_id, version),
  foreign key (tenant_id, owner_id) references memberships (tenant_id, id) on delete cascade
);
create index studio_drafts_owner on studio_drafts (owner_id, created_at desc);

do $$
declare t text;
begin
  foreach t in array array['alerts', 'briefings', 'studio_drafts'] loop
    execute format('alter table %I enable row level security', t);
    execute format('create policy tenant_isolation on %I using (tenant_id = cb_current_tenant()) with check (tenant_id = cb_current_tenant())', t);
    execute format('grant select, insert, update, delete on %I to ${app_role}', t);
  end loop;
end $$;
