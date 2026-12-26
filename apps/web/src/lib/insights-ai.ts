/* Alerts, executive briefings and the AI writer studio. Shapes mirror services/api work/Alerts, insights/Briefings and studio/Studio. */
import type { Schema } from '@company-brain/api-client';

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

export type Briefing = Schema<'BriefingView'>;
export type BriefingFact = Schema<'BriefingFact'>;
export type BriefingSchedule = Schema<'BriefingSchedule'>;
export type BriefingScope = 'company' | 'team' | 'project';
export interface ScheduleInput {
  period: 'daily' | 'weekly'; scopeKind: BriefingScope; scopeId?: string | null; weekday?: number | null; atHour: number; timezone: string;
  recipients: string[]; channelId?: string | null; paused?: boolean;
}
export const getBriefings = () => preview<Briefing[]>([], async () => asList<Briefing>(await briefings('GET', '')));
export const getSharedBriefings = () => preview<Briefing[]>([], async () => asList<Briefing>(await briefings('GET', '/shared')));
export const getBriefing = (id: string) => briefings<Briefing>('GET', `/${id}`);
export const createBriefing = (period: 'daily' | 'weekly', scopeKind: BriefingScope = 'company', scopeId?: string | null) =>
  briefings<Briefing>('POST', '', { period, scopeKind, scopeId: scopeId || null });
export const shareBriefing = (id: string, memberIds: string[], channelId?: string | null) => briefings<Briefing>('POST', `/${id}/share`, { memberIds, channelId: channelId || null });
export const unshareBriefing = (id: string, memberId: string) => briefings<Briefing>('DELETE', `/${id}/share/${memberId}`);
export const getSchedules = () => preview<BriefingSchedule[]>([], async () => asList<BriefingSchedule>(await briefings('GET', '/schedules')));
export const createSchedule = (s: ScheduleInput) => briefings<BriefingSchedule[]>('POST', '/schedules', s);
export const updateSchedule = (id: string, s: ScheduleInput) => briefings<BriefingSchedule[]>('PUT', `/schedules/${id}`, s);
export const deleteSchedule = (id: string) => briefings<BriefingSchedule[]>('DELETE', `/schedules/${id}`);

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
