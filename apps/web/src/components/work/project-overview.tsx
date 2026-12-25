'use client';

import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import {
  Avatar,
  AvatarFallback,
  Badge,
  Button,
  cn,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Dropdown,
  Field,
  FormStack,
  Icon,
  Input,
  List,
  ListRow,
  Section,
  Segmented,
  toast,
} from '@company-brain/design-system';

import { FormattedText } from '@/components/formatted-text';
import { errorMessage } from '@/lib/api';
import { shortDate } from '@/lib/dates';
import { addField, listFields, type CustomField } from '@/lib/engineering';
import { listGoals } from '@/lib/planning';
import { HEALTH_LABEL, listReports, type StatusReport } from '@/lib/portfolios';
import { useRealtimeEvent } from '@/lib/realtime';
import { useData } from '@/lib/use-data';
import {
  canEdit,
  listMilestones,
  priorityOf,
  projectActivity,
  projectProgress,
  updateProject,
  type Milestone,
  type Project,
  type ProjectActivityEntry,
  type ProjectProgress,
} from '@/lib/work';
import { ActivityComposer, ActivityFeed } from './project-activity';
import { age, IconPicker, ProjectChips, type ChipValues } from './project-bits';
import { PROJECT_STATUS } from './project-details';
import { ProjectDocuments } from './project-documents';
import { HEALTH_TONE, ProjectHealth } from './project-health';
import { ProjectMilestones } from './project-milestones';
import { useProject } from './project-shell';
import { TaskEditor, type TaskEditorHandle } from './task-editor';
import { useWorkPeople } from './task-pickers';

const TYPES: Record<CustomField['type'], string> = { text: 'Text', number: 'Number', date: 'Date', select: 'Choice from a list' };

/** Extra details every task of this project has, such as a cost or a customer. */
function CustomFields({ project }: { project: Project }) {
  const fields = useData(`field-defs-${project.id}`, () => listFields(project.id), [] as CustomField[]);
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  const [type, setType] = useState<CustomField['type']>('text');
  const [options, setOptions] = useState('');
  const editable = canEdit(project.access) && !project.archived;
  const list = fields.data ?? [];
  const choices = [...new Set(options.split(',').map((o) => o.trim()).filter(Boolean))];
  if (list.length === 0 && !editable) return null;

  async function save(e: React.FormEvent) {
    e.preventDefault();
    try {
      await addField(project.id, { name, type, options: type === 'select' ? choices : undefined });
      setOpen(false);
      setName('');
      setOptions('');
      void fields.reload();
    } catch (err) {
      toast(errorMessage(err));
    }
  }

  return (
    <Section
      title="Custom fields"
      aria-label="Custom fields"
      description="Extra details each task in this project can have."
      actions={editable && <Button variant="secondary" size="sm" onClick={() => setOpen(true)}><Icon name="add" size={16} /> Add field</Button>}
    >
      {list.length > 0 && (
        <List>{list.map((f) => <ListRow key={f.id} title={f.name} detail={f.type === 'select' ? f.options.join(', ') : undefined} meta={TYPES[f.type]} />)}</List>
      )}
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent size="sm">
          <form onSubmit={save}>
            <DialogHeader>
              <DialogTitle>Add a custom field</DialogTitle>
              <DialogDescription>It appears on every task in this project.</DialogDescription>
            </DialogHeader>
            <FormStack className="py-4">
              <Field id="cf-name" label="Name"><Input id="cf-name" required autoFocus maxLength={60} value={name} onChange={(e) => setName(e.target.value)} /></Field>
              <Field id="cf-type" label="Type"><Dropdown id="cf-type" value={type} onChange={(v) => setType(v as CustomField['type'])} options={Object.entries(TYPES).map(([value, label]) => ({ value, label }))} /></Field>
              {type === 'select' && <Field id="cf-options" label="Choices" hint="Separate choices with commas."><Input id="cf-options" required placeholder="Small, Medium, Large" value={options} onChange={(e) => setOptions(e.target.value)} /></Field>}
            </FormStack>
            <DialogFooter>
              <Button type="button" variant="ghost" onClick={() => setOpen(false)}>Cancel</Button>
              <Button type="submit" disabled={!name.trim() || (type === 'select' && choices.length < 2)}>Add field</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </Section>
  );
}

