'use client';

import { useEffect, useMemo, useState } from 'react';
import { cn, DataList, Dropdown, EmptyState, FormRow, Input, Page, StatGroup, useIsMobile } from '@company-brain/design-system';

import { plural, rows, StatusBadge } from '@/components/records/parts';
import { shortDate } from '@/lib/dates';
import { getWorkload, hours, mondayOf, type PersonLoad } from '@/lib/planning';
import { useData } from '@/lib/use-data';

const WEEKS = 4;
const PERIODS = [{ value: '0', label: 'This week and next 3' }, { value: String(WEEKS), label: 'The 4 weeks after that' }, { value: String(-WEEKS), label: 'The last 4 weeks' }];

const VIEWS = [{ value: 'grid', label: 'Grid' }, { value: 'list', label: 'List' }];

function monday(weeksAhead: number) {
  const d = new Date();
  d.setDate(d.getDate() + weeksAhead * 7);
  return mondayOf(d);
}

/** One week for one person: what the week holds, as a bar against their working hours. */
function Cell({ l }: { l: PersonLoad | undefined }) {
  if (!l) return <td className="px-2 py-2 text-center text-xs text-muted-foreground">–</td>;
  const cap = Math.max(1, l.capacityMinutes);
  const pct = (m: number) => `${Math.min(100, (m / cap) * 100)}%`;
  const meetings = Math.max(0, l.busyMinutes);
  const leave = Math.max(0, l.leaveMinutes);
  const booked = Math.min(l.estimatedMinutes, Math.max(0, cap - meetings - leave));
  const extra = Math.max(0, l.estimatedMinutes - l.availableMinutes);
  const title = [
    `${hours(l.estimatedMinutes)} estimated`,
    `${hours(meetings)} in meetings`,
    leave > 0 && `${hours(leave)} on leave`,
    `${hours(l.availableMinutes)} free of ${hours(l.capacityMinutes)}`,
    l.unestimatedTasks > 0 && `${l.unestimatedTasks} with no estimate`,
    l.loggedMinutes > 0 && `${hours(l.loggedMinutes)} logged`,
  ].filter(Boolean).join(' · ');
  return (
    <td className="px-2 py-2 align-middle" title={title}>
      <div className="flex h-2 w-full overflow-hidden rounded-full bg-muted" aria-hidden>
        {leave > 0 && <div className="h-full bg-border" style={{ width: pct(leave) }} />}
        <div className="h-full bg-muted-foreground/40" style={{ width: pct(meetings) }} />
        <div className={cn('h-full', l.overloaded ? 'bg-destructive' : 'bg-primary')} style={{ width: pct(booked) }} />
      </div>
      <p className={cn('mt-1 text-xs tabular-nums', l.overloaded ? 'font-medium text-destructive' : 'text-muted-foreground')}>
        {hours(l.estimatedMinutes)} / {hours(l.availableMinutes)} free{extra > 0 && `, ${hours(extra)} over`}
        {l.unestimatedTasks > 0 && <span className="text-muted-foreground"> · +{l.unestimatedTasks}</span>}
      </p>
      <span className="sr-only">{title}</span>
    </td>
  );
}

/** People down the side, weeks across the top: who is over, and when, at a glance. */
function Grid({ weeks, filter, overOnly }: { weeks: { weekStart: string; people: PersonLoad[] }[]; filter: string; overOnly: boolean }) {
  const people = useMemo(() => {
    const by = new Map<string, { id: string; name: string; weeks: Map<string, PersonLoad> }>();
    for (const w of weeks) {
      for (const p of w.people) {
        const row = by.get(p.membershipId) ?? { id: p.membershipId, name: p.name, weeks: new Map() };
        row.weeks.set(w.weekStart, p);
        by.set(p.membershipId, row);
      }
    }
    return [...by.values()].sort((a, b) => a.name.localeCompare(b.name));
  }, [weeks]);
  const q = filter.trim().toLowerCase();
  const shown = people.filter((p) => (!q || p.name.toLowerCase().includes(q)) && (!overOnly || [...p.weeks.values()].some((l) => l.overloaded)));
  return (
    <div className="overflow-x-auto rounded-lg border border-border bg-card">
      <table className="w-full min-w-[40rem] border-collapse text-sm">
        <caption className="sr-only">Estimated work against free time, per person and week</caption>
        <thead>
          <tr className="border-b border-border">
            <th scope="col" className="sticky left-0 z-10 w-32 bg-card px-3 py-2 text-left font-medium text-muted-foreground sm:w-48">Person</th>
            {weeks.map((w) => <th key={w.weekStart} scope="col" className="px-2 py-2 text-left font-medium text-muted-foreground">Week of {shortDate(w.weekStart)}</th>)}
          </tr>
        </thead>
        <tbody>
          {shown.map((p) => (
            <tr key={p.id} className="border-b border-border last:border-b-0">
              <th scope="row" className="sticky left-0 z-10 bg-card px-3 py-2 text-left font-medium text-foreground">{p.name}</th>
              {weeks.map((w) => <Cell key={w.weekStart} l={p.weeks.get(w.weekStart)} />)}
            </tr>
          ))}
          {shown.length === 0 && (
            <tr><td colSpan={weeks.length + 1} className="px-3 py-6 text-center text-sm text-muted-foreground">Nobody matches.</td></tr>
          )}
        </tbody>
      </table>
      <p className="flex flex-wrap items-center gap-4 border-t border-border px-3 py-2 text-xs text-muted-foreground">
        <span className="flex items-center gap-1.5"><span className="size-2 rounded-full bg-primary" /> Estimated work</span>
        <span className="flex items-center gap-1.5"><span className="size-2 rounded-full bg-muted-foreground/40" /> Meetings</span>
        <span className="flex items-center gap-1.5"><span className="size-2 rounded-full bg-border" /> Leave</span>
        <span className="flex items-center gap-1.5"><span className="size-2 rounded-full bg-destructive" /> More than fits</span>
      </p>
    </div>
  );
}

