'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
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
  Input,
  Textarea,
  toast,
} from '@company-brain/design-system';

import { errorMessage } from '@/lib/api';
import { listTemplates, startFromTemplate } from '@/lib/portfolios';
import { createProject, parseTags } from '@/lib/work';
import { useData } from '@/lib/use-data';

/** Starts a project, blank or from a template, then opens it. */
export function NewProjectDialog({ onClose }: { onClose: () => void }) {
  const router = useRouter();
  const templates = useData('project-templates', () => listTemplates(), []);
  const [template, setTemplate] = useState('');
  const [name, setName] = useState('');
  const [key, setKey] = useState('');
  const [description, setDescription] = useState('');
  const [tags, setTags] = useState('');
  const [busy, setBusy] = useState(false);

  function suggestKey(n: string) {
    const letters = n.replace(/[^A-Za-z0-9 ]/g, '').trim().split(/\s+/).map((w) => w[0]).join('');
    return (letters.length >= 2 ? letters : n.replace(/[^A-Za-z0-9]/g, '').slice(0, 3)).toUpperCase().slice(0, 4);
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const code = key || suggestKey(name);
      const p = template
        ? await startFromTemplate(template, code, name)
        : await createProject({ key: code, name, description, labels: parseTags(tags) });
      onClose();
      router.push(`/work/projects/${p.id}`);
    } catch (err) {
      toast(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent size="sm">
        <form onSubmit={submit}>
          <DialogHeader>
            <DialogTitle>New project</DialogTitle>
            <DialogDescription>Everyone in the workspace can edit it until you change who has access.</DialogDescription>
          </DialogHeader>
          <div className="space-y-5 py-4">
            <Field id="project-name" label="Name">
              <Input id="project-name" required autoFocus maxLength={120} value={name} onChange={(e) => setName(e.target.value)} />
            </Field>
            <Field id="project-key" label="Key" hint="Two to six capitals. Tasks are numbered with it, like ENG-12.">
              <Input
                id="project-key"
                maxLength={6}
                placeholder={suggestKey(name) || 'ENG'}
                value={key}
                onChange={(e) => setKey(e.target.value.toUpperCase())}
              />
            </Field>
            {Array.isArray(templates.data) && templates.data.length > 0 && (
              <Field id="project-template" label="Start from">
                <Dropdown id="project-template" value={template} onChange={(v) => setTemplate(v)} options={[{ value: '', label: 'A blank project' }, ...templates.data.map((t) => ({ value: t.id, label: `${t.name} (${t.taskCount} tasks)` }))]} />
              </Field>
            )}
            <Field id="project-description" label="Description">
              <Textarea id="project-description" rows={3} value={description} onChange={(e) => setDescription(e.target.value)} />
            </Field>
            <Field id="project-tags" label="Tags" hint="Separate tags with commas.">
              <Input id="project-tags" placeholder="Customer, Q1" value={tags} onChange={(e) => setTags(e.target.value)} />
            </Field>
          </div>
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={busy || !name.trim()}>
              Create project
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
