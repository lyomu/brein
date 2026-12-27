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
export type SupportRepair = 'restore' | 'workflow' | 'sharing' | 'integrations';
export type SupportChange = Schema<'SupportChange'>;
export type SupportRepairsView = Schema<'SupportRepairsView'>;
export type SupportTrash = Schema<'SupportTrash'>;
export type SupportShared = Schema<'SupportShared'>;
export type RepairPerson = Schema<'RepairPerson'>;

/*
 * A support session's reads are logged as API paths (SupportRoutes). This names each one for people: what kind of page it was and,
 * where the workspace's own people can open it, where it is. An unknown path is shown as it is, so nothing logged is ever hidden.
 */
type PageName = { pattern: RegExp; name: (m: RegExpMatchArray) => string; href?: (m: RegExpMatchArray) => string };
const ID = '([0-9a-fA-F-]{36})';
const project = (m: RegExpMatchArray) => `/work/projects/${m[1]}`;
const wikiPage = (m: RegExpMatchArray) => `/knowledge/wiki/${m[1]}`;
const pageNames: PageName[] = [
  { pattern: /^\/work\/projects$/, name: () => 'Projects list', href: () => '/work/projects' },
  { pattern: new RegExp(`^/work/projects/${ID}$`), name: () => 'A project', href: project },
  { pattern: new RegExp(`^/work/projects/${ID}/tasks$`), name: () => 'A project’s tasks', href: project },
  { pattern: new RegExp(`^/work/projects/${ID}/views$`), name: () => 'A project’s saved views', href: project },
  { pattern: new RegExp(`^/work/projects/${ID}/milestones$`), name: () => 'A project’s milestones', href: project },
  { pattern: new RegExp(`^/work/projects/${ID}/statuses$`), name: () => 'A project’s statuses', href: project },
  { pattern: /^\/work\/tasks\/by-key\/([^/]+)$/, name: (m) => `Task ${decodeURIComponent(m[1] ?? '')}`, href: (m) => `/work/tasks/${m[1]}` },
  { pattern: new RegExp(`^/work/tasks/${ID}$`), name: () => 'A task' },
  { pattern: new RegExp(`^/work/tasks/${ID}/comments$`), name: () => 'A task’s comments' },
  { pattern: new RegExp(`^/work/tasks/${ID}/dependencies$`), name: () => 'A task’s dependencies' },
  { pattern: new RegExp(`^/work/tasks/${ID}/events$`), name: () => 'A task’s history' },
  { pattern: /^\/wiki\/pages$/, name: () => 'Wiki pages list', href: () => '/knowledge/wiki' },
  { pattern: new RegExp(`^/wiki/pages/${ID}$`), name: () => 'A wiki page', href: wikiPage },
  { pattern: new RegExp(`^/wiki/pages/${ID}/comments$`), name: () => 'A wiki page’s comments', href: wikiPage },
  { pattern: /^\/access\/roles$/, name: () => 'Roles and permissions', href: () => '/admin/roles' },
  { pattern: /^\/access\/sso$/, name: () => 'Single sign-on settings', href: () => '/admin/sso' },
  { pattern: /^\/governance\/policy$/, name: () => 'Data and privacy settings', href: () => '/admin/data' },
  { pattern: /^\/integrations$/, name: () => 'Integrations', href: () => '/admin/integrations' },
  { pattern: /^\/locations$/, name: () => 'Locations', href: () => '/admin/locations' },
  { pattern: /^\/(auth\/me|support\/session|support\/repairs)$/, name: () => 'Session details' },
  { pattern: /^\/support\/repairs\/trash$/, name: () => 'Archived and deleted items' },
  { pattern: /^\/support\/repairs\/shared$/, name: () => 'Sharing levels' },
  { pattern: /^\/support\/repairs\/people$/, name: () => 'People, for reassigning' },
];

export function supportPageName(path: string): { name: string; href?: string } {
  const bare = (path.split('?')[0] ?? path).replace(/^\/api\/v1/, '').replace(/\/$/, '');
  for (const p of pageNames) {
    const m = bare.match(p.pattern);
    if (m) return { name: p.name(m), href: p.href?.(m) };
  }
  return { name: path };
}

