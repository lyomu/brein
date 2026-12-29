/* Procurement and customers. Shapes come from services/api business. */
import type { Schema } from '@company-brain/api-client';

import { asList, makeCall, preview } from './api-call';
import { apiUrl } from '@/lib/company';

const biz = makeCall('/api/v1/business');
const list = <T>(path: string) => preview<T[]>([], async () => asList<T>(await biz('GET', path)));

export type CostCentre = Schema<'CostCentre'>;
export type Vendor = Schema<'Vendor'>;
export type PurchaseOrder = Schema<'PurchaseOrder'>;
export type Invoice = Schema<'Invoice'>;
export type OrderLine = Schema<'OrderLine'>;
export type InvoiceLine = Schema<'InvoiceLine'>;
export type CrmInvoice = Schema<'CrmInvoice'>;
export type CrmInvoiceSummary = Schema<'CrmInvoiceSummary'>;
export type LeadDetail = Schema<'LeadDetail'>;
export type Lead = Schema<'Lead'>;
export type Customer = Schema<'Customer'>;
export type Opportunity = Schema<'Opportunity'>;
export type Contract = Schema<'Contract'>;
export type OnboardingItem = Schema<'OnboardingItem'>;
export type Contact = Schema<'CrmContact'>;
export type HistoryItem = Schema<'HistoryItem'>;
export type FollowUps = Schema<'FollowUps'>;
export type Product = Schema<'Product'>;
export type Quote = Schema<'Quote'>;
export type QuoteSummary = Schema<'QuoteSummary'>;
export type QuoteLine = Schema<'QuoteLine'>;
export type ImportResult = Schema<'ImportResult'>;
export type Pipeline = Schema<'Pipeline'>;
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
export const order = (id: string) => preview<PurchaseOrder | null>(null, () => biz<PurchaseOrder>('GET', `/orders/${id}`));
export const updateOrder = (id: string, b: Body) => biz<PurchaseOrder>('PUT', `/orders/${id}`, b);
/** quantity: how many more of each line arrived now. */
export const receiveOrder = (id: string, lines: { lineId: string; quantity: number }[]) => biz<PurchaseOrder>('POST', `/orders/${id}/receive`, { lines });
export const cancelOrder = (id: string, note?: string) => biz<PurchaseOrder>('POST', `/orders/${id}/cancel`, { note: note ?? null });
export const orderAssets = (id: string) => list<Schema<'Asset'>>(`/orders/${id}/assets`);
export const addOrderAssets = (id: string, b: { count: number; name: string; category?: string }) => biz('POST', `/orders/${id}/assets`, b);
export const invoices = () => list<Invoice>('/invoices');
export const addInvoice = (b: Body) => biz('POST', '/invoices', b);
export const updateInvoice = (id: string, b: Body) => biz('PUT', `/invoices/${id}`, b);
export const setInvoiceStatus = (id: string, status: string, note?: string) => biz('PATCH', `/invoices/${id}`, { status, note });
export const invoice = (id: string) => preview<Invoice | null>(null, () => biz<Invoice>('GET', `/invoices/${id}`));
export const payInvoice = (id: string, b: { paidOn: string | null; paymentMethod: string; paymentReference: string }) => biz<Invoice>('PATCH', `/invoices/${id}`, { status: 'paid', ...b });
export const spending = (year: number) => preview<Spending | null>(null, () => biz<Spending>('GET', `/spending?year=${year}`));
export const exportUrl = (what: 'orders' | 'invoices' | 'spending', year?: number) => apiUrl(`/api/v1/business/exports/${what}${year ? `?year=${year}` : ''}`);
/** Invoices received and expenses paid between two days), as one CSV for accounting tools. */
export const ledgerUrl = (from: string, to: string) => apiUrl(`/api/v1/business/exports/ledger?from=${from}&to=${to}`);

