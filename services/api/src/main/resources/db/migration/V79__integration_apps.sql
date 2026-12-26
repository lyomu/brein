-- ADR 0048: each workspace can register its own app with a service (client id and secret), entered by an admin in the
-- service's settings. The installation's settings stay a fallback. The secret is sealed with SECRETS_KEY like tokens are.
create table integration_apps (
  tenant_id     uuid not null references tenants (id),
  provider      text not null check (provider in ('google', 'microsoft', 'github', 'slack', 'hubspot', 'salesforce', 'figma', 'zoom', 'dropbox')),
  client_id     text not null check (length(client_id) between 1 and 300),
  client_secret text not null,
  updated_by    uuid not null,
  updated_at    timestamptz not null default now(),
  primary key (tenant_id, provider),
  foreign key (tenant_id, updated_by) references memberships (tenant_id, id)
);

alter table integration_apps enable row level security;
create policy tenant_isolation on integration_apps using (tenant_id = cb_current_tenant()) with check (tenant_id = cb_current_tenant());
grant select, insert, update, delete on integration_apps to ${app_role};
