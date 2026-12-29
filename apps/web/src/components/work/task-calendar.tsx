'use client';

import Link from '@/lib/nav';
import { useMemo, useState } from 'react';
import { Button, cn, Icon } from '@company-brain/design-system';

import { isFinished, isOverdue, KIND_INFO, statusColor, taskHref, type WorkTask } from '@/lib/work';

const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const WEEKDAYS = Array.from({ length: 7 }, (_, i) => new Date(2024, 0, 1 + i).toLocaleDateString(undefined, { weekday: 'short' }));

/** Six weeks from the Monday on or before the 1st of the month. */
function monthGrid(month: Date): Date[] {
  const first = new Date(month.getFullYear(), month.getMonth(), 1);
  const offset = (first.getDay() + 6) % 7;
  return Array.from({ length: 42 }, (_, i) => new Date(first.getFullYear(), first.getMonth(), 1 - offset + i));
}

function Chip({ task, editable, onDragStart }: { task: WorkTask; editable: boolean; onDragStart: () => void }) {
  const s = KIND_INFO[task.statusKind];
  return (
    <Link
      href={taskHref(task.key)}
      draggable={editable}
      onDragStart={(e) => {
        e.dataTransfer.setData('text/plain', task.id);
        e.dataTransfer.effectAllowed = 'move';
        onDragStart();
      }}
      title={`${task.key} ${task.title}`}
      className={cn(
        'flex items-center gap-1 truncate rounded border border-border bg-card px-1.5 py-0.5 text-xs hover:bg-secondary focus-visible:ring-2 focus-visible:ring-ring',
        isFinished(task.statusKind) ? 'text-muted-foreground line-through' : 'text-foreground',
        isOverdue(task.dueDate, task.statusKind) && 'border-destructive/40',
      )}
    >
      <Icon name={s.icon} size={12} className={statusColor(task.statusKind, task.statusName)} />
      <span className="truncate">{task.title}</span>
    </Link>
  );
}

/** Tasks on their due dates, a month at a time. Drag one to another day to move its due date. */
export function TaskCalendar({ tasks, editable, onMove }: { tasks: WorkTask[]; editable: boolean; onMove: (task: WorkTask, dueDate: string) => void }) {
  const [month, setMonth] = useState(() => new Date(new Date().getFullYear(), new Date().getMonth(), 1));
  const [dragging, setDragging] = useState<string | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const days = monthGrid(month);
  const today = iso(new Date());
  const byDay = useMemo(() => {
    const m = new Map<string, WorkTask[]>();
    for (const t of tasks) if (t.dueDate) m.set(t.dueDate, [...(m.get(t.dueDate) ?? []), t]);
    return m;
  }, [tasks]);
  const undated = tasks.filter((t) => !t.dueDate && !isFinished(t.statusKind));
  const title = month.toLocaleDateString(undefined, { month: 'long', year: 'numeric' });

  function drop(day: string) {
    const task = tasks.find((t) => t.id === dragging);
    setDragging(null);
    setOver(null);
    if (task && task.dueDate !== day) onMove(task, day);
  }

  return (
    <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_15rem]">
      <section aria-label={`Calendar, ${title}`}>
        <div className="mb-2 flex items-center gap-2">
          <h2 className="min-w-40 text-sm font-semibold text-foreground" aria-live="polite">{title}</h2>
          <Button variant="ghost" size="icon-sm" aria-label="Previous month" onClick={() => setMonth((m) => new Date(m.getFullYear(), m.getMonth() - 1, 1))}><Icon name="chevron_left" size={18} /></Button>
          <Button variant="ghost" size="icon-sm" aria-label="Next month" onClick={() => setMonth((m) => new Date(m.getFullYear(), m.getMonth() + 1, 1))}><Icon name="chevron_right" size={18} /></Button>
          <Button variant="secondary" size="sm" onClick={() => setMonth(new Date(new Date().getFullYear(), new Date().getMonth(), 1))}>Today</Button>
        </div>
        <table className="w-full table-fixed border-collapse text-left">
          <thead>
            <tr>{WEEKDAYS.map((d) => <th key={d} scope="col" className="pb-1 text-xs font-medium text-muted-foreground">{d}</th>)}</tr>
          </thead>
          <tbody>
            {Array.from({ length: 6 }, (_, w) => (
              <tr key={w}>
                {days.slice(w * 7, w * 7 + 7).map((d) => {
                  const day = iso(d);
                  const items = byDay.get(day) ?? [];
                  const inMonth = d.getMonth() === month.getMonth();
                  return (
                    <td
                      key={day}
                      aria-label={`${d.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' })}, ${items.length} ${items.length === 1 ? 'task' : 'tasks'}`}
                      onDragOver={(e) => {
                        if (!editable || !dragging) return;
                        e.preventDefault();
                        setOver(day);
                      }}
                      onDragLeave={() => over === day && setOver(null)}
                      onDrop={(e) => {
                        e.preventDefault();
                        drop(day);
                      }}
                      className={cn('h-28 border border-border p-1 align-top', !inMonth && 'bg-secondary/40', over === day && 'bg-primary-subtle')}
                    >
                      <span className={cn('mb-1 inline-flex size-6 items-center justify-center rounded-full text-xs', day === today ? 'bg-primary font-semibold text-primary-foreground' : inMonth ? 'text-foreground' : 'text-faint-foreground')}>
                        {d.getDate()}
                      </span>
                      <div className="space-y-0.5">
                        {items.slice(0, 3).map((t) => <Chip key={t.id} task={t} editable={editable} onDragStart={() => setDragging(t.id)} />)}
                        {items.length > 3 && <span className="block px-1 text-2xs text-muted-foreground">+{items.length - 3} more</span>}
                      </div>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
        {editable && <p className="mt-2 text-xs text-muted-foreground">Drag a task to another day to change when it’s due, or change the date on its page.</p>}
      </section>
      <section aria-label={`No due date, ${undated.length}`} className="rounded-lg border border-border bg-card p-3">
        <h2 className="mb-2 text-sm font-semibold text-foreground">No due date <span className="text-xs font-normal text-muted-foreground">{undated.length}</span></h2>
        {undated.length === 0 ? <p className="text-xs text-muted-foreground">Every open task has a date.</p> : (
          <div className="max-h-[32rem] space-y-1 overflow-y-auto">
            {undated.map((t) => <Chip key={t.id} task={t} editable={editable} onDragStart={() => setDragging(t.id)} />)}
          </div>
        )}
      </section>
    </div>
  );
}