/** "Progress since the last update": each milestone's share done now against when the update was posted. */
function sinceLastUpdate(report: StatusReport, milestones: Milestone[]) {
  return (report.milestoneProgress ?? [])
    .map((snap) => {
      const live = milestones.find((m) => m.id === snap.id);
      const now = live ? (live.taskCount ? Math.round((100 * live.doneCount) / live.taskCount) : 0) : snap.percent;
      return { name: live?.name ?? snap.name, now, change: now - snap.percent };
    })
    .filter((m) => m.change !== 0);
}

function LatestUpdate({ project, report, milestones, editable, onPosted }: { project: Project; report: StatusReport | undefined; milestones: Milestone[]; editable: boolean; onPosted: () => void }) {
  const [writing, setWriting] = useState(false);
  if (!report) {
    if (!editable) return null;
    return writing ? (
      <ActivityComposer project={project} startAs="update" onPosted={() => { setWriting(false); onPosted(); }} />
    ) : (
      <button type="button" onClick={() => setWriting(true)} className="flex w-full items-center gap-2 rounded-lg border border-dashed border-border px-4 py-3 text-left text-sm text-muted-foreground hover:bg-secondary/60 focus-visible:ring-2 focus-visible:ring-ring">
        <Icon name="campaign" size={18} /> Write first project update
      </button>
    );
  }
  const moved = sinceLastUpdate(report, milestones);
  return (
    <section aria-label="Latest update" className="space-y-2 rounded-lg border border-border bg-card p-4">
      <p className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
        <span className="font-semibold uppercase tracking-wide">Latest update</span>
        <Badge variant={HEALTH_TONE[report.health]} dot>{HEALTH_LABEL[report.health]}</Badge>
        <Avatar size="sm"><AvatarFallback name={report.authorName} /></Avatar> {report.authorName} · {age(report.createdAt)}
      </p>
      <FormattedText text={report.summary} className="max-w-prose" />
      {moved.length > 0 && (
        <div className="border-t border-border pt-2 text-xs text-muted-foreground">
          <p className="font-medium">Progress since {shortDate(report.createdAt)}</p>
          <ul className="mt-1 flex flex-wrap gap-x-4 gap-y-1">
            {moved.map((m) => (
              <li key={m.name}>
                <Icon name="change_history" size={12} /> {m.name} {m.now}% <span className={m.change > 0 ? 'text-success' : 'text-destructive'}>({m.change > 0 ? '+' : ''}{m.change}%)</span>
              </li>
            ))}
          </ul>
        </div>
      )}
      {editable && (
        writing ? (
          <ActivityComposer project={project} startAs="update" onPosted={() => { setWriting(false); onPosted(); }} />
        ) : (
          <Button variant="ghost" size="sm" onClick={() => setWriting(true)}><Icon name="add" size={16} /> New update</Button>
        )
      )}
    </section>
  );
}

