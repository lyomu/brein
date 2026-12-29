/* Retention, exports and erasure. Shapes mirror services/api governance. */
import { asList, makeCall, preview } from './api-call';
import { apiUrl } from './company';

const gov = makeCall('/api/v1/governance');
const members = makeCall('/api/v1/members');

export interface Policy { transcriptDays: number; chatDays: number | null; notificationDays: number | null; aiHistoryDays: number | null; dataRegion: string; installRegion: string }
export interface PersonRow { id: string; name: string; status: string }

export const getPolicy = () => preview<Policy | null>(null, () => gov<Policy>('GET', '/policy').catch(() => null));
export const savePolicy = (p: Pick<Policy, 'transcriptDays' | 'chatDays' | 'notificationDays' | 'aiHistoryDays'>) => gov<Policy>('PUT', '/policy', p);
export const runRetention = () => gov<Record<string, number>>('POST', '/retention/run', {});
export const eraseMember = (id: string) => gov<Record<string, number>>('POST', `/members/${id}/erase`, {});
export const getPeople = () => preview<PersonRow[]>([], async () => asList<{ membershipId: string; name: string; status: string }>(await members('GET', '')).map((m) => ({ id: m.membershipId, name: m.name, status: m.status })));
export const workspaceExportUrl = () => apiUrl('/api/v1/governance/export/workspace');
export const myExportUrl = () => apiUrl('/api/v1/governance/export/me');
