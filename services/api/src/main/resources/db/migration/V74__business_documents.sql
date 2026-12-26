-- Business documents (ADR 0047, December 2026): line items on purchase orders, vendor invoices and expenses,
-- receiving and matching, invoices to customers, and fuller vendors, customers, contracts and products.
-- The totals on orders, invoices and expenses stay where they were and are worked out from the lines on every
-- save, so spending, approvals, the ledger and exports read them unchanged. Every existing record gets one line.

-- ---- Vendors ------------------------------------------------------------------------------------------
alter table vendors
  add column phone              text not null default '' check (length(phone) <= 40),
  add column website            text not null default '' check (length(website) <= 200),
  add column address            text not null default '' check (length(address) <= 500),
  add column tax_id             text not null default '' check (length(tax_id) <= 60),
  add column payment_terms_days integer not null default 30 check (payment_terms_days between 0 and 365),
  add column default_currency   char(3) check (default_currency ~ '^[A-Z]{3}$');

-- ---- Purchase orders ----------------------------------------------------------------------------------
alter table purchase_orders
  add column expected_on      date,
  add column delivery_address text not null default '' check (length(delivery_address) <= 500),
  add column vendor_reference text not null default '' check (length(vendor_reference) <= 60),
  add column notes            text not null default '' check (length(notes) <= 2000),
  add column received_at      timestamptz;
alter table purchase_orders drop constraint purchase_orders_status_check;
alter table purchase_orders add constraint purchase_orders_status_check
  check (status in ('submitted', 'approved', 'rejected', 'received', 'closed', 'cancelled'));

create table purchase_order_lines (
  id                uuid primary key,
  tenant_id         uuid not null references tenants (id),
  order_id          uuid not null,
  description       text not null check (length(description) between 1 and 300),
  quantity          numeric(12, 2) not null check (quantity > 0),
  unit_price_cents  bigint not null check (unit_price_cents >= 0),
  tax_rate_bp       integer not null default 0 check (tax_rate_bp between 0 and 10000),
  received_quantity numeric(12, 2) not null default 0 check (received_quantity >= 0 and received_quantity <= quantity),
  position          integer not null default 0,
  unique (tenant_id, id),
  foreign key (tenant_id, order_id) references purchase_orders (tenant_id, id) on delete cascade
);
create index purchase_order_lines_order on purchase_order_lines (order_id, position);

insert into purchase_order_lines (id, tenant_id, order_id, description, quantity, unit_price_cents, tax_rate_bp, received_quantity, position)
select gen_random_uuid(), tenant_id, id, left(description, 300), 1, amount_cents, tax_rate_bp,
       case when status in ('received', 'closed') then 1 else 0 end, 0
from purchase_orders;
update purchase_orders set received_at = created_at where status in ('received', 'closed');

-- ---- Vendor invoices ----------------------------------------------------------------------------------
alter table invoices
  add column issued_on         date,
  add column payment_method    text not null default '' check (length(payment_method) <= 40),
  add column payment_reference text not null default '' check (length(payment_reference) <= 120);
update invoices set issued_on = created_at::date;

create table invoice_lines (
  id               uuid primary key,
  tenant_id        uuid not null references tenants (id),
  invoice_id       uuid not null,
  po_line_id       uuid,
  description      text not null check (length(description) between 1 and 300),
  quantity         numeric(12, 2) not null check (quantity > 0),
  unit_price_cents bigint not null check (unit_price_cents >= 0),
  tax_rate_bp      integer not null default 0 check (tax_rate_bp between 0 and 10000),
  position         integer not null default 0,
  unique (tenant_id, id),
  foreign key (tenant_id, invoice_id) references invoices (tenant_id, id) on delete cascade,
  foreign key (tenant_id, po_line_id) references purchase_order_lines (tenant_id, id)
);
create index invoice_lines_invoice on invoice_lines (invoice_id, position);
create index invoice_lines_po_line on invoice_lines (po_line_id) where po_line_id is not null;

insert into invoice_lines (id, tenant_id, invoice_id, po_line_id, description, quantity, unit_price_cents, tax_rate_bp, position)
select gen_random_uuid(), i.tenant_id, i.id, (select l.id from purchase_order_lines l where l.order_id = i.po_id limit 1),
       'Invoice ' || left(i.number, 280), 1, i.amount_cents, i.tax_rate_bp, 0
from invoices i;

-- ---- Expenses -----------------------------------------------------------------------------------------
alter table expense_requests
  add column spent_on          date,
  add column merchant          text not null default '' check (length(merchant) <= 120),
  add column payment_reference text not null default '' check (length(payment_reference) <= 120);
alter table expense_requests drop constraint expense_requests_status_check;
alter table expense_requests add constraint expense_requests_status_check
  check (status in ('pending', 'approved', 'rejected', 'paid', 'withdrawn'));
update expense_requests set spent_on = created_at::date;

