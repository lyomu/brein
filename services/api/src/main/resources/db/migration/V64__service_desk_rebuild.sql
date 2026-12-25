-- Service desk rebuild (ADR 0023 update, December 2026): internal notes, a timeline of what happened,
-- a first-response deadline, a warning before the deadline, and "waiting for the requester", which pauses the clock.

alter table request_comments add column internal boolean not null default false;

alter table requests drop constraint requests_status_check;
alter table requests add constraint requests_status_check check (status in ('open', 'in_progress', 'waiting', 'resolved', 'closed'));

alter table requests
  add column first_response_due_at timestamptz,
  add column first_responded_at    timestamptz,
  add column warned_at             timestamptz,
  add column waiting_since         timestamptz;

create table request_events (
  id         uuid primary key,
  tenant_id  uuid not null references tenants (id),
  request_id uuid not null,
  kind       text not null check (kind in ('created', 'status', 'assignee', 'priority', 'escalated', 'warned')),
  detail     text not null default '' check (length(detail) <= 300),
  actor_id   uuid,
  created_at timestamptz not null default now(),
  unique (tenant_id, id),
  foreign key (tenant_id, request_id) references requests (tenant_id, id) on delete cascade,
  foreign key (tenant_id, actor_id) references memberships (tenant_id, id) on delete set null (actor_id)
);
create index request_events_request on request_events (request_id, created_at);
create index requests_open_due on requests (due_at) where status in ('open', 'in_progress');

-- Requests made before the timeline existed start with a "created" entry.
insert into request_events (id, tenant_id, request_id, kind, actor_id, created_at)
select gen_random_uuid(), tenant_id, id, 'created', requester_id, created_at from requests;

alter table request_events enable row level security;
create policy tenant_isolation on request_events using (tenant_id = cb_current_tenant()) with check (tenant_id = cb_current_tenant());
grant select, insert, update, delete on request_events to ${app_role};
