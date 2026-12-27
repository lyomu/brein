/* Custom roles, temporary access and access requests. Shapes mirror services/api identity/CustomRoles and AccessRequests. */
import { asList, makeCall, preview } from './api-call';

const call = makeCall('/api/v1/access');

export type PermissionGroup = 'People' | 'Organisation' | 'Security' | 'AI' | 'Finance' | 'Customers';

export const PERMISSIONS: { key: string; label: string; group: PermissionGroup; description: string }[] = [
  { key: 'members.view', group: 'People', label: 'See the people directory', description: 'Names, teams and how to reach colleagues.' },
  { key: 'members.invite', group: 'People', label: 'Invite people', description: 'Send invitations, with the default role or a lower one.' },
  { key: 'members.manage', group: 'People', label: 'Change roles, deactivate people', description: 'Give and take roles, and switch people off.' },
  { key: 'people.records', group: 'People', label: 'See and change employee records', description: 'Contracts, pay, leave balances and other HR records.' },
  { key: 'org.manage', group: 'Organisation', label: 'Manage the organisation and see company-wide figures', description: 'Workspace settings, departments, locations, billing and the company dashboards.' },
  { key: 'roles.manage', group: 'Security', label: 'Manage roles and answer access requests', description: 'Make and change roles, and approve temporary access.' },
  { key: 'audit.read', group: 'Security', label: 'Read the audit log', description: 'Who did what, and when, across the workspace.' },
  { key: 'agents.manage', group: 'AI', label: 'Manage AI agents', description: 'Set up agents, their tools and what they may do alone.' },
  { key: 'finance.manage', group: 'Finance', label: 'Manage finance and procurement', description: 'Budgets, orders, invoices, rates and approval limits.' },
  { key: 'crm.manage', group: 'Customers', label: 'Manage customers', description: 'Every customer, deal, quote and contract, not just your own.' },
];

export interface RoleHolder { membershipId: string; name: string }
export interface RoleView { key: string; name: string; description: string; system: boolean; permissions: string[]; people: number; holders?: RoleHolder[] }
export interface TemporaryGrant { id: string; membershipId: string; memberName: string; roleKey: string; roleName: string; expiresAt: string; grantedByName: string }
export interface AccessRequest {
  id: string; requesterId: string; requesterName: string; roleKey: string; roleName: string; days: number; reason: string;
  status: 'pending' | 'approved' | 'denied' | 'cancelled'; decidedByName: string | null; decisionNote: string | null; createdAt: string; mine: boolean; canDecide: boolean;
}

export const getRoles = () => preview<RoleView[]>([], async () => asList<RoleView>(await call('GET', '/roles')));
export const saveRole = (key: string | null, body: { name: string; description: string; permissions: string[] }) =>
  key ? call<RoleView>('PUT', `/roles/${key}`, body) : call<RoleView>('POST', '/roles', body);
/** moveTo: the role people who still hold this one move to. */
export const deleteRole = (key: string, moveTo?: string) => call<void>('DELETE', `/roles/${key}${moveTo ? `?moveTo=${encodeURIComponent(moveTo)}` : ''}`);
export const getTemporary = () => preview<TemporaryGrant[]>([], async () => asList<TemporaryGrant>(await call('GET', '/temporary').catch(() => [])));
export const revokeTemporary = (id: string) => call<void>('DELETE', `/temporary/${id}`);
export const getRequests = () => preview<AccessRequest[]>([], async () => asList<AccessRequest>(await call('GET', '/requests')));
export const askForRole = (roleKey: string, days: number, reason: string) => call<AccessRequest>('POST', '/requests', { roleKey, days, reason });
export const decideRequest = (id: string, approve: boolean, note?: string) => call<AccessRequest>('POST', `/requests/${id}/decision`, { approve, note });
export const cancelRequest = (id: string) => call<AccessRequest>('POST', `/requests/${id}/cancel`, {});
