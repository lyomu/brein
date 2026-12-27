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
  Heading,
  Icon,
  Input,
  Textarea,
  toast,
} from '@company-brain/design-system';

import { PersonSelect } from '@/components/people/people-picker';
import { client, errorMessage, unwrap } from '@/lib/api';
import { addKeyResult, createGoal, linkKeyResult, updateGoal, type GoalDetail, type GoalSummary } from '@/lib/planning';
import { sampleDepartments, sampleMembers, sampleTeams } from '@/lib/sample-data';
import { can, useMe } from '@/lib/session';
import { useData } from '@/lib/use-data';
import { listProjects } from '@/lib/work';

type Level = GoalSummary['level'];
interface Draft { title: string; projectId: string }

/** The goals under `id`, which can't become its parent. */
function below(goals: GoalSummary[], id: string): Set<string> {
  const out = new Set([id]);
  for (let grew = true; grew; ) {
    grew = false;
    for (const g of goals) if (g.parentId && out.has(g.parentId) && !out.has(g.id)) grew = Boolean(out.add(g.id));
  }
  return out;
}

/** Creates a goal, or edits one. Only the title is required; the rest can wait. */
export function GoalForm({ open, goal, parentId, goals, onClose, onSaved }: {
  open: boolean;
  /** The goal to edit; leave out for a new one. */
  goal?: GoalDetail;
  parentId?: string;
  goals: GoalSummary[];
  onClose: () => void;
  onSaved: (id: string) => void;
}) {
  const me = useMe();
  const manage = can(me, 'org.manage');
  const departments = useData(open ? 'departments' : null, () => unwrap(client.GET('/api/v1/departments')), sampleDepartments);
  const teams = useData(open ? 'teams' : null, () => unwrap(client.GET('/api/v1/teams')), sampleTeams);
  const members = useData(open ? 'members' : null, () => unwrap(client.GET('/api/v1/members')), sampleMembers);
  const projects = useData(open ? 'work-projects' : null, () => listProjects(), []);
  const [form, setForm] = useState({ title: '', description: '', level: 'team' as Level, group: '', parent: '', owner: '', start: '', end: '' });
  const [results, setResults] = useState<Draft[]>([]);
  const [busy, setBusy] = useState(false);
  const set = (patch: Partial<typeof form>) => setForm((f) => ({ ...f, ...patch }));

  useEffect(() => {
    if (!open) return;
    const g = goal?.goal;
    setForm({
      title: g?.title ?? '',
      description: goal?.description ?? '',
      level: g?.level ?? (manage ? 'company' : 'team'),
      group: (g?.level === 'department' ? g.departmentId : g?.teamId) ?? '',
      parent: g ? (g.parentId ?? '') : (parentId ?? ''),
      owner: g?.ownerId ?? me.user.membershipId,
      start: g?.periodStart ?? '',
      end: g?.periodEnd ?? '',
    });
    setResults([]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const list = <T,>(v: T[] | null | undefined): T[] => (Array.isArray(v) ? v : []);
  const groups = form.level === 'department' ? list(departments.data) : list(teams.data);
  const banned = goal ? below(goals, goal.goal.id) : new Set<string>();
  const people = list(members.data).filter((m) => m.kind === 'member' && m.status === 'active').map((m) => ({ value: m.membershipId, label: m.name }));
  if (form.owner && !people.some((p) => p.value === form.owner)) people.unshift({ value: form.owner, label: goal?.goal.ownerName ?? me.user.name });
  const needsGroup = form.level === 'department' || form.level === 'team';
  // a personal goal is the person's own, so only a manager may pick someone else as its owner
  const ownerLocked = form.level === 'individual' && !manage;

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    const shape = {
      title: form.title.trim(),
      description: form.description,
      level: form.level,
      departmentId: form.level === 'department' ? form.group : undefined,
      teamId: form.level === 'team' ? form.group : undefined,
      ownerId: form.owner || undefined,
      parentId: form.parent || undefined,
      periodStart: form.start || undefined,
      periodEnd: form.end || undefined,
    };
    try {
      if (goal) {
        await updateGoal(goal.goal.id, { ...shape, clearParent: !form.parent, clearPeriodStart: !form.start, clearPeriodEnd: !form.end });
        onSaved(goal.goal.id);
      } else {
        const id = (await createGoal(shape)).goal.id;
        // The goal exists from here on, so a key result that fails is reported and the goal stays.
        try {
          for (const r of results) {
            if (!r.title.trim()) continue;
            const made = await addKeyResult(id, r.title.trim());
            if (r.projectId) await linkKeyResult(made.keyResults[made.keyResults.length - 1]!.id, 'project', r.projectId);
          }
        } catch (err) {
          toast(`The goal was added, but a key result wasn't: ${errorMessage(err)}`);
        }
        onSaved(id);
      }
      onClose();
    } catch (err) {
      toast(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <form onSubmit={save}>
          <DialogHeader>
            <DialogTitle>{goal ? 'Edit goal' : parentId ? 'New sub-goal' : 'New goal'}</DialogTitle>
            <DialogDescription>Only the title is needed now. You can fill in the rest later.</DialogDescription>
          </DialogHeader>
          <FormStack className="py-4">
            <Field id="goal-title" label="Goal">
              <Input id="goal-title" required autoFocus maxLength={200} placeholder="What do you want to achieve?" value={form.title} onChange={(e) => set({ title: e.target.value })} />
            </Field>
            <Field id="goal-description" label="Description">
              <Textarea id="goal-description" rows={3} placeholder="Why it matters and what done looks like" value={form.description} onChange={(e) => set({ description: e.target.value })} />
            </Field>
            <FormRow>
              <Field id="goal-level" label="For" className="flex-1">
                <Dropdown
                  id="goal-level" value={form.level} onChange={(v) => set({ level: v as Level, group: '', ...(v === 'individual' && !manage ? { owner: me.user.membershipId } : {}) })}
                  options={[{ value: 'company', label: 'The company', disabled: !manage && goal?.goal.level !== 'company' }, { value: 'department', label: 'A department' }, { value: 'team', label: 'A team' }, { value: 'individual', label: 'Just me (personal)' }]}
                />
              </Field>
              {needsGroup && (
                <Field id="goal-group" label={form.level === 'department' ? 'Department' : 'Team'} className="flex-1">
                  <Dropdown id="goal-group" value={form.group} onChange={(group) => set({ group })} options={[{ value: '', label: 'Choose one' }, ...groups.map((g) => ({ value: g.id, label: g.name }))]} />
                </Field>
              )}
            </FormRow>
            <FormRow>
              <Field id="goal-parent" label="Part of" className="flex-1">
                <Dropdown id="goal-parent" value={form.parent} onChange={(parent) => set({ parent })} options={[{ value: '', label: 'No parent goal' }, ...goals.filter((g) => !banned.has(g.id)).map((g) => ({ value: g.id, label: g.title }))]} />
              </Field>
              <Field id="goal-owner" label="Owner" className="flex-1" hint={ownerLocked ? 'A personal goal is yours.' : undefined}>
                <PersonSelect id="goal-owner" value={form.owner} onChange={(owner) => set({ owner })} people={people.map((p) => ({ membershipId: p.value, name: p.label }))} meId={me.user.membershipId} disabled={ownerLocked} />
              </Field>
            </FormRow>
            <FormRow>
              <Field id="goal-start" label="Starts" className="flex-1"><Input id="goal-start" type="date" value={form.start} onChange={(e) => set({ start: e.target.value })} /></Field>
              <Field id="goal-end" label="Ends" className="flex-1"><Input id="goal-end" type="date" min={form.start || undefined} value={form.end} onChange={(e) => set({ end: e.target.value })} /></Field>
            </FormRow>
            {!goal && (
              <section aria-label="Key results" className="space-y-3">
                <div>
                  <Heading size="card">Key results</Heading>
                  <p className="text-xs text-muted-foreground">How you&apos;ll know you got there. Link a project to track progress by itself.</p>
                </div>
                {results.map((r, i) => (
                  <div key={i} className="flex items-center gap-2">
                    <Input aria-label={`Key result ${i + 1}`} autoFocus maxLength={200} placeholder="A result you can measure" className="flex-1" value={r.title} onChange={(e) => setResults((all) => all.map((x, j) => (j === i ? { ...x, title: e.target.value } : x)))} />
                    <Dropdown aria-label={`Project for key result ${i + 1}`} className="w-44 shrink-0" value={r.projectId} onChange={(projectId) => setResults((all) => all.map((x, j) => (j === i ? { ...x, projectId } : x)))} options={[{ value: '', label: 'No project' }, ...list(projects.data).map((p) => ({ value: p.id, label: p.name }))]} />
                    <Button type="button" variant="ghost" size="icon-sm" aria-label={`Remove key result ${i + 1}`} onClick={() => setResults((all) => all.filter((_, j) => j !== i))}><Icon name="close" size={16} /></Button>
                  </div>
                ))}
                <Button type="button" variant="ghost" size="sm" className="-ml-3" onClick={() => setResults((all) => [...all, { title: '', projectId: '' }])}><Icon name="add" size={16} /> Add key result</Button>
              </section>
            )}
          </FormStack>
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={onClose}>Cancel</Button>
            <Button type="submit" disabled={busy || !form.title.trim() || (needsGroup && !form.group)}>{goal ? 'Save' : 'Add goal'}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
