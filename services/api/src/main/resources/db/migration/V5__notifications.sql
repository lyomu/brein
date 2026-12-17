-- In-app notifications and each member's delivery choices per notification type.

create table notifications (
  id           uuid primary key,
  tenant_id    uuid not null references tenants (id),
  recipient_id uuid not null,
  type         text not null,
  title        text not null,
  body         text,
  link         text,
  actor_id     uuid,
  created_at   timestamptz not null default now(),
  read_at      timestamptz,
  unique (tenant_id, id),
  foreign key (tenant_id, recipient_id) references memberships (tenant_id, id),
  foreign key (tenant_id, actor_id) references memberships (tenant_id, id)
);
create index notifications_inbox on notifications (recipient_id, created_at desc);
create index notifications_unread on notifications (recipient_id) where read_at is null;

create table notification_preferences (
  tenant_id     uuid not null references tenants (id),
  membership_id uuid not null,
  type          text not null,
  in_app        boolean not null,
  email         boolean not null,
  updated_at    timestamptz not null default now(),
  primary key (membership_id, type),
  foreign key (tenant_id, membership_id) references memberships (tenant_id, id)
);

do $$
declare t text;
begin
  foreach t in array array['notifications', 'notification_preferences'] loop
    execute format('alter table %I enable row level security', t);
    execute format(
      'create policy tenant_isolation on %I using (tenant_id = cb_current_tenant()) with check (tenant_id = cb_current_tenant())',
      t);
  end loop;
end $$;

grant select, insert, update, delete on notifications, notification_preferences to ${app_role};
