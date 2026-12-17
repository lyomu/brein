-- When a password last changed. Sessions signed in before then are ended on their next request.
alter table users add column credentials_changed_at timestamptz;

-- One-hour, single-use password reset links. Global, like users; tenant_id records which
-- workspace address the reset was asked from, so the link only works there.
create table password_resets (
  id         uuid primary key,
  user_id    uuid not null references users (id) on delete cascade,
  tenant_id  uuid not null references tenants (id),
  token_hash text not null unique,
  expires_at timestamptz not null,
  used_at    timestamptz,
  created_at timestamptz not null default now()
);
create index password_resets_user on password_resets (user_id);

grant select, insert, update, delete on password_resets to ${app_role};

-- Reset links belong to the workspace they were asked from.
alter table password_resets enable row level security;
create policy tenant_isolation on password_resets
  using (tenant_id = cb_current_tenant()) with check (tenant_id = cb_current_tenant());
