'use client';

import Link from 'next/link';
import { useMemo, useRef, useState } from 'react';
import { cn, Icon, useStackLabels } from '@company-brain/design-system';

import { dueLabel, isOverdue, KIND_INFO, statusColor, KINDS, priorityOf, taskHref, type WorkTask } from '@/lib/work';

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

function value(t: WorkTask, k: Key): string | number {
  switch (k) {
    case 'key':
      return t.number;
    case 'title':
      return t.title.toLowerCase();
    case 'status':
      return KINDS.indexOf(t.statusKind) * 1000 + t.statusName.length;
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
export function TaskTable({ tasks }: { tasks: WorkTask[] }) {
  // On a phone each task is a card (title first, then Status, Due…); see <Table stack>.
  const table = useRef<HTMLTableElement>(null);
  useStackLabels(table, true);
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
    <div className="overflow-x-auto">
      <table ref={table} data-stack="" className="w-full border-collapse text-sm">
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
            const s = KIND_INFO[t.statusKind];
            const p = priorityOf(t.priority);
            return (
              <tr key={t.id} className="border-b border-border hover:bg-secondary/60">
                <td className="px-2 py-2 text-xs text-muted-foreground">{t.key}</td>
                <td data-stack-title="" className="max-w-md px-2 py-2">
                  <Link href={taskHref(t.key)} className="rounded text-foreground hover:underline focus-visible:ring-2 focus-visible:ring-ring">
                    {t.title}
                  </Link>
                  {t.blockedByCount > 0 && (
                    <span className="ml-2 inline-flex items-center gap-1 text-xs text-muted-foreground">
                      <Icon name="block" size={14} /> Blocked
                    </span>
                  )}
                </td>
                <td className="px-2 py-2">
                  <span className="inline-flex items-center gap-1.5">
                    <Icon name={s.icon} size={16} className={statusColor(t.statusKind, t.statusName)} /> {t.statusName}
                  </span>
                </td>
                <td className="px-2 py-2">
                  <span className="inline-flex items-center gap-1.5">
                    <Icon name={p.icon} size={16} className={cn(p.className)} /> {p.label}
                  </span>
                </td>
                <td className="px-2 py-2 text-body">{t.assigneeName ?? 'No assignee'}</td>
                <td className="px-2 py-2 text-body">{t.milestoneName ?? ''}</td>
                <td className={cn('px-2 py-2 text-xs', isOverdue(t.dueDate, t.statusKind) ? 'font-semibold text-destructive' : 'text-muted-foreground')}>
                  {dueLabel(t.dueDate, t.statusKind)}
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
