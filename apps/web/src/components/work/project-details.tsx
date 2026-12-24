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
  Dropdown,
  Field,
  FormRow,
  FormStack,
  Input,
  Textarea,
  toast,
} from '@company-brain/design-system';

import { errorMessage } from '@/lib/api';
import { parseTags, updateProject, type Project } from '@/lib/work';

export const PROJECT_STATUS: Record<Project['status'], string> = { planned: 'Planned', active: 'Active', paused: 'Paused', done: 'Done', cancelled: 'Cancelled' };

/** Edits what everyone sees about a project. Owners only. */
export function ProjectDetails({ project, open, onOpenChange, onSaved }: { project: Project; open: boolean; onOpenChange: (open: boolean) => void; onSaved: () => void }) {
  const [form, setForm] = useState({ name: '', description: '', tags: '', status: 'active', start: '', target: '' });
  const [busy, setBusy] = useState(false);
  const set = (patch: Partial<typeof form>) => setForm((f) => ({ ...f, ...patch }));

  useEffect(() => {
    if (open) setForm({ name: project.name, description: project.description, tags: project.labels.join(', '), status: project.status, start: project.startDate ?? '', target: project.targetDate ?? '' });
  }, [open, project]);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      await updateProject(project.id, {
        name: form.name,
        description: form.description,
        labels: parseTags(form.tags),
        status: form.status,
        startDate: form.start || undefined,
        targetDate: form.target || undefined,
      });
      onOpenChange(false);
      onSaved();
    } catch (err) {
      toast(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent size="sm">
        <form onSubmit={save}>
          <DialogHeader>
            <DialogTitle>Edit project details</DialogTitle>
            <DialogDescription>What everyone who can open the project sees.</DialogDescription>
          </DialogHeader>
          <FormStack className="py-4">
            <Field id="details-name" label="Name">
              <Input id="details-name" required maxLength={120} value={form.name} onChange={(e) => set({ name: e.target.value })} />
            </Field>
            <Field id="details-description" label="Description">
              <Textarea id="details-description" rows={4} maxLength={5000} value={form.description} onChange={(e) => set({ description: e.target.value })} />
            </Field>
            <Field id="details-status" label="Status">
              <Dropdown id="details-status" value={form.status} onChange={(status) => set({ status })} options={Object.entries(PROJECT_STATUS).map(([value, label]) => ({ value, label }))} />
            </Field>
            <FormRow>
              <Field id="details-start" label="Start date" className="flex-1">
                <Input id="details-start" type="date" value={form.start} onChange={(e) => set({ start: e.target.value })} />
              </Field>
              <Field id="details-target" label="Target date" className="flex-1">
                <Input id="details-target" type="date" min={form.start || undefined} value={form.target} onChange={(e) => set({ target: e.target.value })} />
              </Field>
            </FormRow>
            <Field id="details-tags" label="Tags" hint="Separate tags with commas.">
              <Input id="details-tags" placeholder="Customer, Q1" value={form.tags} onChange={(e) => set({ tags: e.target.value })} />
            </Field>
          </FormStack>
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>Cancel</Button>
            <Button type="submit" disabled={busy || !form.name.trim()}>Save</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
