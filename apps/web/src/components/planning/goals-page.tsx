'use client';

import Link from '@/lib/nav';
import { useSearchParams } from 'next/navigation';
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
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  toast,
} from '@company-brain/design-system';

import { FormattedText } from '@/components/formatted-text';
import { HEALTH_TONE } from '@/components/work/project-health';
import { errorMessage } from '@/lib/api';
import { dateRange, shortDate } from '@/lib/dates';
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
import { HEALTH_LABEL } from '@/lib/portfolios';
import { useSearch } from '@/lib/search';
import { useData } from '@/lib/use-data';
import { listMilestones, type Milestone } from '@/lib/work';
import { GoalActivity } from './goal-activity';
import { GoalForm } from './goal-form';
import { filterGoals, GoalFilters, GoalStats, NO_FILTER, type GoalFilter } from './goal-summary';
import { KeyResultDialog, measureText, type KeyResultBody } from './key-result-dialog';

const LEVEL = { company: 'Company', department: 'Department', team: 'Team', individual: 'Personal' };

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
            {g.archived ? <Badge variant="neutral" className="shrink-0">Archived</Badge> : g.health && <Badge variant={HEALTH_TONE[g.health]} dot className="shrink-0">{HEALTH_LABEL[g.health]}</Badge>}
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

type LinkType = 'project' | 'task' | 'milestone';

const pickClass = 'w-full px-4 py-2.5 text-left hover:bg-secondary focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring';

