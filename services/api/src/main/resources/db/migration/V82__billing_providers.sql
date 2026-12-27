-- Real payment providers (ADR 0049, decision d-14): Paystack and Stripe behind the BillingProvider adapter.
-- The account remembers which provider holds the subscription, how often it renews and who the invoices go to.
-- Paystack's reusable card authorisation is stored sealed (SecretBox); Stripe keeps the card itself.

alter table billing_accounts
  add column provider             text check (provider in ('rest', 'paystack', 'stripe')),
  add column billing_interval     text not null default 'month' check (billing_interval in ('month', 'year')),
  add column cancel_at_period_end boolean not null default false,
  add column provider_plan_code   text,
  add column provider_token       text,
  add column provider_authorization_sealed text,
  add column billing_email        text check (billing_email is null or length(billing_email) between 3 and 320),
  add column billing_name         text check (billing_name is null or length(billing_name) between 1 and 200),
  add column billing_address      text check (billing_address is null or length(billing_address) <= 1000),
  add column billing_country      text check (billing_country is null or billing_country ~ '^[A-Z]{2}$'),
  add column tax_id               text check (tax_id is null or length(tax_id) between 1 and 60),
  add column card_summary         text check (card_summary is null or length(card_summary) <= 80),
  -- What the owner chose on a hosted checkout, until the provider confirms the payment.
  add column pending_plan         text,
  add column pending_seats        integer check (pending_seats is null or pending_seats > 0);

update billing_accounts set provider = 'rest' where provider_subscription_id is not null;

alter table billing_invoices
  add column currency            text not null default 'USD' check (currency ~ '^[A-Z]{3}$'),
  add column invoice_url         text check (invoice_url is null or invoice_url ~ '^https://'),
  add column period_end          timestamptz,
  add column provider            text;

-- A provider's event names its customer, subscription or plan, not our workspace. This finds the workspace for one, and
-- only that. Paystack's first events can arrive before its customer is known, so its per-workspace plan code counts too.
create function cb_billing_tenant(p_provider text, p_customer text, p_subscription text, p_plan text) returns uuid
language sql stable security definer set search_path = public as $$
  select tenant_id from billing_accounts
   where provider = p_provider
     and ((p_customer is not null and provider_customer_id = p_customer)
       or (p_subscription is not null and provider_subscription_id = p_subscription)
       or (p_plan is not null and provider_plan_code = p_plan))
   order by updated_at desc limit 1
$$;
revoke all on function cb_billing_tenant(text, text, text, text) from public;
grant execute on function cb_billing_tenant(text, text, text, text) to ${app_role};

-- Subscriptions set to end with their paid period, whose period is over: the hourly sweep closes them.
create function cb_billing_lapsed() returns setof uuid
language sql stable security definer set search_path = public as $$
  select tenant_id from billing_accounts where cancel_at_period_end and status <> 'cancelled' and current_period_end < now()
$$;
revoke all on function cb_billing_lapsed() from public;
grant execute on function cb_billing_lapsed() to ${app_role};
