/* Procurement and CRM. Shapes mirror services/api business. */
import { asList, makeCall, preview } from './api-call';

const biz = makeCall('/api/v1/business');

export interface CostCentre { id: string; code: string; name: string; ownerName: string; active: boolean }
export interface Vendor { id: string; name: string; contactEmail: string; status: 'active' | 'blocked'; notes: string }
export interface PurchaseOrder { id: string; number: number; vendorName: string; costCentreName: string; description: string; amountCents: number; status: string; requesterName: string; decisionNote: string; invoicedCents: number; canDecide: boolean }
export interface Invoice { id: string; vendorName: string; poNumber: number | null; number: string; amountCents: number; dueOn: string | null; status: string; overOrder: boolean }
export interface Lead { id: string; name: string; company: string; email: string; source: string; status: string; ownerName: string; customerId: string | null }
export interface Customer { id: string; name: string; website: string; ownerName: string; openOpportunities: number; wonCents: number; onboardingDone: number; onboardingTotal: number }
export interface Opportunity { id: string; customerId: string; customerName: string; name: string; amountCents: number; stage: string; expectedClose: string | null; ownerName: string }
export interface Contract { id: string; customerName: string; title: string; valueCents: number; startsOn: string | null; endsOn: string | null; status: string }
export interface OnboardingItem { id: string; customerId: string; title: string; done: boolean }
export interface Pipeline { prospectingCents: number; proposalCents: number; negotiationCents: number; wonCents: number; lostCents: number }

const list = <T>(path: string) => preview<T[]>([], async () => asList<T>(await biz('GET', path)));

export const costCentres = () => list<CostCentre>('/cost-centres');
export const vendors = () => list<Vendor>('/vendors');
export const orders = () => list<PurchaseOrder>('/orders');
export const invoices = () => list<Invoice>('/invoices');
export const addVendor = (name: string) => biz('POST', '/vendors', { name });
export const addCostCentre = (b: { code: string; name: string; ownerId: string }) => biz('POST', '/cost-centres', b);
export const requestOrder = (b: { vendorId: string; costCentreId: string; description: string; amountCents: number }) => biz('POST', '/orders', b);
export const decideOrder = (id: string, approve: boolean) => biz('POST', `/orders/${id}/decision`, { approve });
export const setOrderStatus = (id: string, status: string) => biz('PATCH', `/orders/${id}`, { status });
export const setInvoiceStatus = (id: string, status: string) => biz('PATCH', `/invoices/${id}`, { status });

export const leads = () => list<Lead>('/crm/leads');
export const customers = () => list<Customer>('/crm/customers');
export const opportunities = () => list<Opportunity>('/crm/opportunities');
export const contracts = () => list<Contract>('/crm/contracts');
export const onboarding = (customerId: string) => list<OnboardingItem>(`/crm/customers/${customerId}/onboarding`);
export const pipeline = () => preview<Pipeline | null>(null, async () => (await biz<Pipeline>('GET', '/crm/pipeline')) ?? null);
export const addLead = (b: { name: string; company?: string; email?: string; source?: string }) => biz('POST', '/crm/leads', b);
export const setLeadStatus = (id: string, status: string) => biz('PATCH', `/crm/leads/${id}`, { status });
export const convertLead = (id: string) => biz('POST', `/crm/leads/${id}/convert`, {});
export const addOpportunity = (b: { customerId: string; name: string; amountCents: number }) => biz('POST', '/crm/opportunities', b);
export const setStage = (id: string, status: string) => biz('PATCH', `/crm/opportunities/${id}`, { status });
export const tickOnboarding = (id: string, done: boolean) => biz('PATCH', `/crm/onboarding/${id}`, { done });
