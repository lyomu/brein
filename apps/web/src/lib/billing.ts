/* Subscription and invoices. Shapes mirror services/api billing. */
import { makeCall, preview } from './api-call';

const call = makeCall('/api/v1/billing');

export interface PlanInfo { key: string; name: string; seatPriceCents: number; aiAllowanceCents: number; selfServe: boolean; summary: string }
export interface BillingInvoice { id: string; description: string; amountCents: number; status: string; createdAt: string }
export interface BillingStatus { configured: boolean; canManage: boolean; plan: string; status: 'none' | 'active' | 'past_due' | 'cancelled'; seatsBilled: number | null; seatsUsed: number; currentPeriodEnd: string | null; monthlyCents: number; plans: PlanInfo[]; invoices: BillingInvoice[]; paymentStage: 'none' | 'reminders' | 'read_only' | 'suspended'; paymentDay: number | null }

export const getBilling = () => preview<BillingStatus | null>(null, () => call<BillingStatus>('GET', ''));
export const subscribe = (plan: string, seats: number) => call<BillingStatus>('POST', '/subscribe', { plan, seats });
export const cancelSubscription = () => call<BillingStatus>('POST', '/cancel', {});