function Description({ project, editable, onSave }: { project: Project; editable: boolean; onSave: (text: string) => Promise<void> }) {
  const { people } = useWorkPeople();
  const [open, setOpen] = useState(true);
  const [editing, setEditing] = useState(false);
  const editor = useRef<TaskEditorHandle>(null);
  return (
    <section aria-label="About" className="space-y-2">
      <div className="flex items-center gap-2">
        <button type="button" aria-expanded={open} onClick={() => setOpen((o) => !o)} className="inline-flex items-center gap-1 rounded text-sm font-semibold text-foreground focus-visible:ring-2 focus-visible:ring-ring">
          <Icon name={open ? 'expand_more' : 'chevron_right'} size={18} /> Description
        </button>
        {editable && open && !editing && (
          <Button variant="ghost" size="sm" onClick={() => setEditing(true)}><Icon name="edit" size={16} /> Edit</Button>
        )}
      </div>
      {open &&
        (editing ? (
          <div className="space-y-2">
            <TaskEditor ref={editor} label="Description" initial={project.description} people={people} autoFocus onEscape={() => setEditing(false)} />
            <div className="flex gap-2">
              <Button size="sm" onClick={() => void onSave(editor.current?.markdown() ?? '').then(() => setEditing(false))}>Save</Button>
              <Button size="sm" variant="ghost" onClick={() => setEditing(false)}>Cancel</Button>
            </div>
          </div>
        ) : project.description ? (
          <FormattedText text={project.description} className="max-w-prose" />
        ) : (
          <p className="text-sm text-muted-foreground">{editable ? 'Add a description: what the project is, why it matters, and how you will know it is done.' : 'No description yet.'}</p>
        ))}
    </section>
  );
}

