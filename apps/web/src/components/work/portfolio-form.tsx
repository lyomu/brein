'use client';

import { useEffect, useState } from 'react';
import {
  Button,
  Checkbox,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Dropdown,
  Field,
  FormStack,
  Input,
  Textarea,
  toast,
} from '@company-brain/design-system';

import { PersonSelect } from '@/components/people/people-picker';
import { client, errorMessage, unwrap } from '@/lib/api';
import { listGoals } from '@/lib/planning';
import { addToPortfolio, createPortfolio, removeFromPortfolio, updatePortfolio, type PortfolioDetail, type PortfolioSummary } from '@/lib/portfolios';
import { sampleMembers } from '@/lib/sample-data';
import { useMe } from '@/lib/session';
import { useData } from '@/lib/use-data';
import { canEdit, listProjects } from '@/lib/work';

const MAX_GOALS = 10;

/** Creates a portfolio with its projects, programme and goals, or edits one. Only the name is required. */
export function PortfolioForm({ open, portfolio, portfolios = [], onClose, onSaved }: { open: boolean; portfolio?: PortfolioDetail; portfolios?: PortfolioSummary[]; onClose: () => void; onSaved: (id: string) => void }) {
  const me = useMe();
  const members = useData(open ? 'members' : null, () => unwrap(client.GET('/api/v1/members')), sampleMembers);
  const projects = useData(open ? 'work-projects' : null, () => listProjects(), []);
  const goals = useData(open ? 'goals-false' : null, () => listGoals(), []);
  const [form, setForm] = useState({ name: '', description: '', owner: '', parent: '' });
  const [goalIds, setGoalIds] = useState<Set<string>>(new Set());
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [query, setQuery] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (patch: Partial<typeof form>) => setForm((f) => ({ ...f, ...patch }));

  useEffect(() => {
    if (!open) return;
    setForm({ name: portfolio?.portfolio.name ?? '', description: portfolio?.portfolio.description ?? '', owner: portfolio?.portfolio.ownerId ?? me.user.membershipId, parent: portfolio?.portfolio.parentId ?? '' });
    setGoalIds(new Set(portfolio?.goals?.map((g) => g.id)));
    setPicked(new Set(portfolio?.projects.map((p) => p.id)));
    setQuery('');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const already = new Set(portfolio?.projects.map((p) => p.id));
  const people = (Array.isArray(members.data) ? members.data : []).filter((m) => m.kind === 'member' && m.status === 'active').map((m) => ({ value: m.membershipId, label: m.name }));
  if (form.owner && !people.some((p) => p.value === form.owner)) people.unshift({ value: form.owner, label: portfolio?.portfolio.ownerName ?? me.user.name });
  // Only projects the person can edit may be added; ones already in it stay listed so they can be taken out.
  const choices = (Array.isArray(projects.data) ? projects.data : []).filter((p) => canEdit(p.access) || already.has(p.id));
  const shown = choices.filter((p) => `${p.key} ${p.name}`.toLowerCase().includes(query.trim().toLowerCase()));
  // Programmes are one level deep: a portfolio goes inside a top-level one, and one holding others stays on top.
  const holdsOthers = (portfolio?.children?.length ?? 0) > 0;
  const programmes = portfolios.filter((p) => !p.parentId && p.id !== portfolio?.portfolio.id);
  const goalChoices = (Array.isArray(goals.data) ? goals.data : []).filter((g) => !g.archived || goalIds.has(g.id));

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const body = { name: form.name.trim(), description: form.description, ownerId: form.owner || undefined, goalIds: [...goalIds] };
      const parent = form.parent ? { parentId: form.parent } : {};
      let id: string;
      if (portfolio) {
        id = portfolio.portfolio.id;
        // Projects first: handing the portfolio to someone else ends the right to change them.
        for (const p of picked) if (!already.has(p)) await addToPortfolio(id, p);
        for (const p of already) if (!picked.has(p)) await removeFromPortfolio(id, p);
        await updatePortfolio(id, { ...body, ...(form.parent ? parent : portfolio.portfolio.parentId ? { clearParent: true } : {}) });
      } else {
        id = (await createPortfolio({ ...body, ...parent, projectIds: [...picked] })).portfolio.id;
      }
      onSaved(id);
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
            <DialogTitle>{portfolio ? 'Edit portfolio' : 'New portfolio'}</DialogTitle>
            <DialogDescription>A portfolio shows the tasks, risks and health of several projects together.</DialogDescription>
          </DialogHeader>
          <FormStack className="py-4">
            <Field id="pf-name" label="Portfolio name">
              <Input id="pf-name" required maxLength={120} autoFocus value={form.name} onChange={(e) => set({ name: e.target.value })} />
            </Field>
            <Field id="pf-description" label="Description">
              <Textarea id="pf-description" rows={3} placeholder="What ties these projects together" value={form.description} onChange={(e) => set({ description: e.target.value })} />
            </Field>
            <Field id="pf-owner" label="Owner">
              <PersonSelect id="pf-owner" value={form.owner} onChange={(owner) => set({ owner })} people={people.map((p) => ({ membershipId: p.value, name: p.label }))} meId={me.user.membershipId} />
            </Field>
            <Field id="pf-parent" label="Part of" hint={holdsOthers ? 'It holds other portfolios, so it stays a programme of its own.' : 'Put it inside a programme to roll its figures up there.'}>
              <Dropdown id="pf-parent" value={form.parent} disabled={holdsOthers} onChange={(parent) => set({ parent })} options={[{ value: '', label: 'Not in a programme' }, ...programmes.map((p) => ({ value: p.id, label: p.name }))]} />
            </Field>
            <Field id="pf-goals" label={goalIds.size ? `Goals it serves (${goalIds.size} chosen)` : 'Goals it serves'}>
              <ul aria-label="Goals it serves" className="max-h-40 overflow-y-auto rounded-md border border-border">
                {goalChoices.map((g) => (
                  <li key={g.id}>
                    <label htmlFor={`pf-g-${g.id}`} className="flex cursor-pointer items-center gap-3 px-3 py-2 text-sm hover:bg-secondary">
                      <Checkbox
                        id={`pf-g-${g.id}`}
                        checked={goalIds.has(g.id)}
                        disabled={!goalIds.has(g.id) && goalIds.size >= MAX_GOALS}
                        onCheckedChange={(v) => setGoalIds((s) => { const n = new Set(s); if (v === true) n.add(g.id); else n.delete(g.id); return n; })}
                      />
                      <span className="min-w-0 flex-1 truncate text-foreground">{g.title}</span>
                      <span className="text-xs text-muted-foreground">{g.progress}%</span>
                    </label>
                  </li>
                ))}
                {goalChoices.length === 0 && <li className="px-3 py-2 text-sm text-muted-foreground">There are no goals yet.</li>}
              </ul>
            </Field>
            <Field id="pf-search" label={picked.size ? `Projects (${picked.size} chosen)` : 'Projects'}>
              <Input id="pf-search" placeholder="Search projects" value={query} onChange={(e) => setQuery(e.target.value)} />
              <ul aria-label="Projects to include" className="max-h-52 overflow-y-auto rounded-md border border-border">
                {shown.map((p) => (
                  <li key={p.id}>
                    <label htmlFor={`pf-p-${p.id}`} className="flex cursor-pointer items-center gap-3 px-3 py-2 text-sm hover:bg-secondary">
                      <Checkbox
                        id={`pf-p-${p.id}`}
                        checked={picked.has(p.id)}
                        onCheckedChange={(v) => setPicked((s) => { const n = new Set(s); if (v === true) n.add(p.id); else n.delete(p.id); return n; })}
                      />
                      <span className="min-w-0 flex-1 truncate text-foreground">{p.name}</span>
                      <span className="text-xs text-muted-foreground">{p.key}</span>
                    </label>
                  </li>
                ))}
                {shown.length === 0 && <li className="px-3 py-2 text-sm text-muted-foreground">{choices.length ? 'No project matches.' : 'There are no projects you can add yet.'}</li>}
              </ul>
            </Field>
          </FormStack>
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={onClose}>Cancel</Button>
            <Button type="submit" disabled={busy || !form.name.trim()}>{portfolio ? 'Save' : 'Create portfolio'}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
