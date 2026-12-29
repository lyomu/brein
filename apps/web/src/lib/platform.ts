import type { Schema } from '@company-brain/api-client';

import { makeCall } from './api-call';

/* The platform console's API (ADR 0041). Counts and workspace settings only: never a workspace's content. */
const call = makeCall('/api/v1/platform');

export type StaffMe = Schema<'AdminView'>;
export type StaffPermission = StaffMe['permissions'][number];
export type StaffRole = StaffMe['role'];
export type SignInStep = Schema<'PlatformSignInStep'>;
export type PlatformHealth = Schema<'Health'>;
export type FeatureFlag = Schema<'Flag'>;
export type StaffMember = Schema<'StaffMember'>;
export type StaffList = Schema<'StaffList'>;
export type Approval = Schema<'StaffApproval'>;
export type AuditEntry = Schema<'StaffAuditEntry'>;
export type DeletionRecord = Schema<'DeletionRecord'>;
export type Overview = Schema<'PlatformOverview'>;
export type WorkspacePage = Schema<'WorkspacePage'>;
export type WorkspaceSummary = Schema<'WorkspaceSummary'>;
export type WorkspaceDetail = Schema<'WorkspaceDetail'>;
export type TimelineEntry = Schema<'TimelineEntry'>;
export type UsageDay = Schema<'WorkspaceUsageDay'>;
export type Login = Schema<'Login'>;
export type MessagePreview = Schema<'AdminMessagePreview'>;
export type PlanRow = Schema<'PlanRow'>;
export type PlanBody = Omit<Schema<'PlanBody'>, 'reason' | 'key'>;
export type FlagRow = Schema<'FlagRow'>;
export type KillSwitch = Schema<'KillSwitch'>;
export type Entitlements = Schema<'EntitlementsView'>;
export type FeatureState = Schema<'FeatureState'>;
export type LimitState = Schema<'LimitState'>;
export type OverrideRow = Schema<'OverrideRow'>;
export type WorkspaceBilling = Schema<'WorkspaceBillingView'>;
export type PaymentProgress = Schema<'PaymentProgress'>;
export type BillingSummary = Schema<'BillingSummary'>;
export type AiCost = Schema<'AiCost'>;
export type ServiceCheck = Schema<'ServiceCheck'>;
export type JobRun = Schema<'JobRunRow'>;
export type DeadEvent = Schema<'DeadEventRow'>;
export type MailHealthFigures = Schema<'MailHealthFigures'>;
export type FailingIntegration = Schema<'FailingIntegration'>;
export type Pause = Schema<'PauseView'>;
export type SupportOverview = Schema<'StaffSupportOverview'>;
export type SupportGrant = Schema<'StaffSupportGrant'>;
export type SupportSession = Schema<'StaffSupportSession'>;
export type SupportPage = Schema<'StaffSupportPage'>;
export type SupportLink = Schema<'SupportSessionLink'>;
export type SupportChangeRow = Schema<'StaffSupportChange'>;
export type StatusPageState = Schema<'StatusPageState'>;
export type PermissionAnswer = Schema<'PermissionAnswer'>;
export type IncidentRow = Schema<'IncidentRow'>;
export type Incident = Schema<'IncidentView'>;
export type Banner = Schema<'BannerView'>;
export type BannerNew = Omit<Schema<'BannerNew'>, 'reason'>;
export type AbuseReport = Schema<'AbuseReportView'>;
export type PlatformSettings = Schema<'PlatformSettingsView'>;
export type SettingsChange = Omit<Schema<'SettingsChange'>, 'reason'>;
export type TermsVersion = Schema<'TermsVersionView'>;
export type LimitKind = 'seats' | 'storage_gb' | 'ai_allowance_micros';
export type Audience = { workspaceId: string; plan?: undefined } | { plan: string; workspaceId?: undefined };
type Changed = Schema<'StaffChangeResult'>;

