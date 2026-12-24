'use client';

import { useState } from 'react';
import {
  Button,
  Checkbox,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  Icon,
  Label,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  Textarea,
  toast,
} from '@company-brain/design-system';

import { errorMessage } from '@/lib/api';
import { canEdit, createTask, PRIORITIES, projectDraft, projectPlan, type DraftKind, type Project, type ProposedTask } from '@/lib/work';

const DRAFTS: { kind: DraftKind; label: string; hint: string }[] = [
  { kind: 'summary', label: 'Summary', hint: 'Where the project stands and what needs attention.' },
  { kind: 'status', label: 'Status update', hint: 'A report for stakeholders.' },
  { kind: 'standup', label: 'Stand-up', hint: 'Who did, is doing and is stuck on what.' },
];

/** The AI project manager: drafts from the project's tasks, and a task plan from a brief. It never changes the project by itself. */
export function ProjectAi({ project, onCreated }: { project: Project; onCreated: () => void }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [draft, setDraft] = useState<{ kind: DraftKind; text: string } | null>(null);
  const [brief, setBrief] = useState('');
  const [proposed, setProposed] = useState<ProposedTask[] | null>(null);
  const [picked, setPicked] = useState<Set<number>>(new Set());
  const editable = canEdit(project.access) && !project.archived;

  async function write(kind: DraftKind) {
    setBusy(true);
    setDraft(null);
    try {
      setDraft({ kind, text: (await projectDraft(project.id, kind)).text });
    } catch (e) {
      toast(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  async function suggest(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setProposed(null);
    try {
      const plan = await projectPlan(project.id, brief);
      setProposed(plan.tasks);
      setPicked(new Set(plan.tasks.map((_, i) => i)));
    } catch (err) {
      toast(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function create() {
    if (!proposed) return;
    setBusy(true);
    let made = 0;
    try {
      for (const [i, t] of proposed.entries()) {
        if (!picked.has(i)) continue;
        const task = await createTask(project.id, { title: t.title, description: t.description, priority: t.priority });
        made++;
        for (const s of t.subtasks) await createTask(project.id, { title: s, parentId: task.id });
      }
      toast(`Created ${made} ${made === 1 ? 'task' : 'tasks'}.`);
      setOpen(false);
      setProposed(null);
      setBrief('');
    } catch (err) {
      toast(`${errorMessage(err)}${made ? ` ${made} tasks were created before it stopped.` : ''}`);
    } finally {
      setBusy(false);
      if (made) onCreated();
    }
  }

  return (
    <>
      <Button variant="secondary" size="sm" onClick={() => setOpen(true)}>
        <Icon name="auto_awesome" size={16} /> AI
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent size="lg">
          <DialogHeader>
            <DialogTitle>AI project manager</DialogTitle>
            <DialogDescription>It reads this project&apos;s tasks and drafts for you. Nothing changes until you choose to create tasks.</DialogDescription>
          </DialogHeader>
          <Tabs defaultValue="draft">
            <TabsList>
              <TabsTrigger value="draft">Write an update</TabsTrigger>
              {editable && <TabsTrigger value="plan">Plan from a brief</TabsTrigger>}
            </TabsList>
            <TabsContent value="draft" className="space-y-3">
              <div role="group" aria-label="What to write" className="flex flex-wrap gap-2">
                {DRAFTS.map((d) => (
                  <Button key={d.kind} variant="secondary" size="sm" title={d.hint} disabled={busy} onClick={() => void write(d.kind)}>
                    {d.label}
                  </Button>
                ))}
              </div>
              {busy && !draft && <p role="status" className="text-xs text-muted-foreground">Writing…</p>}
              {draft && (
                <div className="space-y-2">
                  <pre aria-label={DRAFTS.find((d) => d.kind === draft.kind)?.label} className="max-h-72 overflow-y-auto whitespace-pre-wrap rounded-md border border-border bg-secondary p-3 text-xs text-foreground">
                    {draft.text}
                  </pre>
                  <Button variant="outline" size="sm" onClick={() => void navigator.clipboard?.writeText(draft.text).then(() => toast('Copied.'))}>
                    <Icon name="content_copy" size={16} /> Copy
                  </Button>
                </div>
              )}
            </TabsContent>
            {editable && (
              <TabsContent value="plan" className="space-y-3">
                <form onSubmit={suggest} className="space-y-2">
                  <Label htmlFor="pm-brief">What should the project deliver?</Label>
                  <Textarea id="pm-brief" rows={4} maxLength={8000} value={brief} onChange={(e) => setBrief(e.target.value)} placeholder="Launch the new marketing site by June, with a blog and a contact form." />
                  <Button type="submit" size="sm" disabled={busy || !brief.trim()}>
                    {busy && !proposed ? 'Thinking…' : 'Suggest tasks'}
                  </Button>
                </form>
                {proposed && (
                  <section aria-label="Suggested tasks" className="space-y-2">
                    <ul className="max-h-64 space-y-2 overflow-y-auto rounded-md border border-border p-2">
                      {proposed.map((t, i) => (
                        <li key={i} className="text-sm">
                          <div className="flex items-start gap-2">
                            <Checkbox
                              id={`pm-task-${i}`}
                              checked={picked.has(i)}
                              onCheckedChange={(v) => setPicked((s) => { const n = new Set(s); if (v === true) n.add(i); else n.delete(i); return n; })}
                            />
                            <div className="min-w-0">
                              <Label htmlFor={`pm-task-${i}`} className="font-medium">
                                {t.title}
                              </Label>
                              <span className="ml-2 text-muted-foreground">{PRIORITIES.find((p) => p.key === t.priority)?.label ?? ''}</span>
                              {t.description && <p className="text-muted-foreground">{t.description}</p>}
                              {t.subtasks.length > 0 && (
                                <ul className="ml-4 list-disc text-muted-foreground">
                                  {t.subtasks.map((s) => (
                                    <li key={s}>{s}</li>
                                  ))}
                                </ul>
                              )}
                            </div>
                          </div>
                        </li>
                      ))}
                    </ul>
                    <Button size="sm" disabled={busy || picked.size === 0} onClick={() => void create()}>
                      Create {picked.size} {picked.size === 1 ? 'task' : 'tasks'}
                    </Button>
                  </section>
                )}
              </TabsContent>
            )}
          </Tabs>
        </DialogContent>
      </Dialog>
    </>
  );
}
