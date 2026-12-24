-- Files on business records, customer contacts, history and follow-ups, and what spending reports need (ADR 0040).

-- A file kept with a record (an invoice, a contract, an asset...). The module that owns the record decides who may see it.
create table record_files (
  id           uuid primary key,
  tenant_id    uuid not null references tenants (id),
  subject_type text not null check (length(subject_type) between 1 and 40),
  subject_id   uuid not null,
  name         text not null check (length(name) between 1 and 200),
  content_type text not null,
  size         integer not null check (size > 0),
  data         bytea,
  storage_key  text,
  scan_status  text not null check (scan_status in ('clean', 'unscanned')),
  uploaded_by  uuid not null,
  created_at   timestamptz not null default now(),
  check ((data is null) <> (storage_key is null)),
  unique (tenant_id, id),
  foreign key (tenant_id, uploaded_by) references memberships (tenant_id, id)
);
create index record_files_subject on record_files (subject_type, subject_id);

alter table crm_customers add column notes text not null default '' check (length(notes) <= 5000);
alter table crm_opportunities add column created_at timestamptz not null default now();
alter table crm_contracts
  add column created_at  timestamptz not null default now(),
  add column reminded_on date;

create table crm_contacts (
  id          uuid primary key,
  tenant_id   uuid not null references tenants (id),
  customer_id uuid not null,
  name        text not null check (length(name) between 1 and 120),
  email       text not null default '' check (length(email) <= 254),
  phone       text not null default '' check (length(phone) <= 40),
  job_title   text not null default '' check (length(job_title) <= 120),
  is_main     boolean not null default false,
  created_at  timestamptz not null default now(),
  unique (tenant_id, id),
  foreign key (tenant_id, customer_id) references crm_customers (tenant_id, id)
);
create index crm_contacts_customer on crm_contacts (customer_id);
create index crm_contacts_email on crm_contacts (tenant_id, lower(email)) where email <> '';
-- One main contact per customer.
create unique index crm_contacts_main on crm_contacts (customer_id) where is_main;

create table crm_activities (
  id          uuid primary key,
  tenant_id   uuid not null references tenants (id),
  customer_id uuid not null,
  contact_id  uuid,
  kind        text not null check (kind in ('note', 'call', 'meeting', 'email')),
  body        text not null check (length(body) between 1 and 5000),
  happened_at timestamptz not null default now(),
  author_id   uuid not null,
  created_at  timestamptz not null default now(),
  unique (tenant_id, id),
  foreign key (tenant_id, customer_id) references crm_customers (tenant_id, id),
  foreign key (tenant_id, contact_id) references crm_contacts (tenant_id, id) on delete set null (contact_id),
  foreign key (tenant_id, author_id) references memberships (tenant_id, id)
);
create index crm_activities_customer on crm_activities (customer_id, happened_at desc);

-- A follow-up is an ordinary task, linked to its customer.
create table crm_followups (
  tenant_id   uuid not null references tenants (id),
  customer_id uuid not null,
  task_id     uuid not null,
  created_by  uuid not null,
  created_at  timestamptz not null default now(),
  reminded_on date,
  primary key (customer_id, task_id),
  foreign key (tenant_id, customer_id) references crm_customers (tenant_id, id),
  foreign key (tenant_id, task_id) references tasks (tenant_id, id) on delete cascade,
  foreign key (tenant_id, created_by) references memberships (tenant_id, id)
);

alter table cost_centres
  add column department_id uuid,
  add column yearly_budget_cents bigint check (yearly_budget_cents >= 0),
  add foreign key (tenant_id, department_id) references departments (tenant_id, id) on delete set null (department_id);
alter table vendors add column created_at timestamptz not null default now();
alter table invoices
  add column note        text not null default '' check (length(note) <= 1000),
  add column paid_on     date,
  add column reminded_on date;

do $$
declare t text;
begin
  foreach t in array array['record_files', 'crm_contacts', 'crm_activities', 'crm_followups'] loop
    execute format('alter table %I enable row level security', t);
    execute format('create policy tenant_isolation on %I using (tenant_id = cb_current_tenant()) with check (tenant_id = cb_current_tenant())', t);
    execute format('grant select, insert, update, delete on %I to ${app_role}', t);
  end loop;
end $$;
