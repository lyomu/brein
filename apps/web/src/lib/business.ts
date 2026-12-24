/* Procurement and customers. Shapes come from services/api business. */
import type { Schema } from '@company-brain/api-client';

import { asList, makeCall, preview } from './api-call';

const biz = makeCall('/api/v1/business');
const list = <T>(path: string) => preview<T[]>([], async () => asList<T>(await biz('GET', path)));

export type CostCentre = Schema<'CostCentre'>;
export type Vendor = Schema<'Vendor'>;
export type PurchaseOrder = Schema<'PurchaseOrder'>;
export type Invoice = Schema<'Invoice'>;
export type Lead = Schema<'Lead'>;
export type Customer = Schema<'Customer'>;
export type Opportunity = Schema<'Opportunity'>;
export type Contract = Schema<'Contract'>;
export type OnboardingItem = Schema<'OnboardingItem'>;
export type Contact = Schema<'Contact'>;
export type HistoryItem = Schema<'HistoryItem'>;
export type FollowUps = Schema<'FollowUps'>;
export type Spending = Schema<'Summary'>;
type Body = Record<string, unknown>;

// ---- Procurement
export const costCentres = () => list<CostCentre>('/cost-centres');
export const addCostCentre = (b: Body) => biz('POST', '/cost-centres', b);
export const updateCostCentre = (id: string, b: Body) => biz('PUT', `/cost-centres/${id}`, b);
export const vendors = () => list<Vendor>('/vendors');
export const addVendor = (b: Body) => biz('POST', '/vendors', b);
export const updateVendor = (id: string, b: Body) => biz('PUT', `/vendors/${id}`, b);
export const setVendorStatus = (id: string, status: string) => biz('PATCH', `/vendors/${id}`, { status });
export const orders = () => list<PurchaseOrder>('/orders');
export const requestOrder = (b: Body) => biz('POST', '/orders', b);
export const decideOrder = (id: string, approve: boolean, note?: string) => biz('POST', `/orders/${id}/decision`, { approve, note });
export const setOrderStatus = (id: string, status: string) => biz('PATCH', `/orders/${id}`, { status });
export const invoices = () => list<Invoice>('/invoices');
export const addInvoice = (b: Body) => biz('POST', '/invoices', b);
export const updateInvoice = (id: string, b: Body) => biz('PUT', `/invoices/${id}`, b);
export const setInvoiceStatus = (id: string, status: string, note?: string) => biz('PATCH', `/invoices/${id}`, { status, note });
export const spending = (year: number) => preview<Spending | null>(null, () => biz<Spending>('GET', `/spending?year=${year}`));
export const exportUrl = (what: 'orders' | 'invoices' | 'spending', year?: number) => `/api/v1/business/exports/${what}${year ? `?year=${year}` : ''}`;

// ---- Customers
export const crmOwners = () => list<Schema<'Owner'>>('/crm/owners');
export const leads = () => list<Lead>('/crm/leads');
export const addLead = (b: Body) => biz('POST', '/crm/leads', b);
export const updateLead = (id: string, b: Body) => biz('PUT', `/crm/leads/${id}`, b);
export const setLeadStatus = (id: string, status: string) => biz('PATCH', `/crm/leads/${id}`, { status });
export const convertLead = (id: string) => biz<Customer>('POST', `/crm/leads/${id}/convert`, {});
export const customers = () => list<Customer>('/crm/customers');
export const customer = (id: string) => preview<Customer | null>(null, () => biz<Customer>('GET', `/crm/customers/${id}`));
export const addCustomer = (b: Body) => biz<Customer>('POST', '/crm/customers', b);
export const updateCustomer = (id: string, b: Body) => biz('PUT', `/crm/customers/${id}`, b);
export const opportunities = () => list<Opportunity>('/crm/opportunities');
export const addOpportunity = (b: Body) => biz('POST', '/crm/opportunities', b);
export const updateOpportunity = (id: string, b: Body) => biz('PUT', `/crm/opportunities/${id}`, b);
export const setStage = (id: string, status: string) => biz('PATCH', `/crm/opportunities/${id}`, { status });
export const contracts = () => list<Contract>('/crm/contracts');
export const addContract = (b: Body) => biz('POST', '/crm/contracts', b);
export const updateContract = (id: string, b: Body) => biz('PUT', `/crm/contracts/${id}`, b);
export const setContract = (id: string, b: { status: 'active' | 'terminated'; startsOn?: string | null; endsOn?: string | null }) => biz('PATCH', `/crm/contracts/${id}`, b);

const at = (customerId: string, rest: string) => `/crm/customers/${customerId}/${rest}`;
export const onboarding = (id: string) => list<OnboardingItem>(at(id, 'onboarding'));
export const addOnboarding = (id: string, title: string) => biz('POST', at(id, 'onboarding'), { title });
export const deleteOnboarding = (id: string, item: string) => biz('DELETE', at(id, `onboarding/${item}`));
export const tickOnboarding = (item: string, done: boolean) => biz('PATCH', `/crm/onboarding/${item}`, { done });
export const contacts = (id: string) => list<Contact>(at(id, 'contacts'));
export const saveContact = (id: string, contact: string | null, b: Body) => (contact ? biz('PUT', at(id, `contacts/${contact}`), b) : biz('POST', at(id, 'contacts'), b));
export const deleteContact = (id: string, contact: string) => biz('DELETE', at(id, `contacts/${contact}`));
export const history = (id: string) => list<HistoryItem>(at(id, 'history'));
export const addHistory = (id: string, b: Body) => biz('POST', at(id, 'history'), b);
export const deleteHistory = (id: string, item: string) => biz('DELETE', at(id, `history/${item}`));
export const followUps = (id: string) => preview<FollowUps>({ items: [], hidden: 0 }, () => biz<FollowUps>('GET', at(id, 'follow-ups')));
export const addFollowUp = (id: string, b: Body) => biz('POST', at(id, 'follow-ups'), b);
