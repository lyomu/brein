-- ADR 0033: single sign-on (OpenID Connect) and SCIM provisioning, one connection per workspace.
create table sso_connections (
  tenant_id              uuid primary key references tenants (id),
  issuer                 text not null,
  client_id              text not null,
  client_secret_enc      text not null,
  authorization_endpoint text not null,
  token_endpoint         text not null,
  jwks_uri               text not null,
  allowed_domains        text[] not null default '{}',
  provision_new_people   boolean not null default false,
  default_role           text not null default 'member',
  enabled                boolean not null default false,
  enforced               boolean not null default false,
  updated_by             uuid,
  updated_at             timestamptz not null default now(),
  foreign key (tenant_id, updated_by) references memberships (tenant_id, id) on delete set null (updated_by)
);

-- One row per sign-in attempt in flight; used once, valid for ten minutes.
create table sso_states (
  state         text primary key,
  tenant_id     uuid not null references tenants (id),
  nonce         text not null,
  code_verifier text not null,
  created_at    timestamptz not null default now()
);

create table scim_tokens (
  id         uuid primary key,
  tenant_id  uuid not null references tenants (id),
  label      text not null check (length(label) between 1 and 80),
  token_hash text not null unique,
  created_by uuid not null,
  created_at timestamptz not null default now(),
  last_used  timestamptz,
  revoked_at timestamptz,
  unique (tenant_id, id),
  foreign key (tenant_id, created_by) references memberships (tenant_id, id)
);

do $$
declare t text;
begin
  foreach t in array array['sso_connections', 'sso_states', 'scim_tokens'] loop
    execute format('alter table %I enable row level security', t);
    execute format('create policy tenant_isolation on %I using (tenant_id = cb_current_tenant()) with check (tenant_id = cb_current_tenant())', t);
    execute format('grant select, insert, update, delete on %I to ${app_role}', t);
  end loop;
end $$;
