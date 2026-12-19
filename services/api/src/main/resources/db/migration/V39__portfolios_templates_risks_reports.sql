-- Portfolios (groups of projects with a rolled-up view), project templates, risks and status
-- reports (ADR 0036). Portfolios and templates are workspace-level; risks and reports belong to a
-- project and follow its access.

create table portfolios (
  id          uuid primary key,
  tenant_id   uuid not null references tenants (id),
  name        text not null check (length(name) between 1 and 120),
  description text not null default '' check (length(description) <= 2000),
  owner_id    uuid not null,
  created_at  timestamptz not null default now(),
  unique (tenant_id, id),
  unique (tenant_id, name),
  foreign key (tenant_id, owner_id) references memberships (tenant_id, id)
);

create table portfolio_projects (
  tenant_id    uuid not null references tenants (id),
  portfolio_id uuid not null,
  project_id   uuid not null,
  added_at     timestamptz not null default now(),
  primary key (portfolio_id, project_id),
  foreign key (tenant_id, portfolio_id) references portfolios (tenant_id, id) on delete cascade,
  foreign key (tenant_id, project_id) references projects (tenant_id, id) on delete cascade
);

create table project_templates (
  id          uuid primary key,
  tenant_id   uuid not null references tenants (id),
  name        text not null check (length(name) between 1 and 120),
  description text not null default '' check (length(description) <= 2000),
  spec        jsonb not null,
  created_by  uuid not null,
  created_at  timestamptz not null default now(),
  unique (tenant_id, id),
  unique (tenant_id, name),
  foreign key (tenant_id, created_by) references memberships (tenant_id, id)
);

create table project_risks (
  id          uuid primary key,
  tenant_id   uuid not null references tenants (id),
  project_id  uuid not null,
  title       text not null check (length(title) between 1 and 200),
  description text not null default '' check (length(description) <= 5000),
  likelihood  smallint not null check (likelihood between 1 and 3),
  impact      smallint not null check (impact between 1 and 3),
  status      text not null default 'open' check (status in ('open', 'mitigating', 'closed')),
  mitigation  text not null default '' check (length(mitigation) <= 5000),
  owner_id    uuid,
  created_by  uuid not null,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  unique (tenant_id, id),
  foreign key (tenant_id, project_id) references projects (tenant_id, id) on delete cascade,
  foreign key (tenant_id, owner_id) references memberships (tenant_id, id),
  foreign key (tenant_id, created_by) references memberships (tenant_id, id)
);
create index project_risks_project on project_risks (project_id, status);

create table project_status_reports (
  id         uuid primary key,
  tenant_id  uuid not null references tenants (id),
  project_id uuid not null,
  health     text not null check (health in ('on_track', 'at_risk', 'off_track')),
  summary    text not null check (length(summary) between 1 and 5000),
  created_by uuid not null,
  created_at timestamptz not null default now(),
  unique (tenant_id, id),
  foreign key (tenant_id, project_id) references projects (tenant_id, id) on delete cascade,
  foreign key (tenant_id, created_by) references memberships (tenant_id, id)
);
create index project_status_reports_project on project_status_reports (project_id, created_at desc);

do $$
declare t text;
begin
  foreach t in array array['portfolios', 'portfolio_projects', 'project_templates', 'project_risks', 'project_status_reports'] loop
    execute format('alter table %I enable row level security', t);
    execute format('create policy tenant_isolation on %I using (tenant_id = cb_current_tenant()) with check (tenant_id = cb_current_tenant())', t);
    execute format('grant select, insert, update, delete on %I to ${app_role}', t);
  end loop;
end $$;
