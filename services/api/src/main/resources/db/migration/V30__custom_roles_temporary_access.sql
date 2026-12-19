-- ADR 0033: temporary role assignments (they stop counting when they expire) and access requests.
alter table role_assignments add column expires_at timestamptz;
alter table role_assignments add column granted_by uuid;
alter table roles add column description text not null default '';

create table access_requests (
  id           uuid primary key,
  tenant_id    uuid not null references tenants (id),
  requester_id uuid not null,
  role_key     text not null,
  days         int not null check (days between 1 and 90),
  reason       text not null check (length(reason) between 1 and 1000),
  status       text not null default 'pending' check (status in ('pending', 'approved', 'denied', 'cancelled')),
  decided_by   uuid,
  decided_at   timestamptz,
  decision_note text,
  created_at   timestamptz not null default now(),
  unique (tenant_id, id),
  foreign key (tenant_id, requester_id) references memberships (tenant_id, id),
  foreign key (tenant_id, decided_by) references memberships (tenant_id, id)
);
create unique index access_requests_one_pending on access_requests (requester_id, role_key) where status = 'pending';

do $$
begin
  execute 'alter table access_requests enable row level security';
  execute 'create policy tenant_isolation on access_requests using (tenant_id = cb_current_tenant()) with check (tenant_id = cb_current_tenant())';
  execute 'grant select, insert, update, delete on access_requests to ${app_role}';
end $$;
