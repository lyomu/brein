'use client';

import Link from 'next/link';
import { useState } from 'react';
import { cn, Dropdown, EmptyState, FormRow, Icon, Input } from '@company-brain/design-system';

import { rows } from '@/components/records/parts';
import { useProject } from '@/components/work/project-shell';
import { useData } from '@/lib/use-data';
import { dueLabel, isOverdue, KIND_INFO, statusColor, listTasks, taskHref } from '@/lib/work';

const NOBODY = 'No assignee';

/** A project's tasks as cards (gallery view). */
export function GalleryView() {
  const { project } = useProject();
  const { data, error } = useData(`work-tasks-${project.id}`, () => listTasks(project.id), []);
  const [q, setQ] = useState('');
  const [status, setStatus] = useState('');
  const [person, setPerson] = useState('');
  const tasks = rows(data).filter((t) => !t.parentId);
  const text = q.trim().toLowerCase();
  const shown = tasks.filter((t) => (!text || `${t.key} ${t.title}`.toLowerCase().includes(text)) && (!status || t.statusName === status) && (!person || (t.assigneeName ?? NOBODY) === person));
  const options = (label: string, values: string[]) => [{ value: '', label: `${label}: all` }, ...[...new Set(values)].map((v) => ({ value: v, label: v }))];
  return (
    <>
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      {data && tasks.length === 0 && <EmptyState icon="grid_view" title="No tasks" description="Tasks appear here as cards." />}
      {tasks.length > 0 && (
        <FormRow className="mb-4 gap-2">
          <Input type="search" aria-label="Search tasks" placeholder="Search tasks" className="w-full sm:w-64" value={q} onChange={(e) => setQ(e.target.value)} />
          <Dropdown aria-label="Status" className="w-44" value={status} onChange={setStatus} options={options('Status', tasks.map((t) => t.statusName))} />
          <Dropdown aria-label="Assignee" className="w-52" value={person} onChange={setPerson} options={options('Assignee', tasks.map((t) => t.assigneeName ?? NOBODY))} />
        </FormRow>
      )}
      {tasks.length > 0 && shown.length === 0 && <p className="text-sm text-muted-foreground">No task matches.</p>}
      <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {shown.map((t) => (
          <li key={t.id}>
            <Link href={taskHref(t.key)} className="flex h-full flex-col gap-2 rounded-lg border border-border bg-card p-4 hover:bg-secondary/60 focus-visible:ring-2 focus-visible:ring-ring">
              <span className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
                {t.key}
                <span className="inline-flex items-center gap-1"><Icon name={KIND_INFO[t.statusKind].icon} size={14} className={statusColor(t.statusKind, t.statusName)} /> {t.statusName}</span>
              </span>
              <span className="line-clamp-2 text-sm font-medium text-foreground">{t.title}</span>
              {t.subtaskCount > 0 && <span className="text-xs text-muted-foreground">{t.subtasksDone} of {t.subtaskCount} subtasks</span>}
              <span className="mt-auto flex justify-between gap-2 text-xs text-muted-foreground">
                {t.assigneeName ?? NOBODY}
                <span className={cn(isOverdue(t.dueDate, t.statusKind) && 'font-medium text-destructive')}>{dueLabel(t.dueDate, t.statusKind)}</span>
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </>
  );
}
