-- ADR 0033: platform operations: seats, licence dates, feature flags, scheduled deletion, usage and health for the console.
alter table tenants add column seat_limit int check (seat_limit between 1 and 1000000);
alter table tenants add column licence_expires_at timestamptz;
alter table tenants add column feature_flags jsonb not null default '{}';
alter table tenants add column deletion_requested_at timestamptz;

-- Counts and totals only, never content, for the platform console.
create function cb_tenant_usage()
  returns table (tenant_id uuid, members bigint, tasks bigint, ai_cost_micros bigint, ai_calls bigint, last_active timestamptz,
                 outbox_pending bigint, outbox_dead bigint, integrations_failing bigint)
  language sql stable security definer set search_path = public
  as $$
    select t.id,
      (select count(*) from memberships m where m.tenant_id = t.id and m.status = 'active' and m.kind = 'member'),
      (select count(*) from tasks k where k.tenant_id = t.id),
      (select coalesce(sum(u.cost_micros), 0)::bigint from ai_usage u where u.tenant_id = t.id and u.created_at >= date_trunc('month', now())),
      (select count(*) from ai_usage u where u.tenant_id = t.id and u.created_at >= date_trunc('month', now())),
      (select max(a.occurred_at) from audit_log a where a.tenant_id = t.id),
      (select count(*) from outbox_events o where o.tenant_id = t.id and o.status = 'pending'),
      (select count(*) from outbox_events o where o.tenant_id = t.id and o.status = 'dead'),
      (select count(*) from integrations i where i.tenant_id = t.id and i.status <> 'connected')
    from tenants t
  $$;

create function cb_schema_version()
  returns text
  language sql stable security definer set search_path = public
  as $$ select coalesce((select version from flyway_schema_history where success order by installed_rank desc limit 1), '0') $$;

-- Removes a workspace and everything in it. Tables are emptied in whatever order the foreign keys allow.
create function cb_delete_tenant(p_tenant uuid)
  returns void
  language plpgsql security definer set search_path = public
  as $$
declare
  remaining text[];
  tbl text;
  progress boolean;
begin
  select array_agg(c.table_name::text) into remaining
  from information_schema.columns c
  join information_schema.tables x on x.table_schema = c.table_schema and x.table_name = c.table_name
  where c.table_schema = 'public' and c.column_name = 'tenant_id' and x.table_type = 'BASE TABLE' and c.table_name <> 'tenants';
  while coalesce(array_length(remaining, 1), 0) > 0 loop
    progress := false;
    foreach tbl in array remaining loop
      begin
        execute format('delete from %I where tenant_id = $1', tbl) using p_tenant;
        remaining := array_remove(remaining, tbl);
        progress := true;
      exception when foreign_key_violation then
        null;
      end;
    end loop;
    if not progress then
      raise exception 'could not empty %', remaining;
    end if;
  end loop;
  delete from tenants where id = p_tenant;
end $$;

revoke all on function cb_tenant_usage(), cb_schema_version(), cb_delete_tenant(uuid) from public;
grant execute on function cb_tenant_usage(), cb_schema_version(), cb_delete_tenant(uuid) to ${app_role};
