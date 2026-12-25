'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Dropdown,
  Icon,
  Input,
  toast,
} from '@company-brain/design-system';

import { errorMessage } from '@/lib/api';
import { listGoals } from '@/lib/planning';
import { listTemplates, startFromTemplate } from '@/lib/portfolios';
import { useMe } from '@/lib/session';
import { useData } from '@/lib/use-data';
import {
  askProjectAgent,
  createMilestone,
  createProject,
  deleteMilestone,
  getProject,
  listMilestones,
  updateProject,
  workFeatures,
  type Milestone,
  type NewProject,
  type ProjectAgentTurn,
  type ProjectColor,
} from '@/lib/work';
import { IconPicker, ProjectChips, type ChipValues } from './project-bits';
import { TaskEditor, type TaskEditorHandle } from './task-editor';
import { useWorkPeople } from './task-pickers';

interface MilestoneDraft {
  /** Set for a milestone a saved draft already has. */
  id?: string;
  name: string;
  dueDate: string;
}

/** Two to four capitals from the name: "Billing rebuild" → BR. */
export function suggestKey(n: string) {
  const letters = n.replace(/[^A-Za-z0-9 ]/g, '').trim().split(/\s+/).map((w) => w[0]).join('');
  return (letters.length >= 2 ? letters : n.replace(/[^A-Za-z0-9]/g, '').slice(0, 3)).toUpperCase().slice(0, 4);
}
/** A draft's key until one is chosen ("D" and five characters, made by the API). */
const STAND_IN = /^D[A-Z0-9]{5}$/;

/**
 * Starts a project the way Linear does: icon, name, summary and a row of property chips, a description,
 * milestones, and Save as draft. Closing with anything typed asks whether to keep it as a draft.
 * With `draftId` it reopens a saved draft.
 */
