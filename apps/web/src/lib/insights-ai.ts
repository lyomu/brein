/* Alerts, executive briefings and the AI writer studio. Shapes mirror services/api work/Alerts, insights/Briefings and studio/Studio. */
import { asList, makeCall, preview } from './api-call';

const alerts = makeCall('/api/v1/alerts');
const briefings = makeCall('/api/v1/insights/briefings');
const studio = makeCall('/api/v1/studio');

export interface AlertItem {
  id: string; kind: 'project_overdue' | 'person_overload' | 'bottleneck' | 'approval_waiting' | 'decision_waiting'; severity: 'info' | 'warning' | 'critical';
  title: string; detail: string; subjectType: string; subjectId: string; projectId: string | null; firstSeen: string; lastSeen: string;
}
export const getAlerts = () => preview<AlertItem[]>([], async () => asList<AlertItem>(await alerts('GET', '')));
export const dismissAlert = (id: string) => alerts<void>('POST', `/${id}/dismiss`);
export const scanAlerts = () => alerts<unknown>('POST', '/scan');

export interface Briefing { id: string; period: 'daily' | 'weekly'; body: string; facts: string; ai: boolean; createdAt: string }
export const getBriefings = () => preview<Briefing[]>([], async () => asList<Briefing>(await briefings('GET', '')));
export const createBriefing = (period: 'daily' | 'weekly') => briefings<Briefing>('POST', '', { period });

export const DRAFT_KINDS = ['sop', 'policy', 'brief', 'email', 'announcement', 'agenda', 'report', 'rewrite', 'translate', 'deck', 'tracker'] as const;
export type DraftKind = (typeof DRAFT_KINDS)[number];
export interface Draft { id: string; rootId: string; version: number; kind: DraftKind; title: string; prompt: string; content: string; sources: string[]; createdAt: string }
export interface GenerateInput {
  kind: DraftKind; prompt: string; tone?: string; audience?: string; language?: string; sourceText?: string; useCompanyKnowledge?: boolean; reviseDraftId?: string;
}
export const getDrafts = () => preview<Draft[]>([], async () => asList<Draft>(await studio('GET', '/drafts')));
export const getVersions = (rootId: string) => studio<Draft[]>('GET', `/drafts/${rootId}/versions`);
export const generateDraft = (input: GenerateInput) => studio<Draft>('POST', '/generate', input);
export const deleteDraft = (rootId: string) => studio<void>('DELETE', `/drafts/${rootId}`);
export const draftToTasks = (id: string, projectId: string) => studio<{ created: number }>('POST', `/drafts/${id}/tasks`, { projectId });