export const roleNames: Record<StaffRole, string> = { owner: 'Owner', support: 'Support', billing: 'Billing', read_only: 'Read-only' };
export const roleOptions = [
  { value: 'support', label: 'Support: create, suspend and help workspaces' },
  { value: 'billing', label: 'Billing: plans, seats and licence dates' },
  { value: 'read_only', label: 'Read-only: look, change nothing' },
  { value: 'owner', label: 'Owner: everything (needs approval)' },
] as const;

export const money = (micros: number) => `$${(micros / 1_000_000).toFixed(2)}`;
export const cents = (c: number) => `$${(c / 100).toFixed(2)}`;
/** Where a feature's state or a limit came from, in words. */
export const sourceNames: Record<string, string> = {
  kill: 'Switched off everywhere',
  override: 'Override',
  flag: 'Feature flag',
  plan: 'Plan',
  bought: 'Seats bought',
  default: 'On by default',
  none: 'No limit',
};
export const stageNames: Record<string, string> = { none: 'Paid up', reminders: 'Reminders', read_only: 'Read-only', suspended: 'Suspended' };
export const incidentStatusNames: Record<IncidentRow['status'], string> = {
  investigating: 'Investigating',
  identified: 'Cause found',
  monitoring: 'Monitoring a fix',
  resolved: 'Resolved',
};
export const abuseCategoryNames: Record<AbuseReport['category'], string> = {
  spam: 'Spam',
  phishing: 'Phishing',
  malware: 'Malware',
  illegal: 'Illegal content',
  harassment: 'Harassment',
  other: 'Something else',
};
export const abuseActionNames: Record<NonNullable<AbuseReport['action']>, string> = {
  dismissed: 'Dismissed',
  warned: 'Warned the workspace',
  suspended: 'Suspended the workspace',
  other: 'Something else',
};
/** A duration in seconds, in the largest unit that reads naturally. */
export const ago = (seconds: number | null | undefined) => {
  if (seconds == null) return '–';
  if (seconds < 120) return `${seconds} s`;
  if (seconds < 7200) return `${Math.round(seconds / 60)} min`;
  if (seconds < 172800) return `${Math.round(seconds / 3600)} h`;
  return `${Math.round(seconds / 86400)} days`;
};
export const people = (n: number) => (n === 1 ? '1 person' : `${n} people`);

export type WorkspaceQuery = { q?: string; plan?: string; status?: string; sort?: string; page?: number };
const query = (o: Record<string, string | number | undefined>) => {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(o)) if (v !== undefined && v !== '') p.set(k, String(v));
  const s = p.toString();
  return s ? `?${s}` : '';
};

export const dateTime = (iso: string) => new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });

