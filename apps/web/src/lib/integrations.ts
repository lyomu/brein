/* Integrations, meeting transcripts and reports. Shapes mirror services/api integrations, meetings and insights. */
import { ApiError } from './api';
import { csrfToken } from './assistant';
import { asList, makeCall, preview } from './api-call';
import { currentCurrency } from './money';
import { apiUrl } from '@/lib/company';

const call = makeCall('/api/v1');

export interface Connection { id: string; provider: string; account: string; scopes: string; status: 'connected' | 'degraded' | 'error'; failures: number; lastSyncAt: string | null; lastWebhookAt: string | null; lastError: string | null; connectedByName: string; mine: boolean; hasWebhookSecret: boolean; lastAutoSync?: { at: string; ok: boolean; detail: string } | null }
/**
 * setup: whose app the service signs in with. "workspace": entered here by an admin; "installation": the server's settings;
 * "none": not set up yet; "not_needed": Teams, which connects with a webhook address. Admins (canSetUp) also get the
 * workspace's client id, the redirect address to register and the scopes asked for.
 */
export interface Provider {
  id: string; name: string; configured: boolean; workspaceLevel: boolean; calendar: boolean; canConnect: boolean; connections: Connection[];
  setup: 'workspace' | 'installation' | 'none' | 'not_needed'; canSetUp: boolean; clientId?: string | null; redirectUri?: string | null; scopes: string;
}
export type AtProvider = 'revoked' | 'not_offered' | 'failed';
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
export const disconnect = (id: string) => call<{ atProvider: AtProvider }>('DELETE', `/integrations/${id}`);
/** Saves the workspace's own app with a service. Leave the secret empty to keep the saved one. */
export const saveApp = (provider: string, clientId: string, clientSecret?: string) =>
  call<Provider[]>('PUT', `/integrations/${provider}/app`, { clientId, clientSecret: clientSecret || null }).then((l) => asList<Provider>(l));
export const removeApp = (provider: string) => call<Provider[]>('DELETE', `/integrations/${provider}/app`).then((l) => asList<Provider>(l));
export const makeWebhook = (id: string, secret?: string) => call<{ url: string; secret: string }>('POST', `/integrations/${id}/webhook`, secret ? { secret } : {});
export const connectionLog = (id: string) => call<LogEntry[]>('GET', `/integrations/${id}/log`).then((l) => asList<LogEntry>(l));
export const sendTest = (provider: string, text: string, channel?: string) => call<{ result: string }>('POST', `/integrations/${provider}/test-message`, { text, channel });

const meet = makeCall('/api/v1/meetings');
export const getTranscript = (meetingId: string) => meet<TranscriptState>('GET', `/${meetingId}/transcript`);
export const setConsent = (meetingId: string, granted: boolean) => meet<TranscriptState>('PUT', `/${meetingId}/transcript/consent`, { granted });
export const addTranscript = (meetingId: string, text: string) => meet<TranscriptState>('POST', `/${meetingId}/transcript`, { text });
export async function addAudio(meetingId: string, file: File): Promise<TranscriptState> {
  const token = await csrfToken();
  const r = await fetch(apiUrl(`/api/v1/meetings/${meetingId}/transcript/audio?name=${encodeURIComponent(file.name)}&type=${encodeURIComponent(file.type || 'application/octet-stream')}`), {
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

/** Insight figures are in the workspace currency. */
export const money = (cents: number) => {
  try {
    return new Intl.NumberFormat(undefined, { style: 'currency', currency: currentCurrency(), maximumFractionDigits: 0 }).format(cents / 100);
  } catch {
    return `${Math.round(cents / 100)} ${currentCurrency()}`;
  }
};
export const figureText = (f: Figure) => (f.unit === 'cents' ? money(f.value) : String(f.value));
