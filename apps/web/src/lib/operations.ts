/* Workflows, service desk, people operations, assets and finance. Shapes mirror services/api automation and operations. */
import type { Schema } from '@company-brain/api-client';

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
export type Budget = Schema<'Budget'>;
export type Expense = Schema<'Expense'>;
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
export const requestLeave = (b: Body) => ops<Leave>('POST', '/leave', b);
export const decideLeave = (id: string, approve: boolean, note?: string) => ops<Leave>('POST', `/leave/${id}/decision`, { approve, note });
export const cancelLeave = (id: string) => ops<Leave>('POST', `/leave/${id}/cancel`, {});
export const reviews = () => list<Review>('/reviews');
export const submitReview = (id: string, b: { rating: number; notes: string }) => ops('POST', `/reviews/${id}`, b);
export const cycles = () => list<Cycle>('/reviews/cycles');
export const startCycle = (b: Body) => ops('POST', '/reviews/cycles', b);
export const closeCycle = (id: string) => ops('POST', `/reviews/cycles/${id}/close`, {});
export const oneOnOnes = () => list<OneOnOne>('/one-on-ones');
export const scheduleOneOnOne = (b: Body) => ops('POST', '/one-on-ones', b);
export const updateOneOnOne = (id: string, b: { agenda?: string; notes?: string }) => ops('PATCH', `/one-on-ones/${id}`, b);

// ---- Assets and licences
export const assets = () => list<Asset>('/assets');
export const getAsset = (id: string) => preview<AssetDetail | null>(null, () => ops<AssetDetail>('GET', `/assets/${id}`));
export const addAsset = (b: Body) => ops('POST', '/assets', b);
export const updateAsset = (id: string, b: Body) => ops('PUT', `/assets/${id}/details`, b);
export const placeAsset = (id: string, b: { personId?: string; status?: string }) => ops('PUT', `/assets/${id}`, b);
export const addMaintenance = (id: string, b: Body) => ops('POST', `/assets/${id}/maintenance`, b);
export const maintenanceDone = (id: string, item: string, b: Body) => ops('POST', `/assets/${id}/maintenance/${item}/done`, b);
export const cancelMaintenance = (id: string, item: string) => ops('DELETE', `/assets/${id}/maintenance/${item}`);
export const licences = () => list<Licence>('/licences');
export const saveLicence = (id: string | null, b: Body) => (id ? ops('PUT', `/licences/${id}`, b) : ops('POST', '/licences', b));
export const seatHolders = (id: string) => list<SeatHolder>(`/licences/${id}/seats`);
export const giveSeat = (id: string, personId: string) => ops('POST', `/licences/${id}/seats`, { personId });
export const takeSeat = (id: string, personId: string) => ops('DELETE', `/licences/${id}/seats/${personId}`);

// ---- Budgets and expenses
export const budgets = () => list<Budget>('/budgets');
export const saveBudget = (id: string | null, b: Body) => (id ? ops('PUT', `/budgets/${id}`, b) : ops('POST', '/budgets', b));
export const expenses = () => list<Expense>('/expenses');
export const requestExpense = (b: Body) => ops<Expense>('POST', '/expenses', b);
export const decideExpense = (id: string, approve: boolean, note?: string) => ops<Expense>('POST', `/expenses/${id}/decision`, { approve, note });
export const payExpense = (id: string) => ops<Expense>('POST', `/expenses/${id}/paid`, {});
export const EXPENSES_CSV = '/api/v1/operations/expenses/export';
