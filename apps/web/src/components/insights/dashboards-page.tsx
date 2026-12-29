'use client';

import { useSearchParams } from 'next/navigation';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Button, Dropdown, Input, Page, Tabs, TabsContent, TabsList, TabsTrigger } from '@company-brain/design-system';

import { PersonSelect } from '@/components/people/people-picker';
import { usePeople, useTeams } from '@/components/records/parts';
import { getAccess, getSprints, NO_FILTERS, rangeOf, type DashboardFilters } from '@/lib/dashboards';
import { useData } from '@/lib/use-data';
import { listProjects } from '@/lib/work';
import { useDashboard } from './dashboard-parts';
import { GoalsTab, PeopleMoneyTab, RequestsTab, SprintsTab, WorkTab } from './dashboard-tabs';
import { scopedKey } from '@/lib/company';

const TABS = [
  { key: 'work', label: 'Work' },
  { key: 'sprints', label: 'Sprints' },
  { key: 'goals', label: 'Goals' },
  { key: 'requests', label: 'Requests' },
  { key: 'money', label: 'People & money' },
] as const;
type Tab = (typeof TABS)[number]['key'];

/** Which filters apply to which tab: only those show in the bar. */
const APPLIES: Record<Tab, (keyof DashboardFilters)[]> = {
  work: ['range', 'project', 'team', 'person', 'type', 'priority'],
  sprints: ['project', 'sprint'],
  goals: ['range', 'team', 'person'],
  requests: ['range', 'category', 'team', 'person'],
  money: ['range', 'team'],
};

const RANGES = [
  { value: '14', label: 'Last 14 days' },
  { value: '30', label: 'Last 30 days' },
  { value: '90', label: 'Last 90 days' },
  { value: 'quarter', label: 'This quarter' },
  { value: '365', label: 'Last 12 months' },
  { value: 'custom', label: 'Custom dates' },
];
const TYPES = [{ value: 'task', label: 'Tasks' }, { value: 'story', label: 'Stories' }, { value: 'bug', label: 'Bugs' }, { value: 'epic', label: 'Epics' }];
const PRIORITIES = [{ value: '4', label: 'Urgent' }, { value: '3', label: 'High' }, { value: '2', label: 'Medium' }, { value: '1', label: 'Low' }, { value: '0', label: 'No priority' }];
const CATEGORIES = [{ value: 'it', label: 'IT' }, { value: 'hr', label: 'HR' }, { value: 'leave', label: 'Leave' }, { value: 'procurement', label: 'Procurement' }, { value: 'other', label: 'Other' }];
const KEYS = Object.keys(NO_FILTERS) as (keyof DashboardFilters)[];
const STORE = 'insights-dashboard-filters';

/** The tab and filters live in the address, so a view can be shared; the last ones used are remembered on this device. */
function useFilters(): [Tab, DashboardFilters, (tab: Tab, f: DashboardFilters) => void] {
  const params = useSearchParams();
  const fromUrl = useMemo(() => {
    const f = { ...NO_FILTERS };
    let any = false;
    for (const k of KEYS) {
      const v = params?.get(k);
      if (v !== null && v !== undefined) {
        f[k] = v;
        any = true;
      }
    }
    return any ? f : null;
  }, [params]);
  const linkedTab = (TABS.find((t) => t.key === params?.get('tab'))?.key ?? 'work') as Tab;
  const [tab, setTabState] = useState<Tab>(linkedTab);
  const [filters, setFilters] = useState<DashboardFilters>(fromUrl ?? NO_FILTERS);
  useEffect(() => {
    if (fromUrl) return;
    try {
      const saved = JSON.parse(localStorage.getItem(scopedKey(STORE)) ?? 'null') as Partial<DashboardFilters> | null;
      if (saved) setFilters({ ...NO_FILTERS, ...Object.fromEntries(KEYS.filter((k) => typeof saved[k] === 'string').map((k) => [k, saved[k]])) });
    } catch {
      /* nothing saved */
    }
  }, [fromUrl]);
  const set = useCallback((t: Tab, f: DashboardFilters) => {
    setTabState(t);
    setFilters(f);
    const q = new URLSearchParams({ tab: t });
    for (const k of KEYS) if (f[k] && f[k] !== NO_FILTERS[k]) q.set(k, f[k]);
    window.history.replaceState(null, '', `?${q.toString()}`);
    try {
      localStorage.setItem(scopedKey(STORE), JSON.stringify(f));
    } catch {
      /* storage full or blocked */
    }
  }, []);
  return [tab, filters, set];
}