// ---- Customers
export const crmOwners = () => list<Schema<'Owner'>>('/crm/owners');
export const leads = () => list<Lead>('/crm/leads');
export const addLead = (b: Body) => biz('POST', '/crm/leads', b);
export const updateLead = (id: string, b: Body) => biz('PUT', `/crm/leads/${id}`, b);
export const setLeadStatus = (id: string, status: string) => biz('PATCH', `/crm/leads/${id}`, { status });
export const convertLead = (id: string, b: { customerId?: string | null; opportunity?: { name: string; amountCents: number; expectedClose: string | null } | null } = {}) =>
  biz<Customer>('POST', `/crm/leads/${id}/convert`, b);
export const deleteLead = (id: string) => biz('DELETE', `/crm/leads/${id}`);
export const customers = (archived = false) => list<Customer>(`/crm/customers${archived ? '?archived=true' : ''}`);
export const archiveCustomer = (id: string, archived: boolean) => biz<Customer>('POST', `/crm/customers/${id}/${archived ? 'archive' : 'restore'}`);
export const customer = (id: string) => preview<Customer | null>(null, () => biz<Customer>('GET', `/crm/customers/${id}`));
export const addCustomer = (b: Body) => biz<Customer>('POST', '/crm/customers', b);
export const updateCustomer = (id: string, b: Body) => biz('PUT', `/crm/customers/${id}`, b);
export const opportunities = () => list<Opportunity>('/crm/opportunities');
export const addOpportunity = (b: Body) => biz('POST', '/crm/opportunities', b);
export const updateOpportunity = (id: string, b: Body) => biz('PUT', `/crm/opportunities/${id}`, b);
export const setStage = (id: string, status: string, reason?: string) => biz('PATCH', `/crm/opportunities/${id}`, { status, reason: reason ?? null });
export const deleteOpportunity = (id: string) => biz('DELETE', `/crm/opportunities/${id}`);
export const pipeline = () => preview<Pipeline | null>(null, () => biz<Pipeline>('GET', '/crm/pipeline'));
export const contracts = () => list<Contract>('/crm/contracts');
export const addContract = (b: Body) => biz('POST', '/crm/contracts', b);
export const updateContract = (id: string, b: Body) => biz('PUT', `/crm/contracts/${id}`, b);
export const deleteContract = (id: string) => biz('DELETE', `/crm/contracts/${id}`);
export const contract = (id: string) => preview<Contract | null>(null, () => biz<Contract>('GET', `/crm/contracts/${id}`));
export const renewContract = (id: string) => biz<Contract>('POST', `/crm/contracts/${id}/renew`);
export const lead = (id: string) => preview<LeadDetail | null>(null, () => biz<LeadDetail>('GET', `/crm/leads/${id}`));
export const opportunity = (id: string) => preview<Opportunity | null>(null, () => biz<Opportunity>('GET', `/crm/opportunities/${id}`));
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

// ---- Products and quotes
export const products = () => list<Product>('/crm/products');
export const saveProduct = (id: string | null, b: Body) => (id ? biz('PUT', `/crm/products/${id}`, b) : biz('POST', '/crm/products', b));
export const deleteProduct = (id: string) => biz('DELETE', `/crm/products/${id}`);
export const quotes = (filter: { opportunityId?: string; customerId?: string } = {}) =>
  list<QuoteSummary>(`/crm/quotes${filter.opportunityId ? `?opportunityId=${filter.opportunityId}` : filter.customerId ? `?customerId=${filter.customerId}` : ''}`);
export const quote = (id: string) => preview<Quote | null>(null, () => biz<Quote>('GET', `/crm/quotes/${id}`));
export const createQuote = (opportunityId: string) => biz<Quote>('POST', `/crm/opportunities/${opportunityId}/quotes`);
export const updateQuote = (id: string, b: Body) => biz<Quote>('PUT', `/crm/quotes/${id}`, b);
export const sendQuote = (id: string) => biz<Quote>('POST', `/crm/quotes/${id}/send`);
export const acceptQuote = (id: string, markWon: boolean) => biz<Quote>('POST', `/crm/quotes/${id}/accept`, { markWon });
export const declineQuote = (id: string) => biz<Quote>('POST', `/crm/quotes/${id}/decline`);
export const reviseQuote = (id: string) => biz<Quote>('POST', `/crm/quotes/${id}/revise`);
export const deleteQuote = (id: string) => biz('DELETE', `/crm/quotes/${id}`);

