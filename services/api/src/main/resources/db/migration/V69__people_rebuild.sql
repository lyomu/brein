-- People rebuild (ADR 0045): richer profiles, skills, job history, heads and leads, and a permission for employee records.

alter table employee_profiles
  add column phone text check (length(phone) <= 40),
  add column pronouns text check (length(pronouns) <= 40),
  add column bio text not null default '' check (length(bio) <= 2000),
  add column working_hours text check (length(working_hours) <= 80),
  add column start_date date,
  add column employment_type text check (employment_type in ('full_time', 'part_time', 'contractor', 'intern')),
  add column employment_status text not null default 'active' check (employment_status in ('active', 'on_leave', 'notice', 'left')),
  add column employee_number text check (length(employee_number) <= 40),
  add column organisation_id uuid,
  add column team_id uuid,
  add column photo_file_id uuid references record_files (id) on delete set null,
  add foreign key (tenant_id, organisation_id) references organisations (tenant_id, id) on delete set null (organisation_id),
  add foreign key (tenant_id, team_id) references teams (tenant_id, id) on delete set null (team_id);

alter table departments
  add column head_membership_id uuid,
  add foreign key (tenant_id, head_membership_id) references memberships (tenant_id, id) on delete set null (head_membership_id);

alter table teams
  add column lead_membership_id uuid,
  add foreign key (tenant_id, lead_membership_id) references memberships (tenant_id, id) on delete set null (lead_membership_id);

create table skills (
  id         uuid primary key,
  tenant_id  uuid not null references tenants (id),
  name       text not null check (length(name) between 1 and 60),
  created_at timestamptz not null default now(),
  unique (tenant_id, id)
);
create unique index skills_name on skills (tenant_id, lower(name));

create table person_skills (
  tenant_id     uuid not null references tenants (id),
  membership_id uuid not null,
  skill_id      uuid not null,
  level         smallint not null default 2 check (level between 1 and 4),
  created_at    timestamptz not null default now(),
  primary key (membership_id, skill_id),
  foreign key (tenant_id, membership_id) references memberships (tenant_id, id) on delete cascade,
  foreign key (tenant_id, skill_id) references skills (tenant_id, id) on delete cascade
);
create index person_skills_skill on person_skills (skill_id);

-- Each row is a full snapshot of someone's job from effective_on until the next row.
create table employment_history (
  id                    uuid primary key,
  tenant_id             uuid not null references tenants (id),
  membership_id         uuid not null,
  effective_on          date not null,
  job_title             text,
  department_id         uuid,
  team_id               uuid,
  manager_membership_id uuid,
  organisation_id       uuid,
  employment_type       text,
  employment_status     text not null default 'active',
  note                  text check (length(note) <= 500),
  recorded_by           uuid,
  recorded_at           timestamptz not null default now(),
  foreign key (tenant_id, membership_id) references memberships (tenant_id, id) on delete cascade,
  foreign key (tenant_id, department_id) references departments (tenant_id, id) on delete set null (department_id),
  foreign key (tenant_id, team_id) references teams (tenant_id, id) on delete set null (team_id),
  foreign key (tenant_id, manager_membership_id) references memberships (tenant_id, id) on delete set null (manager_membership_id),
  foreign key (tenant_id, organisation_id) references organisations (tenant_id, id) on delete set null (organisation_id),
  foreign key (tenant_id, recorded_by) references memberships (tenant_id, id) on delete set null (recorded_by)
);
create index employment_history_person on employment_history (membership_id, effective_on desc, recorded_at desc);

do $$
declare t text;
begin
  foreach t in array array['skills', 'person_skills', 'employment_history'] loop
    execute format('alter table %I enable row level security', t);
    execute format('create policy tenant_isolation on %I using (tenant_id = cb_current_tenant()) with check (tenant_id = cb_current_tenant())', t);
    execute format('grant select, insert, update, delete on %I to ${app_role}', t);
  end loop;
end $$;

-- Everyone starts in their department's organisation, or the default one.
update employee_profiles p set organisation_id = coalesce(
  (select d.organisation_id from departments d where d.id = p.department_id),
  (select o.id from organisations o where o.tenant_id = p.tenant_id and o.is_default));

-- One snapshot per person, from when they joined.
insert into employment_history (id, tenant_id, membership_id, effective_on, job_title, department_id, team_id,
                                manager_membership_id, organisation_id, employment_type, employment_status, note)
select gen_random_uuid(), p.tenant_id, p.membership_id, m.created_at::date, p.job_title, p.department_id, p.team_id,
       p.manager_membership_id, p.organisation_id, p.employment_type, p.employment_status, 'Recorded when job history started'
from employee_profiles p join memberships m on m.id = p.membership_id;

insert into role_permissions (tenant_id, role_id, permission)
select r.tenant_id, r.id, 'people.records' from roles r
where r.is_system and r.key in ('owner', 'admin')
on conflict do nothing;
