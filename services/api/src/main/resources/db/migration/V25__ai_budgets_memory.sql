-- Phase 4 (ADR 0026): AI budgets and company memory.

-- One optional monthly budget per workspace. Costs are in millionths of a US dollar, like ai_usage.
create table ai_budgets (
  tenant_id            uuid primary key references tenants (id),
  monthly_limit_micros bigint check (monthly_limit_micros is null or monthly_limit_micros > 0),
  alert_percent        integer not null default 80 check (alert_percent between 1 and 99),
  -- Stop calls once the limit is reached; otherwise only warn.
  hard_stop            boolean not null default false,
  -- The highest alert already sent this month, so each threshold alerts once.
  alerted_percent      integer not null default 0,
  alerted_month        date,
  updated_by           uuid,
  updated_at           timestamptz not null default now(),
  foreign key (tenant_id, updated_by) references memberships (tenant_id, id) on delete set null (updated_by)
);

-- Company memory: things people deliberately recorded, with who, from where, who may see it, and how long it is kept.
create table memories (
  id           uuid primary key,
  tenant_id    uuid not null references tenants (id),
  kind         text not null check (kind in ('explicit', 'operational', 'conversational', 'procedural', 'historical')),
  title        text not null check (length(title) between 1 and 200),
  body         text not null check (length(body) between 1 and 5000),
  scope        text not null check (scope in ('workspace', 'team', 'private')),
  team_id      uuid,
  source_type  text check (source_type is null or source_type in ('task', 'project', 'page', 'meeting', 'decision', 'chat_message', 'other')),
  source_id    uuid,
  source_label text check (source_label is null or length(source_label) <= 200),
  created_by   uuid not null,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  expires_at   timestamptz,
  document     tsvector generated always as (to_tsvector('simple', title || ' ' || body)) stored,
  unique (tenant_id, id),
  foreign key (tenant_id, team_id) references teams (tenant_id, id) on delete cascade,
  foreign key (tenant_id, created_by) references memberships (tenant_id, id),
  check ((scope = 'team') = (team_id is not null))
);
create index memories_text on memories using gin (document);
create index memories_scope on memories (scope, created_at desc);

-- Every correction keeps what it replaced, so a change is explainable. Deleting a memory deletes its revisions.
create table memory_revisions (
  id         uuid primary key,
  tenant_id  uuid not null references tenants (id),
  memory_id  uuid not null,
  title      text not null,
  body       text not null,
  note       text not null default '' check (length(note) <= 300),
  changed_by uuid not null,
  changed_at timestamptz not null default now(),
  unique (tenant_id, id),
  foreign key (tenant_id, memory_id) references memories (tenant_id, id) on delete cascade,
  foreign key (tenant_id, changed_by) references memberships (tenant_id, id)
);

do $$
declare t text;
begin
  foreach t in array array['ai_budgets', 'memories', 'memory_revisions'] loop
    execute format('alter table %I enable row level security', t);
    execute format('create policy tenant_isolation on %I using (tenant_id = cb_current_tenant()) with check (tenant_id = cb_current_tenant())', t);
    execute format('grant select, insert, update, delete on %I to ${app_role}', t);
  end loop;
end $$;
