-- Office locations, and reporting lines between members.

create table locations (
  id         uuid primary key,
  tenant_id  uuid not null references tenants (id),
  name       text not null,
  timezone   text,
  created_at timestamptz not null default now(),
  unique (tenant_id, id),
  unique (tenant_id, name)
);
alter table locations enable row level security;
create policy tenant_isolation on locations
  using (tenant_id = cb_current_tenant()) with check (tenant_id = cb_current_tenant());
grant select, insert, update, delete on locations to ${app_role};

-- Managers are members, not profiles: a manager can be anyone in the workspace.
-- (manager_id was never written, so nothing is lost.)
alter table employee_profiles drop column manager_id;
alter table employee_profiles
  add column manager_membership_id uuid,
  add column location_id uuid,
  add constraint employee_profiles_manager_fk
    foreign key (tenant_id, manager_membership_id) references memberships (tenant_id, id),
  add constraint employee_profiles_location_fk
    foreign key (tenant_id, location_id) references locations (tenant_id, id) on delete set null (location_id),
  add constraint employee_profiles_not_own_manager check (manager_membership_id <> membership_id);
create index employee_profiles_manager on employee_profiles (manager_membership_id);