export const platform = {
  me: () => call<StaffMe>('GET', '/auth/me'),
  login: (email: string, password: string) => call<SignInStep>('POST', '/auth/login', { email, password }),
  verify: (code: string) => call<SignInStep>('POST', '/auth/mfa/verify', { code }),
  mfaSetup: () => call<{ secret: string; otpauthUri: string }>('POST', '/auth/mfa/setup'),
  mfaEnable: (code: string) => call<SignInStep>('POST', '/auth/mfa/enable', { code }),
  logout: () => call<void>('POST', '/auth/logout'),
  forgot: (email: string) => call<void>('POST', '/auth/password/forgot', { email }),
  reset: (token: string, password: string) => call<void>('POST', '/auth/password/reset', { token, password }),
  join: (token: string, name: string, password: string) => call<SignInStep>('POST', '/auth/invitations/accept', { token, name, password }),

  confirm: (code: string) => call<void>('POST', '/account/confirm', { code }),
  changePassword: (currentPassword: string, newPassword: string) => call<void>('POST', '/account/password', { currentPassword, newPassword }),
  recoveryCodes: () => call<{ recoveryCodes: string[] }>('POST', '/account/recovery-codes'),
  endOtherSessions: () => call<void>('POST', '/account/sessions/end-others'),

  overview: () => call<Overview>('GET', '/overview'),
  workspacePage: (q: WorkspaceQuery) => call<WorkspacePage>('GET', `/workspaces${query(q)}`),
  workspace: (id: string) => call<WorkspaceDetail>('GET', `/workspaces/${id}`),
  timeline: (id: string, before?: string) => call<TimelineEntry[]>('GET', `/workspaces/${id}/timeline${query({ limit: 100, before })}`),
  usage: (id: string, days = 30) => call<UsageDay[]>('GET', `/workspaces/${id}/usage?days=${days}`),
  addNote: (id: string, body: string) => call<Schema<'WorkspaceNote'>>('POST', `/workspaces/${id}/notes`, { body }),
  deleteNote: (id: string, noteId: string) => call<void>('DELETE', `/workspaces/${id}/notes/${noteId}`),
  rename: (id: string, name: string, reason: string) => call<WorkspaceDetail>('PUT', `/workspaces/${id}/name`, { name, reason }),
  changeAddress: (id: string, address: string, reason: string) => call<WorkspaceDetail>('PUT', `/workspaces/${id}/address`, { address, reason }),
  ownerInvite: (id: string, email: string, reason: string) => call<Schema<'OwnerInviteSent'>>('POST', `/workspaces/${id}/owner-invite`, { email, reason }),
  findLogin: (email: string) => call<Login>('GET', `/logins${query({ email })}`),
  unlock: (email: string, workspaceId: string, reason: string) => call<void>('POST', '/logins/unlock', { email, workspaceId, reason }),
  sendReset: (email: string, workspaceId: string, reason: string) => call<void>('POST', '/logins/password-reset', { email, workspaceId, reason }),
  endLoginSessions: (email: string, reason: string) => call<void>('POST', '/logins/end-sessions', { email, workspaceId: null, reason }),
  previewMessage: (to: Audience, subject: string, body: string) =>
    call<MessagePreview>('POST', '/messages/preview', { workspaceId: to.workspaceId ?? null, plan: to.plan ?? null, subject, body, confirmRecipients: null }),
  sendMessage: (to: Audience, subject: string, body: string, confirmRecipients: number) =>
    call<Schema<'AdminMessageSent'>>('POST', '/messages', { workspaceId: to.workspaceId ?? null, plan: to.plan ?? null, subject, body, confirmRecipients }),
  health: () => call<PlatformHealth>('GET', '/health'),
  features: () => call<FeatureFlag[]>('GET', '/features'),
  deletions: () => call<DeletionRecord[]>('GET', '/deletions'),
  create: (b: { name: string; subdomain: string; ownerEmail: string }) => call<Schema<'CreatedTenant'>>('POST', '/tenants', { ...b, plan: null }),
  suspend: (id: string, reason: string) => call<unknown>('POST', `/tenants/${id}/suspend`, { reason }),
  reactivate: (id: string, reason: string) => call<unknown>('POST', `/tenants/${id}/reactivate`, { reason }),
  setPlan: (id: string, b: { plan: string; seatLimit: number | null; licenceExpiresAt: string | null; reason: string }) => call<void>('PUT', `/tenants/${id}/plan`, b),
  scheduleDeletion: (id: string, reason: string) => call<void>('POST', `/tenants/${id}/deletion`, { reason }),
  cancelDeletion: (id: string, reason: string) => call<void>('POST', `/tenants/${id}/deletion/cancel`, { reason }),
  requestDelete: (id: string, confirm: string, reason: string) => call<Approval>('POST', `/tenants/${id}/delete`, { confirm, reason }),
  hold: (id: string, reason: string) => call<void>('POST', `/tenants/${id}/hold`, { reason }),
  liftHold: (id: string, reason: string) => call<Approval>('POST', `/tenants/${id}/hold/lift`, { reason }),
  exportLink: (id: string, reason: string) => call<{ owners: number }>('POST', `/tenants/${id}/export-link`, { reason }),

  plans: () => call<PlanRow[]>('GET', '/plans'),
  createPlan: (key: string, b: PlanBody, reason: string) => call<PlanRow>('POST', '/plans', { ...b, key, reason }),
  updatePlan: (key: string, b: PlanBody, reason: string) => call<PlanRow>('PUT', `/plans/${key}`, { ...b, key: null, reason }),
  flags: () => call<FlagRow[]>('GET', '/flags'),
  putFlag: (key: string, b: { everyone: boolean; plans: string[]; workspaces: string[]; percent: number }, reason: string) =>
    call<FlagRow>('PUT', `/flags/${key}`, { ...b, reason }),
  removeFlag: (key: string, reason: string) => call<void>('POST', `/flags/${key}/remove`, { reason }),
  killSwitches: () => call<KillSwitch[]>('GET', '/kill-switches'),
  kill: (target: string, reason: string) => call<KillSwitch>('POST', '/kill-switches', { target, reason }),
  unkill: (target: string, reason: string) => call<void>('POST', '/kill-switches/remove', { target, reason }),
  entitlements: (id: string) => call<Entitlements>('GET', `/workspaces/${id}/entitlements`),
  overrideFeature: (id: string, feature: string, enabled: boolean, endsAt: string | null, reason: string) =>
    call<OverrideRow>('POST', `/workspaces/${id}/overrides/feature`, { feature, enabled, endsAt, reason }),
  overrideLimit: (id: string, kind: LimitKind, amount: number, endsAt: string | null, reason: string) =>
    call<OverrideRow>('POST', `/workspaces/${id}/overrides/limit`, { kind, amount, endsAt, reason }),
  endOverride: (id: string, o: Pick<OverrideRow, 'id' | 'kind'>, reason: string) =>
    call<void>('POST', `/workspaces/${id}/overrides/${o.kind === 'feature' ? 'feature' : 'limit'}/${o.id}/end`, { reason }),
  workspaceBilling: (id: string) => call<WorkspaceBilling>('GET', `/workspaces/${id}/billing`),
  credit: (id: string, amountCents: number, reason: string) => call<Schema<'WorkspaceCredit'>>('POST', `/workspaces/${id}/credits`, { amountCents, reason }),
  extendPayment: (id: string, days: number, reason: string) => call<PaymentProgress>('POST', `/workspaces/${id}/payment/extend`, { days, reason }),
  billing: () => call<BillingSummary>('GET', '/billing'),
  aiCost: (from: string, to: string) => call<AiCost>('GET', `/ai-cost${query({ from, to })}`),
  aiCostCsvUrl: (from: string, to: string) => `/api/v1/platform/ai-cost.csv${query({ from, to })}`,

  staff: () => call<StaffList>('GET', '/staff'),
  invite: (email: string, role: string, reason: string) => call<Changed>('POST', '/staff/invitations', { email, role, reason }),
  revokeInvitation: (id: string) => call<void>('DELETE', `/staff/invitations/${id}`),
  setRole: (id: string, role: string, reason: string) => call<Changed>('PUT', `/staff/${id}/role`, { role, reason }),
  disable: (id: string, reason: string) => call<Changed>('POST', `/staff/${id}/disable`, { reason }),
  enable: (id: string, reason: string) => call<void>('POST', `/staff/${id}/enable`, { reason }),
  resetTwoStep: (id: string, reason: string) => call<void>('POST', `/staff/${id}/two-step/reset`, { reason }),
  endSessions: (id: string, reason: string) => call<void>('POST', `/staff/${id}/sessions/end`, { reason }),

  approvals: () => call<Approval[]>('GET', '/approvals'),
  approve: (id: string) => call<Schema<'StaffApprovalResult'>>('POST', `/approvals/${id}/approve`),
  cancelApproval: (id: string) => call<Approval>('POST', `/approvals/${id}/cancel`),

  deadEvents: (workspace?: string) => call<DeadEvent[]>('GET', `/events/dead${query({ workspace, limit: 100 })}`),
  retryEvents: (b: { workspaceId: string | null; ids: string[] | null }, reason: string) =>
    call<Schema<'EventsRetried'>>('POST', '/events/retry', { ...b, reason }),
  mailHealth: (id: string) => call<MailHealthFigures>('GET', `/workspaces/${id}/mail-health`),
  failingIntegrations: (workspace?: string) => call<FailingIntegration[]>('GET', `/integrations/failing${query({ workspace })}`),
  pauses: (workspace?: string) => call<Pause[]>('GET', `/pauses${query({ workspace })}`),
  pauseEveryone: (kind: 'ai' | 'mail', reason: string) => call<Pause>('POST', '/pauses', { kind, reason }),
  pauseWorkspace: (id: string, kind: 'ai' | 'mail', reason: string) => call<Pause>('POST', `/workspaces/${id}/pauses`, { kind, reason }),
  endPause: (id: string, reason: string) => call<void>('POST', `/pauses/${id}/end`, { reason }),
  support: (id: string) => call<SupportOverview>('GET', `/workspaces/${id}/support`),
  supportViews: (id: string, session: string) => call<SupportPage[]>('GET', `/workspaces/${id}/support/sessions/${session}/views`),
  askSupportAccess: (id: string, reason: string) => call<void>('POST', `/workspaces/${id}/support/requests`, { reason }),
  supportChanges: (id: string, session: string) => call<SupportChangeRow[]>('GET', `/workspaces/${id}/support/sessions/${session}/changes`),
  breakGlass: (id: string, areas: string[], reason: string) => call<Approval>('POST', `/workspaces/${id}/support/break-glass`, { areas, reason }),
  statusPage: () => call<StatusPageState>('GET', '/status-page'),
  publishStatusPage: () => call<StatusPageState>('POST', '/status-page/publish'),
  startSupport: (id: string, grantId: string, reason: string) => call<SupportLink>('POST', `/workspaces/${id}/support/sessions`, { grantId, reason }),
  checkPermission: (id: string, email: string, link: string, reason: string) =>
    call<PermissionAnswer>('POST', `/workspaces/${id}/support/permission-check`, { email, link, reason }),
  incidents: () => call<IncidentRow[]>('GET', '/incidents'),
  incident: (id: string) => call<Incident>('GET', `/incidents/${id}`),
  declareIncident: (b: { title: string; severity: number; message: string; onStatusPage?: boolean }, reason: string) =>
    call<Incident>('POST', '/incidents', { ...b, reason }),
  postIncidentUpdate: (id: string, status: IncidentRow['status'], message: string) => call<Incident>('POST', `/incidents/${id}/updates`, { status, message }),
  changeIncident: (
    id: string,
    b: { severity?: number | null; review?: string | null; affected?: string[] | null; onStatusPage?: boolean | null },
    reason: string,
  ) => call<Incident>('PUT', `/incidents/${id}`, { severity: null, review: null, affected: null, onStatusPage: null, ...b, reason }),
  banners: () => call<Banner[]>('GET', '/banners'),
  createBanner: (b: BannerNew, reason: string) => call<Banner>('POST', '/banners', { ...b, reason }),
  endBanner: (id: string, reason: string) => call<void>('POST', `/banners/${id}/end`, { reason }),
  abuseReports: (status: 'open' | 'closed' | 'all') => call<AbuseReport[]>('GET', `/abuse-reports?status=${status}`),
  closeAbuseReport: (id: string, action: NonNullable<AbuseReport['action']>, reason: string) =>
    call<AbuseReport>('POST', `/abuse-reports/${id}/close`, { action, reason }),
  settings: () => call<PlatformSettings>('GET', '/settings'),
  changeSettings: (b: Partial<SettingsChange>, reason: string) =>
    call<PlatformSettings>('PUT', '/settings', { signupOpen: null, defaultPlan: null, trialDays: null, reservedAddresses: null, ...b, reason }),
  terms: () => call<TermsVersion[]>('GET', '/terms'),
  publishTerms: (b: { version: string; summary: string; body: string }, reason: string) => call<TermsVersion>('POST', '/terms', { ...b, reason }),
  changeTrial: (id: string, endsAt: string, reason: string) => call<void>('PUT', `/workspaces/${id}/trial`, { endsAt, reason }),

  audit: (q: string, before?: string) =>
    call<AuditEntry[]>('GET', `/audit?limit=50${q ? `&q=${encodeURIComponent(q)}` : ''}${before ? `&before=${encodeURIComponent(before)}` : ''}`),
};
