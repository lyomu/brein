-- Business modules (ADR 0034): procurement (p5-07) and customer relationships (p5-08).

-- Two finer permissions so custom roles can hold them. Existing owner and admin roles get them now;
-- new workspaces get them from Permissions.SYSTEM_ROLES.
insert into role_permissions (tenant_id, role_id, permission)
select r.tenant_id, r.id, p.permission
from roles r cross join (values ('finance.manage'), ('crm.manage')) as p (permission)
where r.is_system and r.key in ('owner', 'admin')
on conflict do nothing;

create table cost_centres (
  id        uuid primary key,
  tenant_id uuid not null references tenants (id),
  code      text not null check (length(code) between 1 and 20),
  name      text not null check (length(name) between 1 and 120),
  owner_id  uuid not null,
  active    boolean not null default true,
  unique (tenant_id, id),
  unique (tenant_id, code),
  foreign key (tenant_id, owner_id) references memberships (tenant_id, id)
);

create table vendors (
  id            uuid primary key,
  tenant_id     uuid not null references tenants (id),
  name          text not null check (length(name) between 1 and 120),
  contact_email text not null default '',
  status        text not null default 'active' check (status in ('active', 'blocked')),
  notes         text not null default '',
  unique (tenant_id, id),
  unique (tenant_id, name)
);

create table purchase_orders (
  id             uuid primary key,
  tenant_id      uuid not null references tenants (id),
  number         integer not null,
  vendor_id      uuid not null,
  cost_centre_id uuid not null,
  description    text not null check (length(description) between 1 and 500),
  amount_cents   bigint not null check (amount_cents > 0),
  status         text not null default 'submitted' check (status in ('submitted', 'approved', 'rejected', 'received', 'closed')),
  requested_by   uuid not null,
  decided_by     uuid,
  decision_note  text not null default '',
  created_at     timestamptz not null default now(),
  unique (tenant_id, id),
  unique (tenant_id, number),
  foreign key (tenant_id, vendor_id) references vendors (tenant_id, id),
  foreign key (tenant_id, cost_centre_id) references cost_centres (tenant_id, id),
  foreign key (tenant_id, requested_by) references memberships (tenant_id, id),
  foreign key (tenant_id, decided_by) references memberships (tenant_id, id)
);

create table invoices (
  id           uuid primary key,
  tenant_id    uuid not null references tenants (id),
  vendor_id    uuid not null,
  po_id        uuid,
  number       text not null check (length(number) between 1 and 60),
  amount_cents bigint not null check (amount_cents > 0),
  due_on       date,
  status       text not null default 'received' check (status in ('received', 'approved', 'paid', 'disputed')),
  created_at   timestamptz not null default now(),
  unique (tenant_id, id),
  unique (tenant_id, vendor_id, number),
  foreign key (tenant_id, vendor_id) references vendors (tenant_id, id),
  foreign key (tenant_id, po_id) references purchase_orders (tenant_id, id)
);

create table crm_leads (
  id           uuid primary key,
  tenant_id    uuid not null references tenants (id),
  name         text not null check (length(name) between 1 and 120),
  company      text not null default '',
  email        text not null default '',
  source       text not null default '',
  status       text not null default 'new' check (status in ('new', 'contacted', 'qualified', 'lost', 'converted')),
  owner_id     uuid not null,
  customer_id  uuid,
  created_at   timestamptz not null default now(),
  unique (tenant_id, id),
  foreign key (tenant_id, owner_id) references memberships (tenant_id, id)
);

create table crm_customers (
  id         uuid primary key,
  tenant_id  uuid not null references tenants (id),
  name       text not null check (length(name) between 1 and 120),
  website    text not null default '',
  owner_id   uuid not null,
  created_at timestamptz not null default now(),
  unique (tenant_id, id),
  unique (tenant_id, name),
  foreign key (tenant_id, owner_id) references memberships (tenant_id, id)
);
alter table crm_leads add foreign key (tenant_id, customer_id) references crm_customers (tenant_id, id);

create table crm_opportunities (
  id             uuid primary key,
  tenant_id      uuid not null references tenants (id),
  customer_id    uuid not null,
  name           text not null check (length(name) between 1 and 120),
  amount_cents   bigint not null check (amount_cents >= 0),
  stage          text not null default 'prospecting' check (stage in ('prospecting', 'proposal', 'negotiation', 'won', 'lost')),
  expected_close date,
  owner_id       uuid not null,
  unique (tenant_id, id),
  foreign key (tenant_id, customer_id) references crm_customers (tenant_id, id),
  foreign key (tenant_id, owner_id) references memberships (tenant_id, id)
);

create table crm_contracts (
  id             uuid primary key,
  tenant_id      uuid not null references tenants (id),
  customer_id    uuid not null,
  opportunity_id uuid,
  title          text not null check (length(title) between 1 and 160),
  value_cents    bigint not null check (value_cents >= 0),
  starts_on      date,
  ends_on        date,
  status         text not null default 'draft' check (status in ('draft', 'active', 'expired', 'terminated')),
  unique (tenant_id, id),
  foreign key (tenant_id, customer_id) references crm_customers (tenant_id, id),
  foreign key (tenant_id, opportunity_id) references crm_opportunities (tenant_id, id)
);

create table crm_onboarding_items (
  id          uuid primary key,
  tenant_id   uuid not null references tenants (id),
  customer_id uuid not null,
  title       text not null check (length(title) between 1 and 160),
  done        boolean not null default false,
  position    integer not null default 0,
  unique (tenant_id, id),
  foreign key (tenant_id, customer_id) references crm_customers (tenant_id, id)
);

do $$
declare t text;
begin
  foreach t in array array['cost_centres', 'vendors', 'purchase_orders', 'invoices', 'crm_leads', 'crm_customers', 'crm_opportunities', 'crm_contracts', 'crm_onboarding_items'] loop
    execute format('alter table %I enable row level security', t);
    execute format('create policy tenant_isolation on %I using (tenant_id = cb_current_tenant()) with check (tenant_id = cb_current_tenant())', t);
    execute format('grant select, insert, update, delete on %I to ${app_role}', t);
  end loop;
end $$;
