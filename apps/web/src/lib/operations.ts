/* Workflows, service desk, people operations, assets and finance. Shapes mirror services/api automation and operations. */
import type { Schema } from '@company-brain/api-client';
import { apiUrl } from './company';

import { asList, makeCall, preview } from './api-call';

const ops = makeCall('/api/v1/operations');
const auto = makeCall('/api/v1/automation');

export interface Rule { id: string; name: string; enabled: boolean; trigger: string; conditions: Record<string, unknown>[]; actions: Record<string, unknown>[]; webhookToken: string | null }
export interface Run { id: string; ruleId: string; ruleName: string; trigger: string; status: string; log: string[]; startedAt: string }
export interface Approval { id: string; runId: string; title: string; ruleName: string; status: 'pending' | 'approved' | 'rejected'; comment: string }
export type FormField = Schema<'FormField'>;
export type Form = Schema<'Form'>;
export type DeskRequest = Schema<'Request'>;
export type RequestComment = Schema<'Comment'>;
export type RequestReport = Schema<'RequestReport'>;
export type LifecycleProcess = Schema<'Process'>;
export type LeaveType = Schema<'LeaveType'>;
export type Balance = Schema<'Balance'>;
export type Leave = Schema<'Leave'>;
export type Cycle = Schema<'Cycle'>;
export type Review = Schema<'Review'>;
export type OneOnOne = Schema<'OneOnOne'>;
export type Asset = Schema<'Asset'>;
export type AssetDetail = Schema<'AssetDetail'>;
export type Licence = Schema<'Licence'>;
export type SeatHolder = Schema<'SeatHolder'>;
export type LicenceDetail = Schema<'LicenceDetail'>;
export type Equipment = Schema<'Equipment'>;
export type AssetImportResult = Schema<'AssetImportResult'>;
export type Budget = Schema<'Budget'>;
export type Expense = Schema<'Expense'>;
export type DeskTimelineEntry = Schema<'DeskTimelineEntry'>;
export type DeskQueueCounts = Schema<'DeskQueueCounts'>;
export type OperationsFeatures = Schema<'OperationsFeatures'>;
export type TeamLeaveEntry = Schema<'TeamLeaveEntry'>;
export type TeamBalance = Schema<'TeamBalance'>;
export type ReviewQuestion = Schema<'ReviewQuestion'>;
export type TalkingPoint = Schema<'TalkingPoint'>;
export type ExpenseDetail = Schema<'ExpenseDetail'>;
export type ExpenseLine = Schema<'ExpenseLine'>;
export type BudgetDetail = Schema<'BudgetDetail'>;
export type FinanceSettings = Schema<'FinanceSettings'>;
export type FxRate = Schema<'FxRate'>;
export type FxRateOverride = Schema<'FxRateOverride'>;
export type ApprovalTier = Schema<'ApprovalTier'>;
export type ApprovalStep = Schema<'ApprovalStep'>;
export type ApprovalItem = Schema<'ApprovalItem'>;
export type OperationsHome = Schema<'OperationsHome'>;
export type QueueView = 'all' | 'mine' | 'unassigned' | 'open' | 'overdue' | 'done';
type Body = Record<string, unknown>;

const list = <T>(path: string, api = ops) => preview<T[]>([], async () => asList<T>(await api('GET', path)));

export const listRules = () => list<Rule>('/rules', auto);
export const listRuns = () => list<Run>('/runs', auto);
export const listApprovals = () => list<Approval>('/approvals', auto);
export const createRule = (b: Record<string, unknown>) => auto<Rule>('POST', '/rules', b);
export const setRuleEnabled = (id: string, enabled: boolean) => auto<Rule>('PATCH', `/rules/${id}`, { enabled });
export const decideApproval = (id: string, approve: boolean) => auto<Approval>('POST', `/approvals/${id}`, { approve });

// ---- Requests
export const listForms = () => list<Form>('/forms');
export const saveForm = (id: string | null, b: Body) => (id ? ops<Form>('PUT', `/forms/${id}`, b) : ops<Form>('POST', '/forms', b));
export const submitForm = (id: string, data: Record<string, string>, priority?: string) => ops<DeskRequest>('POST', `/forms/${id}/submit`, { data, priority });
export const myRequests = () => list<DeskRequest>('/requests/mine');
export const queue = () => list<DeskRequest>('/requests/queue');
export interface QueueFilter { view?: QueueView; q?: string; formId?: string; priority?: string; assigneeId?: string }
export function queueQuery(f: QueueFilter) {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(f)) if (v) p.set(k, v);
  const s = p.toString();
  return s ? `?${s}` : '';
}
export const filteredQueue = (f: QueueFilter) => list<DeskRequest>(`/requests/queue${queueQuery(f)}`);
export const queueCounts = () => preview<DeskQueueCounts | null>(null, () => ops<DeskQueueCounts>('GET', '/requests/queue/counts'));
export const requestTimeline = (id: string) => list<DeskTimelineEntry>(`/requests/${id}/timeline`);
export const addRequestReply = (id: string, body: string, internal: boolean) => ops('POST', `/requests/${id}/comments`, { body, internal });
export const draftRequestReply = (id: string, instruction?: string) => ops<{ text: string }>('POST', `/requests/${id}/draft-reply`, { instruction: instruction || null });
export const operationsFeatures = () => preview<OperationsFeatures>({ ai: false }, () => ops<OperationsFeatures>('GET', '/features'));
export const getRequest = (id: string) => preview<DeskRequest | null>(null, () => ops<DeskRequest>('GET', `/requests/${id}`));
export const updateRequest = (id: string, b: { status?: string; assigneeId?: string; priority?: string; unassign?: boolean }) => ops<DeskRequest>('PATCH', `/requests/${id}`, b);
export const requestComments = (id: string) => list<RequestComment>(`/requests/${id}/comments`);
export const addRequestComment = (id: string, body: string) => ops('POST', `/requests/${id}/comments`, { body });
export const requestReport = (days: number) => preview<RequestReport | null>(null, () => ops<RequestReport>('GET', `/requests/report?days=${days}`));

