/* The audit log: who did what, newest first, with names in place of ids (ADR 0033 update). */
import { client, unwrap } from './api';
import { asList, makeCall, preview } from './api-call';
import type { Schema } from '@company-brain/api-client';
import { apiUrl } from '@/lib/company';

const call = makeCall('/api/v1');

export type AuditEntry = Schema<'Entry'>;
export type AuditFilters = Schema<'AuditFilters'>;

export const PAGE = 50;

export interface AuditQuery {
  action?: string;
  actorId?: string;
  targetType?: string;
  from?: string;
  to?: string;
}

function params(q: AuditQuery) {
  const p = new URLSearchParams();
  if (q.action?.trim()) p.set('action', q.action.trim());
  if (q.actorId) p.set('actorId', q.actorId);
  if (q.targetType) p.set('targetType', q.targetType);
  if (q.from) p.set('from', q.from);
  if (q.to) p.set('to', q.to);
  return p;
}

export function listAudit(q: AuditQuery & { before?: string }): Promise<AuditEntry[]> {
  const p = params(q);
  p.set('limit', String(PAGE));
  if (q.before) p.set('before', q.before);
  return preview<AuditEntry[]>([], async () => asList<AuditEntry>(await call('GET', `/audit?${p}`)));
}

export function auditFilters(): Promise<AuditFilters> {
  return preview<AuditFilters>({ areas: [], targetTypes: [] }, () => unwrap(client.GET('/api/v1/audit/filters')));
}

/** The address of the CSV of the rows the filters select (the browser downloads it with the session cookie). */
export function auditExportUrl(q: AuditQuery) {
  const p = params(q).toString();
  return apiUrl(`/api/v1/audit/export.csv${p ? `?${p}` : ''}`);
}

const AREA_LABELS: Record<string, string> = {
  member: 'People and access', membership: 'People and access', invitation: 'Invitations', role: 'Roles', access: 'Access requests',
  workspace: 'Workspace settings', sso: 'Single sign-on', scim: 'Automatic provisioning', support: 'Support access', data: 'Data and privacy',
  export: 'Exports', audit: 'Audit log', expense: 'Expenses', budget: 'Budgets', purchase_order: 'Purchase orders', invoice: 'Invoices',
  vendor: 'Vendors', asset: 'Assets', assets: 'Assets', licence: 'Licences', lifecycle: 'Onboarding and offboarding', leave: 'Leave',
  integration: 'Integrations', mcp: 'Outside tool servers', mail: 'Mail', ai: 'AI', agent: 'AI agents', billing: 'Billing',
  project: 'Projects', goal: 'Goals', portfolio: 'Portfolios', crm: 'Customers', request: 'Requests', workflow: 'Workflows',
};

const TARGET_LABELS: Record<string, string> = {
  membership: 'Person', team: 'Team', department: 'Department', location: 'Location', asset: 'Asset', licence: 'Licence', project: 'Project',
  goal: 'Goal', portfolio: 'Portfolio', budget: 'Budget', expense: 'Expense', purchase_order: 'Purchase order', vendor: 'Vendor',
  cost_centre: 'Cost centre', crm_customer: 'Customer', request: 'Request', workflow: 'Workflow', automation_rule: 'Automation',
  agent: 'AI agent', tenant: 'Workspace', invitation: 'Invitation', role: 'Role', mailbox: 'Mailbox', integration: 'Integration',
  mcp_server: 'Tool server', page: 'Wiki page', meeting: 'Meeting', event: 'Event',
};

function words(s: string) {
  const t = s.replace(/[._]/g, ' ').trim();
  return t.charAt(0).toUpperCase() + t.slice(1);
}

export function areaLabel(key: string) {
  return AREA_LABELS[key] ?? words(key);
}

export function targetLabel(key: string) {
  return TARGET_LABELS[key] ?? words(key);
}

/** "expense.approved" reads "approved"; the area is shown separately. */
export function actionLabel(action: string) {
  const dot = action.indexOf('.');
  const rest = dot < 0 ? action : action.slice(dot + 1);
  return rest.replace(/[._]/g, ' ');
}

const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;

function value(v: unknown, names: Record<string, string>): string {
  if (v === null || v === undefined || v === '') return '—';
  if (Array.isArray(v)) return v.length === 0 ? 'none' : v.map((x) => value(x, names)).join(', ');
  if (typeof v === 'object') {
    const o = v as Record<string, unknown>;
    if ('from' in o || 'to' in o) return `${value(o.from, names)} → ${value(o.to, names)}`;
    return Object.entries(o).map(([k, x]) => `${words(k)}: ${value(x, names)}`).join(', ');
  }
  return String(v).replace(UUID, (id) => names[id.toLowerCase()] ?? 'someone or something removed');
}

/** The details as short "Key: value" pieces, ids replaced by names. */
export function detailParts(entry: Pick<AuditEntry, 'details' | 'names'>): string[] {
  try {
    const o = JSON.parse(entry.details) as Record<string, unknown>;
    return Object.entries(o).map(([k, v]) => `${words(k.replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase())}: ${value(v, entry.names ?? {})}`);
  } catch {
    return entry.details ? [entry.details] : [];
  }
}
