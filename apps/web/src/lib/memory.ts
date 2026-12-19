/* Company memory and AI usage. Shapes mirror services/api memory and ai (usage, budget). */
import { asList, makeCall, preview } from './api-call';

const call = makeCall('/api/v1');

export type MemoryKind = 'explicit' | 'operational' | 'conversational' | 'procedural' | 'historical';
export type MemoryScope = 'workspace' | 'team' | 'private';
export interface MemoryRevision { id: string; title: string; body: string; note: string; changedByName: string; changedAt: string }
export interface MemoryEntry {
  id: string; kind: MemoryKind; title: string; body: string; scope: MemoryScope; teamId: string | null; teamName: string | null;
  source: { type: string | null; id: string | null; label: string | null }; createdById: string; createdByName: string;
  createdAt: string; updatedAt: string; expiresAt: string | null; canEdit: boolean; revisions: MemoryRevision[];
}
export const KIND_LABEL: Record<MemoryKind, string> = {
  explicit: 'Fact', operational: 'How we operate', conversational: 'From a conversation', procedural: 'Procedure', historical: 'History',
};
export const SCOPE_LABEL: Record<MemoryScope, string> = { workspace: 'Everyone', team: 'One team', private: 'Only me' };

export const listMemory = (kind?: string, q?: string) =>
  preview<MemoryEntry[]>([], async () => {
    const p = new URLSearchParams();
    if (kind) p.set('kind', kind);
    if (q) p.set('q', q);
    return asList<MemoryEntry>(await call('GET', `/memory${p.size ? `?${p}` : ''}`));
  });
export const getMemory = (id: string) => call<MemoryEntry>('GET', `/memory/${id}`);
export const createMemory = (b: { kind: MemoryKind; title: string; body: string; scope: MemoryScope; teamId?: string | null; expiresAt?: string | null }) =>
  call<MemoryEntry>('POST', '/memory', b);
export const correctMemory = (id: string, b: { title?: string; body?: string; note: string }) => call<MemoryEntry>('PATCH', `/memory/${id}`, b);
export const deleteMemory = (id: string) => call<void>('DELETE', `/memory/${id}`);

export interface Slice { label: string; requests: number; tokens: number; costMicros: number }
export interface UsageSummary {
  days: number;
  total: { requests: number; errors: number; blocked: number; inputTokens: number; outputTokens: number; costMicros: number; unpricedRequests: number };
  byFeature: Slice[]; byModel: Slice[]; byPerson: Slice[]; byAgent: Slice[]; byDay: { day: string; requests: number; costMicros: number }[];
}
export interface BudgetStatus { limitMicros: number | null; alertPercent: number; hardStop: boolean; spentMicros: number; percent: number; blocked: boolean }

const EMPTY_USAGE: UsageSummary = { days: 30, total: { requests: 0, errors: 0, blocked: 0, inputTokens: 0, outputTokens: 0, costMicros: 0, unpricedRequests: 0 }, byFeature: [], byModel: [], byPerson: [], byAgent: [], byDay: [] };
export const getUsage = (days: number) => preview<UsageSummary>(EMPTY_USAGE, () => call<UsageSummary>('GET', `/ai/usage?days=${days}`));
export const getBudget = () => preview<BudgetStatus>({ limitMicros: null, alertPercent: 80, hardStop: false, spentMicros: 0, percent: 0, blocked: false }, () => call<BudgetStatus>('GET', '/ai/budget'));
export const setBudget = (limitDollars: number | null, alertPercent: number, hardStop: boolean) => call<BudgetStatus>('PUT', '/ai/budget', { limitDollars, alertPercent, hardStop });
export const dollars = (micros: number) => new Intl.NumberFormat(undefined, { style: 'currency', currency: 'USD' }).format(micros / 1_000_000);
