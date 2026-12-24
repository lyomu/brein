'use client';

import { useState } from 'react';
import {
  Badge,
  Button,
  cn,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Field,
  Icon,
  Input,
  Section,
  toast,
} from '@company-brain/design-system';

import { errorMessage } from '@/lib/api';
import { shortDate } from '@/lib/dates';
import { useData } from '@/lib/use-data';
import { canEdit, createMilestone, deleteMilestone, listMilestones, updateMilestone, type Milestone, type Project } from '@/lib/work';

/** A project's milestones: date, progress, and who may add or change them. */
export function ProjectMilestones({ project }: { project: Project }) {
  const data = useData(`work-milestones-${project.id}`, () => listMilestones(project.id), []);
  const milestones = data.data ?? [];
  const onChanged = () => void data.reload();
  const [editing, setEditing] = useState<Milestone | 'new' | null>(null);
  const [name, setName] = useState('');
  const [dueDate, setDueDate] = useState('');
  const [busy, setBusy] = useState(false);
  const editable = canEdit(project.access) && !project.archived;

  function start(m: Milestone | 'new') {
    setName(m === 'new' ? '' : m.name);
    setDueDate(m === 'new' ? '' : (m.dueDate ?? ''));
    setEditing(m);
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      if (editing === 'new') await createMilestone(project.id, { name, dueDate: dueDate || undefined });
      else if (editing) await updateMilestone(editing.id, dueDate ? { name, dueDate } : { name, clearDueDate: true });
      setEditing(null);
      onChanged();
    } catch (err) {
      toast(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function act(fn: () => Promise<unknown>) {
    try {
      await fn();
      onChanged();
    } catch (err) {
      toast(errorMessage(err));
    }
  }

  if (milestones.length === 0 && !editable) return null;
  return (
    <Section
      title="Milestones"
      aria-label="Milestones"
      actions={editable && <Button variant="secondary" size="sm" onClick={() => start('new')}><Icon name="add" size={16} /> Add milestone</Button>}
    >
      {milestones.length === 0 && <p className="text-sm text-muted-foreground">No milestones yet.</p>}
      <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {milestones.map((m) => {
          const pct = m.taskCount === 0 ? 0 : Math.round((100 * m.doneCount) / m.taskCount);
          const allDone = m.status === 'open' && m.taskCount > 0 && m.doneCount === m.taskCount;
          return (
            <li key={m.id} className="rounded-lg border border-border bg-card p-4 text-sm">
              <div className="flex items-center gap-2">
                <Icon name={m.status === 'reached' ? 'flag_circle' : 'flag'} size={16} className="text-muted-foreground" />
                <span className="min-w-0 flex-1 truncate font-medium text-foreground">{m.name}</span>
                {m.status === 'reached' && <Badge variant="success">Reached</Badge>}
              </div>
              <p className={cn('mt-1 text-xs', m.overdue ? 'font-medium text-destructive' : 'text-muted-foreground')}>
                {m.dueDate ? `Due ${shortDate(m.dueDate)}${m.overdue ? ', overdue' : ''}` : 'No date'}
              </p>
              <div
                role="progressbar"
                aria-label={`${m.name} progress`}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={pct}
                className="mt-3 h-1.5 overflow-hidden rounded-full bg-secondary"
              >
                <div className="h-full bg-primary" style={{ width: `${pct}%` }} />
              </div>
              <p className="mt-2 text-xs text-muted-foreground">
                {m.doneCount} of {m.taskCount} tasks done
              </p>
              {editable && (
                <div className="-ml-3 mt-2 flex flex-wrap gap-1">
                  {allDone && (
                    <Button size="sm" variant="secondary" onClick={() => void act(() => updateMilestone(m.id, { status: 'reached' }))}>
                      Mark reached
                    </Button>
                  )}
                  {m.status === 'reached' && (
                    <Button size="sm" variant="ghost" onClick={() => void act(() => updateMilestone(m.id, { status: 'open' }))}>
                      Reopen
                    </Button>
                  )}
                  <Button size="sm" variant="ghost" aria-label={`Edit ${m.name}`} onClick={() => start(m)}>
                    Edit
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    aria-label={`Delete ${m.name}`}
                    onClick={() => window.confirm(`Delete ${m.name}? Its tasks stay, without a milestone.`) && void act(() => deleteMilestone(m.id))}
                  >
                    Delete
                  </Button>
                </div>
              )}
            </li>
          );
        })}
      </ul>

      <Dialog open={editing !== null} onOpenChange={(o) => !o && setEditing(null)}>
        <DialogContent size="sm">
          <form onSubmit={save}>
            <DialogHeader>
              <DialogTitle>{editing === 'new' ? 'New milestone' : 'Edit milestone'}</DialogTitle>
              <DialogDescription>A dated checkpoint. Assign tasks to it from each task.</DialogDescription>
            </DialogHeader>
            <div className="space-y-5 py-4">
              <Field id="milestone-name" label="Name">
                <Input id="milestone-name" required autoFocus maxLength={120} value={name} onChange={(e) => setName(e.target.value)} />
              </Field>
              <Field id="milestone-date" label="Date">
                <Input id="milestone-date" type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} />
              </Field>
            </div>
            <DialogFooter>
              <Button type="button" variant="ghost" onClick={() => setEditing(null)}>
                Cancel
              </Button>
              <Button type="submit" disabled={busy || !name.trim()}>
                Save
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </Section>
  );
}
