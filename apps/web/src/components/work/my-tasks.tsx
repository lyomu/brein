'use client';

import Link from 'next/link';
import { Icon } from '@company-brain/design-system';

import { useRealtimeEvent } from '@/lib/realtime';
import { useData } from '@/lib/use-data';
import { myTasks, priorityOf, statusOf } from '@/lib/work';

/** Work → My tasks: what is assigned to you, soonest due first. */
export function MyTasks() {
  const { data, error, reload } = useData('work-my-tasks', () => myTasks(), []);
  useRealtimeEvent((e) => {
    if (e.type === 'work.task_changed') void reload();
  });
  const tasks = data ?? [];
  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex h-12 shrink-0 items-center border-b border-border px-4">
        <h1 className="text-sm font-semibold text-foreground">My tasks</h1>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto p-3">
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        {data && tasks.length === 0 && <p className="p-6 text-center text-sm text-muted-foreground">Nothing is assigned to you.</p>}
        <ul>
          {tasks.map((t) => {
            const s = statusOf(t.status);
            const p = priorityOf(t.priority);
            return (
              <li key={t.id} className="border-b border-border">
                <Link
                  href={`/work/projects/${t.projectId}?task=${t.id}`}
                  className="flex h-10 items-center gap-3 px-3 text-sm hover:bg-secondary/60 focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <Icon name={p.icon} size={16} label={`Priority: ${p.label}`} className={p.className} />
                  <span className="w-20 shrink-0 text-xs text-muted-foreground">{t.key}</span>
                  <Icon name={s.icon} size={16} label={`Status: ${s.label}`} className={s.className} />
                  <span className="min-w-0 flex-1 truncate text-foreground">{t.title}</span>
                  <span className="hidden shrink-0 text-xs text-muted-foreground sm:inline">{t.projectName}</span>
                  <span className="w-20 shrink-0 text-right text-xs text-muted-foreground">{t.dueDate ?? ''}</span>
                </Link>
              </li>
            );
          })}
        </ul>
      </div>
    </div>
  );
}