/** Scope and completed tasks by day, with the target date as a reference line. */
function BurnUp({ progress }: { progress: ProjectProgress }) {
  const [hover, setHover] = useState<number | null>(null);
  const pts = progress.series;
  if (pts.length < 2) return <p className="text-xs text-muted-foreground">The chart starts once the project has a few days of history.</p>;
  const w = 280;
  const h = 120;
  const pad = { l: 24, r: 8, t: 8, b: 18 };
  const max = Math.max(1, ...pts.map((p) => p.scope));
  const x = (i: number) => pad.l + (i / (pts.length - 1)) * (w - pad.l - pad.r);
  const y = (v: number) => h - pad.b - (v / max) * (h - pad.t - pad.b);
  const path = (k: 'scope' | 'completed') => pts.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(p[k]).toFixed(1)}`).join(' ');
  const first = new Date(pts[0]!.day).getTime();
  const last = new Date(pts[pts.length - 1]!.day).getTime();
  const target = progress.targetDate ? new Date(progress.targetDate).getTime() : null;
  const tx = target && target >= first && target <= last ? pad.l + ((target - first) / (last - first || 1)) * (w - pad.l - pad.r) : null;
  const shown = hover === null ? null : pts[hover]!;
  return (
    <figure className="space-y-1">
      <div className="relative">
        <svg
          viewBox={`0 0 ${w} ${h}`}
          className="w-full"
          role="img"
          aria-label={`Burn-up: ${progress.completed} of ${progress.scope} tasks completed`}
          onMouseLeave={() => setHover(null)}
          onMouseMove={(e) => {
            const r = e.currentTarget.getBoundingClientRect();
            const px = ((e.clientX - r.left) / r.width) * w;
            setHover(Math.max(0, Math.min(pts.length - 1, Math.round(((px - pad.l) / (w - pad.l - pad.r)) * (pts.length - 1)))));
          }}
        >
          <line x1={pad.l} x2={w - pad.r} y1={h - pad.b} y2={h - pad.b} stroke="var(--color-border)" />
          <text x={pad.l - 4} y={y(max) + 4} textAnchor="end" className="fill-muted-foreground text-[9px]">{max}</text>
          <text x={pad.l - 4} y={h - pad.b} textAnchor="end" className="fill-muted-foreground text-[9px]">0</text>
          <text x={pad.l} y={h - 4} className="fill-muted-foreground text-[9px]">{shortDate(pts[0]!.day)}</text>
          <text x={w - pad.r} y={h - 4} textAnchor="end" className="fill-muted-foreground text-[9px]">{shortDate(pts[pts.length - 1]!.day)}</text>
          {tx !== null && (
            <>
              <line x1={tx} x2={tx} y1={pad.t} y2={h - pad.b} stroke="var(--color-muted-foreground)" strokeDasharray="3 3" />
              <text x={tx - 3} y={pad.t + 8} textAnchor="end" className="fill-muted-foreground text-[9px]">Target</text>
            </>
          )}
          <path d={path('scope')} fill="none" stroke="var(--color-muted-foreground)" strokeWidth={2} strokeLinejoin="round" />
          <path d={path('completed')} fill="none" stroke="var(--color-primary)" strokeWidth={2} strokeLinejoin="round" />
          {hover !== null && (
            <>
              <line x1={x(hover)} x2={x(hover)} y1={pad.t} y2={h - pad.b} stroke="var(--color-border)" />
              <circle cx={x(hover)} cy={y(pts[hover]!.completed)} r={3} fill="var(--color-primary)" stroke="var(--color-card)" strokeWidth={2} />
            </>
          )}
        </svg>
        {shown && (
          <span role="tooltip" className="pointer-events-none absolute right-0 top-0 rounded-md border border-border bg-popover px-2 py-1 text-xs text-popover-foreground shadow-sm">
            {shortDate(shown.day)}: {shown.completed} completed of {shown.scope}
          </span>
        )}
      </div>
      <figcaption className="flex gap-4 text-xs text-muted-foreground">
        <span className="inline-flex items-center gap-1"><span className="h-0.5 w-3 rounded bg-muted-foreground" /> Scope</span>
        <span className="inline-flex items-center gap-1"><span className="h-0.5 w-3 rounded bg-primary" /> Completed</span>
      </figcaption>
    </figure>
  );
}

function PanelSection({ title, label = title, children }: { title: string; label?: string; children: React.ReactNode }) {
  return (
    <section aria-label={label} className="space-y-2 border-b border-border pb-4 last:border-0">
      <h2 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{title}</h2>
      {children}
    </section>
  );
}

function SidePanel({ project, milestones, progress, activity, onActivityChanged }: {
  project: Project;
  milestones: Milestone[];
  progress: ProjectProgress | null;
  activity: ProjectActivityEntry[];
  onActivityChanged: () => void;
}) {
  const [slice, setSlice] = useState<'byAssignee' | 'byLabel' | 'byMilestone'>('byAssignee');
  const row = (label: string, value: React.ReactNode) => (
    <div className="flex gap-2 py-0.5 text-sm"><dt className="w-24 shrink-0 text-muted-foreground">{label}</dt><dd className="min-w-0 text-foreground">{value}</dd></div>
  );
  const pct = (done: number, total: number) => (total ? Math.round((100 * done) / total) : 0);
  return (
    <aside aria-label="Project details" className="space-y-4">
      <PanelSection title="Properties" label="Properties">
        <dl>
          {row('Status', PROJECT_STATUS[project.status])}
          {row('Priority', priorityOf(project.priority ?? 0).label)}
          {row('Lead', project.ownerName)}
          {row('Members', project.members?.length ? project.members.map((m) => m.name).join(', ') : '—')}
          {row('Dates', project.startDate || project.targetDate ? `${shortDate(project.startDate ?? null) || '…'} → ${shortDate(project.targetDate) || '…'}` : '—')}
          {row('Initiatives', project.goals?.length ? project.goals.map((g) => <Link key={g.id} href={`/work/goals?goal=${g.id}`} className="mr-2 hover:underline">{g.title}</Link>) : '—')}
        </dl>
      </PanelSection>
      <PanelSection title="Milestones" label="Milestone progress">
        {milestones.length === 0 ? (
          <p className="text-sm text-muted-foreground">No milestones.</p>
        ) : (
          <ul className="space-y-1">
            {milestones.map((m) => (
              <li key={m.id} className="flex items-center gap-2 text-sm">
                <Icon name={m.status === 'reached' ? 'check_circle' : 'change_history'} size={14} className={m.status === 'reached' ? 'text-primary' : 'text-muted-foreground'} />
                <span className="min-w-0 flex-1 truncate">{m.name}</span>
                <span className="tabular-nums text-muted-foreground">{pct(m.doneCount, m.taskCount)}%</span>
                {m.dueDate && <span className={cn('text-xs', m.overdue ? 'text-destructive' : 'text-muted-foreground')}>{shortDate(m.dueDate)}</span>}
              </li>
            ))}
          </ul>
        )}
      </PanelSection>
      <PanelSection title="Progress">
        {progress ? (
          <div className="space-y-3">
            <dl className="grid grid-cols-3 gap-2 text-sm">
              <div><dt className="text-xs text-muted-foreground">Scope</dt><dd className="font-semibold tabular-nums">{progress.scope}</dd></div>
              <div><dt className="text-xs text-muted-foreground">Started</dt><dd className="font-semibold tabular-nums">{progress.started}</dd></div>
              <div><dt className="text-xs text-muted-foreground">Completed</dt><dd className="font-semibold tabular-nums">{progress.completed} <span className="text-xs font-normal text-muted-foreground">{pct(progress.completed, progress.scope)}%</span></dd></div>
            </dl>
            <BurnUp progress={progress} />
            <Segmented
              label="Break down by"
              value={slice}
              onChange={setSlice}
              options={[{ value: 'byAssignee', label: 'Assignees' }, { value: 'byLabel', label: 'Tags' }, { value: 'byMilestone', label: 'Milestones' }]}
            />
            {progress[slice].length === 0 ? (
              <p className="text-xs text-muted-foreground">Nothing to break down yet.</p>
            ) : (
              <ul className="space-y-1">
                {progress[slice].map((s) => (
                  <li key={s.id ?? s.name} className="flex items-center gap-2 text-sm">
                    <span className="min-w-0 flex-1 truncate">{s.name}</span>
                    <span className="tabular-nums text-muted-foreground">{s.completed} / {s.scope}</span>
                    <span className="w-10 text-right tabular-nums text-muted-foreground">{pct(s.completed, s.scope)}%</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        ) : (
          <p className="text-sm text-muted-foreground">Loading…</p>
        )}
      </PanelSection>
      <PanelSection title="Activity" label="Recent activity">
        <ActivityFeed entries={activity} projectId={project.id} onChanged={onActivityChanged} limit={3} />
        <Link href={`/work/projects/${project.id}/activity`} className="text-sm text-primary hover:underline">See all</Link>
      </PanelSection>
    </aside>
  );
}

const PANEL_KEY = 'cb.project.panel';

/** A project's own page, the way Linear shows one: what it is, its properties, its latest update and milestones, and a side panel. */
export function ProjectOverview() {
  const { project, reload } = useProject();
  const { people } = useWorkPeople();
  const goals = useData('work-goals', () => listGoals(), []);
  const reports = useData(`reports-${project.id}`, () => listReports(project.id), []);
  const milestones = useData(`panel-milestones-${project.id}`, () => listMilestones(project.id), [] as Milestone[]);
  const progress = useData(`project-progress-${project.id}`, () => projectProgress(project.id), null as ProjectProgress | null);
  const activity = useData(`project-activity-${project.id}`, () => projectActivity(project.id, 20), [] as ProjectActivityEntry[]);
  const [panel, setPanel] = useState(true);
  useEffect(() => setPanel(window.localStorage.getItem(PANEL_KEY) !== 'closed'), []);
  useRealtimeEvent((e) => {
    if ((e.type === 'work.project_changed' || e.type === 'work.task_changed') && (!e.payload.projectId || e.payload.projectId === project.id)) {
      void milestones.reload();
      void progress.reload();
      void activity.reload();
    }
  });

  const owner = project.access === 'owner' && !project.archived;
  const latest = Array.isArray(reports.data) ? reports.data[0] : undefined;
  const goalList = (Array.isArray(goals.data) ? goals.data : []).map((g) => ({ id: g.id, title: g.title }));
  for (const g of project.goals ?? []) if (!goalList.some((x) => x.id === g.id)) goalList.push(g);
  const memberPeople = [...people];
  for (const m of project.members ?? []) if (!memberPeople.some((p) => p.id === m.id)) memberPeople.push(m);
  if (!memberPeople.some((p) => p.id === project.ownerId)) memberPeople.push({ id: project.ownerId, name: project.ownerName });

  async function patch(body: Record<string, unknown>) {
    try {
      await updateProject(project.id, body);
      reload();
      void activity.reload();
    } catch (err) {
      toast(errorMessage(err));
    }
  }
  function onChips(p: Partial<ChipValues>) {
    const body: Record<string, unknown> = { ...p };
    if ('startDate' in p && p.startDate === null) { delete body.startDate; body.clearStartDate = true; }
    if ('targetDate' in p && p.targetDate === null) { delete body.targetDate; body.clearTargetDate = true; }
    void patch(body);
  }
  function togglePanel() {
    setPanel((open) => {
      window.localStorage.setItem(PANEL_KEY, open ? 'closed' : 'open');
      return !open;
    });
  }

  const chips: ChipValues = {
    status: project.status,
    priority: project.priority ?? 0,
    ownerId: project.ownerId,
    memberIds: (project.members ?? []).map((m) => m.id),
    startDate: project.startDate ?? null,
    targetDate: project.targetDate,
    goalIds: (project.goals ?? []).map((g) => g.id),
    labels: project.labels,
  };

  return (
    <div className={cn('grid gap-8', panel && 'lg:grid-cols-[minmax(0,1fr)_18rem]')}>
      <div className="min-w-0 space-y-8">
        <header className="space-y-3">
          <div className="flex items-start justify-between gap-2">
            <IconPicker icon={project.icon} color={project.color} disabled={!owner} size={32} onChange={(p) => void patch(p)} />
            <Button variant="ghost" size="sm" onClick={togglePanel} aria-pressed={panel}>
              <Icon name="right_panel_open" size={16} /> {panel ? 'Hide details' : 'Show details'}
            </Button>
          </div>
          {owner ? (
            <input
              key={`n-${project.name}`}
              aria-label="Project name"
              defaultValue={project.name}
              maxLength={120}
              onBlur={(e) => e.target.value.trim() && e.target.value.trim() !== project.name && void patch({ name: e.target.value.trim() })}
              onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
              className="w-full rounded bg-transparent text-2xl font-semibold text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring"
            />
          ) : (
            <h2 className="text-2xl font-semibold text-foreground">{project.name}</h2>
          )}
          {owner ? (
            <input
              key={`s-${project.summary ?? ''}`}
              aria-label="Summary"
              placeholder="Add a short summary…"
              defaultValue={project.summary ?? ''}
              maxLength={255}
              onBlur={(e) => e.target.value.trim() !== (project.summary ?? '') && void patch({ summary: e.target.value.trim() })}
              onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
              className="w-full rounded bg-transparent text-sm text-body outline-none placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring"
            />
          ) : (
            project.summary && <p className="text-sm text-body">{project.summary}</p>
          )}
          <ProjectChips value={chips} onChange={onChips} people={memberPeople} goals={goalList} editable={owner} />
          {owner && <p className="text-xs text-muted-foreground">Members who couldn&apos;t open the project before can view it once they are added.</p>}
        </header>

        <ProjectDocuments project={project} />
        <LatestUpdate project={project} report={latest} milestones={Array.isArray(milestones.data) ? milestones.data : []} editable={canEdit(project.access) && !project.archived} onPosted={() => { void reports.reload(); void activity.reload(); reload(); }} />
        <Description project={project} editable={owner} onSave={(description) => patch({ description })} />
        <ProjectMilestones project={project} />
        <ProjectHealth project={project} onReported={() => void reports.reload()} />
        <CustomFields project={project} />
      </div>
      {panel && (
        <SidePanel
          project={project}
          milestones={Array.isArray(milestones.data) ? milestones.data : []}
          progress={progress.data && Array.isArray(progress.data.series) ? progress.data : null}
          activity={Array.isArray(activity.data) ? activity.data : []}
          onActivityChanged={() => void activity.reload()}
        />
      )}
    </div>
  );
}
