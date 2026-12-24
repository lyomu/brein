'use client';

import Link from 'next/link';
import { useState } from 'react';
import { EmptyState, Heading, List, ListRow, Segmented } from '@company-brain/design-system';

import { useProject } from '@/components/work/project-shell';
import { dateRange, shortDate } from '@/lib/dates';
import { getTimeline, type TimelineTask } from '@/lib/planning';
import { useData } from '@/lib/use-data';
import { taskHref } from '@/lib/work';

const DAY = 86_400_000;
const ROW = 28;
const day = (s: string) => new Date(`${s}T00:00:00Z`).getTime();

/** A project's timeline: bars for tasks with dates, dependency arrows, the critical path in the accent colour; or tasks by due date. */
export function TimelineView() {
  const projectId = useProject().project.id;
  const tl = useData(`timeline-${projectId}`, () => getTimeline(projectId), { tasks: [], edges: [], criticalDays: 0 });
  const [mode, setMode] = useState<'timeline' | 'calendar'>('timeline');
  const tasks = (tl.data?.tasks ?? []).filter((t): t is TimelineTask => Boolean(t));
  const dated = tasks.filter((t) => t.dueDate);
  const starts = dated.map((t) => day(t.startDate ?? t.dueDate!));
  const min = Math.min(...starts, Infinity);
  const max = Math.max(...dated.map((t) => day(t.dueDate!)), -Infinity);
  const span = Number.isFinite(min) ? Math.max(1, Math.round((max - min) / DAY) + 1) : 1;
  const W = 24;
  const rowOf = new Map(dated.map((t, i) => [t.id, i]));
  const x = (t: TimelineTask, end: boolean) => (((end ? day(t.dueDate!) + DAY : day(t.startDate ?? t.dueDate!)) - min) / DAY) * W;
  const byDay = new Map<string, TimelineTask[]>();
  for (const t of dated) byDay.set(t.dueDate!, [...(byDay.get(t.dueDate!) ?? []), t]);

  return (
    <div className="space-y-6">
        <div className="flex flex-wrap items-center gap-4">
          <Segmented label="View" value={mode} onChange={setMode} options={[{ value: 'timeline', label: 'Timeline' }, { value: 'calendar', label: 'By due date' }]} />
          {tl.data && tl.data.criticalDays > 0 && <span className="text-sm text-muted-foreground">Critical path: {tl.data.criticalDays} days</span>}
        </div>
        {tl.error && <p role="alert" className="text-sm text-destructive">{tl.error}</p>}
        {dated.length === 0 && !tl.error && <EmptyState icon="timeline" title="No dated tasks" description="Give tasks a due date (and a start date) to see them here." />}
        {dated.length > 0 && mode === 'timeline' && (
          <div className="overflow-x-auto"><div className="relative" style={{ width: span * W + 220, height: dated.length * ROW }} role="group" aria-label={`Timeline of ${dated.length} tasks`}>
            {dated.map((t, i) => (
              <div key={t.id} className="absolute flex items-center text-xs" style={{ top: i * ROW, height: ROW, left: 0, width: '100%' }}>
                <Link href={taskHref(t.key)} title={t.title} className="w-52 shrink-0 truncate pr-2 text-foreground hover:underline">{t.key} {t.title}</Link>
                <span
                  className={`absolute h-4 rounded ${t.critical ? 'bg-primary' : 'bg-muted-foreground/40'}`}
                  data-critical={t.critical}
                  title={`${dateRange(t.startDate ?? t.dueDate, t.dueDate)}${t.critical ? ', on the critical path' : ''}`}
                  style={{ left: 208 + x(t, false), width: Math.max(W, x(t, true) - x(t, false)) }}
                />
              </div>
            ))}
            <svg className="pointer-events-none absolute left-0 top-0" width={span * W + 220} height={dated.length * ROW} aria-hidden="true">
              {(tl.data?.edges ?? []).filter((e) => rowOf.has(e.blockerId) && rowOf.has(e.blockedId)).map((e) => {
                const a = dated[rowOf.get(e.blockerId)!]!;
                const b = dated[rowOf.get(e.blockedId)!]!;
                const crit = a.critical && b.critical;
                return <path key={`${e.blockerId}-${e.blockedId}`} d={`M${208 + x(a, true)},${rowOf.get(e.blockerId)! * ROW + 14} L${208 + x(b, false)},${rowOf.get(e.blockedId)! * ROW + 14}`} stroke="currentColor" className={crit ? 'text-primary' : 'text-muted-foreground'} fill="none" strokeWidth="1.5" />;
              })}
            </svg>
          </div></div>
        )}
        {dated.length > 0 && mode === 'calendar' && (
          <div className="space-y-6">
            {[...byDay.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([d, ts]) => (
              <section key={d} className="space-y-2">
                <Heading as="h2" size="card">{shortDate(d)}</Heading>
                <List>{ts.map((t) => <ListRow key={t.id} title={<Link href={taskHref(t.key)} className="hover:underline">{t.key} {t.title}{t.critical ? ' (critical)' : ''}</Link>} meta={t.assigneeName ?? 'No assignee'} />)}</List>
              </section>
            ))}
          </div>
        )}
    </div>
  );
}
