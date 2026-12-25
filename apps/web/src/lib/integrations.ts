/* Integrations, meeting transcripts and reports. Shapes mirror services/api integrations, meetings and insights. */
import { ApiError } from './api';
import { csrfToken } from './assistant';
import { asList, makeCall, preview } from './api-call';

const call = makeCall('/api/v1');

export interface Connection { id: string; provider: string; account: string; scopes: string; status: 'connected' | 'degraded' | 'error'; failures: number; lastSyncAt: string | null; lastWebhookAt: string | null; lastError: string | null; connectedByName: string; mine: boolean; hasWebhookSecret: boolean; lastAutoSync?: { at: string; ok: boolean; detail: string } | null }
export interface Provider { id: string; name: string; configured: boolean; workspaceLevel: boolean; calendar: boolean; canConnect: boolean; connections: Connection[] }
export interface LogEntry { id: string; kind: string; ok: boolean; detail: string; at: string }
export interface Consent { membershipId: string; name: string; status: 'granted' | 'declined' | 'pending' }
export interface TranscriptState { consents: Consent[]; allGranted: boolean; isAttendee: boolean; canRecord: boolean; hasTranscript: boolean; text: string | null; summary: string | null }
export interface Figure { key: string; label: string; value: number; unit: string }
export interface Section { key: string; title: string; figures: Figure[] }
export interface Day { day: string; created: number; completed: number }
export interface Series { name: string; days: Day[] }
export interface Overview { sections: Section[]; series: Series[]; asOf: string }

export const listProviders = () => preview<Provider[]>([], async () => asList<Provider>(await call('GET', '/integrations')));
export const startConnect = (provider: string) => call<{ url: string }>('POST', `/integrations/${provider}/connect`, {});
export const connectTeams = (url: string) => call<Connection>('POST', '/integrations/teams/webhook', { url });
export const syncNow = (id: string) => call<{ connection: Connection; summary: string }>('POST', `/integrations/${id}/sync`, {});
export const disconnect = (id: string) => call<void>('DELETE', `/integrations/${id}`);
export const makeWebhook = (id: string, secret?: string) => call<{ url: string; secret: string }>('POST', `/integrations/${id}/webhook`, secret ? { secret } : {});
export const connectionLog = (id: string) => call<LogEntry[]>('GET', `/integrations/${id}/log`).then((l) => asList<LogEntry>(l));
export const sendTest = (provider: string, text: string, channel?: string) => call<{ result: string }>('POST', `/integrations/${provider}/test-message`, { text, channel });

const meet = makeCall('/api/v1/meetings');
export const getTranscript = (meetingId: string) => meet<TranscriptState>('GET', `/${meetingId}/transcript`);
export const setConsent = (meetingId: string, granted: boolean) => meet<TranscriptState>('PUT', `/${meetingId}/transcript/consent`, { granted });
export const addTranscript = (meetingId: string, text: string) => meet<TranscriptState>('POST', `/${meetingId}/transcript`, { text });
export async function addAudio(meetingId: string, file: File): Promise<TranscriptState> {
  const token = await csrfToken();
  const r = await fetch(`/api/v1/meetings/${meetingId}/transcript/audio?name=${encodeURIComponent(file.name)}&type=${encodeURIComponent(file.type || 'application/octet-stream')}`, {
    method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/octet-stream', ...(token ? { 'x-xsrf-token': token } : {}) }, body: file,
  });
  if (!r.ok) {
    const problem = (await r.json().catch(() => ({}))) as { code?: string; detail?: string };
    throw new ApiError(r.status, problem.code ?? 'error', problem.detail ?? 'That did not work. Try again.');
  }
  return (await r.json()) as TranscriptState;
}
export const deleteTranscript = (meetingId: string) => meet<TranscriptState>('DELETE', `/${meetingId}/transcript`);
export const summariseTranscript = (meetingId: string) => meet<TranscriptState>('POST', `/${meetingId}/transcript/summary`, {});

export const getOverview = () => preview<Overview>({ sections: [], series: [], asOf: '' }, () => call<Overview>('GET', '/insights/overview'));

export const money = (cents: number) => new Intl.NumberFormat(undefined, { style: 'currency', currency: 'USD', maximumFractionDigits: 0 }).format(cents / 100);
export const figureText = (f: Figure) => (f.unit === 'cents' ? money(f.value) : String(f.value));
