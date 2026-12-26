'use client';

import { useState } from 'react';
import {
  Badge,
  Button,
  cn,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  EmptyState,
  Field,
  FormStack,
  Heading,
  Icon,
  Input,
  List,
  Page,
  Section,
  Segmented,
  toast,
} from '@company-brain/design-system';

import { FormattedText } from '@/components/formatted-text';
import { errorMessage } from '@/lib/api';
import { dateRange } from '@/lib/dates';
import {
  addKeyResult,
  deleteGoal,
  deleteKeyResult,
  getGoal,
  linkKeyResult,
  listGoals,
  unlinkKeyResult,
  updateGoal,
  updateKeyResult,
  type GoalDetail,
  type GoalSummary,
  type KeyResult,
} from '@/lib/planning';
import { useSearch } from '@/lib/search';
import { useData } from '@/lib/use-data';
import { GoalForm } from './goal-form';

const LEVEL = { company: 'Company', department: 'Department', team: 'Team' };

const Bar = ({ value, label }: { value: number; label: string }) => (
  <div role="progressbar" aria-label={label} aria-valuenow={value} aria-valuemin={0} aria-valuemax={100} className="h-1.5 w-24 shrink-0 overflow-hidden rounded-full bg-secondary">
    <div className="h-full rounded-full bg-primary" style={{ width: `${value}%` }} />
  </div>
);

function Tree({ goals, parent, open, onOpen }: { goals: GoalSummary[]; parent: string | null; open: string | null; onOpen: (id: string) => void }) {
  const known = new Set(goals.map((g) => g.id));
  // A goal whose parent is archived still shows, at the top.
  const kids = goals.filter((g) => (parent === null ? !g.parentId || !known.has(g.parentId) : g.parentId === parent));
  if (kids.length === 0) return null;
  return (
    <ul className={cn('space-y-1', parent && 'ml-4 mt-1 border-l border-border pl-3')}>
      {kids.map((g) => (
        <li key={g.id}>
          <button type="button" aria-current={open === g.id || undefined} onClick={() => onOpen(g.id)} className={cn('flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left hover:bg-secondary focus-visible:ring-2 focus-visible:ring-ring', open === g.id && 'bg-secondary')}>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-medium text-foreground">{g.title}</span>
              <span className="block truncate text-xs text-muted-foreground">{LEVEL[g.level]} · {g.ownerName}</span>
            </span>
            <Bar value={g.progress} label={`${g.title} progress`} />
            <span className="w-9 text-right text-sm tabular-nums text-foreground">{g.progress}%</span>
          </button>
          <Tree goals={goals} parent={g.id} open={open} onOpen={onOpen} />
        </li>
      ))}
    </ul>
  );
}

/** Sets progress by hand, for a goal or key result that no linked work can measure. */
function ProgressDialog({ title, value, overridden, onClose, onSave }: { title: string; value: number; overridden: boolean; onClose: () => void; onSave: (body: { manualProgress: number } | { clearManual: true }) => void }) {
  const [text, setText] = useState(String(value));
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent size="sm">
        <form onSubmit={(e) => { e.preventDefault(); onSave({ manualProgress: Number(text) }); }}>
          <DialogHeader>
            <DialogTitle>Set progress</DialogTitle>
            <DialogDescription>{title}</DialogDescription>
          </DialogHeader>
          <Field id="progress" label="Progress (%)" hint="Replaces the figure worked out from linked work." className="py-4">
            <Input id="progress" type="number" required min={0} max={100} autoFocus value={text} onChange={(e) => setText(e.target.value)} />
          </Field>
          <DialogFooter>
            {overridden && <Button type="button" variant="ghost" className="mr-auto" onClick={() => onSave({ clearManual: true })}>Work it out again</Button>}
            <Button type="button" variant="ghost" onClick={onClose}>Cancel</Button>
            <Button type="submit">Save</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** Finds a project or task to link, among what the person can open. */
function LinkDialog({ result, onClose, onPick }: { result: KeyResult; onClose: () => void; onPick: (type: 'project' | 'task', id: string) => void }) {
  const [type, setType] = useState<'project' | 'task'>('project');
  const [query, setQuery] = useState('');
  const found = useSearch(query, { types: [type], limit: 8 });
  const results = found.results.filter((r) => !result.links.some((l) => l.id === r.id));
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent size="sm">
        <DialogHeader>
          <DialogTitle>Link work</DialogTitle>
          <DialogDescription>Progress on “{result.title}” follows what you link.</DialogDescription>
        </DialogHeader>
        <FormStack>
          <Segmented label="What to link" value={type} onChange={setType} options={[{ value: 'project', label: 'Project' }, { value: 'task', label: 'Task' }]} />
          <Input aria-label={`Search ${type}s`} autoFocus placeholder={`Search ${type}s`} value={query} onChange={(e) => setQuery(e.target.value)} />
          {results.length > 0 && (
            <List aria-label="Results">
              {results.map((r) => (
                <li key={r.id}>
                  <button type="button" onClick={() => onPick(type, r.id)} className="w-full px-4 py-2.5 text-left hover:bg-secondary focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring">
                    <span className="block text-foreground">{r.title}</span>
                    {r.subtitle && <span className="block text-xs text-muted-foreground">{r.subtitle}</span>}
                  </button>
                </li>
              ))}
            </List>
          )}
          {query.trim() && !found.loading && results.length === 0 && (
            <p role="status" className={cn('text-sm', found.error ? 'text-destructive' : 'text-muted-foreground')}>
              {found.error ?? `No ${type}s match “${query.trim()}”.`}
            </p>
          )}
        </FormStack>
      </DialogContent>
    </Dialog>
  );
}

