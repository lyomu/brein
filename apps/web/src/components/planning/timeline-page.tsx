'use client';

import { useState } from 'react';
import { Button, EmptyState } from '@company-brain/design-system';

import { getTimeline, type TimelineTask } from '@/lib/planning';
import { useData } from '@/lib/use-data';

const DAY = 86_400_000;
const ROW = 28;
const day = (s: string) => new Date(`${s}T00:00:00Z`).getTime();

/** A project's timeline: bars for tasks with dates, dependency arrows, the critical path in the accent colour; or tasks by due date. */
export function TimelinePage({ projectId }: { projectId: string }) {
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
    <div className="flex h-full min-h-0 flex-col">
      <header className="flex h-12 shrink-0 items-center gap-2 border-b border-border px-4">
        <h1 className="text-sm font-semibold text-foreground">Timeline</h1>
        {tl.data && tl.data.criticalDays > 0 && <span className="text-xs text-muted-foreground">Critical path: {tl.data.criticalDays} days</span>}
        <div className="ml-auto flex gap-1" role="group" aria-label="View">
          <Button size="sm" variant={mode === 'timeline' ? 'secondary' : 'ghost'} aria-pressed={mode === 'timeline'} onClick={() => setMode('timeline')}>Timeline</Button>
          <Button size="sm" variant={mode === 'calendar' ? 'secondary' : 'ghost'} aria-pressed={mode === 'calendar'} onClick={() => setMode('calendar')}>By due date</Button>
        </div>
      </header>
      <div className="min-h-0 flex-1 overflow-auto p-4">
        {tl.error && <p role="alert" className="text-sm text-destructive">{tl.error}</p>}
        {dated.length === 0 && !tl.error && <EmptyState icon="timeline" title="No dated tasks" description="Give tasks a due date (and a start date) to see them here." />}
        {dated.length > 0 && mode === 'timeline' && (
          <div className="relative" style={{ width: span * W + 220, height: dated.length * ROW }} role="img" aria-label={`Timeline of ${dated.length} tasks`}>
            {dated.map((t, i) => (
              <div key={t.id} className="absolute flex items-center text-xs" style={{ top: i * ROW, height: ROW, left: 0, width: '100%' }}>
                <span className="w-52 shrink-0 truncate pr-2 text-foreground">{t.key} {t.title}</span>
                <span
                  className={`absolute h-4 rounded ${t.critical ? 'bg-primary' : 'bg-muted-foreground/40'}`}
                  data-critical={t.critical}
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
          </div>
        )}
        {dated.length > 0 && mode === 'calendar' && (
          <ul className="space-y-2">
            {[...byDay.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([d, ts]) => (
              <li key={d}>
                <h2 className="text-xs font-semibold text-foreground">{d}</h2>
                <ul className="text-xs text-muted-foreground">{ts.map((t) => <li key={t.id}>{t.key} {t.title}{t.critical ? ' (critical)' : ''}</li>)}</ul>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
