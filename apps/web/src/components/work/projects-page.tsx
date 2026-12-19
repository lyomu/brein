'use client';

import Link from 'next/link';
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
  Icon,
  Input,
  Label,
  Textarea,
  toast,
} from '@company-brain/design-system';

import { errorMessage } from '@/lib/api';
import { useRealtimeEvent } from '@/lib/realtime';
import { listTemplates, startFromTemplate } from '@/lib/portfolios';
import { createProject, listProjects, parseTags } from '@/lib/work';
import { useData } from '@/lib/use-data';

/** Work → Projects: every project the person can see, and a way to start one. */
export function ProjectsPage() {
  const router = useRouter();
  const { data, error, reload } = useData('work-projects', () => listProjects(), []);
  const templates = useData('project-templates', () => listTemplates(), []);
  const [template, setTemplate] = useState('');
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  const [key, setKey] = useState('');
  const [description, setDescription] = useState('');
  const [tags, setTags] = useState('');
  const [busy, setBusy] = useState(false);
  useRealtimeEvent((e) => {
    if (e.type === 'work.project_changed') void reload();
  });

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
      setOpen(false);
      router.push(`/work/projects/${p.id}`);
    } catch (err) {
      toast(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex h-12 shrink-0 items-center gap-2 border-b border-border px-4">
        <h1 className="text-sm font-semibold text-foreground">Projects</h1>
        <div className="ml-auto">
          <Button size="sm" onClick={() => setOpen(true)}>
            <Icon name="add" size={16} /> New project
          </Button>
        </div>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto p-4">
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        {data && data.length === 0 && (
          <p className="p-6 text-center text-sm text-muted-foreground">No projects yet. Start one to give your tasks a home.</p>
        )}
        <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {(data ?? []).map((p) => (
            <li key={p.id}>
              <Link
                href={`/work/projects/${p.id}`}
                className="block rounded-lg border border-border bg-card p-4 hover:bg-secondary/60 focus-visible:ring-2 focus-visible:ring-ring"
              >
                <div className="flex items-center gap-2">
                  <Icon name="deployed_code" size={16} className="text-muted-foreground" />
                  <span className="truncate text-sm font-semibold text-foreground">{p.name}</span>
                  <span className="ml-auto rounded-full border border-border px-2 py-0.5 text-xs text-body">{p.key}</span>
                </div>
                {p.description && <p className="mt-2 line-clamp-2 text-xs text-muted-foreground">{p.description}</p>}
                {p.labels.length > 0 && (
                  <ul aria-label="Tags" className="mt-2 flex flex-wrap gap-1">
                    {p.labels.map((l) => (
                      <li key={l} className="rounded-full bg-secondary px-2 py-0.5 text-xs text-body">
                        {l}
                      </li>
                    ))}
                  </ul>
                )}
                <p className="mt-3 text-xs text-muted-foreground">
                  {p.doneCount} of {p.taskCount} tasks done · Owner {p.ownerName}
                </p>
              </Link>
            </li>
          ))}
        </ul>
      </div>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent size="sm">
          <form onSubmit={submit}>
            <DialogHeader>
              <DialogTitle>New project</DialogTitle>
              <DialogDescription>Everyone in the workspace can edit it until you change who has access.</DialogDescription>
            </DialogHeader>
            <div className="space-y-3 py-4">
              <div className="space-y-1.5">
                <Label htmlFor="project-name">Name</Label>
                <Input id="project-name" required autoFocus maxLength={120} value={name} onChange={(e) => setName(e.target.value)} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="project-key">Key</Label>
                <Input
                  id="project-key"
                  maxLength={6}
                  placeholder={suggestKey(name) || 'ENG'}
                  value={key}
                  onChange={(e) => setKey(e.target.value.toUpperCase())}
                />
                <p className="text-xs text-muted-foreground">Two to six capitals. Tasks are numbered with it, like ENG-12.</p>
              </div>
              {Array.isArray(templates.data) && templates.data.length > 0 && (
                <div className="space-y-1.5">
                  <Label htmlFor="project-template">Start from</Label>
                  <select id="project-template" className="w-full rounded border border-border bg-background px-2 py-1 text-xs" value={template} onChange={(e) => setTemplate(e.target.value)}>
                    <option value="">A blank project</option>
                    {templates.data.map((t) => <option key={t.id} value={t.id}>{t.name} ({t.taskCount} tasks)</option>)}
                  </select>
                </div>
              )}
              <div className="space-y-1.5">
                <Label htmlFor="project-description">Description</Label>
                <Textarea id="project-description" rows={3} value={description} onChange={(e) => setDescription(e.target.value)} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="project-tags">Tags</Label>
                <Input id="project-tags" placeholder="Customer, Q1" value={tags} onChange={(e) => setTags(e.target.value)} />
                <p className="text-xs text-muted-foreground">Separate tags with commas.</p>
              </div>
            </div>
            <DialogFooter>
              <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={busy || !name.trim()}>
                Create project
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
