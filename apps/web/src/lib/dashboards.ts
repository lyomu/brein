import type { Schema } from '@company-brain/api-client';

import { asList, makeCall, preview } from './api-call';

const call = makeCall('/api/v1/insights');

export type DashboardAccess = Schema<'DashboardAccess'>;
export type WorkDashboard = Schema<'WorkDashboard'>;
export type SprintChoice = Schema<'SprintChoice'>;
export type SprintBurndown = Schema<'SprintBurndown'>;
export type RequestDashboard = Schema<'RequestDashboard'>;
export type GoalDashboard = Schema<'GoalDashboard'>;
export type PeopleDashboard = Schema<'PeopleDashboard'>;
export type MoneyDashboard = Schema<'MoneyDashboard'>;
export type CountBucket = Schema<'CountBucket'>;
export type NamedCount = Schema<'NamedCount'>;

/** The filters in the address bar. Empty strings mean "not set". */
export interface DashboardFilters {
  range: string;
  from: string;
  to: string;
  project: string;
  sprint: string;
  team: string;
  person: string;
  type: string;
  priority: string;
  category: string;
}

export const NO_FILTERS: DashboardFilters = { range: '30', from: '', to: '', project: '', sprint: '', team: '', person: '', type: '', priority: '', category: '' };

const iso = (d: Date) => d.toISOString().slice(0, 10);

/** The from and to dates a filter set means: a preset (last N days, this quarter) or the custom dates. */
export function rangeOf(f: DashboardFilters, today = new Date()): { from: string; to: string } {
  const end = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate()));
  if (f.range === 'custom' && f.from && f.to) return { from: f.from, to: f.to };
  if (f.range === 'quarter') {
    const q = Math.floor(end.getUTCMonth() / 3) * 3;
    return { from: iso(new Date(Date.UTC(end.getUTCFullYear(), q, 1))), to: iso(end) };
  }
  const days = Number(f.range) > 0 ? Number(f.range) : 30;
  return { from: iso(new Date(end.getTime() - (days - 1) * 86400000)), to: iso(end) };
}

function query(params: Record<string, string | undefined>) {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v) q.set(k, v);
  const s = q.toString();
  return s ? `?${s}` : '';
}

const emptyWork: WorkDashboard = {
  headline: { open: 0, overdue: 0, created: 0, resolved: 0, createdBefore: 0, resolvedBefore: 0 },
  createdResolved: [], flow: [], cycleTime: [], overdueByProject: [], velocity: [], completedByPerson: [], weekly: false,
};

export const getAccess = () =>
  preview<DashboardAccess>({ work: true, requests: true, goals: true, people: true, money: true, manager: true }, () => call('GET', '/access'));

export const getWork = (f: DashboardFilters) => {
  const r = rangeOf(f);
  return preview<WorkDashboard>(emptyWork, () =>
    call('GET', `/work${query({ ...r, projectId: f.project, teamId: f.team, personId: f.person, type: f.type, priority: f.priority })}`));
};

export const getSprints = (project: string) => preview<SprintChoice[]>([], async () => asList<SprintChoice>(await call('GET', `/sprints${query({ projectId: project })}`)));

export const getBurndown = (sprint: string) => call<SprintBurndown>('GET', `/sprints/${sprint}/burndown`);

export const getRequestsDashboard = (f: DashboardFilters) =>
  preview<RequestDashboard>(
    { headline: { open: 0, late: 0, created: 0, resolved: 0, createdBefore: 0, resolvedBefore: 0 }, createdResolved: [], openByAge: [], timeToResolve: [], onTime: [], openByForm: [], weekly: false },
    () => call('GET', `/requests${query({ ...rangeOf(f), category: f.category, teamId: f.team, personId: f.person })}`),
  );

export const getGoalsDashboard = (f: DashboardFilters) =>
  preview<GoalDashboard>(
    { headline: { goals: 0, averageProgress: 0, behind: 0, staleCheckIns: 0 }, health: [], progress: [], checkInAge: [], behind: [] },
    () => call('GET', `/goals${query({ ...rangeOf(f), teamId: f.team, personId: f.person })}`),
  );

export const getPeopleDashboard = (f: DashboardFilters) =>
  preview<PeopleDashboard>(
    { headline: { members: 0, joined: 0, joinedBefore: 0, onboarding: 0, offboarding: 0, leavePending: 0 }, joinedByMonth: [], leaveDaysByMonth: [], lifecycle: [] },
    () => call('GET', `/people${query({ ...rangeOf(f), teamId: f.team })}`),
  );

export const getMoneyDashboard = (f: DashboardFilters) =>
  preview<MoneyDashboard>(
    { headline: { currency: 'USD', budget: 0, spent: 0, spentBefore: 0, pending: 0, pendingCount: 0 }, spendByMonth: [], monthlyPace: 0, byCategory: [], pendingByAge: [] },
    () => call('GET', `/money${query(rangeOf(f))}`),
  );