create table expense_lines (
  id           uuid primary key,
  tenant_id    uuid not null references tenants (id),
  expense_id   uuid not null,
  category     text not null check (length(category) between 1 and 40),
  description  text not null default '' check (length(description) <= 300),
  amount_cents bigint not null check (amount_cents > 0),
  tax_cents    bigint not null default 0 check (tax_cents >= 0 and tax_cents <= amount_cents),
  position     integer not null default 0,
  unique (tenant_id, id),
  foreign key (tenant_id, expense_id) references expense_requests (tenant_id, id) on delete cascade
);
create index expense_lines_expense on expense_lines (expense_id, position);

insert into expense_lines (id, tenant_id, expense_id, category, description, amount_cents, tax_cents, position)
select gen_random_uuid(), tenant_id, id, category, left(description, 300), amount_cents, tax_cents, 0 from expense_requests;

-- ---- Customers, contracts and products ----------------------------------------------------------------
alter table crm_customers
  add column email    text not null default '' check (length(email) <= 254),
  add column phone    text not null default '' check (length(phone) <= 40),
  add column address  text not null default '' check (length(address) <= 500),
  add column industry text not null default '' check (length(industry) <= 80);

alter table crm_contracts
  add column notes        text not null default '' check (length(notes) <= 5000),
  add column auto_renew   boolean not null default false,
  add column notice_days  integer not null default 30 check (notice_days between 0 and 365),
  add column renewed_from uuid,
  add foreign key (tenant_id, renewed_from) references crm_contracts (tenant_id, id) on delete set null (renewed_from);

alter table crm_products
  add column unit        text not null default '' check (length(unit) <= 30),
  add column tax_rate_bp integer not null default 0 check (tax_rate_bp between 0 and 10000);

-- ---- Invoices to customers ----------------------------------------------------------------------------
create table crm_invoices (
  id                uuid primary key,
  tenant_id         uuid not null references tenants (id),
  number            integer not null check (number > 0),
  customer_id       uuid not null,
  quote_id          uuid,
  contract_id       uuid,
  title             text not null check (length(title) between 1 and 160),
  status            text not null default 'draft' check (status in ('draft', 'issued', 'paid', 'void')),
  issued_on         date,
  due_on            date,
  currency          char(3) not null default 'USD' check (currency ~ '^[A-Z]{3}$'),
  tax_rate_bp       integer not null default 0 check (tax_rate_bp between 0 and 10000),
  notes             text not null default '' check (length(notes) <= 5000),
  terms             text not null default '' check (length(terms) <= 5000),
  paid_on           date,
  payment_reference text not null default '' check (length(payment_reference) <= 120),
  reminded_on       date,
  -- Net of the lines less their discounts, plus tax: kept in step with the lines on every save.
  total_cents       bigint not null default 0 check (total_cents >= 0),
  created_by        uuid not null,
  created_at        timestamptz not null default now(),
  unique (tenant_id, id),
  unique (tenant_id, number),
  foreign key (tenant_id, customer_id) references crm_customers (tenant_id, id),
  foreign key (tenant_id, quote_id) references crm_quotes (tenant_id, id) on delete set null (quote_id),
  foreign key (tenant_id, contract_id) references crm_contracts (tenant_id, id) on delete set null (contract_id),
  foreign key (tenant_id, created_by) references memberships (tenant_id, id)
);
create index crm_invoices_customer on crm_invoices (customer_id);
create index crm_invoices_due on crm_invoices (due_on) where status = 'issued';

create table crm_invoice_lines (
  id               uuid primary key,
  tenant_id        uuid not null references tenants (id),
  invoice_id       uuid not null,
  product_id       uuid,
  description      text not null check (length(description) between 1 and 300),
  quantity         numeric(12, 2) not null check (quantity > 0),
  unit_price_cents bigint not null check (unit_price_cents >= 0),
  discount_bp      integer not null default 0 check (discount_bp between 0 and 10000),
  position         integer not null default 0,
  unique (tenant_id, id),
  foreign key (tenant_id, invoice_id) references crm_invoices (tenant_id, id) on delete cascade,
  foreign key (tenant_id, product_id) references crm_products (tenant_id, id)
);
create index crm_invoice_lines_invoice on crm_invoice_lines (invoice_id, position);
create index crm_invoice_lines_product on crm_invoice_lines (product_id) where product_id is not null;

do $$
declare t text;
begin
  foreach t in array array['purchase_order_lines', 'invoice_lines', 'expense_lines', 'crm_invoices', 'crm_invoice_lines'] loop
    execute format('alter table %I enable row level security', t);
    execute format('create policy tenant_isolation on %I using (tenant_id = cb_current_tenant()) with check (tenant_id = cb_current_tenant())', t);
    execute format('grant select, insert, update, delete on %I to ${app_role}', t);
  end loop;
end $$;
