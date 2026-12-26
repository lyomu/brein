/* Custom roles, temporary access and access requests. Shapes mirror services/api identity/CustomRoles and AccessRequests. */
import { asList, makeCall, preview } from './api-call';

const call = makeCall('/api/v1/access');

export const PERMISSIONS: { key: string; label: string }[] = [
  { key: 'members.view', label: 'See the people directory' },
  { key: 'members.invite', label: 'Invite people' },
  { key: 'members.manage', label: 'Change roles, deactivate people' },
  { key: 'org.manage', label: 'Manage the organisation and see company-wide figures' },
  { key: 'roles.manage', label: 'Manage roles and answer access requests' },
  { key: 'audit.read', label: 'Read the audit log' },
  { key: 'agents.manage', label: 'Manage AI agents' },
  { key: 'finance.manage', label: 'Manage finance and procurement' },
  { key: 'crm.manage', label: 'Manage customers' },
  { key: 'people.records', label: 'See and change employee records' },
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
export const deleteRole = (key: string) => call<void>('DELETE', `/roles/${key}`);
export const getTemporary = () => preview<TemporaryGrant[]>([], async () => asList<TemporaryGrant>(await call('GET', '/temporary').catch(() => [])));
export const revokeTemporary = (id: string) => call<void>('DELETE', `/temporary/${id}`);
export const getRequests = () => preview<AccessRequest[]>([], async () => asList<AccessRequest>(await call('GET', '/requests')));
export const askForRole = (roleKey: string, days: number, reason: string) => call<AccessRequest>('POST', '/requests', { roleKey, days, reason });
export const decideRequest = (id: string, approve: boolean, note?: string) => call<AccessRequest>('POST', `/requests/${id}/decision`, { approve, note });
export const cancelRequest = (id: string) => call<AccessRequest>('POST', `/requests/${id}/cancel`, {});