// ---- People
export const processes = () => list<LifecycleProcess>('/lifecycle');
export const startProcess = (b: Body) => ops('POST', '/lifecycle', b);
export const tickItem = (id: string, done: boolean) => ops<LifecycleProcess>('PUT', `/lifecycle/items/${id}`, { done });
export const addItem = (processId: string, b: Body) => ops('POST', `/lifecycle/${processId}/items`, b);
export const deleteItem = (id: string) => ops('DELETE', `/lifecycle/items/${id}`);
export const leaveTypes = () => list<LeaveType>('/leave/types');
export const saveLeaveType = (id: string | null, b: Body) => (id ? ops('PUT', `/leave/types/${id}`, b) : ops('POST', '/leave/types', b));
export const balances = () => list<Balance>('/leave/balances');
export const leaveRequests = () => list<Leave>('/leave');
export const whosOut = (from: string, to: string) => list<TeamLeaveEntry>(`/leave/calendar?from=${from}&to=${to}`);
export const teamBalances = (year?: number) => list<TeamBalance>(`/leave/balances/team${year ? `?year=${year}` : ''}`);
export const requestLeave = (b: Body) => ops<Leave>('POST', '/leave', b);
export const decideLeave = (id: string, approve: boolean, note?: string) => ops<Leave>('POST', `/leave/${id}/decision`, { approve, note });
export const cancelLeave = (id: string) => ops<Leave>('POST', `/leave/${id}/cancel`, {});
export const reviews = () => list<Review>('/reviews');
export const submitReview = (id: string, b: { rating?: number | null; notes?: string; answers?: Record<string, string> }) => ops('POST', `/reviews/${id}`, b);
export const saveReviewDraft = (id: string, b: { rating?: number | null; notes?: string; answers?: Record<string, string> }) => ops<Review>('PATCH', `/reviews/${id}`, b);
export const cycles = () => list<Cycle>('/reviews/cycles');
export const startCycle = (b: Body) => ops('POST', '/reviews/cycles', b);
export const closeCycle = (id: string) => ops('POST', `/reviews/cycles/${id}/close`, {});
export const oneOnOnes = () => list<OneOnOne>('/one-on-ones');
export const scheduleOneOnOne = (b: Body) => ops<OneOnOne>('POST', '/one-on-ones', b);
export const updateOneOnOne = (id: string, b: { agenda?: string; notes?: string }) => ops<OneOnOne>('PATCH', `/one-on-ones/${id}`, b);
export const getOneOnOne = (id: string) => preview<OneOnOne | null>(null, () => ops<OneOnOne>('GET', `/one-on-ones/${id}`));
export const addPoint = (id: string, body: string) => ops<OneOnOne>('POST', `/one-on-ones/${id}/points`, { body });
export const updatePoint = (id: string, pointId: string, b: { done?: boolean; body?: string }) => ops<OneOnOne>('PATCH', `/one-on-ones/${id}/points/${pointId}`, b);
export const deletePoint = (id: string, pointId: string) => ops<OneOnOne>('DELETE', `/one-on-ones/${id}/points/${pointId}`);
export const savePrivateNote = (id: string, body: string) => ops<OneOnOne>('PUT', `/one-on-ones/${id}/private-note`, { body });