/** Work → Workload: each person's estimated work per week against their free time; overload is flagged. */
export function WorkloadPage() {
  const [period, setPeriod] = useState('0');
  const [view, setView] = useState('grid');
  // A phone is too narrow for weeks side by side: it starts on the list (the grid is still one tap away).
  const mobile = useIsMobile();
  useEffect(() => {
    if (mobile) setView('list');
  }, [mobile]);
  const [filter, setFilter] = useState('');
  const [overOnly, setOverOnly] = useState(false);
  const from = monday(Number(period));
  const load = useData(`workload-${from}`, () => getWorkload(from, WEEKS), []);
  const weeks = rows(load.data);
  const lines = weeks.flatMap((w) => w.people.map((p) => ({ ...p, week: w.weekStart })));
  const total = (f: (l: (typeof lines)[number]) => number) => lines.reduce((n, l) => n + f(l), 0);
  const over = lines.filter((l) => l.overloaded);
  const unestimated = total((l) => l.unestimatedTasks);
  return (
    <Page title="Workload" description="Estimated work due each week, against the hours people have free in their own working week, after meetings and leave. It counts only tasks with an assignee and a due date.">
      <FormRow>
        <Dropdown aria-label="Period" className="w-56" value={period} onChange={setPeriod} options={PERIODS} />
        <Dropdown aria-label="View" className="w-28" value={view} onChange={setView} options={VIEWS} />
        {view === 'grid' && (
          <>
            <Input aria-label="Search people" placeholder="Search people" className="w-48" value={filter} onChange={(e) => setFilter(e.target.value)} />
            <Dropdown aria-label="Load" className="w-36" value={overOnly ? 'over' : 'all'} onChange={(v) => setOverOnly(v === 'over')}
              options={[{ value: 'all', label: 'Everyone' }, { value: 'over', label: 'Too much only' }]} />
          </>
        )}
      </FormRow>
      {load.error && <p role="alert" className="text-sm text-destructive">{load.error}</p>}
      {lines.length > 0 && (
        <StatGroup
          stats={[
            { label: 'Estimated work', value: hours(total((l) => l.estimatedMinutes)) },
            { label: 'Free time', value: hours(total((l) => l.availableMinutes)) },
            { label: 'People with too much', value: new Set(over.map((l) => l.membershipId)).size, sub: over.length > 0 && `in ${plural(new Set(over.map((l) => l.week)).size, 'week')}` },
            { label: 'Tasks with no estimate', value: unestimated, sub: unestimated > 0 && 'not counted in the hours' },
          ]}
        />
      )}
      {view === 'grid' && lines.length > 0 && <Grid weeks={weeks} filter={filter} overOnly={overOnly} />}
      {view === 'grid' && load.data && lines.length === 0 && (
        <EmptyState icon="monitoring" title="Nothing scheduled" description="Give tasks a due date, an assignee and an estimate to see the load." />
      )}
      {view === 'list' && <DataList
        key={from}
        label="Workload"
        rows={lines}
        rowKey={(l) => `${l.week}-${l.membershipId}`}
        search={(l) => l.name}
        searchPlaceholder="Search people"
        filters={[
          { key: 'week', label: 'Week', options: weeks.map((w) => ({ value: w.weekStart, label: `Week of ${shortDate(w.weekStart)}` })), matches: (l, v) => l.week === v },
          { key: 'load', label: 'Load', options: [{ value: 'over', label: 'Too much' }, { value: 'ok', label: 'Fits' }], matches: (l, v) => l.overloaded === (v === 'over') },
        ]}
        columns={[
          { key: 'week', header: 'Week of', sort: (l) => l.week, cell: (l) => shortDate(l.week) },
          { key: 'name', header: 'Person', sort: (l) => l.name, cell: (l) => <span className="font-medium text-foreground">{l.name}</span> },
          { key: 'estimated', header: 'Estimated', align: 'right', sort: (l) => l.estimatedMinutes, cell: (l) => <>{hours(l.estimatedMinutes)}{l.unestimatedTasks > 0 && <span className="block text-xs text-muted-foreground">+{l.unestimatedTasks} with no estimate</span>}</> },
          { key: 'busy', header: 'In meetings', align: 'right', sort: (l) => l.busyMinutes, cell: (l) => hours(l.busyMinutes) },
          { key: 'leave', header: 'On leave', align: 'right', sort: (l) => l.leaveMinutes, cell: (l) => (l.leaveMinutes > 0 ? hours(l.leaveMinutes) : '–') },
          { key: 'free', header: 'Free', align: 'right', sort: (l) => l.availableMinutes, cell: (l) => hours(l.availableMinutes) },
          { key: 'logged', header: 'Logged', align: 'right', sort: (l) => l.loggedMinutes, cell: (l) => hours(l.loggedMinutes) },
          { key: 'status', header: 'Status', sort: (l) => (l.overloaded ? 0 : 1), cell: (l) => <StatusBadge status={l.overloaded ? 'overdue' : 'done'} label={l.overloaded ? 'Overloaded' : 'Fits'} /> },
        ]}
        empty={load.data && <EmptyState icon="monitoring" title="Nothing scheduled" description="Give tasks a due date, an assignee and an estimate to see the load." />}
      />}
    </Page>
  );
}
