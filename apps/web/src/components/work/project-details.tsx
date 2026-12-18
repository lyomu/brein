'use client';

import { useEffect, useState } from 'react';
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
  Textarea,
  toast,
} from '@company-brain/design-system';

import { errorMessage } from '@/lib/api';
import { parseTags, updateProject, type Project } from '@/lib/work';

/** The project's description and tags, shown under the header, with an edit dialog for owners. */
export function ProjectDetails({ project, onSaved }: { project: Project; onSaved: () => void }) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState(project.name);
  const [description, setDescription] = useState(project.description);
  const [tags, setTags] = useState(project.labels.join(', '));
  const [busy, setBusy] = useState(false);
  const owner = project.access === 'owner' && !project.archived;

  useEffect(() => {
    if (!open) return;
    setName(project.name);
    setDescription(project.description);
    setTags(project.labels.join(', '));
  }, [open, project]);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      await updateProject(project.id, { name, description, labels: parseTags(tags) });
      setOpen(false);
      onSaved();
    } catch (err) {
      toast(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  const empty = !project.description && project.labels.length === 0;
  if (empty && !owner) return null;
  return (
    <div className="flex shrink-0 items-start gap-3 border-b border-border px-4 py-2">
      <div className="min-w-0 flex-1">
        {project.description ? (
          <p className="whitespace-pre-wrap text-sm text-body">{project.description}</p>
        ) : (
          <p className="text-sm text-muted-foreground">No description yet.</p>
        )}
        {project.labels.length > 0 && (
          <ul aria-label="Tags" className="mt-1 flex flex-wrap gap-1">
            {project.labels.map((l) => (
              <li key={l} className="rounded-full bg-secondary px-2 py-0.5 text-xs text-body">
                {l}
              </li>
            ))}
          </ul>
        )}
      </div>
      {owner && (
        <Button variant="ghost" size="sm" onClick={() => setOpen(true)}>
          <Icon name="edit" size={16} /> Edit details
        </Button>
      )}
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent size="sm">
          <form onSubmit={save}>
            <DialogHeader>
              <DialogTitle>Edit project details</DialogTitle>
              <DialogDescription>The name, description and tags everyone sees.</DialogDescription>
            </DialogHeader>
            <div className="space-y-3 py-4">
              <div className="space-y-1.5">
                <Label htmlFor="details-name">Name</Label>
                <Input id="details-name" required maxLength={120} value={name} onChange={(e) => setName(e.target.value)} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="details-description">Description</Label>
                <Textarea id="details-description" rows={4} maxLength={5000} value={description} onChange={(e) => setDescription(e.target.value)} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="details-tags">Tags</Label>
                <Input id="details-tags" placeholder="Customer, Q1" value={tags} onChange={(e) => setTags(e.target.value)} />
                <p className="text-xs text-muted-foreground">Separate tags with commas.</p>
              </div>
            </div>
            <DialogFooter>
              <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={busy || !name.trim()}>
                Save
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
