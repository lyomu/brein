/* Workflows, service desk, people operations, assets and finance. Shapes mirror services/api automation and operations. */
import { asList, makeCall, preview } from './api-call';

const ops = makeCall('/api/v1/operations');
const auto = makeCall('/api/v1/automation');

export interface Rule { id: string; name: string; enabled: boolean; trigger: string; conditions: Record<string, unknown>[]; actions: Record<string, unknown>[]; webhookToken: string | null }
export interface Run { id: string; ruleId: string; ruleName: string; trigger: string; status: string; log: string[]; startedAt: string }
export interface Approval { id: string; runId: string; title: string; ruleName: string; status: 'pending' | 'approved' | 'rejected'; comment: string }
export interface FormField { key: string; label: string; type: 'text' | 'number' | 'date' | 'select'; required: boolean; options: string[] }
export interface Form { id: string; name: string; category: string; description: string; fields: FormField[]; slaHours: number | null; published: boolean }
export interface DeskRequest { id: string; formName: string; title: string; requesterName: string; status: string; assigneeName: string | null; dueAt: string | null; overdue: boolean; escalated: boolean; canHandle: boolean; data: Record<string, string> }
export interface LifecycleItem { id: string; title: string; assigneeName: string | null; dueDate: string | null; done: boolean }
export interface LifecycleProcess { id: string; personName: string; kind: string; startDate: string; status: string; items: LifecycleItem[] }
export interface LeaveType { id: string; name: string; daysPerYear: number }
export interface Balance { typeId: string; type: string; allowed: number; used: number; remaining: number }
export interface Leave { id: string; personName: string; type: string; from: string; to: string; days: number; status: string; canDecide: boolean }
export interface Review { id: string; cycleName: string; revieweeName: string; reviewerName: string; rating: number | null; status: string }
export interface Asset { id: string; name: string; tag: string; status: string; assignedName: string | null }
export interface Licence { id: string; name: string; seats: number; seatsUsed: number; renewsOn: string | null }
export interface Budget { id: string; name: string; year: number; amountCents: number; ownerName: string; spentCents: number; pendingCents: number; remainingCents: number }
export interface Expense { id: string; requesterName: string; budgetName: string | null; amountCents: number; category: string; status: string; overBudget: boolean; canDecide: boolean }

const list = <T>(path: string, api = ops) => preview<T[]>([], async () => asList<T>(await api('GET', path)));

export const listRules = () => list<Rule>('/rules', auto);
export const listRuns = () => list<Run>('/runs', auto);
export const listApprovals = () => list<Approval>('/approvals', auto);
export const createRule = (b: Record<string, unknown>) => auto<Rule>('POST', '/rules', b);
export const setRuleEnabled = (id: string, enabled: boolean) => auto<Rule>('PATCH', `/rules/${id}`, { enabled });
export const decideApproval = (id: string, approve: boolean) => auto<Approval>('POST', `/approvals/${id}`, { approve });

export const listForms = () => list<Form>('/forms');
export const submitForm = (id: string, data: Record<string, string>) => ops<DeskRequest>('POST', `/forms/${id}/submit`, { data });
export const myRequests = () => list<DeskRequest>('/requests/mine');
export const queue = () => list<DeskRequest>('/requests/queue');
export const updateRequest = (id: string, b: { status?: string }) => ops<DeskRequest>('PATCH', `/requests/${id}`, b);

export const processes = () => list<LifecycleProcess>('/lifecycle');
export const tickItem = (id: string, done: boolean) => ops<LifecycleProcess>('PUT', `/lifecycle/items/${id}`, { done });
export const leaveTypes = () => list<LeaveType>('/leave/types');
export const balances = () => list<Balance>('/leave/balances');
export const leaveRequests = () => list<Leave>('/leave');
export const requestLeave = (b: { typeId: string; from: string; to: string; reason?: string }) => ops<Leave>('POST', '/leave', b);
export const decideLeave = (id: string, approve: boolean) => ops<Leave>('POST', `/leave/${id}/decision`, { approve });
export const reviews = () => list<Review>('/reviews');

export const assets = () => list<Asset>('/assets');
export const licences = () => list<Licence>('/licences');
export const budgets = () => list<Budget>('/budgets');
export const expenses = () => list<Expense>('/expenses');
export const requestExpense = (b: { budgetId?: string; amountCents: number; category: string; description?: string }) => ops<Expense>('POST', '/expenses', b);
export const decideExpense = (id: string, approve: boolean) => ops<Expense>('POST', `/expenses/${id}/decision`, { approve });

export const money = (cents: number) => (cents / 100).toLocaleString(undefined, { style: 'currency', currency: 'USD' });
