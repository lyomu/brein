-- Billing and subscriptions (ADR 0034, p5-06). The payment provider is behind an adapter; these tables hold
-- only what the workspace needs to show: its subscription state and the invoices the provider reported.

create table billing_accounts (
  tenant_id            uuid primary key references tenants (id),
  provider_customer_id text,
  provider_subscription_id text,
  plan                 text,
  status               text not null default 'none' check (status in ('none', 'active', 'past_due', 'cancelled')),
  seats_billed         integer,
  current_period_end   timestamptz,
  updated_at           timestamptz not null default now()
);

create table billing_invoices (
  id                uuid primary key,
  tenant_id         uuid not null references tenants (id),
  provider_event_id text not null,
  description       text not null default '',
  amount_cents      bigint not null check (amount_cents >= 0),
  status            text not null default 'paid',
  created_at        timestamptz not null default now(),
  unique (tenant_id, id),
  unique (tenant_id, provider_event_id)
);

do $$
declare t text;
begin
  foreach t in array array['billing_accounts', 'billing_invoices'] loop
    execute format('alter table %I enable row level security', t);
    execute format('create policy tenant_isolation on %I using (tenant_id = cb_current_tenant()) with check (tenant_id = cb_current_tenant())', t);
    execute format('grant select, insert, update, delete on %I to ${app_role}', t);
  end loop;
end $$;
