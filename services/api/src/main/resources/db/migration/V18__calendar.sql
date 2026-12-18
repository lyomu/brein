-- Calendars, events, invitations (ADR 0019).

create table calendars (
  id            uuid primary key,
  tenant_id     uuid not null references tenants (id),
  name          text not null check (length(name) between 1 and 80),
  kind          text not null check (kind in ('personal', 'team', 'department', 'organisation')),
  owner_id      uuid,
  team_id       uuid,
  department_id uuid,
  created_by    uuid,
  created_at    timestamptz not null default now(),
  unique (tenant_id, id),
  check ((kind = 'personal') = (owner_id is not null)),
  check ((kind = 'team') = (team_id is not null)),
  check ((kind = 'department') = (department_id is not null)),
  foreign key (tenant_id, owner_id) references memberships (tenant_id, id),
  foreign key (tenant_id, team_id) references teams (tenant_id, id) on delete cascade,
  foreign key (tenant_id, department_id) references departments (tenant_id, id) on delete cascade,
  foreign key (tenant_id, created_by) references memberships (tenant_id, id)
);
create unique index calendars_one_personal on calendars (tenant_id, owner_id) where owner_id is not null;
create unique index calendars_one_team on calendars (tenant_id, team_id) where team_id is not null;
create unique index calendars_one_department on calendars (tenant_id, department_id) where department_id is not null;
create unique index calendars_one_organisation on calendars (tenant_id) where kind = 'organisation';

create table events (
  id             uuid primary key,
  tenant_id      uuid not null references tenants (id),
  calendar_id    uuid not null,
  title          text not null check (length(title) between 1 and 200),
  description    text not null default '' check (length(description) <= 5000),
  location       text not null default '' check (length(location) <= 200),
  starts_at      timestamptz not null,
  ends_at        timestamptz not null,
  all_day        boolean not null default false,
  recur_freq     text not null default 'none' check (recur_freq in ('none', 'daily', 'weekly', 'monthly', 'yearly')),
  recur_interval integer not null default 1 check (recur_interval between 1 and 52),
  recur_until    date,
  organizer_id   uuid not null,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  unique (tenant_id, id),
  check (ends_at >= starts_at),
  foreign key (tenant_id, calendar_id) references calendars (tenant_id, id) on delete cascade,
  foreign key (tenant_id, organizer_id) references memberships (tenant_id, id)
);
create index events_calendar_time on events (calendar_id, starts_at);

create table event_attendees (
  tenant_id     uuid not null references tenants (id),
  event_id      uuid not null,
  membership_id uuid not null,
  response      text not null default 'pending' check (response in ('pending', 'accepted', 'tentative', 'declined')),
  created_at    timestamptz not null default now(),
  primary key (event_id, membership_id),
  foreign key (tenant_id, event_id) references events (tenant_id, id) on delete cascade,
  foreign key (tenant_id, membership_id) references memberships (tenant_id, id)
);
create index event_attendees_member on event_attendees (membership_id);

create table event_exclusions (
  tenant_id uuid not null references tenants (id),
  event_id  uuid not null,
  occurs_at timestamptz not null,
  primary key (event_id, occurs_at),
  foreign key (tenant_id, event_id) references events (tenant_id, id) on delete cascade
);

do $$
declare t text;
begin
  foreach t in array array['calendars', 'events', 'event_attendees', 'event_exclusions'] loop
    execute format('alter table %I enable row level security', t);
    execute format(
      'create policy tenant_isolation on %I using (tenant_id = cb_current_tenant()) with check (tenant_id = cb_current_tenant())',
      t);
  end loop;
end $$;

grant select, insert, update, delete on calendars, events, event_attendees, event_exclusions to ${app_role};
