/* Subscription and invoices (ADR 0034, ADR 0049). Types come from the API's OpenAPI document. */
import type { Schema } from '@company-brain/api-client';

import { makeCall, preview } from './api-call';

const call = makeCall('/api/v1/billing');

export type PlanInfo = Schema<'PlanInfo'>;
export type BillingInvoice = Schema<'BillingInvoice'>;
export type BillingContact = Schema<'BillingContact'>;
export type BillingStatus = Schema<'BillingStatus'>;
export type CheckoutResult = Schema<'CheckoutResult'>;
export type BillingInterval = 'month' | 'year';

export const getBilling = () => preview<BillingStatus | null>(null, () => call<BillingStatus>('GET', ''));

/** Paystack or Stripe: returns the provider's page to pay on. The stand-in changes the plan at once (url null). */
export const checkout = (plan: string, seats: number, interval: BillingInterval) => call<CheckoutResult>('POST', '/checkout', { plan, seats, interval });
export const changeSeats = (seats: number) => call<BillingStatus>('POST', '/seats', { seats });
export const manageLink = () => call<{ url: string }>('POST', '/manage', {});
export const saveContact = (c: BillingContact) => call<BillingStatus>('PUT', '/contact', c);
/** Stops renewal; the paid period keeps working. */
export const cancelSubscription = () => call<BillingStatus>('POST', '/cancel', {});

export const PROVIDER_NAME: Record<string, string> = { paystack: 'Paystack', stripe: 'Stripe', rest: 'the payment provider' };
