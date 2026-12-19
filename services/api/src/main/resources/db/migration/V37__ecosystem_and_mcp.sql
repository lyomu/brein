-- Integration ecosystem (ADR 0034, p5-10): more providers behind the shared framework, and MCP tool servers.

alter table integrations drop constraint integrations_provider_check;
alter table integrations add constraint integrations_provider_check
  check (provider in ('google', 'microsoft', 'github', 'slack', 'teams', 'hubspot', 'salesforce', 'figma', 'zoom', 'dropbox'));

-- A workspace's MCP servers: tools an agent may ask to call, each one switched on by a manager.
create table mcp_servers (
  id            uuid primary key,
  tenant_id     uuid not null references tenants (id),
  name          text not null check (name ~ '^[a-z0-9_-]{1,40}$'),
  url           text not null check (length(url) between 8 and 500),
  token         text,
  enabled       boolean not null default true,
  discovered    jsonb not null default '[]',
  allowed_tools text[] not null default '{}',
  last_error    text,
  created_by    uuid not null,
  created_at    timestamptz not null default now(),
  unique (tenant_id, id),
  unique (tenant_id, name),
  foreign key (tenant_id, created_by) references memberships (tenant_id, id)
);

alter table mcp_servers enable row level security;
create policy tenant_isolation on mcp_servers using (tenant_id = cb_current_tenant()) with check (tenant_id = cb_current_tenant());
grant select, insert, update, delete on mcp_servers to ${app_role};
