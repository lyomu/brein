import type { Schema } from '@company-brain/api-client';

import { makeCall } from './api-call';

/* Support access (ADR 0041 decisions 29-35): what a workspace's owners and admins give Company Brain support, and the session itself. */
const call = makeCall('/api/v1');

export type SupportAccess = Schema<'SupportAccess'>;
export type SupportGrantView = Schema<'SupportGrantView'>;
export type SupportSessionView = Schema<'SupportSessionView'>;
export type SupportPageView = Schema<'SupportPageView'>;
export type SupportSessionInfo = Schema<'SupportSessionInfo'>;
export type SupportArea = 'work' | 'settings';

export const supportAreas: { value: SupportArea; label: string; detail: string }[] = [
  { value: 'work', label: 'Projects, tasks and shared wiki pages', detail: 'Only what everyone in the workspace can see. Never private projects or pages, or drafts.' },
  { value: 'settings', label: 'Settings, roles and integrations', detail: 'Shown without their secrets.' },
];

export const supportAccess = {
  list: () => call<SupportAccess>('GET', '/support-access'),
  views: (session: string) => call<SupportPageView[]>('GET', `/support-access/sessions/${session}/views`),
  approve: (id: string, areas: SupportArea[], hours: number) => call<void>('POST', `/support-access/${id}/approve`, { areas, hours }),
  decline: (id: string) => call<void>('POST', `/support-access/${id}/decline`),
  revoke: (id: string) => call<void>('POST', `/support-access/${id}/revoke`),
  offer: (areas: SupportArea[], hours: number, reason: string) => call<SupportGrantView>('POST', '/support-access/offers', { areas, hours, reason }),
  enter: (token: string) => call<SupportSessionInfo>('POST', '/support/enter', { token }),
  leave: () => call<void>('POST', '/support/leave'),
};