// ---- Assets and licences
export const assets = () => list<Asset>('/assets');
export const getAsset = (id: string) => preview<AssetDetail | null>(null, () => ops<AssetDetail>('GET', `/assets/${id}`));
export const addAsset = (b: Body) => ops('POST', '/assets', b);
export const updateAsset = (id: string, b: Body) => ops('PUT', `/assets/${id}/details`, b);
export const placeAsset = (id: string, b: { personId?: string; teamId?: string; status?: string }) => ops('PUT', `/assets/${id}`, b);
export const nextAssetTag = () => preview<{ tag: string }>({ tag: 'AST-0001' }, () => ops<{ tag: string }>('GET', '/assets/next-tag'));
export const setAssetCondition = (id: string, condition: string, note?: string) => ops<Asset>('PUT', `/assets/${id}/condition`, { condition, note });
export const importAssets = (csv: string, check: boolean) => ops<AssetImportResult>('POST', '/assets/import', { csv, check });
export const assetImportTemplateUrl = () => apiUrl('/api/v1/operations/assets/import/template');
export const equipment = (personId: string) => preview<Equipment | null>(null, () => ops<Equipment>('GET', `/people/${personId}/equipment`));
export const returnEquipment = (personId: string, b: { assetIds?: string[]; licenceIds?: string[] } = {}) => ops<Equipment>('POST', `/people/${personId}/equipment/return`, b);
export const addMaintenance = (id: string, b: Body) => ops('POST', `/assets/${id}/maintenance`, b);
export const maintenanceDone = (id: string, item: string, b: Body) => ops('POST', `/assets/${id}/maintenance/${item}/done`, b);
export const cancelMaintenance = (id: string, item: string) => ops('DELETE', `/assets/${id}/maintenance/${item}`);
export const licences = () => list<Licence>('/licences');
export const saveLicence = (id: string | null, b: Body) => (id ? ops('PUT', `/licences/${id}`, b) : ops('POST', '/licences', b));
export const getLicence = (id: string) => preview<LicenceDetail | null>(null, () => ops<LicenceDetail>('GET', `/licences/${id}`));
export const deleteLicence = (id: string) => ops('DELETE', `/licences/${id}`);
export const seatHolders = (id: string) => list<SeatHolder>(`/licences/${id}/seats`);
export const giveSeat = (id: string, personId: string) => ops('POST', `/licences/${id}/seats`, { personId });
export const takeSeat = (id: string, personId: string) => ops('DELETE', `/licences/${id}/seats/${personId}`);

// ---- Budgets and expenses
export const budgets = () => list<Budget>('/budgets');
export const saveBudget = (id: string | null, b: Body) => (id ? ops('PUT', `/budgets/${id}`, b) : ops('POST', '/budgets', b));
export const expenses = () => list<Expense>('/expenses');
export const requestExpense = (b: Body) => ops<Expense>('POST', '/expenses', b);
export const decideExpense = (id: string, approve: boolean, note?: string) => ops<Expense>('POST', `/expenses/${id}/decision`, { approve, note });
/** paidOn: today when left out; reference: the bank or payroll reference. */
export const payExpense = (id: string, b: { paidOn?: string | null; reference?: string } = {}) => ops<Expense>('POST', `/expenses/${id}/paid`, b);
/** Changes a claim while it waits; its approvals start again. */
export const updateExpense = (id: string, b: Body) => ops<Expense>('PUT', `/expenses/${id}`, b);
/** Sends a declined claim again, changed, for a new decision. */
export const resubmitExpense = (id: string, b: Body) => ops<Expense>('POST', `/expenses/${id}/resubmit`, b);
export const withdrawExpense = (id: string) => ops<Expense>('POST', `/expenses/${id}/withdraw`);
export const expensesCsvUrl = () => apiUrl('/api/v1/operations/expenses/export');
export const getExpense = (id: string) => preview<ExpenseDetail | null>(null, () => ops<ExpenseDetail>('GET', `/expenses/${id}`));
export const getBudget = (id: string) => preview<BudgetDetail | null>(null, () => ops<BudgetDetail>('GET', `/budgets/${id}`));

// ---- Currencies, rates and approval limits
export const financeSettings = () => preview<FinanceSettings | null>(null, () => ops<FinanceSettings>('GET', '/finance/settings'));
export const setHomeCurrency = (currency: string) => ops<FinanceSettings>('PUT', '/finance/settings', { currency });
export const fxRates = () => list<FxRate>('/finance/rates');
export const rateOverrides = () => list<FxRateOverride>('/finance/rate-overrides');
export const addRateOverride = (b: { currency: string; rateToHome: number; fromDate?: string | null }) => ops<FxRateOverride[]>('POST', '/finance/rate-overrides', b);
export const deleteRateOverride = (id: string) => ops<FxRateOverride[]>('DELETE', `/finance/rate-overrides/${id}`);
export const approvalTiers = (kind: 'order' | 'expense') => list<ApprovalTier>(`/finance/approval-tiers/${kind}`);
export const saveApprovalTiers = (kind: 'order' | 'expense', tiers: ApprovalTier[]) => ops<ApprovalTier[]>('PUT', `/finance/approval-tiers/${kind}`, { tiers });

// ---- Landing and approvals
export const operationsHome = () => preview<OperationsHome | null>(null, () => ops<OperationsHome>('GET', '/home'));
export const approvalsInbox = () => list<ApprovalItem>('/approvals');

/** Who an approval step waits for, in words. */
export const APPROVER_LABEL: Record<string, string> = { owner: 'Owner', finance: 'Finance', manager: 'Manager' };
