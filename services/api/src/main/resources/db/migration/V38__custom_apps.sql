-- Custom applications (ADR 0034, p5-11): small trackers and calculators described by a validated spec, never by code.

create table custom_apps (
  id         uuid primary key,
  tenant_id  uuid not null references tenants (id),
  name       text not null check (length(name) between 1 and 120),
  kind       text not null check (kind in ('tracker', 'calculator')),
  spec       jsonb not null,
  version    integer not null default 1,
  owner_id   uuid not null,
  visibility text not null default 'private' check (visibility in ('private', 'workspace')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, id),
  foreign key (tenant_id, owner_id) references memberships (tenant_id, id)
);

create table custom_app_versions (
  tenant_id uuid not null references tenants (id),
  app_id    uuid not null,
  version   integer not null,
  spec      jsonb not null,
  saved_by  uuid not null,
  saved_at  timestamptz not null default now(),
  primary key (app_id, version),
  foreign key (tenant_id, app_id) references custom_apps (tenant_id, id) on delete cascade,
  foreign key (tenant_id, saved_by) references memberships (tenant_id, id)
);

create table custom_app_shares (
  tenant_id     uuid not null references tenants (id),
  app_id        uuid not null,
  membership_id uuid not null,
  role          text not null check (role in ('viewer', 'editor')),
  primary key (app_id, membership_id),
  foreign key (tenant_id, app_id) references custom_apps (tenant_id, id) on delete cascade,
  foreign key (tenant_id, membership_id) references memberships (tenant_id, id) on delete cascade
);

create table custom_app_rows (
  id         uuid primary key,
  tenant_id  uuid not null references tenants (id),
  app_id     uuid not null,
  data       jsonb not null,
  created_by uuid not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, id),
  foreign key (tenant_id, app_id) references custom_apps (tenant_id, id) on delete cascade,
  foreign key (tenant_id, created_by) references memberships (tenant_id, id)
);

do $$
declare t text;
begin
  foreach t in array array['custom_apps', 'custom_app_versions', 'custom_app_shares', 'custom_app_rows'] loop
    execute format('alter table %I enable row level security', t);
    execute format('create policy tenant_isolation on %I using (tenant_id = cb_current_tenant()) with check (tenant_id = cb_current_tenant())', t);
    execute format('grant select, insert, update, delete on %I to ${app_role}', t);
  end loop;
end $$;