function Actions({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild><Button variant="ghost" size="icon-sm" aria-label={label}><Icon name="more_horiz" size={18} /></Button></DropdownMenuTrigger>
      <DropdownMenuContent align="end">{children}</DropdownMenuContent>
    </DropdownMenu>
  );
}

/** Work → Goals: the company, department and team goal tree, with key results and calculated progress. */
export function GoalsPage() {
  const goals = useData('goals', () => listGoals(), []);
  const list = Array.isArray(goals.data) ? goals.data : [];
  const [chosen, setOpen] = useState<string | null>(null);
  // The first goal is open until another is chosen, so the page never starts half empty.
  const open = chosen ?? (list.find((g) => !g.parentId) ?? list[0])?.id ?? null;
  const detail = useData(open ? `goal-${open}` : null, () => getGoal(open!), null as GoalDetail | null);
  const [form, setForm] = useState<'new' | 'sub' | 'edit' | null>(null);
  const [kr, setKr] = useState('');
  const [progress, setProgress] = useState<KeyResult | 'goal' | null>(null);
  const [linking, setLinking] = useState<KeyResult | null>(null);
  const d = open && detail.data?.goal?.id === open ? detail.data : null;

  async function run(p: Promise<unknown>): Promise<boolean> {
    try {
      await p;
      await Promise.all([detail.reload(), goals.reload()]);
      return true;
    } catch (err) {
      toast(errorMessage(err));
      return false;
    }
  }
  function gone(p: Promise<unknown>) {
    void p.then(() => { setOpen(null); void goals.reload(); }, (e) => toast(errorMessage(e)));
  }

  return (
    <Page
      title="Goals"
      description="What the company, its departments and teams are working towards."
      actions={list.length > 0 && <Button size="sm" onClick={() => setForm('new')}><Icon name="add" size={16} /> New goal</Button>}
    >
      {goals.error && <p role="alert" className="text-sm text-destructive">{goals.error}</p>}
      {goals.data && list.length === 0 && (
        <EmptyState icon="flag" title="No goals yet" description="Set a goal, then link key results to projects and tasks." cta={{ label: 'Add your first goal', onClick: () => setForm('new') }} />
      )}
      {list.length > 0 && (
        <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-8 lg:grid-cols-[repeat(2,minmax(0,1fr))]">
          <section aria-label="Goal tree"><Tree goals={list} parent={null} open={open} onOpen={setOpen} /></section>
          <section aria-label="Goal detail" className="rounded-lg border border-border bg-card p-5">
            {!d && <p className={cn('text-sm', detail.error ? 'text-destructive' : 'text-muted-foreground')}>{detail.error ?? 'Loading…'}</p>}
            {d && (
              <div className="space-y-6">
                <div className="space-y-3">
                  <div className="flex items-start gap-2">
                    <Heading size="section" className="flex-1">{d.goal.title}</Heading>
                    {d.canEdit && (
                      <Actions label="Goal actions">
                        <DropdownMenuItem onSelect={() => setForm('edit')}><Icon name="edit" size={16} /> Edit goal</DropdownMenuItem>
                        <DropdownMenuItem onSelect={() => setForm('sub')}><Icon name="add" size={16} /> Add a sub-goal</DropdownMenuItem>
                        <DropdownMenuItem onSelect={() => setProgress('goal')}><Icon name="percent" size={16} /> Set progress</DropdownMenuItem>
                        <DropdownMenuItem onSelect={() => gone(updateGoal(d.goal.id, { archived: true }))}><Icon name="archive" size={16} /> Archive goal</DropdownMenuItem>
                        <DropdownMenuItem onSelect={() => window.confirm(`Delete “${d.goal.title}” and its key results?`) && gone(deleteGoal(d.goal.id))}><Icon name="delete" size={16} /> Delete goal</DropdownMenuItem>
                      </Actions>
                    )}
                  </div>
                  <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                    <Badge variant="neutral">{LEVEL[d.goal.level]}</Badge>
                    <span>{d.goal.ownerName}</span>
                    {(d.goal.periodStart || d.goal.periodEnd) && <span>{dateRange(d.goal.periodStart, d.goal.periodEnd)}</span>}
                  </p>
                  <div className="flex items-center gap-3">
                    <Bar value={d.goal.progress} label={`${d.goal.title} overall progress`} />
                    <span className="text-sm text-foreground">{d.goal.progress}%{d.goal.overridden && <span className="text-xs text-muted-foreground"> set by hand</span>}</span>
                  </div>
                  {d.description && <FormattedText text={d.description} />}
                </div>
                <Section title="Key results" size="card">
                  {d.keyResults.length === 0 && <p className="text-sm text-muted-foreground">None yet. Add how you&apos;ll know you got there.</p>}
                  {d.keyResults.length > 0 && (
                    <List>
                      {d.keyResults.map((k) => (
                        <li key={k.id} className="space-y-2 px-4 py-3">
                          <div className="flex items-center gap-3">
                            <span className="min-w-0 flex-1 text-sm text-foreground">{k.title}</span>
                            <Bar value={k.progress} label={`${k.title} progress`} />
                            <span className="w-9 text-right text-sm tabular-nums">{k.progress}%</span>
                            {d.canEdit && (
                              <Actions label={`Actions for ${k.title}`}>
                                <DropdownMenuItem onSelect={() => setLinking(k)}><Icon name="link" size={16} /> Link a project or task</DropdownMenuItem>
                                <DropdownMenuItem onSelect={() => setProgress(k)}><Icon name="percent" size={16} /> Set progress</DropdownMenuItem>
                                <DropdownMenuItem onSelect={() => window.confirm(`Delete “${k.title}”?`) && void run(deleteKeyResult(k.id))}><Icon name="delete" size={16} /> Delete</DropdownMenuItem>
                              </Actions>
                            )}
                          </div>
                          {k.overridden && <p className="text-xs text-muted-foreground">Set by hand</p>}
                          {k.links.length > 0 && (
                            <ul className="space-y-1 text-xs text-muted-foreground">
                              {k.links.map((l) => (
                                <li key={`${l.type}-${l.id}`} className="flex items-center gap-1.5">
                                  <Icon name="link" size={14} />
                                  <span className="min-w-0 truncate">{l.visible ? l.label : 'Private work'} ({l.progress}%)</span>
                                  {d.canEdit && <Button variant="ghost" size="icon-sm" aria-label={`Unlink ${l.visible ? l.label : 'private work'}`} onClick={() => void run(unlinkKeyResult(k.id, l.type, l.id))}><Icon name="close" size={14} /></Button>}
                                </li>
                              ))}
                            </ul>
                          )}
                        </li>
                      ))}
                    </List>
                  )}
                  {d.canEdit && (
                    <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); void run(addKeyResult(d.goal.id, kr.trim())).then((ok) => ok && setKr('')); }}>
                      <Input aria-label="New key result" placeholder="Add a key result" value={kr} maxLength={200} onChange={(e) => setKr(e.target.value)} />
                      <Button type="submit" variant="secondary" disabled={!kr.trim()}>Add</Button>
                    </form>
                  )}
                </Section>
              </div>
            )}
          </section>
        </div>
      )}
      <GoalForm
        open={form !== null}
        goal={form === 'edit' ? (d ?? undefined) : undefined}
        parentId={form === 'sub' ? (open ?? undefined) : undefined}
        goals={list}
        onClose={() => setForm(null)}
        onSaved={(id) => { void goals.reload(); if (id === open) void detail.reload(); else setOpen(id); }}
      />
      {progress && d && (
        <ProgressDialog
          title={progress === 'goal' ? d.goal.title : progress.title}
          value={progress === 'goal' ? d.goal.progress : progress.progress}
          overridden={progress === 'goal' ? d.goal.overridden : progress.overridden}
          onClose={() => setProgress(null)}
          onSave={(body) => void run(progress === 'goal' ? updateGoal(d.goal.id, body) : updateKeyResult(progress.id, body)).then((ok) => ok && setProgress(null))}
        />
      )}
      {linking && <LinkDialog result={linking} onClose={() => setLinking(null)} onPick={(type, id) => void run(linkKeyResult(linking.id, type, id)).then((ok) => ok && setLinking(null))} />}
    </Page>
  );
}
