'use client';

import { useState } from 'react';
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Icon,
  Input,
  Label,
  toast,
} from '@company-brain/design-system';

import { errorMessage } from '@/lib/api';
import { canEdit, createMilestone, deleteMilestone, updateMilestone, type Milestone, type Project } from '@/lib/work';

/** A project's milestones: date, progress, and who may add or change them. */
export function ProjectMilestones({ project, milestones, onChanged }: { project: Project; milestones: Milestone[]; onChanged: () => void }) {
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
    <section aria-label="Milestones" className="shrink-0 border-b border-border px-4 py-2">
      <div className="flex items-center gap-2">
        <h2 className="text-xs font-semibold text-foreground">Milestones</h2>
        {editable && (
          <Button variant="ghost" size="sm" onClick={() => start('new')}>
            <Icon name="add" size={16} /> Add milestone
          </Button>
        )}
      </div>
      {milestones.length === 0 && <p className="text-xs text-muted-foreground">No milestones yet.</p>}
      <ul className="mt-1 flex flex-wrap gap-3">
        {milestones.map((m) => {
          const pct = m.taskCount === 0 ? 0 : Math.round((100 * m.doneCount) / m.taskCount);
          const allDone = m.status === 'open' && m.taskCount > 0 && m.doneCount === m.taskCount;
          return (
            <li key={m.id} className="w-56 rounded-md border border-border bg-card p-2 text-xs">
              <div className="flex items-center gap-1">
                <Icon name={m.status === 'reached' ? 'flag_circle' : 'flag'} size={16} className="text-muted-foreground" />
                <span className="min-w-0 flex-1 truncate font-medium text-foreground">{m.name}</span>
                {m.status === 'reached' && <span className="text-muted-foreground">Reached</span>}
              </div>
              <p className={m.overdue ? 'font-semibold text-destructive' : 'text-muted-foreground'}>
                {m.dueDate ? `Due ${m.dueDate}${m.overdue ? ', overdue' : ''}` : 'No date'}
              </p>
              <div
                role="progressbar"
                aria-label={`${m.name} progress`}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={pct}
                className="mt-1 h-1.5 overflow-hidden rounded-full bg-secondary"
              >
                <div className="h-full bg-primary" style={{ width: `${pct}%` }} />
              </div>
              <p className="mt-1 text-muted-foreground">
                {m.doneCount} of {m.taskCount} tasks done
              </p>
              {editable && (
                <div className="mt-1 flex flex-wrap gap-1">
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
            <div className="space-y-3 py-4">
              <div className="space-y-1.5">
                <Label htmlFor="milestone-name">Name</Label>
                <Input id="milestone-name" required autoFocus maxLength={120} value={name} onChange={(e) => setName(e.target.value)} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="milestone-date">Date</Label>
                <Input id="milestone-date" type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} />
              </div>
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
    </section>
  );
}
