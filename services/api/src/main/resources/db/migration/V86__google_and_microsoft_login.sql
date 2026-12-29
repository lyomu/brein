-- Google and Microsoft login (ADR 0053, B3-6).

-- An account made through Google or Microsoft has no password until the person sets one with a reset link.
alter table users alter column password_hash drop not null;

-- A login at Google or Microsoft linked to an account. People are matched by the provider's permanent id (subject),
-- never by email alone. Account-wide, like users: no tenant, no row-level security.
create table user_logins (
  id           uuid primary key,
  user_id      uuid not null references users (id) on delete cascade,
  provider     text not null check (provider in ('google', 'microsoft')),
  subject      text not null check (length(subject) between 1 and 255),
  email        text not null,
  created_at   timestamptz not null default now(),
  last_used_at timestamptz,
  unique (provider, subject),
  unique (user_id, provider)
);
create index user_logins_user on user_logins (user_id);

grant select, insert, update, delete on user_logins to ${app_role};

-- Each company may turn either button off; both start on.
alter table tenant_settings
  add column google_login    boolean not null default true,
  add column microsoft_login boolean not null default true;
