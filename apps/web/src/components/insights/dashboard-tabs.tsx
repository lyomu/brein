'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Segmented } from '@company-brain/design-system';

import { AreaStack, BarChart, ChartCard, ChartTable, Histogram, LineChart, SegmentBar, type ChartRow, type ChartSeries } from '@/components/charts';
import {
  getBurndown, getGoalsDashboard, getMoneyDashboard, getPeopleDashboard, getRequestsDashboard, getWork,
  type CountBucket, type DashboardAccess, type DashboardFilters,
} from '@/lib/dashboards';
import { dayLabel, Headline, HeadlineRow, money, monthLabel, useDashboard } from './dashboard-parts';

const filterKey = (f: DashboardFilters, ...keys: (keyof DashboardFilters)[]) => keys.map((k) => f[k]).join('|');

function bucketTable(b: CountBucket[], name: string) {
  return <ChartTable xName="Bucket" rows={b.map((x) => ({ x: x.key, label: x.label, values: { count: x.count } }))} series={[{ key: 'count', name, slot: 1 }]} />;
}

function Problem({ error }: { error: string | null }) {
  return error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null;
}

// ---- Work ------------------------------------------------------------------------------------

const CR: ChartSeries[] = [{ key: 'created', name: 'Created', slot: 1 }, { key: 'resolved', name: 'Resolved', slot: 2 }];
const FLOW: ChartSeries[] = [{ key: 'done', name: 'Done', slot: 3 }, { key: 'inProgress', name: 'In progress', slot: 1 }, { key: 'todo', name: 'To do', slot: 2 }];
const VELOCITY: ChartSeries[] = [{ key: 'committed', name: 'Planned at the start', slot: 1 }, { key: 'completed', name: 'Completed', slot: 3 }];

