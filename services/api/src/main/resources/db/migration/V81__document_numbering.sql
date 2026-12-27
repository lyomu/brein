-- Document numbering (ADR 0047 update). Every business document gets its number from a counter kept per workspace,
-- document type and period, in a format the workspace sets: "INV-{YYYY}-{SEQ:4}" and the like. The number as shown is
-- stored on the record (reference), so changing the format later never renumbers anything, and a number is never used
-- twice: a counter only moves forward, even when a document is deleted.
--
-- Supplier invoices (bills) get a number of their own as well; the supplier's number stays in invoices.number.

create table document_formats (
  tenant_id  uuid not null references tenants (id),
  doc_type   text not null check (doc_type in ('purchase_order', 'bill', 'quote', 'invoice')),
  format     text not null check (length(format) between 1 and 60 and format like '%{SEQ%'),
  reset      text not null default 'never' check (reset in ('never', 'yearly', 'monthly')),
  updated_by uuid,
  updated_at timestamptz not null default now(),
  primary key (tenant_id, doc_type),
  foreign key (tenant_id, updated_by) references memberships (tenant_id, id) on delete set null (updated_by)
);

-- period: '' when the format never resets, '2027' when yearly, '2027-01' when monthly.
create table document_counters (
  tenant_id  uuid not null references tenants (id),
  doc_type   text not null check (doc_type in ('purchase_order', 'bill', 'quote', 'invoice')),
  period     text not null check (period ~ '^(|\d{4}|\d{4}-\d{2})$'),
  next_value integer not null check (next_value > 0),
  primary key (tenant_id, doc_type, period)
);

alter table document_formats enable row level security;
create policy tenant_isolation on document_formats using (tenant_id = cb_current_tenant()) with check (tenant_id = cb_current_tenant());
grant select, insert, update, delete on document_formats to ${app_role};

alter table document_counters enable row level security;
create policy tenant_isolation on document_counters using (tenant_id = cb_current_tenant()) with check (tenant_id = cb_current_tenant());
-- Counters move forward only: no delete.
grant select, insert, update on document_counters to ${app_role};

-- The number as shown, on each document. Existing documents keep the numbers people already know.
alter table purchase_orders add column reference text;
alter table invoices add column reference text;
alter table crm_quotes add column reference text;
alter table crm_invoices add column reference text;

update purchase_orders set reference = 'PO-' || number;
update crm_quotes set reference = 'Q-' || lpad(number::text, 4, '0');
update crm_invoices set reference = 'INV-' || lpad(number::text, 4, '0');
update invoices i set reference = n.reference
from (select id, 'BILL-' || lpad(row_number() over (partition by tenant_id order by created_at, id)::text, 4, '0') as reference from invoices) n
where n.id = i.id;

alter table purchase_orders alter column reference set not null, add check (length(reference) between 1 and 80), add unique (tenant_id, reference);
alter table invoices alter column reference set not null, add check (length(reference) between 1 and 80), add unique (tenant_id, reference);
alter table crm_quotes alter column reference set not null, add check (length(reference) between 1 and 80), add unique (tenant_id, reference);
alter table crm_invoices alter column reference set not null, add check (length(reference) between 1 and 80), add unique (tenant_id, reference);

-- The counter value is kept in number for ordering, but it repeats once a format resets each year or month.
alter table purchase_orders drop constraint if exists purchase_orders_tenant_id_number_key;
alter table crm_quotes drop constraint if exists crm_quotes_tenant_id_number_key;
alter table crm_invoices drop constraint if exists crm_invoices_tenant_id_number_key;

-- Counters carry on from the numbers already used.
insert into document_counters (tenant_id, doc_type, period, next_value)
select tenant_id, 'purchase_order', '', max(number) + 1 from purchase_orders group by tenant_id;
insert into document_counters (tenant_id, doc_type, period, next_value)
select tenant_id, 'quote', '', max(number) + 1 from crm_quotes group by tenant_id;
insert into document_counters (tenant_id, doc_type, period, next_value)
select tenant_id, 'invoice', '', max(number) + 1 from crm_invoices group by tenant_id;
insert into document_counters (tenant_id, doc_type, period, next_value)
select tenant_id, 'bill', '', count(*) + 1 from invoices group by tenant_id;

-- The supplier's own number becomes optional: not every supplier invoice has one. When given it is still unique per supplier.
alter table invoices alter column number drop not null;
alter table invoices drop constraint if exists invoices_number_check;
alter table invoices add check (number is null or length(number) between 1 and 60);
