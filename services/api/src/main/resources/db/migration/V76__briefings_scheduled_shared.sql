-- Briefings, scheduled, shared and scoped (ADR 0031 update): a briefing is about the whole company, one
-- team or one project; its facts are kept as a list (with the previous period's value and a link); it
-- can be shared with people, and a schedule writes one on a set day and time and delivers it.

create table briefing_schedules (
  id           uuid primary key,
  tenant_id    uuid not null references tenants (id),
  owner_id     uuid not null,
  period       text not null check (period in ('daily', 'weekly')),
  scope_kind   text not null default 'company' check (scope_kind in ('company', 'team', 'project')),
  scope_id     uuid,
  weekday      smallint check (weekday between 1 and 7),
  at_hour      smallint not null default 8 check (at_hour between 0 and 23),
  timezone     text not null default 'UTC' check (length(timezone) between 1 and 60),
  recipients   uuid[] not null default '{}',
  channel_id   uuid,
  paused       boolean not null default false,
  next_run_at  timestamptz not null,
  last_run_at  timestamptz,
  created_at   timestamptz not null default now(),
  unique (tenant_id, id),
  check ((scope_kind = 'company') = (scope_id is null)),
  check ((period = 'weekly') = (weekday is not null)),
  foreign key (tenant_id, owner_id) references memberships (tenant_id, id) on delete cascade
);
create index briefing_schedules_due on briefing_schedules (next_run_at) where not paused;

alter table briefings add column scope_kind text not null default 'company' check (scope_kind in ('company', 'team', 'project'));
alter table briefings add column scope_id uuid;
alter table briefings add column scope_name text not null default '' check (length(scope_name) <= 200);
alter table briefings add column fact_list jsonb not null default '[]';
alter table briefings add column schedule_id uuid;
alter table briefings add foreign key (tenant_id, schedule_id) references briefing_schedules (tenant_id, id) on delete set null (schedule_id);

create table briefing_shares (
  tenant_id     uuid not null references tenants (id),
  briefing_id   uuid not null,
  membership_id uuid not null,
  shared_by     uuid not null,
  created_at    timestamptz not null default now(),
  primary key (briefing_id, membership_id),
  foreign key (tenant_id, briefing_id) references briefings (tenant_id, id) on delete cascade,
  foreign key (tenant_id, membership_id) references memberships (tenant_id, id) on delete cascade,
  foreign key (tenant_id, shared_by) references memberships (tenant_id, id) on delete cascade
);
create index briefing_shares_member on briefing_shares (membership_id, created_at desc);

do $$
declare t text;
begin
  foreach t in array array['briefing_schedules', 'briefing_shares'] loop
    execute format('alter table %I enable row level security', t);
    execute format('create policy tenant_isolation on %I using (tenant_id = cb_current_tenant()) with check (tenant_id = cb_current_tenant())', t);
    execute format('grant select, insert, update, delete on %I to ${app_role}', t);
  end loop;
end $$;
