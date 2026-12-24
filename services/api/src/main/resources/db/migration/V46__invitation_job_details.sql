-- Where a new person sits, chosen when they are invited and applied when they join.
-- Anything removed before they join is simply left out of their profile.
alter table invitations
  add column job_title             text check (length(job_title) <= 120),
  add column department_id         uuid,
  add column team_id               uuid,
  add column manager_membership_id uuid,
  add column location_id           uuid,
  add foreign key (tenant_id, department_id) references departments (tenant_id, id) on delete set null (department_id),
  add foreign key (tenant_id, team_id) references teams (tenant_id, id) on delete set null (team_id),
  add foreign key (tenant_id, manager_membership_id) references memberships (tenant_id, id) on delete set null (manager_membership_id),
  add foreign key (tenant_id, location_id) references locations (tenant_id, id) on delete set null (location_id);
