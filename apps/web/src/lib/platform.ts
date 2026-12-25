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
  setFeatures: (id: string, flags: Record<string, boolean>, reason: string) => call<void>('PUT', `/tenants/${id}/features`, { flags, reason }),
  scheduleDeletion: (id: string, reason: string) => call<void>('POST', `/tenants/${id}/deletion`, { reason }),
  cancelDeletion: (id: string, reason: string) => call<void>('POST', `/tenants/${id}/deletion/cancel`, { reason }),
  requestDelete: (id: string, confirm: string, reason: string) => call<Approval>('POST', `/tenants/${id}/delete`, { confirm, reason }),
  hold: (id: string, reason: string) => call<void>('POST', `/tenants/${id}/hold`, { reason }),
  liftHold: (id: string, reason: string) => call<Approval>('POST', `/tenants/${id}/hold/lift`, { reason }),
  exportLink: (id: string, reason: string) => call<{ owners: number }>('POST', `/tenants/${id}/export-link`, { reason }),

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

  audit: (q: string, before?: string) =>
    call<AuditEntry[]>('GET', `/audit?limit=50${q ? `&q=${encodeURIComponent(q)}` : ''}${before ? `&before=${encodeURIComponent(before)}` : ''}`),
};
