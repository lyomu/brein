'use client';

import Link from '@/lib/nav';
import { useState } from 'react';
import { EmptyState, Heading, List, ListRow, Segmented } from '@company-brain/design-system';

import { useProject } from '@/components/work/project-shell';
import { dateRange, shortDate } from '@/lib/dates';
import { getTimeline, type TimelineTask } from '@/lib/planning';
import { useData } from '@/lib/use-data';
import { taskHref } from '@/lib/work';

const DAY = 86_400_000;
const ROW = 32;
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
  const rowOf = new Map(dated.map((t, i) => [t.id, i]));
  // Everything is placed as a share of the whole span, so the chart always fits its width.
  const at = (ms: number) => ((ms - min) / DAY / span) * 100;
  const from = (t: TimelineTask) => at(day(t.startDate ?? t.dueDate!));
  const to = (t: TimelineTask) => at(day(t.dueDate!) + DAY);
  const step = Math.max(1, Math.ceil(span / 6));
  const ticks = Number.isFinite(min) ? Array.from({ length: Math.ceil(span / step) }, (_, i) => min + i * step * DAY) : [];
  const today = at(day(new Date().toISOString().slice(0, 10)));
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
          <div className="overflow-x-auto rounded-lg border border-border bg-card">
            <div className="flex min-w-160 text-xs" role="group" aria-label={`Timeline of ${dated.length} tasks`}>
              <div className="sticky left-0 z-10 w-40 shrink-0 border-r border-border bg-card sm:w-64">
                <div className="border-b border-border" style={{ height: ROW }} />
                {dated.map((t) => (
                  <div key={t.id} className="flex items-center px-3" style={{ height: ROW }}>
                    <Link href={taskHref(t.key)} title={`${t.key} ${t.title}`} className="truncate text-foreground hover:underline">{t.title}</Link>
                  </div>
                ))}
              </div>
              <div className="min-w-0 flex-1 px-3">
                <div className="relative">
                  <div className="relative border-b border-border text-muted-foreground" style={{ height: ROW }}>
                    {ticks.map((ms) => <span key={ms} className="absolute top-1/2 -translate-y-1/2 whitespace-nowrap pl-1" style={{ left: `${at(ms)}%` }}>{shortDate(new Date(ms).toISOString().slice(0, 10))}</span>)}
                  </div>
                  <div className="relative" style={{ height: dated.length * ROW }}>
                    {ticks.map((ms) => <span key={ms} aria-hidden="true" className="absolute inset-y-0 border-l border-border" style={{ left: `${at(ms)}%` }} />)}
                    {today >= 0 && today <= 100 && <span title="Today" className="absolute inset-y-0 border-l-2 border-primary/60" style={{ left: `${today}%` }} />}
                    <svg className="pointer-events-none absolute inset-0 size-full" viewBox={`0 0 100 ${dated.length * ROW}`} preserveAspectRatio="none" aria-hidden="true">
                      {(tl.data?.edges ?? []).filter((e) => rowOf.has(e.blockerId) && rowOf.has(e.blockedId)).map((e) => {
                        const a = dated[rowOf.get(e.blockerId)!]!;
                        const b = dated[rowOf.get(e.blockedId)!]!;
                        return <path key={`${e.blockerId}-${e.blockedId}`} d={`M${to(a)},${(rowOf.get(e.blockerId)! + 0.5) * ROW} L${from(b)},${(rowOf.get(e.blockedId)! + 0.5) * ROW}`} stroke="currentColor" vectorEffect="non-scaling-stroke" className={a.critical && b.critical ? 'text-primary' : 'text-muted-foreground'} fill="none" strokeWidth="1.5" />;
                      })}
                    </svg>
                    {dated.map((t, i) => (
                      <span
                        key={t.id}
                        className={`absolute h-4 min-w-2 rounded ${t.critical ? 'bg-primary' : 'bg-muted-foreground/40'}`}
                        data-critical={t.critical}
                        title={`${t.title}: ${dateRange(t.startDate ?? t.dueDate, t.dueDate)}${t.critical ? ', on the critical path' : ''}`}
                        style={{ top: i * ROW + (ROW - 16) / 2, left: `${from(t)}%`, width: `${to(t) - from(t)}%` }}
                      />
                    ))}
                  </div>
                </div>
              </div>
            </div>
          </div>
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
