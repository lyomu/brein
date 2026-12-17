-- One-time codes that stand in for the authenticator app if someone loses it.
-- Global (a login identity's codes, like users): no tenant_id, no row-level security.
-- Only SHA-256 hashes are stored; the codes are shown once, when generated.
create table mfa_recovery_codes (
  user_id    uuid not null references users (id) on delete cascade,
  code_hash  text not null,
  used_at    timestamptz,
  created_at timestamptz not null default now(),
  primary key (user_id, code_hash)
);

grant select, insert, update, delete on mfa_recovery_codes to ${app_role};