/** Finds a project, task or milestone to link, among what the person can open. A milestone is chosen from its project. */
function LinkDialog({ result, onClose, onPick }: { result: KeyResult; onClose: () => void; onPick: (type: LinkType, id: string) => void }) {
  const [type, setType] = useState<LinkType>('project');
  const [query, setQuery] = useState('');
  const [project, setProject] = useState<{ id: string; title: string } | null>(null);
  const searching = type === 'task' ? 'task' : 'project';
  const found = useSearch(project ? '' : query, { types: [searching], limit: 8 });
  const results = found.results.filter((r) => type === 'milestone' || !result.links.some((l) => l.id === r.id));
  const milestones = useData(project ? `milestones-${project.id}` : null, () => listMilestones(project!.id), [] as Milestone[]);
  const open = (Array.isArray(milestones.data) ? milestones.data : []).filter((m) => !result.links.some((l) => l.id === m.id));
  const change = (t: LinkType) => { setType(t); setProject(null); };
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent size="sm">
        <DialogHeader>
          <DialogTitle>Link work</DialogTitle>
          <DialogDescription>Progress on “{result.title}” follows what you link.</DialogDescription>
        </DialogHeader>
        <FormStack>
          <Segmented label="What to link" value={type} onChange={change} options={[{ value: 'project', label: 'Project' }, { value: 'task', label: 'Task' }, { value: 'milestone', label: 'Milestone' }]} />
          {project ? (
            <>
              <p className="flex items-center gap-2 text-sm text-foreground">
                <span className="min-w-0 flex-1 truncate">Milestones in {project.title}</span>
                <Button type="button" variant="ghost" size="sm" onClick={() => setProject(null)}>Change project</Button>
              </p>
              {milestones.data && open.length === 0 && <p role="status" className="text-sm text-muted-foreground">{milestones.error ?? 'No milestones left to link in this project.'}</p>}
              {open.length > 0 && (
                <List aria-label="Milestones">
                  {open.map((m) => (
                    <li key={m.id}>
                      <button type="button" onClick={() => onPick('milestone', m.id)} className={pickClass}>
                        <span className="block text-foreground">{m.name}</span>
                        <span className="block text-xs text-muted-foreground">{m.status === 'reached' ? 'Reached' : m.dueDate ? `Due ${shortDate(m.dueDate)}` : 'Open'}</span>
                      </button>
                    </li>
                  ))}
                </List>
              )}
            </>
          ) : (
            <>
              <Input aria-label={`Search ${searching}s`} autoFocus placeholder={type === 'milestone' ? 'Search the project first' : `Search ${searching}s`} value={query} onChange={(e) => setQuery(e.target.value)} />
              {results.length > 0 && (
                <List aria-label="Results">
                  {results.map((r) => (
                    <li key={r.id}>
                      <button type="button" onClick={() => (type === 'milestone' ? setProject({ id: r.id, title: r.title }) : onPick(type, r.id))} className={pickClass}>
                        <span className="block text-foreground">{r.title}</span>
                        {r.subtitle && <span className="block text-xs text-muted-foreground">{r.subtitle}</span>}
                      </button>
                    </li>
                  ))}
                </List>
              )}
              {query.trim() && !found.loading && results.length === 0 && (
                <p role="status" className={cn('text-sm', found.error ? 'text-destructive' : 'text-muted-foreground')}>
                  {found.error ?? `No ${searching}s match “${query.trim()}”.`}
                </p>
              )}
            </>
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
  const [filter, setFilter] = useState<GoalFilter>(NO_FILTER);
  const goals = useData(`goals-${filter.archived}`, () => listGoals(filter.archived), []);
  const list = Array.isArray(goals.data) ? goals.data : [];
  const shown = filterGoals(list, filter);
  const asked = useSearchParams()?.get('goal') ?? null;
  const [chosen, setOpen] = useState<string | null>(asked);
  // The first goal is open until another is chosen, so the page never starts half empty.
  const open = chosen ?? (shown.find((g) => !g.parentId) ?? shown[0])?.id ?? null;
  const detail = useData(open ? `goal-${open}` : null, () => getGoal(open!), null as GoalDetail | null);
  const [form, setForm] = useState<'new' | 'sub' | 'edit' | null>(null);
  const [tab, setTab] = useState<'overview' | 'activity'>('overview');
  const [kr, setKr] = useState('');
  const [progress, setProgress] = useState<KeyResult | 'goal' | null>(null);
  const [linking, setLinking] = useState<KeyResult | null>(null);
  // which key result dialog is open: a new one (with the title typed so far), an edit, or a new value
  const [krDialog, setKrDialog] = useState<{ mode: 'add' | 'edit' | 'value'; result?: KeyResult } | null>(null);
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
        <div className="space-y-4">
          <GoalStats goals={shown} />
          <GoalFilters goals={list} value={filter} onChange={setFilter} />
        </div>
      )}
      {list.length > 0 && shown.length === 0 && (
        <p className="text-sm text-muted-foreground">
          No goals match these filters.{' '}
          <Button variant="link" className="h-auto p-0" onClick={() => setFilter(NO_FILTER)}>Clear filters</Button>
        </p>
      )}
      {shown.length > 0 && (
        <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-8 lg:grid-cols-[repeat(2,minmax(0,1fr))]">
          <section aria-label="Goal tree"><Tree goals={shown} parent={null} open={open} onOpen={setOpen} /></section>
          <section aria-label="Goal detail" className="rounded-lg border border-border bg-card p-5">
            {!d && <p className={cn('text-sm', detail.error ? 'text-destructive' : 'text-muted-foreground')}>{detail.error ?? 'Loading…'}</p>}
            {d && (
              <div className="space-y-6">
                <div className="space-y-3">
                  <div className="flex items-start gap-2">
                    <Heading size="section" className="flex-1">{d.goal.title}</Heading>
                    {d.canEdit && (
                      <Actions label="Goal actions">
                        <DropdownMenuItem onSelect={() => setTab('activity')}><Icon name="campaign" size={16} /> Check in</DropdownMenuItem>
                        <DropdownMenuItem onSelect={() => setForm('edit')}><Icon name="edit" size={16} /> Edit goal</DropdownMenuItem>
                        <DropdownMenuItem onSelect={() => setForm('sub')}><Icon name="add" size={16} /> Add a sub-goal</DropdownMenuItem>
                        <DropdownMenuItem onSelect={() => setProgress('goal')}><Icon name="percent" size={16} /> Set progress</DropdownMenuItem>
                        {d.goal.archived ? (
                          <DropdownMenuItem onSelect={() => void run(updateGoal(d.goal.id, { archived: false }))}><Icon name="unarchive" size={16} /> Restore goal</DropdownMenuItem>
                        ) : (
                          <DropdownMenuItem onSelect={() => gone(updateGoal(d.goal.id, { archived: true }))}><Icon name="archive" size={16} /> Archive goal</DropdownMenuItem>
                        )}
                        <DropdownMenuItem onSelect={() => window.confirm(`Delete “${d.goal.title}” and its key results?`) && gone(deleteGoal(d.goal.id))}><Icon name="delete" size={16} /> Delete goal</DropdownMenuItem>
                      </Actions>
                    )}
                  </div>
                  <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                    <Badge variant="neutral">{LEVEL[d.goal.level]}</Badge>
                    {d.goal.health && <Badge variant={HEALTH_TONE[d.goal.health]} dot>{HEALTH_LABEL[d.goal.health]}</Badge>}
                    <span>{d.goal.ownerName}</span>
                    {(d.goal.periodStart || d.goal.periodEnd) && <span>{dateRange(d.goal.periodStart, d.goal.periodEnd)}</span>}
                  </p>
                  <div className="flex items-center gap-3">
                    <Bar value={d.goal.progress} label={`${d.goal.title} overall progress`} />
                    <span className="text-sm text-foreground">{d.goal.progress}%{d.goal.overridden && <span className="text-xs text-muted-foreground"> set by hand</span>}</span>
                  </div>
                  {d.description && <FormattedText text={d.description} />}
                </div>
                <Tabs value={tab} onValueChange={(v) => setTab(v as 'overview' | 'activity')}>
                  <TabsList>
                    <TabsTrigger value="overview">Overview</TabsTrigger>
                    <TabsTrigger value="activity">Activity</TabsTrigger>
                  </TabsList>
                  <TabsContent value="activity" className="pt-4">
                    <GoalActivity goalId={d.goal.id} canEdit={d.canEdit} onPosted={() => void Promise.all([detail.reload(), goals.reload()])} />
                  </TabsContent>
                  <TabsContent value="overview" className="space-y-6 pt-4">
                    <Section title="Key results" size="card">
                      {d.keyResults.length === 0 && <p className="text-sm text-muted-foreground">None yet. Add how you&apos;ll know you got there.</p>}
                      {d.keyResults.length > 0 && (
                        <List>
                          {d.keyResults.map((k) => (
                            <li key={k.id} className="space-y-2 px-4 py-3">
                              <div className="flex items-center gap-3">
                                <span className="min-w-0 flex-1 text-sm text-foreground">
                                  {k.title}
                                  {k.kind === 'metric' && <span className="block text-xs text-muted-foreground">{measureText(k)}</span>}
                                </span>
                                <Bar value={k.progress} label={`${k.title} progress`} />
                                <span className="w-9 text-right text-sm tabular-nums">{k.progress}%</span>
                                {d.canEdit && (
                                  <Actions label={`Actions for ${k.title}`}>
                                    {k.kind === 'metric' && <DropdownMenuItem onSelect={() => setKrDialog({ mode: 'value', result: k })}><Icon name="trending_up" size={16} /> Update value</DropdownMenuItem>}
                                    <DropdownMenuItem onSelect={() => setKrDialog({ mode: 'edit', result: k })}><Icon name="edit" size={16} /> Edit</DropdownMenuItem>
                                    <DropdownMenuItem onSelect={() => setLinking(k)}><Icon name="link" size={16} /> Link work</DropdownMenuItem>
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
                          <Button type="button" variant="ghost" onClick={() => setKrDialog({ mode: 'add' })}>With a target…</Button>
                        </form>
                      )}
                    </Section>
                    {(d.portfolios ?? []).length > 0 && (
                      <Section title="Portfolios serving this goal" size="card">
                        <ul className="space-y-1.5 text-sm">
                          {(d.portfolios ?? []).map((p) => (
                            <li key={p.id} className="flex items-center gap-2">
                              <Icon name="folder" size={16} className="text-muted-foreground" />
                              <Link href={`/work/portfolios?portfolio=${p.id}`} className="hover:underline">{p.name}</Link>
                            </li>
                          ))}
                        </ul>
                      </Section>
                    )}
                    {(d.projects ?? []).length > 0 && (
                      <Section title="Projects serving this goal" size="card">
                        <ul className="space-y-1.5 text-sm">
                          {(d.projects ?? []).map((p) => (
                            <li key={p.id} className="flex items-center gap-2">
                              <Icon name="deployed_code" size={16} className="text-muted-foreground" />
                              {p.visible ? <Link href={`/work/projects/${p.id}`} className="hover:underline">{p.name}</Link> : <span className="text-muted-foreground">Private work</span>}
                              {p.visible && p.key && <span className="text-xs text-muted-foreground">{p.key}</span>}
                            </li>
                          ))}
                        </ul>
                        <p className="text-xs text-muted-foreground">Linked from each project’s page. Progress comes from key results and sub-goals.</p>
                      </Section>
                    )}
                  </TabsContent>
                </Tabs>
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
      {krDialog && d && (
        <KeyResultDialog
          goalTitle={d.goal.title}
          result={krDialog.result}
          initialTitle={kr.trim()}
          valueOnly={krDialog.mode === 'value'}
          onClose={() => setKrDialog(null)}
          onSave={(body: KeyResultBody) => {
            const { title = '', ...measure } = body;
            const call = krDialog.result ? updateKeyResult(krDialog.result.id, body) : addKeyResult(d.goal.id, title, measure);
            void run(call).then((ok) => {
              if (!ok) return;
              setKrDialog(null);
              if (!krDialog.result) setKr('');
            });
          }}
        />
      )}
      {linking && <LinkDialog result={linking} onClose={() => setLinking(null)} onPick={(type, id) => void run(linkKeyResult(linking.id, type, id)).then((ok) => ok && setLinking(null))} />}
    </Page>
  );
}
