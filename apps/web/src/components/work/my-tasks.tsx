'use client';

import Link from 'next/link';
import { useState } from 'react';
import {
  Button,
  cn,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  EmptyState,
  Icon,
  Input,
  List,
  Page,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  toast,
} from '@company-brain/design-system';

import { errorMessage } from '@/lib/api';
import { useRealtimeEvent } from '@/lib/realtime';
import { useMe } from '@/lib/session';
import { useData } from '@/lib/use-data';
import { canEdit, createTask, dueLabel, isOverdue, KIND_INFO, listProjects, myTasks, priorityOf } from '@/lib/work';

/** Work → My tasks: what is assigned to you, soonest due first, and a way to add one for yourself. */
export function MyTasks() {
  const { data, error, reload } = useData('work-my-tasks', () => myTasks(), []);
  const projects = useData('work-projects', () => listProjects(), []);
  const me = useMe();
  const [open, setOpen] = useState(false);
  const [projectId, setProjectId] = useState('');
  const [title, setTitle] = useState('');
  useRealtimeEvent((e) => {
    if (e.type === 'work.task_changed') void reload();
  });
  const tasks = data ?? [];
  const choices = (projects.data ?? []).filter((p) => canEdit(p.access) && !p.archived);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    try {
      await createTask(projectId, { title, assigneeId: me.user.membershipId });
      setOpen(false);
      setTitle('');
      void reload();
    } catch (err) {
      toast(errorMessage(err));
    }
  }

  return (
    <Page
      title="My tasks"
      description="Assigned to you, soonest due first."
      actions={
        <Button size="sm" onClick={() => setOpen(true)}>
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
                  href={`/work/projects/${t.projectId}?task=${t.id}`}
                  className="flex min-h-11 items-center gap-3 px-4 py-2 text-sm hover:bg-secondary/60 focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <Icon name={p.icon} size={16} label={`Priority: ${p.label}`} className={p.className} />
                  <span className="w-20 shrink-0 text-xs text-muted-foreground">{t.key}</span>
                  <Icon name={s.icon} size={16} label={`Status: ${t.statusName}`} className={s.className} />
                  <span className="min-w-0 flex-1 truncate text-foreground">{t.title}</span>
                  {t.blockedByCount > 0 && (
                    <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
                      <Icon name="block" size={14} /> Blocked
                    </span>
                  )}
                  <span className="hidden shrink-0 text-xs text-muted-foreground sm:inline">{t.projectName}</span>
                  <span className={cn('w-28 shrink-0 text-right text-xs', isOverdue(t.dueDate, t.statusKind) ? 'font-semibold text-destructive' : 'text-muted-foreground')}>
                    {dueLabel(t.dueDate, t.statusKind)}
                  </span>
                </Link>
              </li>
            );
          })}
        </List>}

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent size="sm">
          <form onSubmit={submit}>
            <DialogHeader>
              <DialogTitle>New task</DialogTitle>
              <DialogDescription>It is assigned to you. Pick the project it belongs to.</DialogDescription>
            </DialogHeader>
            <div className="space-y-3 py-4">
              <Select value={projectId} onValueChange={setProjectId}>
                <SelectTrigger aria-label="Project">
                  <SelectValue placeholder="Choose a project" />
                </SelectTrigger>
                <SelectContent>
                  {choices.map((p) => (
                    <SelectItem key={p.id} value={p.id}>
                      {p.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Input aria-label="Task title" required maxLength={300} placeholder="What needs doing?" value={title} onChange={(e) => setTitle(e.target.value)} />
            </div>
            <DialogFooter>
              <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={!projectId || !title.trim()}>
                Add task
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </Page>
  );
}
