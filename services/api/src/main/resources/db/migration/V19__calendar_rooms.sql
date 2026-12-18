-- Rooms (bookable resources) and bookings through events (ADR 0019).

create table rooms (
  id         uuid primary key,
  tenant_id  uuid not null references tenants (id),
  name       text not null check (length(name) between 1 and 80),
  capacity   integer check (capacity is null or capacity between 1 and 10000),
  active     boolean not null default true,
  created_at timestamptz not null default now(),
  unique (tenant_id, id)
);
create unique index rooms_name on rooms (tenant_id, lower(name));

alter table events add column room_id uuid;
alter table events add foreign key (tenant_id, room_id) references rooms (tenant_id, id) on delete set null (room_id);
create index events_room on events (room_id) where room_id is not null;

alter table rooms enable row level security;
create policy tenant_isolation on rooms
  using (tenant_id = cb_current_tenant()) with check (tenant_id = cb_current_tenant());
grant select, insert, update, delete on rooms to ${app_role};