export function NewProjectDialog({ onClose, draftId }: { onClose: () => void; draftId?: string }) {
  const router = useRouter();
  const me = useMe();
  const { people } = useWorkPeople();
  const templates = useData('project-templates', () => listTemplates(), []);
  const goals = useData('work-goals', () => listGoals(), []);
  const features = useData('work-features', () => workFeatures(), { projectAgent: false });
  const editor = useRef<TaskEditorHandle>(null);

  const [icon, setIcon] = useState<string | null>(null);
  const [color, setColor] = useState<ProjectColor | null>(null);
  const [name, setName] = useState('');
  const [summary, setSummary] = useState('');
  const [key, setKey] = useState('');
  const [template, setTemplate] = useState('');
  const [description, setDescription] = useState('');
  const [descVersion, setDescVersion] = useState(0);
  const [chips, setChips] = useState<ChipValues>({
    status: 'planned',
    priority: 0,
    ownerId: me.user.membershipId,
    memberIds: [],
    startDate: null,
    targetDate: null,
    goalIds: [],
    labels: [],
  });
  const [milestones, setMilestones] = useState<MilestoneDraft[]>([]);
  const [removed, setRemoved] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [asking, setAsking] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [loading, setLoading] = useState(Boolean(draftId));
  const [agent, setAgent] = useState(false);

  // A saved draft fills the form.
  useEffect(() => {
    if (!draftId) return;
    Promise.all([getProject(draftId), listMilestones(draftId)]).then(
      ([p, ms]) => {
        setIcon(p.icon ?? null);
        setColor(p.color ?? null);
        setName(p.name === 'Untitled project' ? '' : p.name);
        setSummary(p.summary ?? '');
        setKey(STAND_IN.test(p.key) ? '' : p.key);
        setDescription(p.description);
        setDescVersion((v) => v + 1);
        setChips({
          status: p.status,
          priority: p.priority ?? 0,
          ownerId: p.ownerId,
          memberIds: (p.members ?? []).map((m) => m.id),
          startDate: p.startDate ?? null,
          targetDate: p.targetDate,
          goalIds: (p.goals ?? []).map((g) => g.id),
          labels: p.labels,
        });
        setMilestones((Array.isArray(ms) ? ms : []).map((m: Milestone) => ({ id: m.id, name: m.name, dueDate: m.dueDate ?? '' })));
        setLoading(false);
      },
      (err) => {
        toast(errorMessage(err));
        onClose();
      },
    );
  }, [draftId, onClose]);

  const touch = <T,>(set: (v: T) => void) => (v: T) => {
    set(v);
    setDirty(true);
  };
  const body = (draft: boolean): NewProject => ({
    name: name.trim() || undefined,
    key: (key || (name.trim() ? suggestKey(name) : '')) || undefined,
    summary: summary.trim(),
    description: (editor.current?.markdown() ?? description).trim(),
    labels: chips.labels,
    startDate: chips.startDate,
    targetDate: chips.targetDate,
    priority: chips.priority,
    icon,
    color,
    memberIds: chips.memberIds,
    goalIds: chips.goalIds,
    draft,
  });

  async function saveMilestones(projectId: string) {
    for (const id of removed) await deleteMilestone(id).catch(() => undefined);
    for (const m of milestones) {
      if (!m.id && m.name.trim()) await createMilestone(projectId, { name: m.name.trim(), dueDate: m.dueDate || undefined });
    }
  }

  /** Status and lead aren't part of creating a project; set them after, as the owner. */
  async function afterCreate(projectId: string) {
    const later: Record<string, unknown> = {};
    if (chips.status !== 'planned') later.status = chips.status;
    if (chips.ownerId && chips.ownerId !== me.user.membershipId) later.ownerId = chips.ownerId;
    if (Object.keys(later).length) await updateProject(projectId, later);
  }

  async function create() {
    if (!name.trim()) return;
    setBusy(true);
    try {
      const b = body(false);
      let id: string;
      if (draftId) {
        const { draft: _d, ...rest } = b;
        await updateProject(draftId, { ...rest, status: chips.status, draft: false, ...(chips.startDate ? {} : { clearStartDate: true }), ...(chips.targetDate ? {} : { clearTargetDate: true }) });
        id = draftId;
        await saveMilestones(id);
        if (chips.ownerId && chips.ownerId !== me.user.membershipId) await updateProject(id, { ownerId: chips.ownerId });
      } else if (template) {
        const p = await startFromTemplate(template, b.key!, b.name!);
        id = p.id;
        const { key: _k, name: _n, draft: _d, ...rest } = b;
        await updateProject(id, rest);
        await saveMilestones(id);
        await afterCreate(id);
      } else {
        const p = await createProject(b);
        id = p.id;
        await saveMilestones(id);
        await afterCreate(id);
      }
      onClose();
      router.push(`/work/projects/${id}`);
    } catch (err) {
      toast(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function saveDraft() {
    setBusy(true);
    try {
      const b = body(true);
      if (draftId) {
        const { draft: _d, ...rest } = b;
        await updateProject(draftId, { ...rest, status: chips.status, ...(chips.startDate ? {} : { clearStartDate: true }), ...(chips.targetDate ? {} : { clearTargetDate: true }) });
        await saveMilestones(draftId);
      } else {
        const p = await createProject(b);
        await saveMilestones(p.id);
        await afterCreate(p.id);
      }
      toast('Saved to drafts. Find it in Work → Drafts.');
      onClose();
    } catch (err) {
      toast(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  function requestClose() {
    if (dirty && !busy) setAsking(true);
    else onClose();
  }

  function fillFrom(turnsProposal: NonNullable<Awaited<ReturnType<typeof askProjectAgent>>['proposal']>) {
    setName(turnsProposal.name);
    setSummary(turnsProposal.summary);
    setDescription(turnsProposal.description);
    setDescVersion((v) => v + 1);
    setChips((c) => ({ ...c, priority: turnsProposal.priority, startDate: turnsProposal.startDate, targetDate: turnsProposal.targetDate }));
    setMilestones((ms) => [...ms.filter((m) => m.id), ...turnsProposal.milestones.map((m) => ({ name: m.name, dueDate: m.dueDate ?? '' }))]);
    setDirty(true);
    setAgent(false);
    toast('Filled in from the agent. Check it, then create the project.');
  }

  return (
    <>
      <Dialog open onOpenChange={(o) => !o && requestClose()}>
        <DialogContent size="lg" className="max-w-3xl">
          <DialogHeader>
            <DialogTitle>{draftId ? 'Project draft' : 'New project'}</DialogTitle>
            <DialogDescription>Everyone in the workspace can edit it until you change who has access.</DialogDescription>
          </DialogHeader>
          {loading ? (
            <p role="status" className="py-6 text-sm text-muted-foreground">Loading…</p>
          ) : agent ? (
            <AgentPane onProposal={fillFrom} onBack={() => setAgent(false)} />
          ) : (
            <div className="max-h-[65vh] space-y-4 overflow-y-auto py-2 pr-1">
              <IconPicker icon={icon} color={color} onChange={(p) => { if (p.icon) setIcon(p.icon); if (p.color) setColor(p.color); setDirty(true); }} />
              <input
                aria-label="Project name"
                placeholder="Project name"
                autoFocus
                maxLength={120}
                value={name}
                onChange={(e) => touch(setName)(e.target.value)}
                className="w-full rounded bg-transparent text-title font-semibold text-foreground outline-none placeholder:text-faint-foreground focus-visible:ring-2 focus-visible:ring-ring"
              />
              <input
                aria-label="Summary"
                placeholder="Add a short summary…"
                maxLength={255}
                value={summary}
                onChange={(e) => touch(setSummary)(e.target.value)}
                className="w-full rounded bg-transparent text-sm text-body outline-none placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring"
              />
              <ProjectChips
                value={chips}
                onChange={(p) => { setChips((c) => ({ ...c, ...p })); setDirty(true); }}
                people={people}
                goals={(Array.isArray(goals.data) ? goals.data : []).map((g) => ({ id: g.id, title: g.title }))}
                editable
              />
              <TaskEditor
                key={descVersion}
                ref={editor}
                label="Description"
                initial={description}
                placeholder="Write a description, a project brief, or collect ideas…"
                people={people}
                onChange={(md) => { setDescription(md); if (md.trim()) setDirty(true); }}
              />
              <section aria-label="Milestones" className="space-y-2">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-semibold text-foreground">Milestones</h3>
                  <Button type="button" variant="ghost" size="sm" onClick={() => { setMilestones((ms) => [...ms, { name: '', dueDate: '' }]); setDirty(true); }}>
                    <Icon name="add" size={16} /> Add milestone
                  </Button>
                </div>
                {milestones.length === 0 && <p className="text-xs text-muted-foreground">Break the project into stages, each with a target date.</p>}
                <ul className="space-y-2">
                  {milestones.map((m, i) => (
                    <li key={m.id ?? `new-${i}`} className="flex items-center gap-2">
                      <Icon name="change_history" size={16} className="text-muted-foreground" />
                      <Input
                        aria-label={`Milestone ${i + 1} name`}
                        placeholder="Milestone name"
                        value={m.name}
                        disabled={Boolean(m.id)}
                        onChange={(e) => setMilestones((ms) => ms.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))}
                        className="flex-1"
                      />
                      <Input
                        type="date"
                        aria-label={`Milestone ${i + 1} target date`}
                        value={m.dueDate}
                        disabled={Boolean(m.id)}
                        onChange={(e) => setMilestones((ms) => ms.map((x, j) => (j === i ? { ...x, dueDate: e.target.value } : x)))}
                        className="w-40"
                      />
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-sm"
                        aria-label={`Remove milestone ${m.name || i + 1}`}
                        onClick={() => {
                          if (m.id) setRemoved((r) => [...r, m.id!]);
                          setMilestones((ms) => ms.filter((_, j) => j !== i));
                          setDirty(true);
                        }}
                      >
                        <Icon name="close" size={16} />
                      </Button>
                    </li>
                  ))}
                </ul>
              </section>
              <div className="flex flex-wrap items-end gap-3">
                <label className="space-y-1 text-xs text-muted-foreground">
                  <span>Key, for task numbers like ENG-12</span>
                  <Input aria-label="Key" maxLength={6} placeholder={suggestKey(name) || 'ENG'} value={key} onChange={(e) => touch(setKey)(e.target.value.toUpperCase())} className="w-28" />
                </label>
                {!draftId && Array.isArray(templates.data) && templates.data.length > 0 && (
                  <label className="space-y-1 text-xs text-muted-foreground">
                    <span>Start from</span>
                    <Dropdown
                      aria-label="Start from"
                      value={template}
                      onChange={(v) => touch(setTemplate)(v)}
                      options={[{ value: '', label: 'A blank project' }, ...templates.data.map((t) => ({ value: t.id, label: `${t.name} (${t.taskCount} tasks)` }))]}
                      className="w-60"
                    />
                  </label>
                )}
              </div>
            </div>
          )}
          <DialogFooter className="gap-2 sm:justify-between">
            <div className="flex gap-2">
              {features.data?.projectAgent && !agent && !loading && (
                <Button type="button" variant="secondary" onClick={() => setAgent(true)}>
                  <Icon name="auto_awesome" size={16} /> Create with Agent
                </Button>
              )}
            </div>
            <div className="flex gap-2">
              <Button type="button" variant="ghost" onClick={requestClose}>Cancel</Button>
              {!template && (
                <Button type="button" variant="secondary" onClick={() => void saveDraft()} disabled={busy || loading || agent}>
                  Save as draft
                </Button>
              )}
              <Button type="button" onClick={() => void create()} disabled={busy || loading || agent || !name.trim()}>
                Create project
              </Button>
            </div>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={asking} onOpenChange={setAsking}>
        <DialogContent size="sm">
          <DialogHeader>
            <DialogTitle>Save to drafts?</DialogTitle>
            <DialogDescription>{draftId ? 'Keep the changes to this draft?' : 'You can finish this project later from Work → Drafts.'}</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => { setAsking(false); onClose(); }}>Discard</Button>
            <Button type="button" variant="ghost" onClick={() => setAsking(false)}>Cancel</Button>
            <Button type="button" onClick={() => { setAsking(false); void saveDraft(); }}>Save</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

/** "Create with Agent": a short chat that ends in a proposed project, which fills the form for review. */
function AgentPane({ onProposal, onBack }: { onProposal: (p: NonNullable<Awaited<ReturnType<typeof askProjectAgent>>['proposal']>) => void; onBack: () => void }) {
  const [turns, setTurns] = useState<ProjectAgentTurn[]>([{ role: 'agent', text: 'What project do you want to start? Tell me what it should achieve.' }]);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);

  async function send(e: React.FormEvent) {
    e.preventDefault();
    const said = text.trim();
    if (!said) return;
    const next: ProjectAgentTurn[] = [...turns, { role: 'person', text: said }];
    setTurns(next);
    setText('');
    setBusy(true);
    try {
      const reply = await askProjectAgent(next.slice(-20));
      if (reply.proposal) onProposal(reply.proposal);
      else setTurns([...next, { role: 'agent', text: reply.question ?? 'Tell me a little more.' }]);
    } catch (err) {
      toast(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-3 py-2">
      <ol aria-label="Conversation with the agent" aria-live="polite" className="max-h-[50vh] space-y-2 overflow-y-auto">
        {turns.map((t, i) => (
          <li key={i} className={t.role === 'agent' ? 'mr-12 rounded-lg bg-secondary px-3 py-2 text-sm text-foreground' : 'ml-12 rounded-lg bg-primary-subtle px-3 py-2 text-sm text-primary-subtle-foreground'}>
            <span className="sr-only">{t.role === 'agent' ? 'Agent: ' : 'You: '}</span>
            {t.text}
          </li>
        ))}
        {busy && <li role="status" className="text-xs text-muted-foreground">The agent is thinking…</li>}
      </ol>
      <form onSubmit={send} className="flex gap-2">
        <Input aria-label="Your answer" autoFocus value={text} onChange={(e) => setText(e.target.value)} disabled={busy || turns.length >= 20} className="flex-1" />
        <Button type="submit" disabled={busy || !text.trim()}>Send</Button>
      </form>
      <p className="text-xs text-muted-foreground">
        The agent only proposes; nothing is created until you press Create project.{' '}
        <Button type="button" variant="ghost" size="sm" onClick={onBack}>Back to the form</Button>
      </p>
    </div>
  );
}
