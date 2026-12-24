'use client';

import Link from 'next/link';
import { cn, EmptyState, Icon } from '@company-brain/design-system';

import { useProject } from '@/components/work/project-shell';
import { useData } from '@/lib/use-data';
import { dueLabel, isOverdue, KIND_INFO, listTasks, taskHref } from '@/lib/work';

/** A project's tasks as cards (gallery view). */
export function GalleryView() {
  const { project } = useProject();
  const { data, error } = useData(`work-tasks-${project.id}`, () => listTasks(project.id), []);
  const tasks = (Array.isArray(data) ? data : []).filter((t) => !t.parentId);
  return (
    <>
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      {data && tasks.length === 0 && <EmptyState icon="grid_view" title="No tasks" description="Tasks appear here as cards." />}
      <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {tasks.map((t) => (
          <li key={t.id}>
            <Link href={taskHref(t.key)} className="flex h-full flex-col gap-2 rounded-lg border border-border bg-card p-4 hover:bg-secondary/60 focus-visible:ring-2 focus-visible:ring-ring">
              <span className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
                {t.key}
                <span className="inline-flex items-center gap-1"><Icon name={KIND_INFO[t.statusKind].icon} size={14} className={KIND_INFO[t.statusKind].className} /> {t.statusName}</span>
              </span>
              <span className="line-clamp-2 text-sm font-medium text-foreground">{t.title}</span>
              {t.subtaskCount > 0 && <span className="text-xs text-muted-foreground">{t.subtasksDone} of {t.subtaskCount} subtasks</span>}
              <span className="mt-auto flex justify-between gap-2 text-xs text-muted-foreground">
                {t.assigneeName ?? 'No assignee'}
                <span className={cn(isOverdue(t.dueDate, t.statusKind) && 'font-medium text-destructive')}>{dueLabel(t.dueDate, t.statusKind)}</span>
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </>
  );
}
