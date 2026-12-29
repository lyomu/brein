/* Workspace settings and the owner's security policy (ADR 0033 update). */
import type { Schema } from '@company-brain/api-client';

import { ApiError, client, unwrap } from './api';
import { preview } from './api-call';
import { csrfToken } from './assistant';
import { apiUrl } from '@/lib/company';

export type WorkspaceGeneral = Schema<'WorkspaceGeneral'>;
export type WorkspaceGeneralUpdate = Schema<'WorkspaceGeneralUpdate'>;
/** Google and Microsoft sign-in (ADR 0053) are typed here until the API description is regenerated. */
export type WorkspaceSecurity = Schema<'WorkspaceSecurity'> & { googleLogin?: boolean; microsoftLogin?: boolean; loginsConfigured?: string[] };
export type WorkspaceSecurityUpdate = Schema<'WorkspaceSecurityUpdate'> & { googleLogin?: boolean; microsoftLogin?: boolean };

export const sampleGeneral: WorkspaceGeneral = {
  name: 'Acme Inc.', slug: 'acme', hasLogo: false, logoVersion: 0, timeZone: 'Europe/London', weekStart: 'mon', workingDays: [1, 2, 3, 4, 5],
  dayStart: '09:00', dayEnd: '17:00', defaultRole: 'member', defaultLanguage: 'en-GB', canEdit: true,
};

export const sampleSecurity: WorkspaceSecurity = {
  requireMfa: false, sessionHours: 12, ipAllow: [], yourIp: '203.0.113.7', members: 5, canEdit: true,
  googleLogin: true, microsoftLogin: true, loginsConfigured: [],
  withoutMfa: [{ membershipId: 's1', name: 'Sam Rivera', email: 'sam@acme.example', roles: ['member'] }],
};

export const getWorkspaceSettings = () => preview(sampleGeneral, () => unwrap(client.GET('/api/v1/workspace/settings')));
export const saveWorkspaceSettings = (body: WorkspaceGeneralUpdate) => unwrap(client.PUT('/api/v1/workspace/settings', { body }));
export const getWorkspaceSecurity = () => preview(sampleSecurity, () => unwrap(client.GET('/api/v1/workspace/security')));
export const saveWorkspaceSecurity = (body: WorkspaceSecurityUpdate) => unwrap(client.PUT('/api/v1/workspace/security', { body })) as Promise<WorkspaceSecurity>;
export const signOutEveryone = () => unwrap(client.POST('/api/v1/workspace/security/sign-out-everyone'));
export const removeLogo = () => unwrap(client.DELETE('/api/v1/workspace/logo'));

export async function uploadLogo(file: File): Promise<WorkspaceGeneral> {
  const form = new FormData();
  form.append('file', file);
  const token = await csrfToken();
  const res = await fetch(apiUrl('/api/v1/workspace/logo'), {
    method: 'POST',
    body: form,
    credentials: 'same-origin',
    headers: token ? { 'x-xsrf-token': token } : undefined,
  });
  const body = (await res.json().catch(() => ({}))) as { code?: string; detail?: string };
  if (!res.ok) throw new ApiError(res.status, body.code ?? 'error', body.detail ?? 'The logo could not be saved.');
  return body as unknown as WorkspaceGeneral;
}

export const logoUrl = (version: number) => apiUrl(`/api/v1/workspace/logo?v=${version}`);

export const WEEKDAYS = [
  { value: 1, label: 'Monday', short: 'Mon' },
  { value: 2, label: 'Tuesday', short: 'Tue' },
  { value: 3, label: 'Wednesday', short: 'Wed' },
  { value: 4, label: 'Thursday', short: 'Thu' },
  { value: 5, label: 'Friday', short: 'Fri' },
  { value: 6, label: 'Saturday', short: 'Sat' },
  { value: 7, label: 'Sunday', short: 'Sun' },
];

/** The browser's own list of time zones, or a short fallback where it has none. */
export function timeZones(): string[] {
  const intl = Intl as unknown as { supportedValuesOf?: (k: string) => string[] };
  const zones = intl.supportedValuesOf?.('timeZone') ?? ['UTC', 'Europe/London', 'Africa/Lagos', 'Africa/Nairobi', 'America/New_York', 'Asia/Singapore'];
  return zones.includes('UTC') ? zones : ['UTC', ...zones];
}
