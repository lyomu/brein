/* Custom apps: trackers and calculators. Shapes mirror services/api apps/CustomApps. */
import { asList, makeCall, preview } from './api-call';

const call = makeCall('/api/v1/apps');

export interface AppSummary { id: string; name: string; kind: 'tracker' | 'calculator'; version: number; ownerName: string; role: 'owner' | 'editor' | 'viewer'; visibility: 'private' | 'workspace'; updatedAt: string }
export interface TrackerColumn { key: string; label: string; type: 'text' | 'number' | 'date' | 'select' | 'checkbox'; options?: string[] }
export interface CalcInput { key: string; label: string; default?: number }
export interface CalcOutput { key: string; label: string; formula: string }
export interface AppSpec { columns?: TrackerColumn[]; inputs?: CalcInput[]; outputs?: CalcOutput[] }
export interface AppDetail { app: AppSummary; spec: AppSpec; shares: { membershipId: string; name: string; role: string }[] }
export interface AppRow { id: string; data: Record<string, unknown>; createdByName: string; updatedAt: string }
export interface AppDraft { kind: 'tracker' | 'calculator'; name: string; spec: AppSpec }

export const listApps = () => preview<AppSummary[]>([], async () => asList<AppSummary>(await call('GET', '')));
export const getApp = (id: string) => call<AppDetail>('GET', `/${id}`);
export const createApp = (b: { name: string; kind: string; spec: AppSpec }) => call<AppDetail>('POST', '', b);
export const draftApp = (kind: string, prompt: string) => call<AppDraft>('POST', '/generate', { kind, prompt });
export const deleteApp = (id: string) => call<void>('DELETE', `/${id}`);
export const setAppSharing = (id: string, visibility: string) => call<AppDetail>('PUT', `/${id}/sharing`, { visibility, shares: [] });
export interface AppVersion { version: number; savedByName: string; savedAt: string }
export const listVersions = (id: string) => preview<AppVersion[]>([], async () => asList<AppVersion>(await call('GET', `/${id}/versions`)));
export const restoreVersion = (id: string, version: number) => call<AppDetail>('POST', `/${id}/versions/${version}/restore`, {});
export const listRows = (id: string) => preview<AppRow[]>([], async () => asList<AppRow>(await call('GET', `/${id}/rows`)));
export const addRow = (id: string, data: Record<string, unknown>) => call<AppRow>('POST', `/${id}/rows`, { data });
export const deleteRow = (id: string, rowId: string) => call<void>('DELETE', `/${id}/rows/${rowId}`);
export const calculate = (id: string, inputs: Record<string, unknown>) => call<{ values: Record<string, number | null> }>('POST', `/${id}/calculate`, { inputs });
