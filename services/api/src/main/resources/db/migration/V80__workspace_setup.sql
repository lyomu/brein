-- Workspace setup (ADR 0033 update): the guided steps after sign-up and the banner that counts them. Whether a step is
-- done is worked out from the real configuration each time; this table keeps only what people chose: steps they
-- skipped, when the banner was last put away, and whether to stop reminding altogether.
create table tenant_setup (
  tenant_id       uuid primary key references tenants (id),
  skipped         text[] not null default '{}' check (cardinality(skipped) <= 20),
  dismissed_until timestamptz,
  never_remind    boolean not null default false,
  updated_at      timestamptz not null default now(),
  updated_by      uuid,
  foreign key (tenant_id, updated_by) references memberships (tenant_id, id) on delete set null (updated_by)
);

alter table tenant_setup enable row level security;
create policy tenant_isolation on tenant_setup using (tenant_id = cb_current_tenant()) with check (tenant_id = cb_current_tenant());
grant select, insert, update, delete on tenant_setup to ${app_role};
