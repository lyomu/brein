-- Assets and licences completed (ADR 0023 update): what an asset is and where it is, its condition, a team
-- as holder, the purchase order it came from; how a licence is billed and whether it renews; licence history.

alter table assets
  add column make         text not null default '' check (length(make) <= 80),
  add column model        text not null default '' check (length(model) <= 80),
  add column serial       text not null default '' check (length(serial) <= 80),
  add column location     text not null default '' check (length(location) <= 120),
  add column supplier     text not null default '' check (length(supplier) <= 120),
  add column condition    text not null default 'good' check (condition in ('new', 'good', 'fair', 'poor', 'broken')),
  add column team_id      uuid,
  add column order_id     uuid,
  add column order_number integer,
  add constraint assets_team foreign key (tenant_id, team_id) references teams (tenant_id, id) on delete set null (team_id),
  add constraint assets_order foreign key (tenant_id, order_id) references purchase_orders (tenant_id, id) on delete set null (order_id),
  add constraint assets_one_holder check (assigned_to is null or team_id is null);
create index assets_team_idx on assets (team_id) where team_id is not null;
create index assets_order_idx on assets (order_id) where order_id is not null;

alter table asset_events drop constraint asset_events_kind_check;
alter table asset_events add constraint asset_events_kind_check check (kind in ('added', 'assigned', 'returned', 'status', 'edited', 'maintenance', 'condition'));
alter table asset_events
  add column team_id uuid,
  add constraint asset_events_team foreign key (tenant_id, team_id) references teams (tenant_id, id) on delete set null (team_id);

alter table licences
  add column billing       text not null default 'yearly' check (billing in ('monthly', 'yearly', 'one_off')),
  add column cost_per_seat boolean not null default false,
  add column renewal       text not null default 'renews' check (renewal in ('renews', 'expires'));

create table licence_events (
  id         uuid primary key,
  tenant_id  uuid not null references tenants (id),
  licence_id uuid not null,
  kind       text not null check (kind in ('added', 'edited', 'seat_given', 'seat_taken')),
  detail     text not null default '' check (length(detail) <= 500),
  person_id  uuid,
  actor_id   uuid not null,
  created_at timestamptz not null default now(),
  unique (tenant_id, id),
  foreign key (tenant_id, licence_id) references licences (tenant_id, id) on delete cascade,
  foreign key (tenant_id, person_id) references memberships (tenant_id, id) on delete set null (person_id),
  foreign key (tenant_id, actor_id) references memberships (tenant_id, id)
);
create index licence_events_licence on licence_events (licence_id, created_at desc);

alter table licence_events enable row level security;
create policy tenant_isolation on licence_events using (tenant_id = cb_current_tenant()) with check (tenant_id = cb_current_tenant());
grant select, insert, update, delete on licence_events to ${app_role};
