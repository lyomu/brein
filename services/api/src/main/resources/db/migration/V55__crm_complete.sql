-- Finishing the CRM (ADR 0043): archiving customers, deal probability and loss reasons, products, quotes,
-- and mail linked to customers through their contacts.

alter table crm_customers add column archived_at timestamptz;

alter table crm_opportunities
  add column probability int check (probability between 0 and 100),
  add column lost_reason text not null default '' check (length(lost_reason) <= 300),
  add column notes       text not null default '' check (length(notes) <= 5000),
  add column closed_on   date;
update crm_opportunities set closed_on = created_at::date where stage in ('won', 'lost');

create table crm_products (
  id               uuid primary key,
  tenant_id        uuid not null references tenants (id),
  name             text not null check (length(name) between 1 and 120),
  code             text not null default '' check (length(code) <= 40),
  description      text not null default '' check (length(description) <= 1000),
  unit_price_cents bigint not null check (unit_price_cents >= 0),
  active           boolean not null default true,
  created_at       timestamptz not null default now(),
  unique (tenant_id, id)
);
create unique index crm_products_name on crm_products (tenant_id, lower(name));

create table crm_quotes (
  id             uuid primary key,
  tenant_id      uuid not null references tenants (id),
  opportunity_id uuid not null,
  number         int not null check (number > 0),
  title          text not null check (length(title) between 1 and 160),
  status         text not null default 'draft' check (status in ('draft', 'sent', 'accepted', 'declined')),
  valid_until    date,
  tax_rate_bp    int not null default 0 check (tax_rate_bp between 0 and 10000),
  notes          text not null default '' check (length(notes) <= 5000),
  terms          text not null default '' check (length(terms) <= 5000),
  created_by     uuid not null,
  created_at     timestamptz not null default now(),
  sent_at        timestamptz,
  decided_at     timestamptz,
  unique (tenant_id, id),
  unique (tenant_id, number),
  foreign key (tenant_id, opportunity_id) references crm_opportunities (tenant_id, id) on delete cascade,
  foreign key (tenant_id, created_by) references memberships (tenant_id, id)
);
create index crm_quotes_opportunity on crm_quotes (opportunity_id);
-- A deal is agreed on one quote at most.
create unique index crm_quotes_accepted on crm_quotes (opportunity_id) where status = 'accepted';

create table crm_quote_lines (
  id               uuid primary key,
  tenant_id        uuid not null references tenants (id),
  quote_id         uuid not null,
  product_id       uuid,
  description      text not null check (length(description) between 1 and 300),
  quantity         numeric(12, 2) not null check (quantity > 0),
  unit_price_cents bigint not null check (unit_price_cents >= 0),
  discount_bp      int not null default 0 check (discount_bp between 0 and 10000),
  position         int not null default 0,
  unique (tenant_id, id),
  foreign key (tenant_id, quote_id) references crm_quotes (tenant_id, id) on delete cascade,
  foreign key (tenant_id, product_id) references crm_products (tenant_id, id)
);
create index crm_quote_lines_quote on crm_quote_lines (quote_id, position);
create index crm_quote_lines_product on crm_quote_lines (product_id) where product_id is not null;

alter table mail_entity_links drop constraint mail_entity_links_entity_type_check;
alter table mail_entity_links add constraint mail_entity_links_entity_type_check
  check (entity_type in ('contact', 'deal', 'task', 'ticket', 'page', 'customer'));

do $$
declare t text;
begin
  foreach t in array array['crm_products', 'crm_quotes', 'crm_quote_lines'] loop
    execute format('alter table %I enable row level security', t);
    execute format('create policy tenant_isolation on %I using (tenant_id = cb_current_tenant()) with check (tenant_id = cb_current_tenant())', t);
    execute format('grant select, insert, update, delete on %I to ${app_role}', t);
  end loop;
end $$;
