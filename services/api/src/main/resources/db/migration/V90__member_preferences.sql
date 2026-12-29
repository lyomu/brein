-- B3-7: a person's own choices for one company, saved to their account so they follow them to any
-- device. One row per membership and key (for now only 'navigation'); memberships are per company,
-- so a second company keeps its own. Hiding things here is for tidiness only, never access.
create table member_preferences (
  tenant_id     uuid not null references tenants (id),
  membership_id uuid not null,
  key           text not null check (key ~ '^[a-z][a-z_]{0,39}$'),
  value         jsonb not null check (length(value::text) <= 8000),
  updated_at    timestamptz not null default now(),
  primary key (tenant_id, membership_id, key),
  foreign key (tenant_id, membership_id) references memberships (tenant_id, id) on delete cascade
);

alter table member_preferences enable row level security;
create policy tenant_isolation on member_preferences using (tenant_id = cb_current_tenant()) with check (tenant_id = cb_current_tenant());
grant select, insert, update, delete on member_preferences to ${app_role};
