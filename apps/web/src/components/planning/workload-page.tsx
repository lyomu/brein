'use client';

import { useState } from 'react';
import { DataList, Dropdown, EmptyState, FormRow, Page, StatGroup } from '@company-brain/design-system';

import { plural, rows, StatusBadge } from '@/components/records/parts';
import { shortDate } from '@/lib/dates';
import { getWorkload, hours, mondayOf } from '@/lib/planning';
import { useData } from '@/lib/use-data';

const WEEKS = 4;
const PERIODS = [{ value: '0', label: 'This week and next 3' }, { value: String(WEEKS), label: 'The 4 weeks after that' }, { value: String(-WEEKS), label: 'The last 4 weeks' }];

function monday(weeksAhead: number) {
  const d = new Date();
  d.setDate(d.getDate() + weeksAhead * 7);
  return mondayOf(d);
}

/** Work → Workload: each person's estimated work per week against their free time; overload is flagged. */
export function WorkloadPage() {
  const [period, setPeriod] = useState('0');
  const from = monday(Number(period));
  const load = useData(`workload-${from}`, () => getWorkload(from, WEEKS), []);
  const weeks = rows(load.data);
  const lines = weeks.flatMap((w) => w.people.map((p) => ({ ...p, week: w.weekStart })));
  const total = (f: (l: (typeof lines)[number]) => number) => lines.reduce((n, l) => n + f(l), 0);
  const over = lines.filter((l) => l.overloaded);
  const unestimated = total((l) => l.unestimatedTasks);
  return (
    <Page title="Workload" description="Estimated work due each week, against the hours people have free. It counts only tasks with an assignee and a due date.">
      <FormRow><Dropdown aria-label="Period" className="w-56" value={period} onChange={setPeriod} options={PERIODS} /></FormRow>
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
      <DataList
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
          { key: 'free', header: 'Free', align: 'right', sort: (l) => l.availableMinutes, cell: (l) => hours(l.availableMinutes) },
          { key: 'logged', header: 'Logged', align: 'right', sort: (l) => l.loggedMinutes, cell: (l) => hours(l.loggedMinutes) },
          { key: 'status', header: 'Status', sort: (l) => (l.overloaded ? 0 : 1), cell: (l) => <StatusBadge status={l.overloaded ? 'overdue' : 'done'} label={l.overloaded ? 'Overloaded' : 'Fits'} /> },
        ]}
        empty={load.data && <EmptyState icon="monitoring" title="Nothing scheduled" description="Give tasks a due date, an assignee and an estimate to see the load." />}
      />
    </Page>
  );
}