export function WorkTab({ f, manager }: { f: DashboardFilters; manager: boolean }) {
  const router = useRouter();
  const w = useDashboard(`work|${filterKey(f, 'range', 'from', 'to', 'project', 'team', 'person', 'type', 'priority')}`, () => getWork(f));
  const d = w.data;
  if (!d) return <><Problem error={w.error} /><p className="py-8 text-sm text-muted-foreground">Loading the numbers…</p></>;
  const weekly = d.weekly;
  const cr: ChartRow[] = d.createdResolved.map((x) => ({ x: x.day, label: dayLabel(x.day, weekly), values: { created: x.created, resolved: x.resolved } }));
  const flow: ChartRow[] = d.flow.map((x) => ({ x: x.day, label: dayLabel(x.day, weekly), values: { done: x.done, inProgress: x.inProgress, todo: x.todo } }));
  const vel: ChartRow[] = d.velocity.map((x) => ({ x: x.sprintId, label: x.name, values: { committed: x.committed, completed: x.completed } }));
  const overdue: ChartRow[] = d.overdueByProject.map((x) => ({ x: x.projectId, label: x.name, values: { count: x.count } }));
  const people: ChartRow[] = d.completedByPerson.map((x) => ({ x: x.personId, label: x.name, values: { count: x.count } }));
  const h = d.headline;
  const nothing = cr.every((r) => !r.values.created && !r.values.resolved);
  return (
    <div className="space-y-4">
      <Problem error={w.error} />
      <HeadlineRow>
        <Headline label="Open now" value={h.open} href="/work/my-tasks" />
        <Headline label="Overdue" value={h.overdue} upIsGood={false} href="/insights/risks" />
        <Headline label="Created" value={h.created} before={h.createdBefore} />
        <Headline label="Resolved" value={h.resolved} before={h.resolvedBefore} />
      </HeadlineRow>
      <div className="grid gap-4 lg:grid-cols-2">
        <ChartCard title="Created vs resolved" description={`Tasks opened and finished each ${weekly ? 'week' : 'day'}.`} loading={w.loading}
          empty={nothing ? 'No tasks were created or finished in this range.' : null} table={<ChartTable rows={cr} series={CR} />}>
          <LineChart rows={cr} series={CR} summary={`${h.created} created and ${h.resolved} resolved in the range`} />
        </ChartCard>
        <ChartCard title="Cumulative flow" description="How much work sat in each state, day by day. A widening middle band means work is piling up in progress." loading={w.loading}
          empty={flow.every((r) => !r.values.done && !r.values.inProgress && !r.values.todo) ? 'No work in this range yet.' : null} table={<ChartTable rows={flow} series={FLOW} />}>
          <AreaStack rows={flow} series={FLOW} summary="Tasks to do, in progress and done over the range" />
        </ChartCard>
        <ChartCard title="Cycle time" description={`From created to done, for work finished in the range${h.medianCycleDays != null ? `. Half took under ${h.medianCycleDays} days` : ''}.`} loading={w.loading}
          empty={d.cycleTime.every((b) => !b.count) ? 'Nothing was finished in this range.' : null} table={bucketTable(d.cycleTime, 'Tasks')}>
          <Histogram buckets={d.cycleTime} name="Tasks" unit="tasks" summary={`Cycle time of tasks finished in the range; median ${h.medianCycleDays ?? 'not known'} days`} />
        </ChartCard>
        <ChartCard title="Overdue by project" description="Open tasks past their due date. Choose a bar to open the project." loading={w.loading}
          empty={overdue.length ? null : 'Nothing is overdue.'} table={<ChartTable xName="Project" rows={overdue} series={[{ key: 'count', name: 'Overdue', slot: 8 }]} />}>
          <BarChart horizontal endLabels rows={overdue} series={[{ key: 'count', name: 'Overdue tasks', slot: 8 }]} unit="tasks" summary={`Overdue tasks in ${overdue.length} projects`}
            onSelect={(r) => router.push(`/work/projects/${r.x}`)} />
        </ChartCard>
        <ChartCard title="Velocity" description="Per sprint: what was planned when it began, and what got completed." loading={w.loading}
          empty={!f.project ? 'Choose a project to see its sprints.' : vel.length ? null : 'This project has no started sprints yet.'}
          table={<ChartTable xName="Sprint" rows={vel} series={VELOCITY} />}>
          <BarChart rows={vel} series={VELOCITY} unit="tasks" summary={`Planned and completed tasks in the last ${vel.length} sprints`} />
        </ChartCard>
        {manager && (
          <ChartCard title="Completed by person" description="Tasks finished in the range, by who they were assigned to." loading={w.loading}
            empty={people.length ? null : 'No assigned tasks were finished in this range.'} table={<ChartTable xName="Person" rows={people} series={[{ key: 'count', name: 'Completed', slot: 1 }]} />}>
            <BarChart horizontal endLabels rows={people} series={[{ key: 'count', name: 'Completed', slot: 1 }]} unit="tasks" summary={`Completed tasks for ${people.length} people`} />
          </ChartCard>
        )}
      </div>
    </div>
  );
}

// ---- Sprints ---------------------------------------------------------------------------------