/** Insights → Dashboards: charts in tabs, with one row of filters that scopes everything below it. */
export function DashboardsPage() {
  const [tab, f, set] = useFilters();
  const access = useDashboard('insights-access', () => getAccess()).data;
  const projects = useData('projects', () => listProjects(), []);
  const teams = useTeams();
  const people = usePeople();
  const sprints = useDashboard(tab === 'sprints' ? `sprints|${f.project}` : null, () => getSprints(f.project));
  const sprintList = Array.isArray(sprints.data) ? sprints.data : [];
  const sprintId = sprintList.find((s) => s.id === f.sprint)?.id ?? sprintList[0]?.id ?? null;
  const tabs = TABS.filter((t) => t.key !== 'money' || !access || access.people || access.money);
  const shown = APPLIES[tab];
  const change = (k: keyof DashboardFilters, v: string) => set(tab, { ...f, [k]: v, ...(k === 'project' ? { sprint: '' } : {}) });
  const r = rangeOf(f);
  const isDefault = shown.every((k) => f[k] === NO_FILTERS[k]);

  return (
    <Page title="Dashboards" description="How work, goals, requests, people and money are moving. Every number is one you are allowed to see.">
      <Tabs value={tab} onValueChange={(t) => set(t as Tab, f)}>
        <TabsList>
          {tabs.map((t) => <TabsTrigger key={t.key} value={t.key}>{t.label}</TabsTrigger>)}
        </TabsList>
        <div role="toolbar" aria-label="Filters" className="sticky top-0 z-20 -mx-1 flex flex-wrap items-center gap-2 bg-background/95 px-1 py-3 backdrop-blur">
          {shown.includes('range') && (
            <>
              <Dropdown aria-label="Date range" className="w-auto min-w-40" value={f.range} options={RANGES}
                onChange={(v) => set(tab, { ...f, range: v, ...(v === 'custom' && !f.from ? { from: r.from, to: r.to } : {}) })} />
              {f.range === 'custom' && (
                <>
                  <Input type="date" aria-label="From" className="w-auto" value={f.from} max={f.to || undefined} onChange={(e) => change('from', e.target.value)} />
                  <span className="text-xs text-muted-foreground">to</span>
                  <Input type="date" aria-label="To" className="w-auto" value={f.to} min={f.from || undefined} onChange={(e) => change('to', e.target.value)} />
                </>
              )}
            </>
          )}
          {shown.includes('project') && (
            <Dropdown aria-label="Project" className="w-auto min-w-40" value={f.project}
              options={[{ value: '', label: 'All projects' }, ...(Array.isArray(projects.data) ? projects.data : []).map((p) => ({ value: p.id, label: p.name }))]}
              onChange={(v) => change('project', v)} />
          )}
          {shown.includes('sprint') && sprintList.length > 0 && (
            <Dropdown aria-label="Sprint" className="w-auto min-w-48" value={sprintId ?? ''}
              options={sprintList.map((s) => ({ value: s.id, label: `${s.name}${f.project ? '' : ` · ${s.projectName}`}${s.status === 'active' ? ' (running)' : s.status === 'planned' ? ' (planned)' : ''}` }))}
              onChange={(v) => change('sprint', v)} />
          )}
          {shown.includes('team') && teams.length > 0 && (
            <Dropdown aria-label="Team" className="w-auto min-w-36" value={f.team} options={[{ value: '', label: 'All teams' }, ...teams]} onChange={(v) => change('team', v)} />
          )}
          {shown.includes('person') && (
            <PersonSelect aria-label="Person" className="w-auto min-w-36" value={f.person} people={people.pickable} noneLabel="Everyone" onChange={(v) => change('person', v)} />
          )}
          {shown.includes('type') && (
            <Dropdown aria-label="Type" className="w-auto min-w-32" value={f.type} options={[{ value: '', label: 'All types' }, ...TYPES]} onChange={(v) => change('type', v)} />
          )}
          {shown.includes('priority') && (
            <Dropdown aria-label="Priority" className="w-auto min-w-32" value={f.priority} options={[{ value: '', label: 'Any priority' }, ...PRIORITIES]} onChange={(v) => change('priority', v)} />
          )}
          {shown.includes('category') && (
            <Dropdown aria-label="Category" className="w-auto min-w-36" value={f.category} options={[{ value: '', label: 'All categories' }, ...CATEGORIES]} onChange={(v) => change('category', v)} />
          )}
          {!isDefault && <Button size="sm" variant="ghost" onClick={() => set(tab, { ...NO_FILTERS })}>Clear</Button>}
          {shown.includes('range') && <span className="ml-auto text-xs text-muted-foreground">{r.from} to {r.to}</span>}
        </div>
        <TabsContent value="work">{tab === 'work' && <WorkTab f={f} manager={!!access?.manager} />}</TabsContent>
        <TabsContent value="sprints">{tab === 'sprints' && (sprints.data ? <SprintsTab f={f} sprintId={sprintId} /> : <p className="py-8 text-sm text-muted-foreground">Loading sprints…</p>)}</TabsContent>
        <TabsContent value="goals">{tab === 'goals' && <GoalsTab f={f} />}</TabsContent>
        <TabsContent value="requests">{tab === 'requests' && <RequestsTab f={f} />}</TabsContent>
        <TabsContent value="money">
          {tab === 'money' && access && (access.people || access.money ? <PeopleMoneyTab f={f} access={access} /> : <p className="py-8 text-sm text-muted-foreground">People and money numbers are for the people who manage them.</p>)}
        </TabsContent>
      </Tabs>
    </Page>
  );
}
