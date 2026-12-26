'use client';

import { Dropdown, Label, StatGroup, Switch } from '@company-brain/design-system';

import type { GoalSummary } from '@/lib/planning';

export interface GoalFilter {
  level: 'all' | GoalSummary['level'];
  owner: string; // 'all' or a membership id
  period: 'all' | 'current';
  archived: boolean;
}

export const NO_FILTER: GoalFilter = { level: 'all', owner: 'all', period: 'all', archived: false };

const DAY = 86_400_000;

/** "Current" means today falls inside the goal's dates; a goal with no dates always counts as current. */
function current(g: GoalSummary, today: string) {
  return (!g.periodStart || g.periodStart <= today) && (!g.periodEnd || g.periodEnd >= today);
}

export function filterGoals(goals: GoalSummary[], f: GoalFilter, now = new Date()): GoalSummary[] {
  const today = now.toISOString().slice(0, 10);
  return goals.filter(
    (g) =>
      (f.archived || !g.archived) &&
      (f.level === 'all' || g.level === f.level) &&
      (f.owner === 'all' || g.ownerId === f.owner) &&
      (f.period === 'all' || current(g, today)),
  );
}

/** Figures over the goals shown: how many, how far along on average, how many need attention, and which have gone quiet. */
export function GoalStats({ goals, now = new Date() }: { goals: GoalSummary[]; now?: Date }) {
  const live = goals.filter((g) => !g.archived);
  const average = live.length ? Math.round(live.reduce((n, g) => n + g.progress, 0) / live.length) : 0;
  const attention = live.filter((g) => g.health === 'at_risk' || g.health === 'off_track').length;
  const onTrack = live.filter((g) => g.health === 'on_track').length;
  const quiet = live.filter((g) => !g.lastUpdateAt || now.getTime() - new Date(g.lastUpdateAt).getTime() > 30 * DAY).length;
  return (
    <StatGroup
      stats={[
        { label: 'Goals shown', value: live.length },
        { label: 'Average progress', value: `${average}%` },
        { label: 'Need attention', value: attention, sub: `${onTrack} on track` },
        { label: 'No check-in for 30 days', value: quiet },
      ]}
    />
  );
}

/** Narrow the goal tree by who it is for, who owns it and when it runs; archived goals only on request. */
export function GoalFilters({ goals, value, onChange }: { goals: GoalSummary[]; value: GoalFilter; onChange: (f: GoalFilter) => void }) {
  const owners = [...new Map(goals.map((g) => [g.ownerId, g.ownerName])).entries()].sort((a, b) => a[1].localeCompare(b[1]));
  return (
    <div role="group" aria-label="Filter goals" className="flex flex-wrap items-center gap-2">
      <Dropdown
        aria-label="Who it is for"
        size="sm"
        className="w-auto min-w-36"
        value={value.level}
        onChange={(level) => onChange({ ...value, level: level as GoalFilter['level'] })}
        options={[
          { value: 'all', label: 'All levels' },
          { value: 'company', label: 'Company' },
          { value: 'department', label: 'Departments' },
          { value: 'team', label: 'Teams' },
          { value: 'individual', label: 'Personal' },
        ]}
      />
      <Dropdown
        aria-label="Owner"
        size="sm"
        className="w-auto min-w-40"
        value={value.owner}
        onChange={(owner) => onChange({ ...value, owner: String(owner) })}
        options={[{ value: 'all', label: 'Any owner' }, ...owners.map(([id, name]) => ({ value: id, label: name }))]}
      />
      <Dropdown
        aria-label="When"
        size="sm"
        className="w-auto min-w-36"
        value={value.period}
        onChange={(period) => onChange({ ...value, period: period as GoalFilter['period'] })}
        options={[
          { value: 'all', label: 'Any time' },
          { value: 'current', label: 'Running now' },
        ]}
      />
      <span className="ml-1 flex items-center gap-2">
        <Switch id="goals-archived" checked={value.archived} onCheckedChange={(archived) => onChange({ ...value, archived })} />
        <Label htmlFor="goals-archived" className="font-normal text-muted-foreground">Show archived</Label>
      </span>
    </div>
  );
}