export const supportAreas: { value: SupportArea; label: string; detail: string }[] = [
  { value: 'work', label: 'Projects, tasks and shared wiki pages', detail: 'Only what everyone in the workspace can see. Never private projects or pages, or drafts.' },
  { value: 'settings', label: 'Settings, roles and integrations', detail: 'Shown without their secrets.' },
];

/** The repairs a workspace can let support make (ADR 0050), each needing the area it works in. */
export const supportRepairs: { value: SupportRepair; area: SupportArea; label: string; detail: string }[] = [
  { value: 'restore', area: 'work', label: 'Restore archived projects and deleted wiki pages', detail: 'Only ones shared with the workspace.' },
  { value: 'workflow', area: 'work', label: 'Move tasks between statuses and reassign tasks', detail: 'For example, tasks left with someone who has gone.' },
  { value: 'sharing', area: 'work', label: 'Change who in the workspace can see a project or wiki page', detail: 'The workspace-wide level only, never individual people.' },
  { value: 'integrations', area: 'settings', label: 'Run an integration’s sync again', detail: 'As the person who connected it.' },
];

export const repairNames: Record<string, string> = Object.fromEntries(supportRepairs.map((r) => [r.value, r.label]));

/** Before and after, as a short line: "status: todo → done". */
export function changeSummary(c: { before: Record<string, unknown>; after: Record<string, unknown> }): string {
  return Object.keys({ ...c.before, ...c.after })
    .filter((k) => k !== 'tasks')
    .map((k) => `${k}: ${String(c.before[k] ?? '—')} → ${String(c.after[k] ?? '—')}`)
    .join('; ');
}

export const supportAccess = {
  list: () => call<SupportAccess>('GET', '/support-access'),
  views: (session: string) => call<SupportPageView[]>('GET', `/support-access/sessions/${session}/views`),
  changes: (session: string) => call<SupportChange[]>('GET', `/support-access/sessions/${session}/changes`),
  approve: (id: string, areas: SupportArea[], hours: number, repairs: SupportRepair[] = []) =>
    call<void>('POST', `/support-access/${id}/approve`, { areas, hours, repairs }),
  decline: (id: string) => call<void>('POST', `/support-access/${id}/decline`),
  revoke: (id: string) => call<void>('POST', `/support-access/${id}/revoke`),
  offer: (areas: SupportArea[], hours: number, reason: string, repairs: SupportRepair[] = []) =>
    call<SupportGrantView>('POST', '/support-access/offers', { areas, hours, reason, repairs }),
  enter: (token: string) => call<SupportSessionInfo>('POST', '/support/enter', { token }),
  leave: () => call<void>('POST', '/support/leave'),
};

/** Inside a support session: the repairs the workspace allowed. */
export const repairs = {
  mine: () => call<SupportRepairsView>('GET', '/support/repairs'),
  trash: () => call<SupportTrash>('GET', '/support/repairs/trash'),
  shared: () => call<SupportShared>('GET', '/support/repairs/shared'),
  people: () => call<RepairPerson[]>('GET', '/support/repairs/people'),
  restoreProject: (id: string) => call<SupportChange>('POST', `/support/repairs/projects/${id}/restore`),
  restorePage: (id: string) => call<SupportChange>('POST', `/support/repairs/wiki-pages/${id}/restore`),
  taskStatus: (id: string, status: string) => call<SupportChange>('POST', `/support/repairs/tasks/${id}/status`, { status }),
  reassign: (fromId: string, toId: string, projectId?: string) => call<SupportChange>('POST', '/support/repairs/reassign', { fromId, toId, projectId }),
  projectAccess: (id: string, level: string) => call<SupportChange>('POST', `/support/repairs/projects/${id}/workspace-access`, { level }),
  pageAccess: (id: string, level: string) => call<SupportChange>('POST', `/support/repairs/wiki-pages/${id}/workspace-access`, { level }),
  syncIntegration: (id: string) => call<SupportChange>('POST', `/support/repairs/integrations/${id}/sync`),
};