/** A line's money, worked out as the API does: per line, rounded half up to the cent. */
export function lineMoney(quantity: number, unitPriceCents: number, discountBp: number) {
  // Quantities have at most two decimals: working in hundredths keeps halves exact, so Math.round rounds them up as the API does.
  const gross = Math.round((Math.round(quantity * 100) * unitPriceCents) / 100);
  const discount = Math.round((gross * discountBp) / 10_000);
  return { gross, discount, total: gross - discount };
}

/** A quote's totals from its lines and tax rate), matching the API. */
export function quoteTotals(lines: { quantity: number; unitPriceCents: number; discountBp: number }[], taxRateBp: number) {
  let subtotal = 0;
  let discount = 0;
  for (const l of lines) {
    const m = lineMoney(l.quantity, l.unitPriceCents, l.discountBp);
    subtotal += m.gross;
    discount += m.discount;
  }
  const net = subtotal - discount;
  const tax = Math.round((net * taxRateBp) / 10_000);
  return { subtotal, discount, tax, total: net + tax };
}

// ---- Invoices to customers
export const crmInvoices = (filter: { customerId?: string; opportunityId?: string } = {}) =>
  list<CrmInvoiceSummary>(`/crm/invoices${filter.customerId ? `?customerId=${filter.customerId}` : filter.opportunityId ? `?opportunityId=${filter.opportunityId}` : ''}`);
export const crmInvoice = (id: string) => preview<CrmInvoice | null>(null, () => biz<CrmInvoice>('GET', `/crm/invoices/${id}`));
/** A draft from an accepted quote (its lines), a contract (one line for its value), or blank for a customer. */
export const createCrmInvoice = (from: { customerId?: string; quoteId?: string; contractId?: string }) => biz<CrmInvoice>('POST', '/crm/invoices', from);
export const updateCrmInvoice = (id: string, b: Body) => biz<CrmInvoice>('PUT', `/crm/invoices/${id}`, b);
export const issueCrmInvoice = (id: string) => biz<CrmInvoice>('POST', `/crm/invoices/${id}/issue`);
export const payCrmInvoice = (id: string, b: { paidOn: string | null; reference: string }) => biz<CrmInvoice>('POST', `/crm/invoices/${id}/pay`, b);
export const voidCrmInvoice = (id: string) => biz<CrmInvoice>('POST', `/crm/invoices/${id}/void`);
export const deleteCrmInvoice = (id: string) => biz('DELETE', `/crm/invoices/${id}`);
export const crmInvoiceHref = (id: string) => `/operations/crm/invoices/${id}`;

// ---- Import and export
export type CrmImportKind = 'leads' | 'customers' | 'contacts';
export const importCrm = (kind: CrmImportKind, csv: string, save: boolean) => biz<ImportResult>('POST', `/crm/import/${kind}`, { csv, save });
export const crmExportUrl = (what: 'leads' | 'customers' | 'contacts' | 'opportunities' | 'contracts' | 'products' | 'quotes') => apiUrl(`/api/v1/business/crm/exports/${what}`);

// ---- document numbering (ADR 0047) ----------------------------------------------------------------------------

export type DocumentFormat = Schema<'DocumentFormat'>;
export const documentFormats = () => preview<DocumentFormat[]>([], () => biz<DocumentFormat[]>('GET', '/document-numbering'));
export const saveDocumentFormat = (docType: DocumentFormat['docType'], b: { format: string; reset: DocumentFormat['reset']; nextValue?: number | null }) =>
  biz<DocumentFormat>('PUT', `/document-numbering/${docType}`, b);

