-- Single sign-on, second round (ADR 0033): SAML 2.0 beside OpenID Connect, a test sign-in before it can be switched on,
-- verified email domains (DNS TXT) that also let the sign-in page find the workspace, and group-to-role mapping.

alter table sso_connections
  add column protocol text not null default 'oidc' check (protocol in ('oidc', 'saml')),
  add column preset text not null default 'generic' check (preset in ('okta', 'entra', 'google', 'onelogin', 'jumpcloud', 'keycloak', 'generic')),
  -- SAML: the provider's signing certificates (base64 DER; more than one while a new one is rolled in) and where its metadata lives.
  add column saml_certificates text[] not null default '{}',
  add column metadata_url text check (metadata_url is null or metadata_url ~ '^https://'),
  -- [{"group": "Engineering", "role": "member"}, ...]: people in a group get the role; never owner.
  add column group_roles jsonb not null default '[]' check (jsonb_typeof(group_roles) = 'array'),
  add column tested_at timestamptz,
  add column tested_by uuid,
  add foreign key (tenant_id, tested_by) references memberships (tenant_id, id) on delete set null (tested_by);

-- OIDC needs these; SAML doesn't. issuer is the SAML provider's entity id, authorization_endpoint its sign-in address.
alter table sso_connections alter column client_id drop not null;
alter table sso_connections alter column client_secret_enc drop not null;
alter table sso_connections alter column token_endpoint drop not null;
alter table sso_connections alter column jwks_uri drop not null;
alter table sso_connections add check (protocol = 'saml' or (client_id is not null and client_secret_enc is not null and token_endpoint is not null and jwks_uri is not null));
alter table sso_connections add check (protocol = 'oidc' or cardinality(saml_certificates) > 0);

-- A connection already switched on has been used for real, so it counts as tested.
update sso_connections set tested_at = updated_at where enabled;

alter table sso_states
  add column purpose text not null default 'sign_in' check (purpose in ('sign_in', 'test')),
  add column started_by uuid;

-- The outcome of a test sign-in, shown to the owner who ran it. Kept a day.
create table sso_tests (
  id         uuid primary key,
  tenant_id  uuid not null references tenants (id),
  created_by uuid,
  ok         boolean not null,
  email      text,
  name       text,
  groups     text[] not null default '{}',
  detail     text not null default '',
  created_at timestamptz not null default now(),
  unique (tenant_id, id),
  foreign key (tenant_id, created_by) references memberships (tenant_id, id) on delete set null (created_by)
);

create table sso_domains (
  tenant_id   uuid not null references tenants (id),
  domain      text not null check (domain ~ '^([a-z0-9]([a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,63}$' and length(domain) <= 253),
  token       text not null,
  verified_at timestamptz,
  created_by  uuid,
  created_at  timestamptz not null default now(),
  primary key (tenant_id, domain),
  foreign key (tenant_id, created_by) references memberships (tenant_id, id) on delete set null (created_by)
);
-- One workspace per verified domain, across the whole install.
create unique index sso_domains_verified_once on sso_domains (domain) where verified_at is not null;

do $$
declare t text;
begin
  foreach t in array array['sso_tests', 'sso_domains'] loop
    execute format('alter table %I enable row level security', t);
    execute format('create policy tenant_isolation on %I using (tenant_id = cb_current_tenant()) with check (tenant_id = cb_current_tenant())', t);
    execute format('grant select, insert, update, delete on %I to ${app_role}', t);
  end loop;
end $$;

-- The sign-in page asks which workspace an email belongs to: only a verified domain with single sign-on switched on answers.
create function cb_sso_workspace(p_domain text) returns text
language sql stable security definer set search_path = public as $$
  select t.slug from sso_domains d
    join sso_connections c on c.tenant_id = d.tenant_id and c.enabled
    join tenants t on t.id = d.tenant_id and t.status = 'active'
   where d.domain = p_domain and d.verified_at is not null
   limit 1
$$;
-- Whether another workspace has already verified a domain.
create function cb_sso_domain_taken(p_domain text, p_tenant uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from sso_domains where domain = p_domain and verified_at is not null and tenant_id <> p_tenant)
$$;
revoke all on function cb_sso_workspace(text), cb_sso_domain_taken(text, uuid) from public;
grant execute on function cb_sso_workspace(text), cb_sso_domain_taken(text, uuid) to ${app_role};
