/* AI abilities, feature switches and monthly limits (AC-1, AC-3, AC-2). Shapes mirror services/api ai/AiFeatures and ai/AiLimits.
   The server checks every AI call again; these only decide what the screens show. */
import { makeCall, preview } from './api-call';
import { useData } from './use-data';

const call = makeCall('/api/v1/ai');

export interface MyAi {
  useAi: boolean; studio: boolean; runAgents: boolean; createAgents: boolean; connectTools: boolean; manage: boolean;
  /** Feature keys switched on for this person, such as assistant, mail or studio. */
  features: string[];
}

export interface AiFeature { key: string; name: string; reads: string; whenOff: string; switchedOn: boolean; serverOff: boolean; on: boolean }
export interface AiFeaturesView { guestsMayUseAi: boolean; features: AiFeature[]; canEdit: boolean }

export interface Allowance { limitMicros: number | null; source: 'default' | 'exception' | 'unlimited' | 'none' | 'agent'; usedMicros: number; leftMicros: number | null; requests: number }
export interface PersonLimit { membershipId: string; name: string; guest: boolean; allowance: Allowance }
export interface AgentLimit { agentId: string; name: string; ownerName: string; allowance: Allowance }
export interface AiLimitsView { defaultLimitMicros: number | null; people: PersonLimit[]; agents: AgentLimit[]; unpricedRequests: number; resetsOn: string }
export interface FeatureSpend { feature: string; requests: number; costMicros: number }
export interface MyAiUsage { allowance: Allowance; byFeature: FeatureSpend[]; managerCanSee: boolean; resetsOn: string }
export interface TeamMember { membershipId: string; name: string; allowance: Allowance; byFeature: FeatureSpend[] }
export interface TeamAiUsage { people: TeamMember[]; resetsOn: string }

const ALL_FEATURES = ['assistant', 'actions', 'writing', 'project_drafts', 'focus', 'studio', 'app_builder', 'briefings', 'meetings', 'agents'];
export const sampleMyAi: MyAi = { useAi: true, studio: true, runAgents: true, createAgents: true, connectTools: true, manage: true, features: ALL_FEATURES };

export const getMyAi = () => preview(sampleMyAi, () => call<MyAi>('GET', '/me'));
export const getAiFeatures = () => preview<AiFeaturesView | null>(null, () => call<AiFeaturesView>('GET', '/features'));
export const saveAiFeatures = (body: { guestsMayUseAi?: boolean; features?: Record<string, boolean> }) => call<AiFeaturesView>('PUT', '/features', body);

export const getAiLimits = () => preview<AiLimitsView | null>(null, () => call<AiLimitsView>('GET', '/limits'));
export const setDefaultLimit = (limitDollars: number | null) => call<AiLimitsView>('PUT', '/limits/default', { limitDollars });
export const setPersonLimit = (membershipId: string, mode: 'default' | 'amount' | 'none', limitDollars?: number) =>
  call<AiLimitsView>('PUT', `/limits/people/${membershipId}`, { mode, limitDollars: limitDollars ?? null });
export const setAgentLimit = (agentId: string, limitDollars: number | null) => call<AiLimitsView>('PUT', `/limits/agents/${agentId}`, { limitDollars });
export const getMyAiUsage = () => preview<MyAiUsage | null>(null, () => call<MyAiUsage>('GET', '/limits/me'));
export const getTeamAiUsage = () => preview<TeamAiUsage | null>(null, () => call<TeamAiUsage>('GET', '/limits/team'));

/** The signed-in person's AI. Until it loads, nothing AI is hidden, so pages don't flicker; the server refuses what isn't allowed. */
export function useMyAi(): MyAi {
  return useData('my-ai', getMyAi, sampleMyAi).data ?? sampleMyAi;
}

export const hasAiFeature = (ai: MyAi, feature: string) => ai.features.includes(feature);

/** Whether a main menu area should show: Company AI needs some AI use; AI Workforce needs agents. */
export function showsArea(ai: MyAi, id: string) {
  if (id === 'ai') return ai.useAi || ai.studio;
  if (id === 'workforce') return ai.runAgents || ai.createAgents || ai.manage;
  return true;
}

export const dollars = (micros: number | null | undefined) =>
  micros == null ? '—' : `$${(micros / 1_000_000).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export const ABILITY_LABELS: Record<string, string> = {
  'ai.use': 'Use AI',
  'ai.studio': 'Use Studio and AI Apps',
  'agents.run': 'Run agents',
  'agents.create': 'Create agents',
  'ai.tools': 'Connect outside tools',
  'agents.manage': 'Manage agents',
};
