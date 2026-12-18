'use client';

import { useMemo, useState } from 'react';
import { cn, Icon } from '@company-brain/design-system';

import { dueLabel, isOverdue, priorityOf, statusOf, type WorkTask } from '@/lib/work';

type Key = 'key' | 'title' | 'status' | 'priority' | 'assignee' | 'milestone' | 'due';

const COLUMNS: { key: Key; label: string }[] = [
  { key: 'key', label: 'Task' },
  { key: 'title', label: 'Title' },
  { key: 'status', label: 'Status' },
  { key: 'priority', label: 'Priority' },
  { key: 'assignee', label: 'Assignee' },
  { key: 'milestone', label: 'Milestone' },
  { key: 'due', label: 'Due' },
];

const STATUS_ORDER = ['backlog', 'todo', 'in_progress', 'in_review', 'done', 'cancelled'];

function value(t: WorkTask, k: Key): string | number {
  switch (k) {
    case 'key':
      return t.number;
    case 'title':
      return t.title.toLowerCase();
    case 'status':
      return STATUS_ORDER.indexOf(t.status);
    case 'priority':
      return t.priority;
    case 'assignee':
      return (t.assigneeName ?? '\uffff').toLowerCase();
    case 'milestone':
      return (t.milestoneName ?? '\uffff').toLowerCase();
    case 'due':
      return t.dueDate ?? '9999-99-99';
  }
}

/** Every task of a project, subtasks included, as a sortable table. */
export function TaskTable({ tasks, onOpen }: { tasks: WorkTask[]; onOpen: (id: string) => void }) {
  const [sort, setSort] = useState<{ key: Key; dir: 'ascending' | 'descending' }>({ key: 'key', dir: 'ascending' });
  const rows = useMemo(() => {
    const sign = sort.dir === 'ascending' ? 1 : -1;
    return [...tasks].sort((a, b) => {
      const x = value(a, sort.key);
      const y = value(b, sort.key);
      return (x < y ? -1 : x > y ? 1 : a.number - b.number) * sign;
    });
  }, [tasks, sort]);

  return (
    <div className="min-h-0 flex-1 overflow-auto p-3">
      <table className="w-full border-collapse text-sm">
        <thead>
          <tr className="border-b border-border text-left text-xs text-muted-foreground">
            {COLUMNS.map((c) => (
              <th key={c.key} scope="col" aria-sort={sort.key === c.key ? sort.dir : 'none'} className="px-2 py-2 font-medium">
                <button
                  type="button"
                  onClick={() => setSort((s) => ({ key: c.key, dir: s.key === c.key && s.dir === 'ascending' ? 'descending' : 'ascending' }))}
                  className="inline-flex items-center gap-1 rounded focus-visible:ring-2 focus-visible:ring-ring"
                >
                  {c.label}
                  {sort.key === c.key && <Icon name={sort.dir === 'ascending' ? 'arrow_upward' : 'arrow_downward'} size={14} />}
                </button>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((t) => {
            const s = statusOf(t.status);
            const p = priorityOf(t.priority);
            return (
              <tr key={t.id} className="border-b border-border hover:bg-secondary/60">
                <td className="px-2 py-2 text-xs text-muted-foreground">{t.key}</td>
                <td className="max-w-md px-2 py-2">
                  <button type="button" onClick={() => onOpen(t.id)} className="text-left text-foreground focus-visible:ring-2 focus-visible:ring-ring">
                    {t.title}
                  </button>
                  {t.blockedByCount > 0 && (
                    <span className="ml-2 inline-flex items-center gap-1 text-xs text-muted-foreground">
                      <Icon name="block" size={14} /> Blocked
                    </span>
                  )}
                </td>
                <td className="px-2 py-2">
                  <span className="inline-flex items-center gap-1.5">
                    <Icon name={s.icon} size={16} className={s.className} /> {s.label}
                  </span>
                </td>
                <td className="px-2 py-2">
                  <span className="inline-flex items-center gap-1.5">
                    <Icon name={p.icon} size={16} className={cn(p.className)} /> {p.label}
                  </span>
                </td>
                <td className="px-2 py-2 text-body">{t.assigneeName ?? 'No assignee'}</td>
                <td className="px-2 py-2 text-body">{t.milestoneName ?? ''}</td>
                <td className={cn('px-2 py-2 text-xs', isOverdue(t.dueDate, t.status) ? 'font-semibold text-destructive' : 'text-muted-foreground')}>
                  {dueLabel(t.dueDate, t.status)}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {rows.length === 0 && <p className="p-6 text-center text-sm text-muted-foreground">No tasks yet.</p>}
    </div>
  );
}
