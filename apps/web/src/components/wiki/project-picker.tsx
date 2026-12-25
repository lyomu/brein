'use client';

import { useEffect, useState } from 'react';
import {
  Button,
  CommandDialog,
  CommandEmpty,
  CommandInput,
  CommandItem,
  CommandList,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Field,
  Icon,
  Segmented,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@company-brain/design-system';

import { useData } from '@/lib/use-data';
import { listProjects, listViews, type SavedView } from '@/lib/work';

/** The project a task block shows, and which of its tasks: a saved view, or a few filters. */
export type PickedProject = { id: string; name: string; viewId?: string; viewName?: string; assignee?: string; label?: string; limit?: number };

const ANY = '_any';
const LIMITS = [10, 25, 50, 100];

/** Choose one of the projects you can see, then which of its tasks to show inside a wiki page. */
export function ProjectPicker({
  open,
  onOpenChange,
  onPick,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onPick: (project: PickedProject) => void;
}) {
  const [project, setProject] = useState<{ id: string; name: string; labels: string[] } | null>(null);
  useEffect(() => {
    if (!open) setProject(null);
  }, [open]);
  const projects = useData(open && !project ? 'wiki-project-picker' : null, () => listProjects(), []);
  const list = (Array.isArray(projects.data) ? projects.data : []).filter((p) => !p.archived);

  if (project) {
    return <TasksPicker project={project} onBack={() => setProject(null)} onCancel={() => onOpenChange(false)} onPick={(p) => { onPick(p); onOpenChange(false); }} />;
  }
  return (
    <CommandDialog open={open} onOpenChange={onOpenChange} title="Show tasks from a project" description="Search your projects by name or key.">
      <CommandInput placeholder="Search projects…" />
      <CommandList>
        <CommandEmpty>No projects match.</CommandEmpty>
        {list.map((p) => (
          <CommandItem key={p.id} value={`${p.key} ${p.name} ${p.id}`} onSelect={() => setProject({ id: p.id, name: p.name, labels: p.labels ?? [] })}>
            <Icon name="folder_open" size={18} className="text-muted-foreground" /> {p.key} · {p.name}
          </CommandItem>
        ))}
      </CommandList>
    </CommandDialog>
  );
}

function TasksPicker({ project, onBack, onCancel, onPick }: {
  project: { id: string; name: string; labels: string[] };
  onBack: () => void;
  onCancel: () => void;
  onPick: (p: PickedProject) => void;
}) {
  const views = useData(`wiki-task-views-${project.id}`, () => listViews(project.id), [] as SavedView[]);
  const saved = Array.isArray(views.data) ? views.data.filter((v) => v.shared) : [];
  const [mode, setMode] = useState<'filters' | 'view'>('filters');
  const [viewId, setViewId] = useState('');
  const [assignee, setAssignee] = useState(ANY);
  const [label, setLabel] = useState(ANY);
  const [limit, setLimit] = useState(25);
  const view = saved.find((v) => v.id === viewId);
  const ready = mode === 'filters' || !!view;

  return (
    <Dialog open onOpenChange={(o) => !o && onCancel()}>
      <DialogContent size="sm">
        <form onSubmit={(e) => {
          e.preventDefault();
          if (!ready) return;
          onPick(mode === 'view' && view
            ? { id: project.id, name: project.name, viewId: view.id, viewName: view.name, limit }
            : { id: project.id, name: project.name, assignee: assignee === ANY ? '' : assignee, label: label === ANY ? '' : label, limit });
        }}>
          <DialogHeader>
            <DialogTitle>Tasks from {project.name}</DialogTitle>
            <DialogDescription>Readers see only tasks they can open. “Assigned to me” means whoever is reading.</DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-4">
            <Segmented label="Show" value={mode} onChange={setMode}
              options={[{ value: 'filters', label: 'Filters' }, { value: 'view', label: 'Shared view' }]} />
            {mode === 'view' ? (
              saved.length === 0 ? (
                <p className="text-sm text-muted-foreground">{views.data ? 'This project has no shared views yet. Save one from the project’s task list and share it.' : 'Loading views…'}</p>
              ) : (
                <Field id="tv-view" label="Saved view">
                  <Select value={viewId} onValueChange={setViewId}>
                    <SelectTrigger id="tv-view"><SelectValue placeholder="Choose a view" /></SelectTrigger>
                    <SelectContent>{saved.map((v) => <SelectItem key={v.id} value={v.id}>{v.name}</SelectItem>)}</SelectContent>
                  </Select>
                </Field>
              )
            ) : (
              <>
                <Field id="tv-assignee" label="Assignee">
                  <Select value={assignee} onValueChange={setAssignee}>
                    <SelectTrigger id="tv-assignee"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value={ANY}>Anyone</SelectItem>
                      <SelectItem value="me">Assigned to the reader</SelectItem>
                      <SelectItem value="none">No assignee</SelectItem>
                    </SelectContent>
                  </Select>
                </Field>
                {project.labels.length > 0 && (
                  <Field id="tv-label" label="Label">
                    <Select value={label} onValueChange={setLabel}>
                      <SelectTrigger id="tv-label"><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value={ANY}>Any label</SelectItem>
                        {project.labels.map((l) => <SelectItem key={l} value={l}>{l}</SelectItem>)}
                      </SelectContent>
                    </Select>
                  </Field>
                )}
              </>
            )}
            <Field id="tv-limit" label="Show at most">
              <Select value={String(limit)} onValueChange={(v) => setLimit(Number(v))}>
                <SelectTrigger id="tv-limit"><SelectValue /></SelectTrigger>
                <SelectContent>{LIMITS.map((n) => <SelectItem key={n} value={String(n)}>{n} tasks</SelectItem>)}</SelectContent>
              </Select>
            </Field>
          </div>
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={onBack}>Back</Button>
            <Button type="submit" disabled={!ready}>Insert</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
