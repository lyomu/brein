-- Money across Operations and procurement (ADR 0023, 0034 and 0040 updates, December 2026):
-- a home currency per workspace, the European Central Bank's daily reference rates with overrides kept by
-- finance, currency and tax on purchase orders, invoices and expenses, and approval tiers by amount.

create table finance_settings (
  tenant_id     uuid primary key references tenants (id),
  home_currency char(3) not null default 'USD' check (home_currency ~ '^[A-Z]{3}$'),
  updated_by    uuid,
  updated_at    timestamptz not null default now(),
  foreign key (tenant_id, updated_by) references memberships (tenant_id, id) on delete set null (updated_by)
);

-- Public reference rates, the same for every workspace: how many units of a currency one euro buys on a day.
-- No tenant column and no row-level security: nothing here belongs to anyone.
create table fx_rates (
  currency  char(3) not null check (currency ~ '^[A-Z]{3}$'),
  on_date   date not null,
  per_eur   numeric(18, 8) not null check (per_eur > 0),
  primary key (currency, on_date)
);

-- A workspace's own rate for a currency into its home currency, from a day on. It wins over the reference rate.
create table fx_rate_overrides (
  id           uuid primary key,
  tenant_id    uuid not null references tenants (id),
  currency     char(3) not null check (currency ~ '^[A-Z]{3}$'),
  rate_to_home numeric(18, 8) not null check (rate_to_home > 0),
  from_date    date not null,
  created_by   uuid not null,
  created_at   timestamptz not null default now(),
  unique (tenant_id, id),
  unique (tenant_id, currency, from_date),
  foreign key (tenant_id, created_by) references memberships (tenant_id, id)
);

-- Orders and invoices: amount_cents is the net amount in the record's currency; tax is added on top;
-- home_amount_cents is net plus tax in the home currency at the rate it was entered at.
alter table purchase_orders
  add column currency          char(3) not null default 'USD' check (currency ~ '^[A-Z]{3}$'),
  add column fx_rate           numeric(18, 8) not null default 1 check (fx_rate > 0),
  add column tax_rate_bp       integer not null default 0 check (tax_rate_bp between 0 and 10000),
  add column tax_cents         bigint not null default 0 check (tax_cents >= 0),
  add column home_amount_cents bigint;
alter table invoices
  add column currency          char(3) not null default 'USD' check (currency ~ '^[A-Z]{3}$'),
  add column fx_rate           numeric(18, 8) not null default 1 check (fx_rate > 0),
  add column tax_rate_bp       integer not null default 0 check (tax_rate_bp between 0 and 10000),
  add column tax_cents         bigint not null default 0 check (tax_cents >= 0),
  add column home_amount_cents bigint;
-- Expenses: amount_cents is what was spent, tax included; tax_cents is the part of it that was tax.
alter table expense_requests
  add column currency          char(3) not null default 'USD' check (currency ~ '^[A-Z]{3}$'),
  add column fx_rate           numeric(18, 8) not null default 1 check (fx_rate > 0),
  add column tax_cents         bigint not null default 0 check (tax_cents >= 0),
  add column home_amount_cents bigint,
  add column paid_at           timestamptz;

update purchase_orders set home_amount_cents = amount_cents;
update invoices set home_amount_cents = amount_cents;
update expense_requests set home_amount_cents = amount_cents;
alter table purchase_orders alter column home_amount_cents set not null;
alter table invoices alter column home_amount_cents set not null;
alter table expense_requests alter column home_amount_cents set not null;
alter table expense_requests add constraint expense_tax_within check (tax_cents <= amount_cents);

-- Who approves, by amount in the home currency. With no tiers for a kind, the owner decides alone.
create table approval_tiers (
  id        uuid primary key,
  tenant_id uuid not null references tenants (id),
  kind      text not null check (kind in ('order', 'expense')),
  min_cents bigint not null check (min_cents >= 0),
  approver  text not null check (approver in ('owner', 'finance', 'manager')),
  position  integer not null check (position between 1 and 10),
  unique (tenant_id, id),
  unique (tenant_id, kind, approver),
  unique (tenant_id, kind, position)
);

-- The approvals one order or expense needs, copied from the tiers when it was asked for. Taken in order.
create table approval_steps (
  id           uuid primary key,
  tenant_id    uuid not null references tenants (id),
  subject_type text not null check (subject_type in ('order', 'expense')),
  subject_id   uuid not null,
  position     integer not null,
  approver     text not null check (approver in ('owner', 'finance', 'manager')),
  status       text not null default 'pending' check (status in ('pending', 'approved', 'rejected', 'skipped')),
  decided_by   uuid,
  decided_at   timestamptz,
  note         text not null default '' check (length(note) <= 1000),
  unique (tenant_id, id),
  unique (subject_type, subject_id, position),
  foreign key (tenant_id, decided_by) references memberships (tenant_id, id)
);
create index approval_steps_open on approval_steps (subject_type, subject_id) where status = 'pending';

-- Orders and expenses already waiting keep the rule they were asked under: the owner decides.
insert into approval_steps (id, tenant_id, subject_type, subject_id, position, approver)
select gen_random_uuid(), tenant_id, 'order', id, 1, 'owner' from purchase_orders where status = 'submitted';
insert into approval_steps (id, tenant_id, subject_type, subject_id, position, approver)
select gen_random_uuid(), tenant_id, 'expense', id, 1, case when budget_id is null then 'manager' else 'owner' end from expense_requests where status = 'pending';

grant select, insert, update on fx_rates to ${app_role};

do $$
declare t text;
begin
  foreach t in array array['finance_settings', 'fx_rate_overrides', 'approval_tiers', 'approval_steps'] loop
    execute format('alter table %I enable row level security', t);
    execute format('create policy tenant_isolation on %I using (tenant_id = cb_current_tenant()) with check (tenant_id = cb_current_tenant())', t);
    execute format('grant select, insert, update, delete on %I to ${app_role}', t);
  end loop;
end $$;