export function SprintsTab({ f, sprintId }: { f: DashboardFilters; sprintId: string | null }) {
  const [unit, setUnit] = useState<'tasks' | 'hours'>('tasks');
  const b = useDashboard(sprintId ? `burndown|${sprintId}` : null, () => getBurndown(sprintId!));
  const w = useDashboard(b.data ? `velocity|${b.data.sprint.projectId}` : null, () => getWork({ ...f, project: b.data!.sprint.projectId, range: '90', person: '', team: '', type: '', priority: '' }));
  if (!sprintId) return <p className="py-8 text-sm text-muted-foreground">There are no sprints you can see yet. Sprints are planned on a project's Backlog.</p>;
  const d = b.data;
  if (!d) return <><Problem error={b.error} /><p className="py-8 text-sm text-muted-foreground">Loading the sprint…</p></>;
  const hours = unit === 'hours' && d.hasEstimates;
  const key = hours ? 'remainingHours' : 'remaining';
  const today = new Date().toISOString().slice(0, 10);
  const rows: ChartRow[] = d.days.map((x) => {
    const values: Record<string, number> = {};
    const v = x[key];
    if (v !== null && v !== undefined) values.remaining = v;
    return { x: x.day, label: dayLabel(x.day), values };
  });
  // The ideal line is drawn in tasks; in hours it scales by the starting estimate.
  const startHours = d.days[0]?.remainingHours ?? 0;
  const startTasks = d.days[0]?.scope ?? 0;
  const ideal = Object.fromEntries(d.days.map((x) => [x.day, hours ? (startTasks ? (x.ideal / startTasks) * startHours : 0) : x.ideal]));
  const up: ChartRow[] = d.days.map((x) => {
    const values: Record<string, number> = { scope: x.scope };
    if (x.completed !== null && x.completed !== undefined) values.completed = x.completed;
    return { x: x.day, label: dayLabel(x.day), values };
  });
  const changes = d.days.filter((x) => x.added || x.removed);
  const vel = (w.data?.velocity ?? []).map((x) => ({ x: x.sprintId, label: x.name, values: { committed: x.committed, completed: x.completed } }));
  const s = d.sprint;
  return (
    <div className="space-y-4">
      <Problem error={b.error} />
      <HeadlineRow>
        <Headline label="Still to do" value={hours ? d.remainingHours : d.remaining} text={hours ? `${d.remainingHours} h` : undefined} upIsGood={false} />
        <Headline label="Completed" value={d.completed} hint={`of ${d.scope} in the sprint`} />
        <Headline label="Added after the start" value={d.days.reduce((a, x) => a + x.added, 0)} hint="scope that joined mid-sprint" />
        <Headline label="Days left" value={Math.max(0, d.days.filter((x) => x.day > today).length)} hint={s.endsOn ? `ends ${dayLabel(s.endsOn)}` : 'no end date set'} />
      </HeadlineRow>
      <ChartCard
        title={`Burndown: ${s.name}`}
        description={`${s.projectName} · ${s.status === 'active' ? 'running' : s.status}. What was still open at the end of each day, against a steady pace to zero.`}
        loading={b.loading}
        action={d.hasEstimates ? <Segmented label="Count in" value={unit} onChange={(v) => setUnit(v as 'tasks' | 'hours')} options={[{ value: 'tasks', label: 'Tasks' }, { value: 'hours', label: 'Hours' }]} /> : undefined}
        empty={d.scope === 0 && d.days.every((x) => !x.scope) ? 'Nothing is in this sprint yet.' : null}
        table={<ChartTable rows={rows} series={[{ key: 'remaining', name: hours ? 'Hours left' : 'Tasks left', slot: 1 }]} extra={{ name: 'Ideal', values: ideal }} />}
      >
        <LineChart rows={rows} series={[{ key: 'remaining', name: hours ? 'Hours left' : 'Tasks left', slot: 1 }]} reference={{ name: 'Ideal pace', values: ideal }}
          marker={rows.some((r) => r.x === today) ? { x: today, name: 'Today' } : undefined} height={260} unit={hours ? 'h' : 'tasks'}
          summary={`${s.name}: ${hours ? `${d.remainingHours} hours` : `${d.remaining} tasks`} left of ${d.scope}`} />
      </ChartCard>
      <div className="grid gap-4 lg:grid-cols-2">
        <ChartCard title="Burn-up" description="The sprint's scope and what is done. A rising scope line is work added after planning." loading={b.loading}
          table={<ChartTable rows={up} series={[{ key: 'scope', name: 'Scope', slot: 2 }, { key: 'completed', name: 'Completed', slot: 3 }]} />}>
          <LineChart rows={up} series={[{ key: 'scope', name: 'Scope', slot: 2 }, { key: 'completed', name: 'Completed', slot: 3 }]} unit="tasks" summary={`Scope ${d.scope}, completed ${d.completed}`} />
        </ChartCard>
        <ChartCard title="Velocity" description={`The last sprints of ${s.projectName}.`} loading={w.loading}
          empty={vel.length ? null : 'No started sprints yet.'} table={<ChartTable xName="Sprint" rows={vel} series={VELOCITY} />}>
          <BarChart rows={vel} series={VELOCITY} unit="tasks" summary={`Planned and completed tasks in ${vel.length} sprints`} />
        </ChartCard>
      </div>
      {changes.length > 0 && (
        <section className="rounded-lg border border-border bg-card p-4">
          <h3 className="text-sm font-semibold">Scope changes</h3>
          <ul className="mt-2 space-y-1 text-sm">
            {changes.map((x) => (
              <li key={x.day} className="flex gap-3"><span className="w-16 text-muted-foreground">{dayLabel(x.day)}</span>
                <span>{[x.added ? `${x.added} added` : '', x.removed ? `${x.removed} taken out` : ''].filter(Boolean).join(', ')}</span></li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

// ---- Goals -----------------------------------------------------------------------------------

export function GoalsTab({ f }: { f: DashboardFilters }) {
  const router = useRouter();
  const g = useDashboard(`goals|${filterKey(f, 'range', 'from', 'to', 'team', 'person')}`, () => getGoalsDashboard(f));
  const d = g.data;
  if (!d) return <><Problem error={g.error} /><p className="py-8 text-sm text-muted-foreground">Loading the goals…</p></>;
  const lines = d.progress.filter((l) => l.points.length > 0);
  const series: ChartSeries[] = lines.map((l, i) => ({ key: l.goalId, name: l.title, slot: i + 1 }));
  // One row per day any goal checked in; each goal carries its last figure forward.
  const days = [...new Set(lines.flatMap((l) => l.points.map((p) => p.day)))].sort();
  const last: Record<string, number> = {};
  const rows: ChartRow[] = days.map((day) => {
    for (const l of lines) {
      const p = l.points.find((x) => x.day === day);
      if (p) last[l.goalId] = p.progress;
    }
    return { x: day, label: dayLabel(day), values: { ...last } };
  });
  const behind: ChartRow[] = d.behind.map((x) => ({ x: x.key, label: x.name, values: { count: x.count } }));
  const tone = { on_track: 'good', at_risk: 'warning', off_track: 'critical', none: 'neutral' } as const;
  const icon = { on_track: 'check_circle', at_risk: 'warning', off_track: 'error', none: 'help' } as const;
  return (
    <div className="space-y-4">
      <Problem error={g.error} />
      <HeadlineRow>
        <Headline label="Goals in play" value={d.headline.goals} href="/work/goals" />
        <Headline label="Average progress" value={d.headline.averageProgress} text={`${d.headline.averageProgress}%`} />
        <Headline label="Behind schedule" value={d.headline.behind} hint="15 points or more behind the calendar" />
        <Headline label="No recent check-in" value={d.headline.staleCheckIns} hint="over a month, or never" />
      </HeadlineRow>
      <ChartCard title="Health" description="Each goal's latest check-in.">
        <SegmentBar summary={d.health.map((x) => `${x.name}: ${x.count}`).join(', ')}
          segments={d.health.map((x) => ({ key: x.key, name: x.name, value: x.count, tone: tone[x.key as keyof typeof tone] ?? 'neutral', icon: icon[x.key as keyof typeof icon] }))} />
      </ChartCard>
      <div className="grid gap-4 lg:grid-cols-2">
        <ChartCard title="Progress over time" description="The progress figure from each check-in on the top goals." loading={g.loading}
          empty={rows.length ? null : 'No check-ins yet. A goal\u2019s owner posts them from the goal.'} table={<ChartTable rows={rows} series={series} />}>
          <LineChart rows={rows} series={series} unit="%" summary={`Progress of ${series.length} goals over time`} />
        </ChartCard>
        <ChartCard title="Behind schedule" description="How many points each goal trails the share of its period gone by. Choose one to open it." loading={g.loading}
          empty={behind.length ? null : 'No goal is clearly behind.'} table={<ChartTable xName="Goal" rows={behind} series={[{ key: 'count', name: 'Points behind', slot: 2 }]} />}>
          <BarChart horizontal endLabels rows={behind} series={[{ key: 'count', name: 'Points behind', slot: 2 }]} summary={`${behind.length} goals behind schedule`}
            onSelect={(r) => router.push(`/work/goals?goal=${r.x}`)} />
        </ChartCard>
        <ChartCard title="Last check-in" description="How long since each goal was checked in on." loading={g.loading} table={bucketTable(d.checkInAge, 'Goals')}>
          <Histogram buckets={d.checkInAge} name="Goals" unit="goals" summary="Goals by time since their last check-in" />
        </ChartCard>
      </div>
    </div>
  );
}

// ---- Requests --------------------------------------------------------------------------------

export function RequestsTab({ f }: { f: DashboardFilters }) {
  const router = useRouter();
  const r = useDashboard(`requests|${filterKey(f, 'range', 'from', 'to', 'category', 'team', 'person')}`, () => getRequestsDashboard(f));
  const d = r.data;
  if (!d) return <><Problem error={r.error} /><p className="py-8 text-sm text-muted-foreground">Loading the requests…</p></>;
  const cr: ChartRow[] = d.createdResolved.map((x) => ({ x: x.day, label: dayLabel(x.day, d.weekly), values: { created: x.created, resolved: x.resolved } }));
  const forms: ChartRow[] = d.openByForm.map((x) => ({ x: x.key, label: x.name, values: { count: x.count } }));
  const h = d.headline;
  const tone = { on_time: 'good', late: 'critical', no_target: 'neutral' } as const;
  return (
    <div className="space-y-4">
      <Problem error={r.error} />
      <HeadlineRow>
        <Headline label="Open now" value={h.open} href="/operations/requests?tab=queue" />
        <Headline label="Past their answer time" value={h.late} upIsGood={false} />
        <Headline label="Raised" value={h.created} before={h.createdBefore} />
        <Headline label="Resolved" value={h.resolved} before={h.resolvedBefore} hint={h.medianHours != null ? `half within ${h.medianHours} h` : undefined} />
      </HeadlineRow>
      <div className="grid gap-4 lg:grid-cols-2">
        <ChartCard title="Raised vs resolved" description={`Requests each ${d.weekly ? 'week' : 'day'}.`} loading={r.loading}
          empty={cr.every((x) => !x.values.created && !x.values.resolved) ? 'No requests in this range.' : null} table={<ChartTable rows={cr} series={CR} />}>
          <LineChart rows={cr} series={[{ key: 'created', name: 'Raised', slot: 1 }, { key: 'resolved', name: 'Resolved', slot: 2 }]} summary={`${h.created} raised and ${h.resolved} resolved`} />
        </ChartCard>
        <ChartCard title="Answered on time" description="Requests resolved in the range, against their form's answer time.">
          <SegmentBar summary={d.onTime.map((x) => `${x.name}: ${x.count}`).join(', ')}
            segments={d.onTime.map((x) => ({ key: x.key, name: x.name, value: x.count, tone: tone[x.key as keyof typeof tone] ?? 'neutral', icon: x.key === 'on_time' ? 'check_circle' : x.key === 'late' ? 'schedule' : undefined }))} />
        </ChartCard>
        <ChartCard title="Open requests by age" description="How long open requests have waited." loading={r.loading}
          empty={d.openByAge.every((b) => !b.count) ? 'Nothing is open.' : null} table={bucketTable(d.openByAge, 'Requests')}>
          <Histogram buckets={d.openByAge} name="Requests" unit="requests" summary="Open requests by how long they have waited" />
        </ChartCard>
        <ChartCard title="Time to resolve" description="For requests resolved in the range." loading={r.loading}
          empty={d.timeToResolve.every((b) => !b.count) ? 'Nothing was resolved in this range.' : null} table={bucketTable(d.timeToResolve, 'Requests')}>
          <Histogram buckets={d.timeToResolve} name="Requests" unit="requests" summary="Resolved requests by time taken" />
        </ChartCard>
        <ChartCard title="Open by form" description="Choose a bar to open the queue." loading={r.loading}
          empty={forms.length ? null : 'Nothing is open.'} table={<ChartTable xName="Form" rows={forms} series={[{ key: 'count', name: 'Open', slot: 1 }]} />}>
          <BarChart horizontal endLabels rows={forms} series={[{ key: 'count', name: 'Open', slot: 1 }]} unit="requests" summary={`Open requests on ${forms.length} forms`}
            onSelect={() => router.push('/operations/requests?tab=queue')} />
        </ChartCard>
      </div>
    </div>
  );
}

// ---- People and money ------------------------------------------------------------------------

export function PeopleMoneyTab({ f, access }: { f: DashboardFilters; access: DashboardAccess }) {
  const p = useDashboard(access.people ? `people|${filterKey(f, 'range', 'from', 'to', 'team')}` : null, () => getPeopleDashboard(f));
  const m = useDashboard(access.money ? `money|${filterKey(f, 'range', 'from', 'to')}` : null, () => getMoneyDashboard(f));
  const pd = p.data;
  const md = m.data;
  const spansYears = (keys: string[]) => new Set(keys.map((k) => k.slice(0, 4))).size > 1;
  return (
    <div className="space-y-8">
      {access.people && (
        <section className="space-y-4" aria-label="People">
          <h2 className="text-base font-semibold">People</h2>
          <Problem error={p.error} />
          {!pd ? <p className="text-sm text-muted-foreground">Loading…</p> : (() => {
            const yrs = spansYears(pd.joinedByMonth.map((x) => x.month));
            const joined: ChartRow[] = pd.joinedByMonth.map((x) => ({ x: x.month, label: monthLabel(x.month, yrs), values: { joined: x.a } }));
            const leave: ChartRow[] = pd.leaveDaysByMonth.map((x) => ({ x: x.month, label: monthLabel(x.month, yrs), values: { approved: x.a, pending: x.b } }));
            const LEAVE: ChartSeries[] = [{ key: 'approved', name: 'Approved', slot: 1 }, { key: 'pending', name: 'Waiting', slot: 4 }];
            return (
              <>
                <HeadlineRow>
                  <Headline label="Members" value={pd.headline.members} href="/people/directory" />
                  <Headline label="Joined" value={pd.headline.joined} before={pd.headline.joinedBefore} />
                  <Headline label="Onboarding or offboarding" value={pd.headline.onboarding + pd.headline.offboarding} href="/operations/people/onboarding"
                    hint={`${pd.headline.onboarding} joining, ${pd.headline.offboarding} leaving`} />
                  <Headline label="Leave waiting" value={pd.headline.leavePending} href="/operations/people/leave" upIsGood={false} />
                </HeadlineRow>
                <div className="grid gap-4 lg:grid-cols-2">
                  <ChartCard title="Joiners by month" loading={p.loading} table={<ChartTable xName="Month" rows={joined} series={[{ key: 'joined', name: 'Joined', slot: 1 }]} />}
                    empty={joined.every((x) => !x.values.joined) ? 'Nobody joined in this range.' : null}>
                    <BarChart rows={joined} series={[{ key: 'joined', name: 'Joined', slot: 1 }]} endLabels={joined.length <= 12} unit="people" summary={`${pd.headline.joined} people joined`} />
                  </ChartCard>
                  <ChartCard title="Leave days by month" description="By the month the leave starts." loading={p.loading} table={<ChartTable xName="Month" rows={leave} series={LEAVE} />}
                    empty={leave.every((x) => !x.values.approved && !x.values.pending) ? 'No leave in this range.' : null}>
                    <BarChart stacked rows={leave} series={LEAVE} unit="days" summary="Leave days approved and waiting, by month" />
                  </ChartCard>
                </div>
              </>
            );
          })()}
        </section>
      )}
      {access.money && (
        <section className="space-y-4" aria-label="Money">
          <h2 className="text-base font-semibold">Money</h2>
          <Problem error={m.error} />
          {!md ? <p className="text-sm text-muted-foreground">Loading…</p> : (() => {
            const cur = md.headline.currency;
            const yrs = spansYears(md.spendByMonth.map((x) => x.month));
            const SPEND: ChartSeries[] = [{ key: 'spent', name: 'Approved or paid', slot: 1 }, { key: 'pending', name: 'Waiting', slot: 4 }];
            const spend: ChartRow[] = md.spendByMonth.map((x) => ({ x: x.month, label: monthLabel(x.month, yrs), values: { spent: x.a / 100, pending: x.b / 100 } }));
            const cats: ChartRow[] = md.byCategory.map((x) => ({ x: x.key, label: x.name.replace(/_/g, ' '), values: { amount: x.count } }));
            return (
              <>
                <HeadlineRow>
                  <Headline label={`Budgets this year`} value={md.headline.budget} text={money(md.headline.budget, cur)} href="/operations/finance?tab=budgets" />
                  <Headline label="Spent in range" value={md.headline.spent} text={money(md.headline.spent, cur)} before={md.headline.spentBefore} upIsGood={false} />
                  <Headline label="Waiting for approval" value={md.headline.pending} text={money(md.headline.pending, cur)} hint={`${md.headline.pendingCount} claims`} href="/operations/finance?tab=expenses" />
                  <Headline label="Monthly budget pace" value={md.monthlyPace} text={money(md.monthlyPace, cur)} hint="this year's budgets ÷ 12" />
                </HeadlineRow>
                <div className="grid gap-4 lg:grid-cols-2">
                  <ChartCard title="Spending by month" description={`In ${cur}, against an even monthly share of this year's budgets.`} loading={m.loading}
                    table={<ChartTable xName="Month" rows={spend} series={SPEND} />}
                    empty={spend.every((x) => !x.values.spent && !x.values.pending) ? 'No expenses in this range.' : null}>
                    <BarChart stacked rows={spend} series={SPEND} unit={cur} reference={md.monthlyPace ? { name: 'Monthly pace', value: md.monthlyPace / 100 } : undefined} summary="Expenses by month" />
                  </ChartCard>
                  <ChartCard title="Spending by category" description={`Approved or paid in the range, in ${cur}.`} loading={m.loading}
                    empty={cats.length ? null : 'No approved spending in this range.'} table={<ChartTable xName="Category" rows={cats} series={[{ key: 'amount', name: cur, slot: 1 }]} />}>
                    <BarChart horizontal endLabels rows={cats} series={[{ key: 'amount', name: 'Spent', slot: 1 }]} unit={cur} summary={`Spending in ${cats.length} categories`} />
                  </ChartCard>
                  <ChartCard title="Claims waiting, by age" loading={m.loading} table={bucketTable(md.pendingByAge, 'Claims')}
                    empty={md.pendingByAge.every((b) => !b.count) ? 'Nothing is waiting.' : null}>
                    <Histogram buckets={md.pendingByAge} name="Claims" unit="claims" summary="Expense claims waiting for a decision, by age" />
                  </ChartCard>
                </div>
              </>
            );
          })()}
        </section>
      )}
    </div>
  );
}