/** What a format gives for a value and date), as the server renders it: {YYYY} {YY} {MM} {SEQ} {SEQ:n}. */
export function renderNumber(format: string, value: number, on: Date = new Date()): string {
  const yyyy = String(on.getFullYear());
  return format
    .replaceAll('{YYYY}', yyyy)
    .replaceAll('{YY}', yyyy.slice(2))
    .replaceAll('{MM}', String(on.getMonth() + 1).padStart(2, '0'))
    .replace(/\{SEQ(?::(\d))?\}/g, (_m, pad: string | undefined) => String(value).padStart(pad ? Number(pad) : 0, '0'));
}


// ---- Client documents from company templates (ADR 0055). Hand-written until the API client is regenerated.
export interface DocumentTemplate {
  id: string;
  name: string;
  description: string;
  body: string;
  makesContract: boolean;
  setsResponseTargets: boolean;
  version: number;
  /** Every {{field}} in the text, as keys such as service_credits. */
  fields: string[];
  archived: boolean;
  updatedByName: string;
  updatedAt: string;
}
export interface ResponseTargetSet {
  id: string;
  contractId: string;
  documentId: string | null;
  firstResponseMinutes: number;
  resolutionMinutes: number | null;
  firstResponse: string;
  resolution: string | null;
  supportHours: string;
  startsOn: string;
  endsOn: string | null;
  status: 'draft' | 'active' | 'ended';
}
export interface ClientDocument {
  id: string;
  customerId: string;
  templateId: string | null;
  templateName: string | null;
  title: string;
  body: string;
  contractId: string | null;
  contractStatus: string | null;
  createdByName: string;
  createdAt: string;
  canDelete: boolean;
  targets: ResponseTargetSet | null;
}
export interface DocumentDraft { title: string; body: string; missing: string[] }
export interface TargetsInput { firstResponse: string; resolution?: string | null; supportHours: string; timeZone: string; startsOn: string; endsOn?: string | null }
export interface DocumentInput { templateId: string; title?: string | null; fields: Record<string, string>; targets?: TargetsInput | null }
export interface TemplateInput { name: string; description?: string | null; body: string; makesContract: boolean; setsResponseTargets: boolean; version?: number | null }

/** Fields that fill themselves in, and those a template that sets response targets fills from them. */
export const STANDARD_FIELDS = ['client', 'company', 'contact', 'today'];
export const TARGET_FIELDS = ['first_response', 'resolution', 'support_hours', 'starts_on', 'ends_on'];
/** The fields a person fills for this template. */
export const ownFields = (t: DocumentTemplate) => t.fields.filter((f) => !STANDARD_FIELDS.includes(f) && !(t.setsResponseTargets && TARGET_FIELDS.includes(f)));
export const fieldLabel = (f: string) => f.charAt(0).toUpperCase() + f.slice(1).replace(/_/g, ' ');

export const documentTemplates = (archived = false) => list<DocumentTemplate>(`/crm/document-templates${archived ? '?archived=true' : ''}`);
export const addDocumentTemplate = (b: TemplateInput) => biz<DocumentTemplate>('POST', '/crm/document-templates', b);
export const updateDocumentTemplate = (id: string, b: TemplateInput) => biz<DocumentTemplate>('PUT', `/crm/document-templates/${id}`, b);
export const archiveDocumentTemplate = (id: string, archived: boolean) => biz<DocumentTemplate>('POST', `/crm/document-templates/${id}/archive`, { archived });
export const clientDocuments = (customerId: string) => list<ClientDocument>(`/crm/customers/${customerId}/documents`);
export const previewClientDocument = (customerId: string, b: DocumentInput) => biz<DocumentDraft>('POST', `/crm/customers/${customerId}/documents`, { ...b, save: false });
export const addClientDocument = (customerId: string, b: DocumentInput) => biz<ClientDocument>('POST', `/crm/customers/${customerId}/documents`, b);
export const deleteClientDocument = (id: string) => biz('DELETE', `/crm/documents/${id}`);
export const responseTargets = (customerId: string) => list<ResponseTargetSet>(`/crm/customers/${customerId}/response-targets`);
