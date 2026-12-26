'use client';

import Link from 'next/link';
import { useEffect } from 'react';
import { Button, cn, EmptyState, Icon, List, Page } from '@company-brain/design-system';

import { useCreate } from '@/components/shell/create';
import { useRealtimeEvent } from '@/lib/realtime';
import { rememberTaskList } from '@/lib/task-nav';
import { useData } from '@/lib/use-data';
import { dueLabel, isOverdue, KIND_INFO, statusColor, myTasks, priorityOf, taskHref } from '@/lib/work';

/** Work → My tasks: what is assigned to you, soonest due first, and a way to add one for yourself. */
export function MyTasks() {
  const { data, error, reload } = useData('work-my-tasks', () => myTasks(), []);
  const create = useCreate();
  useRealtimeEvent((e) => {
    if (e.type === 'work.task_changed') void reload();
  });
  const tasks = data ?? [];
  useEffect(() => {
    if (data) rememberTaskList({ href: '/work/my-tasks', label: 'My tasks', keys: data.map((t) => t.key) });
  }, [data]);

  return (
    <Page
      title="My tasks"
      description="Assigned to you, soonest due first."
      actions={
        <Button size="sm" onClick={create.task}>
          <Icon name="add" size={16} /> New task
        </Button>
      }
    >
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        {data && tasks.length === 0 && <EmptyState icon="task_alt" title="Nothing is assigned to you" description="Tasks given to you in any project appear here." />}
        {tasks.length > 0 && <List>
          {tasks.map((t) => {
            const s = KIND_INFO[t.statusKind];
            const p = priorityOf(t.priority);
            return (
              <li key={t.id}>
                <Link
                  href={taskHref(t.key)}
                  className="flex min-h-11 items-center gap-3 px-4 py-2 text-sm hover:bg-secondary/60 focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <Icon name={p.icon} size={16} label={`Priority: ${p.label}`} className={p.className} />
                  <span className="hidden w-20 shrink-0 text-xs text-muted-foreground sm:inline">{t.key}</span>
                  <Icon name={s.icon} size={16} label={`Status: ${t.statusName}`} className={statusColor(t.statusKind, t.statusName)} />
                  <span className="min-w-0 flex-1 truncate text-foreground">{t.title}</span>
                  {t.blockedByCount > 0 && (
                    <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
                      <Icon name="block" size={14} /> Blocked
                    </span>
                  )}
                  <span className="hidden shrink-0 text-xs text-muted-foreground sm:inline">{t.projectName}</span>
                  <span className={cn('shrink-0 text-right text-xs sm:w-28', isOverdue(t.dueDate, t.statusKind) ? 'font-semibold text-destructive' : 'text-muted-foreground')}>
                    {dueLabel(t.dueDate, t.statusKind)}
                  </span>
                </Link>
              </li>
            );
          })}
        </List>}

    </Page>
  );
}
