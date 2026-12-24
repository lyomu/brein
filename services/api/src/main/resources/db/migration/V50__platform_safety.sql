-- ADR 0041: second approval, legal holds, complete deletion with a lasting record, and export links for owners.

-- A sensitive action waiting for a second Owner, or for 24 hours when there is only one.
create table platform.approvals (
  id              uuid primary key,
  action          text not null check (action in ('delete_workspace', 'make_owner', 'invite_owner', 'remove_owner', 'disable_owner', 'lift_hold')),
  subject         text not null,           -- workspace, staff or hold id; for an invitation, the email
  payload         jsonb not null default '{}',
  summary         text not null,
  reason          text not null,
  requested_by    uuid not null,
  requested_name  text not null,
  created_at      timestamptz not null default now(),
  needs_second    boolean not null,        -- false: one Owner only, so it waits until ready_at instead
  ready_at        timestamptz not null,
  expires_at      timestamptz not null,
  status          text not null default 'pending' check (status in ('pending', 'done', 'cancelled', 'expired')),
  decided_by      uuid,
  decided_name    text,
  decided_at      timestamptz
);
create unique index platform_approvals_once on platform.approvals (action, subject) where status = 'pending';

create table platform.legal_holds (
  id             uuid primary key,
  workspace_id   uuid not null,
  reason         text not null,
  placed_name    text not null,
  placed_at      timestamptz not null default now(),
  lifted_name    text,
  lifted_at      timestamptz
);
create unique index platform_legal_hold_open on platform.legal_holds (workspace_id) where lifted_at is null;

-- Proof that a workspace was removed. No link to tenants, because that row is gone.
create table platform.deletion_records (
  id              uuid primary key,
  workspace_id    uuid not null,
  slug            text not null,
  name            text not null,
  reason          text not null,
  requested_name  text not null,
  approved_name   text,
  deleted_at      timestamptz not null default now(),
  people          bigint not null,
  logins_removed  bigint not null,
  files           bigint not null
);

-- Stored files still to remove. A row goes when its file has gone.
create table platform.file_removals (
  storage_key     text primary key,
  record_id       uuid not null references platform.deletion_records (id),
  attempts        int not null default 0,
  last_error      text,
  next_attempt_at timestamptz not null default now()
);

create table platform.export_links (
  id           uuid primary key,
  workspace_id uuid not null references tenants (id) on delete cascade,
  token_hash   text not null unique,
  created_by   text not null,
  created_at   timestamptz not null default now(),
  expires_at   timestamptz not null,
  last_used_at timestamptz
);

-- The status to go back to if a scheduled deletion is cancelled.
alter table tenants add column status_before_deletion text check (status_before_deletion in ('active', 'suspended'));

-- Every stored file of a workspace, from any table that keeps one, so a new kind of file is never forgotten.
create function cb_tenant_files(p_tenant uuid)
  returns setof text
  language plpgsql stable security definer set search_path = public
  as $$
declare c record;
begin
  for c in
    select f.table_name, f.column_name from information_schema.columns f
    join information_schema.columns t on t.table_schema = f.table_schema and t.table_name = f.table_name and t.column_name = 'tenant_id'
    where f.table_schema = 'public' and f.column_name in ('storage_key', 'raw_key')
  loop
    return query execute format('select %I from %I where tenant_id = $1 and %I is not null', c.column_name, c.table_name, c.column_name) using p_tenant;
  end loop;
end $$;

-- Removes a workspace and the logins that belonged to no other. Returns how many logins went.
create function cb_erase_tenant(p_tenant uuid)
  returns bigint
  language plpgsql security definer set search_path = public
  as $$
declare
  people uuid[];
  gone bigint;
begin
  select coalesce(array_agg(user_id), '{}') into people from memberships where tenant_id = p_tenant;
  perform cb_delete_tenant(p_tenant);
  delete from users u where u.id = any (people) and not exists (select 1 from memberships m where m.user_id = u.id);
  get diagnostics gone = row_count;
  return gone;
end $$;

-- The workspace's active owners, to email them an export link.
create function cb_tenant_owners(p_tenant uuid)
  returns table (user_id uuid, name text, email text)
  language sql stable security definer set search_path = public
  as $$
    select distinct u.id, u.name, u.email
    from memberships m join users u on u.id = m.user_id
    join role_assignments a on a.tenant_id = m.tenant_id and a.principal_type = 'membership' and a.principal_id = m.id and a.scope_type = 'tenant'
      and (a.expires_at is null or a.expires_at > now())
    join roles r on r.id = a.role_id and r.key = 'owner'
    where m.tenant_id = p_tenant and m.status = 'active'
  $$;

revoke all on function cb_tenant_files(uuid), cb_erase_tenant(uuid), cb_tenant_owners(uuid) from public;
revoke execute on function cb_delete_tenant(uuid) from ${platform_role};
grant execute on function cb_tenant_files(uuid), cb_erase_tenant(uuid), cb_tenant_owners(uuid) to ${platform_role};
grant select, insert, update on platform.approvals, platform.legal_holds, platform.export_links to ${platform_role};
grant select, insert on platform.deletion_records to ${platform_role};
grant select, insert, update, delete on platform.file_removals to ${platform_role};
