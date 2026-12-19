-- ADR 0033: per-workspace retention policy and the recorded data region. Null means keep forever.
create table data_policies (
  tenant_id         uuid primary key references tenants (id),
  transcript_days   int not null default 90 check (transcript_days between 1 and 3650),
  chat_days         int check (chat_days between 30 and 3650),
  notification_days int check (notification_days between 7 and 3650),
  ai_history_days   int check (ai_history_days between 7 and 3650),
  data_region       text not null default '' check (length(data_region) <= 60),
  updated_by        uuid,
  updated_at        timestamptz not null default now(),
  foreign key (tenant_id, updated_by) references memberships (tenant_id, id) on delete set null (updated_by)
);

do $$
begin
  execute 'alter table data_policies enable row level security';
  execute 'create policy tenant_isolation on data_policies using (tenant_id = cb_current_tenant()) with check (tenant_id = cb_current_tenant())';
  execute 'grant select, insert, update, delete on data_policies to ${app_role}';
end $$;
