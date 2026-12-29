'use client';

import Link, { useRouter } from '@/lib/nav';
import { useEffect, useRef, useState } from 'react';
import {
  Badge,
  Button,
  Checkbox,
  cn,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  EmptyState,
  Heading,
  Icon,
  Input,
  List,
  ListRow,
  Page,
  Section,
  toast,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@company-brain/design-system';

import { FormattedText } from '@/components/formatted-text';
import { timeAgo } from '@/components/notifications/notification-bell';
import { errorMessage } from '@/lib/api';
import { shortDate } from '@/lib/dates';
import { addChecklist, deleteChecklist, getChecklist, getCodeLinks, tickChecklist, type ChecklistItem, type CodeLink } from '@/lib/engineering';
import { deleteTime, getEffort, hours, logTime, type TaskEffort } from '@/lib/planning';
import { useRealtimeEvent } from '@/lib/realtime';
import { useSearch } from '@/lib/search';
import { useMe } from '@/lib/session';
import { shortcutBlocked, taskNeighbours } from '@/lib/task-nav';
import { useData } from '@/lib/use-data';
import { useProjectStatuses } from '@/lib/work-statuses';
import {
  addBlocker,
  agentWork,
  askAgentAgain,
  canEdit,
  createTask,
  deleteTask,
  restoreTask,
  firstOfKind,
  getProject,
  getTask,
  getTaskByKey,
  isFinished,
  kindOf,
  listMilestones,
  listSubtasks,
  removeBlocker,
  taskComments,
  taskDependencies,
  taskEvents,
  taskHref,
  updateTask,
  type AgentWork,
  type Dependencies,
  type DepLink,
  type Project,
  type StatusDef,
  type TaskComment,
  type TaskEvent,
  type WorkTask,
} from '@/lib/work';
import { isBlank, pictureUrl } from '@/lib/work-editor';
import { NewTaskDialog } from './new-task-dialog';
import { ShortcutsDialog } from './shortcuts-dialog';
import { TaskActivity, type TaskActivityHandle } from './task-activity';
import { TaskEditor, type TaskEditorHandle } from './task-editor';
import { TaskFiles, useTaskFiles } from './task-files';
import { KindIcon, useWorkPeople } from './task-pickers';
import { TaskProperties, type PropertyKey } from './task-properties';

/** One line to add something, kept open for the next one. Escape closes it. */
function AddLine({ label, placeholder, onAdd, onClose }: { label: string; placeholder: string; onAdd: (text: string) => Promise<boolean>; onClose: () => void }) {
  const [text, setText] = useState('');
  return (
    <form
      className="flex gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        if (text.trim()) void onAdd(text.trim()).then((ok) => ok && setText(''));
      }}
    >
      <Input aria-label={label} placeholder={placeholder} autoFocus maxLength={300} value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => e.key === 'Escape' && onClose()} />
      <Button type="submit" variant="secondary" disabled={!text.trim()}>Add</Button>
      <Button type="button" variant="ghost" onClick={onClose}>Done</Button>
    </form>
  );
}

function Title({ task, editable, onSave }: { task: WorkTask; editable: boolean; onSave: (title: string) => Promise<void> }) {
  const [draft, setDraft] = useState<string | null>(null);
  if (!editable) return <span>{task.title}</span>;
  if (draft === null) {
    return (
      <button type="button" title="Click to edit" onClick={() => setDraft(task.title)} className="-mx-1.5 cursor-text rounded-md px-1.5 text-left transition-colors hover:bg-secondary/60 focus-visible:ring-2 focus-visible:ring-ring">
        {task.title}
      </button>
    );
  }
  return (
    <Input
      aria-label="Title"
      autoFocus
      maxLength={300}
      className="h-auto w-full text-[length:inherit] leading-[inherit] sm:min-w-120"
      value={draft}
      onChange={(e) => setDraft(e.target.value)}
      onKeyDown={(e) => {
        if (e.key === 'Enter') e.currentTarget.blur();
        if (e.key === 'Escape') setDraft(null);
      }}
      onBlur={() => {
        if (draft !== null && draft.trim() && draft.trim() !== task.title) void onSave(draft.trim());
        setDraft(null);
      }}
    />
  );
}

/** The description: read as formatted text, edited in place (E), saved with ⌘Enter or Save. */
function Description({ task, editable, editing, setEditing, people, names, onPicture, onSave }: {
  task: WorkTask;
  editable: boolean;
  editing: boolean;
  setEditing: (on: boolean) => void;
  people: { id: string; name: string }[];
  names: Record<string, string>;
  onPicture: (file: File) => Promise<string>;
  onSave: (text: string) => Promise<boolean>;
}) {
  const editor = useRef<TaskEditorHandle>(null);
  const [saving, setSaving] = useState(false);
  async function save() {
    const md = editor.current?.markdown() ?? '';
    setSaving(true);
    const ok = await onSave(isBlank(md) ? '' : md.trim());
    setSaving(false);
    if (ok) setEditing(false);
  }
  if (editing) {
    return (
      <TaskEditor
        ref={editor}
        initial={task.description}
        label="Description"
        placeholder="Add a description… Type @ to mention someone, paste pictures."
        people={people}
        autoFocus
        onPicture={onPicture}
        onSubmit={() => void save()}
        onEscape={() => setEditing(false)}
        actions={<>
          <Button size="sm" variant="ghost" onClick={() => setEditing(false)}>Cancel</Button>
          <Button size="sm" disabled={saving} onClick={() => void save()}>{saving ? 'Saving…' : 'Save'}</Button>
        </>}
      />
    );
  }
  if (!task.description.trim()) {
    return editable ? (
      <button type="button" onClick={() => setEditing(true)} className="-mx-2 w-[calc(100%+1rem)] rounded-md px-2 py-1.5 text-left text-sm text-muted-foreground transition-colors hover:text-body focus-visible:ring-2 focus-visible:ring-ring">
        Add a description…
      </button>
    ) : <p className="text-sm text-muted-foreground">No description.</p>;
  }
  return (
    <div className="group/desc relative">
      <FormattedText text={task.description} names={names} className="max-w-prose" />
      {editable && (
        <Button variant="ghost" size="icon-sm" aria-label="Edit description (E)" onClick={() => setEditing(true)} className="absolute -top-1 -right-1 opacity-0 touch:opacity-100 group-hover/desc:opacity-100 focus-visible:opacity-100">
          <Icon name="edit" size={16} />
        </Button>
      )}
    </div>
  );
}

function DependencyRow({ link, from, onRemove }: { link: DepLink; from: string; onRemove?: () => void }) {
  return (
    <ListRow
      leading={<Icon name={link.finished ? 'check_circle' : 'block'} size={16} className="text-muted-foreground" />}
      title={link.visible && link.key ? <Link href={taskHref(link.key)} className="hover:underline">{link.key} {link.title}</Link> : <span className="text-muted-foreground">A task you can&apos;t see</span>}
      detail={link.visible && link.projectName !== from ? link.projectName : undefined}
      meta={link.finished ? 'Finished' : 'Not finished'}
      actions={onRemove && (
        <Button variant="ghost" size="icon-sm" aria-label={`Remove link to ${link.visible ? link.key : 'a task'}`.trim()} onClick={onRemove}>
          <Icon name="close" size={16} />
        </Button>
      )}
    />
  );
}

function BlockerSearch({ taskId, blockers, onPick, onClose }: { taskId: string; blockers: DepLink[]; onPick: (id: string) => Promise<boolean>; onClose: () => void }) {
  const [query, setQuery] = useState('');
  const found = useSearch(query, { types: ['task'], limit: 6 });
  const results = found.results.filter((r) => r.id !== taskId && !blockers.some((d) => d.taskId === r.id));
  return (
    <div className="space-y-2">
      <div className="flex gap-2">
        <Input aria-label="Find a task that blocks this one" placeholder="Search tasks by name or key" autoFocus value={query} onChange={(e) => setQuery(e.target.value)} onKeyDown={(e) => e.key === 'Escape' && onClose()} />
        <Button variant="ghost" onClick={onClose}>Done</Button>
      </div>
      {results.length > 0 && (
        <List aria-label="Matching tasks">
          {results.map((r) => (
            <li key={r.id}>
              <button type="button" className="w-full px-4 py-2.5 text-left hover:bg-secondary focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring" onClick={() => void onPick(r.id).then((ok) => ok && setQuery(''))}>
                <span className="block text-foreground">{r.title}</span>
                {r.subtitle && <span className="block text-xs text-muted-foreground">{r.subtitle}</span>}
              </button>
            </li>
          ))}
        </List>
      )}
    </div>
  );
}

function Progress({ done, total, label }: { done: number; total: number; label: string }) {
  const pct = total ? Math.round((done / total) * 100) : 0;
  return (
    <div className="flex items-center gap-2">
      <div role="progressbar" aria-label={label} aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} className="h-1.5 w-24 overflow-hidden rounded-full bg-secondary">
        <div className="h-full rounded-full bg-primary" style={{ width: `${pct}%` }} />
      </div>
      <span className="text-xs text-muted-foreground">{done}/{total}</span>
    </div>
  );
}

const RUN_STATES: Record<AgentWork['status'], { label: string; variant: 'default' | 'success' | 'warning' | 'danger' | 'info' | 'neutral' }> = {
  queued: { label: 'Waiting to start', variant: 'neutral' },
  running: { label: 'Working', variant: 'info' },
  ok: { label: 'Finished', variant: 'success' },
  invalid: { label: 'Couldn’t finish', variant: 'warning' },
  failed: { label: 'Failed', variant: 'danger' },
  stopped: { label: 'Stopped', variant: 'neutral' },
};

/** What the task's AI agent did, and what is waiting for someone to approve. */
function AgentPanel({ task, editable }: { task: WorkTask; editable: boolean }) {
  const runs = useData(`agent-work-${task.id}`, () => agentWork(task.id), [] as AgentWork[]);
  const list = Array.isArray(runs.data) ? runs.data : [];
  const busy = list.some((r) => r.status === 'queued' || r.status === 'running');
  useEffect(() => {
    if (!busy) return;
    const t = setInterval(() => void runs.reload(), 10000);
    return () => clearInterval(t);
  }, [busy, runs]);
  if (task.assigneeType !== 'agent' && list.length === 0) return null;
  const latest = list[0];
  const waiting = list.reduce((n, r) => n + r.proposalsWaiting, 0);
  return (
    <section aria-label="Agent work" className="rounded-lg border border-border bg-card p-4">
      <div className="flex flex-wrap items-center gap-2">
        <Icon name="smart_toy" size={20} className="text-primary" />
        <h2 className="text-sm font-semibold text-foreground">{latest?.agentName ?? task.assigneeName} is on this task</h2>
        {latest && <Badge variant={RUN_STATES[latest.status].variant}>{RUN_STATES[latest.status].label}</Badge>}
        {waiting > 0 && (
          <Link href="/workforce/approvals" className="text-sm text-primary underline">{waiting} {waiting === 1 ? 'change waits' : 'changes wait'} for approval</Link>
        )}
        {editable && task.assigneeType === 'agent' && !busy && (
          <Button size="sm" variant="secondary" className="ml-auto" onClick={() => void askAgentAgain(task.id).then(() => runs.reload(), (e) => toast.error(errorMessage(e)))}>
            <Icon name="refresh" size={16} /> Ask again
          </Button>
        )}
      </div>
      <p className="mt-1 text-xs text-muted-foreground">
        It works for whoever gave it the task, sees only what they can, and changes nothing until a person approves.
      </p>
      {latest?.result && <FormattedText text={latest.result} className="mt-3 border-t border-border pt-3" />}
      {latest?.problem && <p className="mt-2 text-sm text-destructive">{latest.problem}</p>}
      {latest && <p className="mt-2 text-xs text-muted-foreground">Started for {latest.actingName} {timeAgo(latest.createdAt)}</p>}
    </section>
  );
}

type Part = 'subtasks' | 'checklist' | 'blockers' | 'time';

function TaskBody({ task, onChanged, editingDescription, setEditingDescription, openProperty, setOpenProperty, activity }: {
  task: WorkTask;
  onChanged: () => Promise<void>;
  editingDescription: boolean;
  setEditingDescription: (on: boolean) => void;
  openProperty: PropertyKey | null;
  setOpenProperty: (k: PropertyKey | null) => void;
  activity: React.RefObject<TaskActivityHandle | null>;
}) {
  const me = useMe();
  const editable = canEdit(task.access);
  const { people, names, agents } = useWorkPeople();
  const subtasks = useData(`subtasks-${task.id}`, () => listSubtasks(task.projectId, task.id), [] as WorkTask[]);
  const parent = useData(task.parentId ? `task-parent-${task.parentId}` : null, () => getTask(task.parentId!), null as WorkTask | null);
  // The project's labels are only needed to offer them; they load when the labels picker first opens.
  const [wantLabels, setWantLabels] = useState(false);
  useEffect(() => {
    if (openProperty === 'labels') setWantLabels(true);
  }, [openProperty]);
  const project = useData(wantLabels ? `work-project-${task.projectId}` : null, () => getProject(task.projectId), null as Project | null);
  const milestones = useData(`work-milestones-${task.projectId}`, () => listMilestones(task.projectId), []);
  const { statuses } = useProjectStatuses(task.projectId);
  const checklist = useData(`check-${task.id}`, () => getChecklist(task.id), [] as ChecklistItem[]);
  const deps = useData(`deps-${task.id}`, () => taskDependencies(task.id), { blockedBy: [], blocks: [] } as Dependencies);
  const effort = useData(`time-${task.id}`, () => getEffort(task.id), null as TaskEffort | null);
  const code = useData(`code-${task.id}`, () => getCodeLinks(task.id), [] as CodeLink[]);
  const comments = useData(`comments-${task.id}`, () => taskComments(task.id), [] as TaskComment[]);
  const events = useData(`events-${task.id}`, () => taskEvents(task.id), [] as TaskEvent[]);
  const files = useTaskFiles(task.id);
  const attachInput = useRef<HTMLInputElement>(null);
  const [adding, setAdding] = useState<Part | null>(null);
  const [minutes, setMinutes] = useState('');
  const [note, setNote] = useState('');
  const [subtaskDialog, setSubtaskDialog] = useState(false);
  const [detailsOpen, setDetailsOpen] = useState(false);

  useRealtimeEvent((e) => {
    if (e.type !== 'work.task_changed' || (e.payload.projectId && e.payload.projectId !== task.projectId)) return;
    void subtasks.reload();
    void deps.reload();
    void events.reload();
    void comments.reload();
  });

  /** Runs a change, then loads what it touched. Says what went wrong and answers whether it worked. */
  async function run(p: Promise<unknown>, ...reloads: (() => Promise<void>)[]): Promise<boolean> {
    try {
      await p;
      await Promise.all([...reloads, events.reload].map((r) => r()));
      return true;
    } catch (e) {
      toast(errorMessage(e));
      return false;
    }
  }

  async function picture(file: File) {
    const [made] = await files.upload([file]);
    if (!made) throw new Error(`${file.name} did not upload.`);
    return pictureUrl(made.id);
  }

  const kids = subtasks.data ?? [];
  const items = Array.isArray(checklist.data) ? checklist.data : [];
  const { blockedBy = [], blocks = [] } = deps.data ?? {};
  const entries = Array.isArray(effort.data?.entries) ? effort.data.entries : [];
  const links = Array.isArray(code.data) ? code.data : [];
  const show = { subtasks: kids.length > 0 || adding === 'subtasks', checklist: items.length > 0 || adding === 'checklist', blockers: blockedBy.length > 0 || adding === 'blockers', time: entries.length > 0 || adding === 'time' };
  const close = () => setAdding(null);
  const canNest = task.parentId === null || (parent.data?.parentId ?? null) === null;
  const done = kids.filter((k) => isFinished(k.statusKind)).length;

  function tick(s: WorkTask, finished: boolean, all: StatusDef[]) {
    const to = firstOfKind(all, finished ? 'completed' : 'unstarted') ?? firstOfKind(all, 'backlog');
    if (to) void run(updateTask(s.id, { status: to.key }), subtasks.reload, onChanged);
  }

  return (
    <div className="@container">
    <div className="grid items-start gap-x-10 gap-y-8 @4xl:grid-cols-[minmax(0,1fr)_18rem]">
      <aside aria-label="Properties" className="border-b border-border pb-6 max-sm:pb-3 @4xl:sticky @4xl:top-0 @4xl:order-last @4xl:border-b-0 @4xl:border-l @4xl:pb-0 @4xl:pl-8">
        {/* On a phone the properties fold under one row, so the description comes first on screen. */}
        <button
          type="button"
          aria-expanded={detailsOpen}
          onClick={() => setDetailsOpen((o) => !o)}
          className="flex h-10 w-full items-center gap-2 text-sm font-medium text-body sm:hidden"
        >
          <Icon name="tune" size={18} className="text-muted-foreground" />
          <span className="flex-1 text-left">Details</span>
          <Icon name={detailsOpen ? 'expand_less' : 'expand_more'} size={18} className="text-muted-foreground" />
        </button>
        <div className={cn(!detailsOpen && 'max-sm:hidden')}>
        <TaskProperties
          task={task}
          statuses={statuses}
          milestones={milestones.data ?? []}
          people={people}
          agents={agents}
          meId={me.user.membershipId}
          labelChoices={project.data?.labels ?? []}
          editable={editable}
          open={openProperty}
          onOpen={setOpenProperty}
          onSave={async (patch) => void (await run(updateTask(task.id, patch), onChanged))}
        />
        </div>
      </aside>

      <div className="min-w-0 space-y-8">
        {parent.data && (
          <Link href={taskHref(parent.data.key)} className="-mb-4 flex items-center gap-2.5 text-sm text-muted-foreground transition-colors hover:text-foreground">
            <span className="text-xs text-muted-foreground">Sub-task of</span>
            <KindIcon kind={parent.data.kind} />
            <span className="text-xs text-muted-foreground">{parent.data.key}</span>
            <span className="min-w-0 flex-1 truncate text-foreground">{parent.data.title}</span>
            {parent.data.subtaskCount > 0 && <Progress done={parent.data.subtasksDone} total={parent.data.subtaskCount} label={`${parent.data.key} progress`} />}
          </Link>
        )}

        <section aria-label="Description">
          <Description task={task} editable={editable} editing={editingDescription} setEditing={setEditingDescription} people={people} names={names} onPicture={picture}
            onSave={(description) => run(updateTask(task.id, { description }), onChanged)} />
        </section>

        {editable && (
          <div role="group" aria-label="Add to this task" className="-mx-2 -mt-5 flex flex-wrap gap-0.5">
            <Button variant="ghost" size="sm" className="text-muted-foreground" onClick={() => attachInput.current?.click()}><Icon name="attach_file" size={16} /> Attach</Button>
            <input ref={attachInput} type="file" multiple hidden aria-label="Files to attach" onChange={(e) => {
              const picked = [...(e.target.files ?? [])];
              e.target.value = '';
              if (picked.length) void files.upload(picked).then(() => onChanged());
            }} />
            {canNest && <Button variant="ghost" size="sm" className="text-muted-foreground" onClick={() => setSubtaskDialog(true)}><Icon name="account_tree" size={16} /> Add sub-task</Button>}
            <Button variant="ghost" size="sm" className="text-muted-foreground" onClick={() => setAdding('blockers')}><Icon name="link" size={16} /> Link task</Button>
            {!show.checklist && <Button variant="ghost" size="sm" className="text-muted-foreground" onClick={() => setAdding('checklist')}><Icon name="checklist" size={16} /> Checklist</Button>}
            {!show.time && <Button variant="ghost" size="sm" className="text-muted-foreground" onClick={() => setAdding('time')}><Icon name="schedule" size={16} /> Log time</Button>}
          </div>
        )}

        <AgentPanel task={task} editable={editable} />

        {show.subtasks && (
          <Section title="Sub-tasks" aria-label="Sub-tasks" description={kids.length > 0 ? <Progress done={done} total={kids.length} label="Sub-tasks finished" /> : undefined}
            actions={editable && canNest && adding !== 'subtasks' && <Button variant="ghost" size="sm" onClick={() => setAdding('subtasks')}><Icon name="add" size={16} /> Quick add</Button>}>
            {kids.length > 0 && (
              <List>
                {kids.map((s) => (
                  <ListRow
                    key={s.id}
                    leading={<Checkbox aria-label={`${s.key} ${s.title}`} checked={s.statusKind === 'completed'} disabled={!canEdit(s.access)} onCheckedChange={(v) => tick(s, v === true, statuses)} />}
                    title={<Link href={taskHref(s.key)} className={cn('hover:underline', isFinished(s.statusKind) && 'text-muted-foreground line-through')}><span className="mr-2 text-xs text-muted-foreground">{s.key}</span>{s.title}</Link>}
                    meta={<>{s.assigneeName && <span>{s.assigneeName}</span>}<span>{s.statusName}</span></>}
                  />
                ))}
              </List>
            )}
            {adding === 'subtasks' && <AddLine label="Add a sub-task" placeholder="What needs doing?" onClose={close} onAdd={(title) => run(createTask(task.projectId, { title, parentId: task.id }), subtasks.reload, onChanged)} />}
          </Section>
        )}

        <TaskFiles files={files.files} uploading={files.uploading} editable={editable} onUpload={(picked) => void files.upload(picked).then(() => onChanged())} onRemoved={async () => { await files.reload(); await onChanged(); }} />

        {show.checklist && (
          <Section title="Checklist" aria-label="Checklist" description={items.length > 0 ? `${items.filter((i) => i.done).length} of ${items.length} done` : undefined}
            actions={editable && adding !== 'checklist' && <Button variant="ghost" size="sm" onClick={() => setAdding('checklist')}><Icon name="add" size={16} /> Add item</Button>}>
            {items.length > 0 && (
              <List>
                {items.map((i) => (
                  <ListRow
                    key={i.id}
                    leading={<Checkbox id={`check-${i.id}`} aria-label={i.text} checked={i.done} disabled={!editable} onCheckedChange={(v) => void run(tickChecklist(i.id, v === true), checklist.reload)} />}
                    title={<label htmlFor={`check-${i.id}`} className={cn(i.done && 'text-muted-foreground line-through')}>{i.text}</label>}
                    actions={editable && <Button variant="ghost" size="icon-sm" aria-label={`Remove ${i.text}`} onClick={() => void run(deleteChecklist(i.id), checklist.reload)}><Icon name="close" size={16} /></Button>}
                  />
                ))}
              </List>
            )}
            {adding === 'checklist' && <AddLine label="Add an item" placeholder="A step to tick off" onClose={close} onAdd={(text) => run(addChecklist(task.id, text), checklist.reload)} />}
          </Section>
        )}

        {(show.blockers || blocks.length > 0) && (
          <Section title="Linked tasks" aria-label="Linked tasks">
            {blockedBy.length > 0 && (
              <>
                <h3 className="mb-1 text-xs font-medium text-muted-foreground">Blocked by</h3>
                <List>{blockedBy.map((d) => <DependencyRow key={d.taskId} link={d} from={task.projectName} onRemove={editable ? () => void run(removeBlocker(task.id, d.taskId), deps.reload, onChanged) : undefined} />)}</List>
              </>
            )}
            {blocks.length > 0 && (
              <>
                <h3 className="mt-3 mb-1 text-xs font-medium text-muted-foreground">Blocks: these wait for this task</h3>
                <List>{blocks.map((d) => <DependencyRow key={d.taskId} link={d} from={task.projectName} />)}</List>
              </>
            )}
            {adding === 'blockers' && <div className="mt-2"><BlockerSearch taskId={task.id} blockers={blockedBy} onClose={close} onPick={(id) => run(addBlocker(task.id, id), deps.reload, onChanged)} /></div>}
          </Section>
        )}

        {show.time && (
          <Section title="Time" aria-label="Time" description={`${hours(effort.data?.loggedMinutes ?? 0)} logged${effort.data?.estimateMinutes ? ` of ${hours(effort.data.estimateMinutes)} estimated${effort.data.loggedMinutes > effort.data.estimateMinutes ? ', over the estimate' : ''}` : ''}`}
            actions={editable && adding !== 'time' && <Button variant="ghost" size="sm" onClick={() => setAdding('time')}><Icon name="add" size={16} /> Log time</Button>}>
            {entries.length > 0 && (
              <List>
                {entries.map((t) => (
                  <ListRow
                    key={t.id}
                    title={t.personName}
                    detail={t.note || undefined}
                    meta={<><span>{shortDate(t.workedOn)}</span><span className="font-medium text-foreground">{hours(t.minutes)}</span></>}
                    actions={t.membershipId === me.user.membershipId && <Button variant="ghost" size="icon-sm" aria-label={`Remove ${hours(t.minutes)} logged ${shortDate(t.workedOn)}`} onClick={() => void run(deleteTime(t.id), effort.reload)}><Icon name="close" size={16} /></Button>}
                  />
                ))}
              </List>
            )}
            {adding === 'time' && (
              <form className="flex flex-wrap gap-2" onSubmit={(e) => {
                e.preventDefault();
                void run(logTime(task.id, Math.max(1, Math.round(Number(minutes))), note.trim() || undefined), effort.reload).then((ok) => { if (ok) { setMinutes(''); setNote(''); } });
              }}>
                <Input type="number" min={1} max={1440} autoFocus aria-label="Minutes worked" placeholder="Minutes" className="w-28" value={minutes} onChange={(e) => setMinutes(e.target.value)} />
                <Input aria-label="What you did" placeholder="What you did (optional)" className="min-w-40 flex-1" value={note} onChange={(e) => setNote(e.target.value)} />
                <Button type="submit" variant="secondary" disabled={!(Number(minutes) > 0)}>Log</Button>
                <Button type="button" variant="ghost" onClick={close}>Done</Button>
              </form>
            )}
          </Section>
        )}

        {links.length > 0 && (
          <Section title="Code" aria-label="Code">
            <List>{links.map((l) => <ListRow key={l.id} leading={<Icon name="code" size={16} className="text-muted-foreground" />} title={<a href={l.url} rel="noreferrer noopener" className="hover:underline">{l.title || l.url}</a>} meta={l.state} />)}</List>
          </Section>
        )}

        <TaskActivity
          ref={activity}
          task={task}
          meId={me.user.membershipId}
          comments={comments.data ?? []}
          events={events.data ?? []}
          people={people}
          names={names}
          upload={files.upload}
          onChanged={async () => { await Promise.all([comments.reload(), events.reload(), files.reload()]); }}
        />
      </div>

      {subtaskDialog && (
        <NewTaskDialog projectId={task.projectId} parent={{ id: task.id, key: task.key, title: task.title }} onClose={() => setSubtaskDialog(false)}
          onCreated={() => { void subtasks.reload(); void onChanged(); }} />
      )}
    </div>
    </div>
  );
}

/** One task: the writing first, its properties in a quiet column beside it (below it when narrow). */
export function TaskPage({ taskKey, embedded = false, onClose }: {
  taskKey: string;
  /** Shown inside another screen, such as the Inbox's reading pane: a slim header, no page chrome, Escape closes. */
  embedded?: boolean;
  onClose?: () => void;
}) {
  const router = useRouter();
  const { data: task, error, reload } = useData(`task-${taskKey}`, () => getTaskByKey(taskKey), null as WorkTask | null);
  const parent = useData(task?.parentId ? `task-parent-${task.parentId}` : null, () => getTask(task!.parentId!), null as WorkTask | null);
  const [nav, setNav] = useState<ReturnType<typeof taskNeighbours>>(null);
  const [editingDescription, setEditingDescription] = useState(false);
  const [openProperty, setOpenProperty] = useState<PropertyKey | null>(null);
  const [help, setHelp] = useState(false);
  const activity = useRef<TaskActivityHandle>(null);
  useRealtimeEvent((e) => {
    if (e.type === 'work.task_changed' && (!e.payload.projectId || e.payload.projectId === task?.projectId)) void reload();
  });
  useEffect(() => setNav(taskNeighbours(task?.key ?? taskKey.toUpperCase())), [task?.key, taskKey]);

  const editable = task ? canEdit(task.access) : false;
  const backTo = nav?.list.href ?? (task ? `/work/projects/${task.projectId}` : '/work/my-tasks');

  function copyLink() {
    if (!task) return;
    void navigator.clipboard?.writeText(`${window.location.origin}${taskHref(task.key)}`).then(() => toast('Link copied.'));
  }

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (!task) return;
      if ((e.metaKey || e.ctrlKey) && e.key === '.') {
        e.preventDefault();
        copyLink();
        return;
      }
      if (shortcutBlocked(e) || help || editingDescription) return;
      const k = e.key;
      if (k === '?') setHelp(true);
      else if (k === 'Escape') {
        if (embedded) onClose?.();
        else router.push(backTo);
      }
      // In a reading pane the list beside it owns J and K.
      else if (embedded && (k === 'j' || k === 'k')) return;
      else if (k === 'j' && nav?.next) router.push(taskHref(nav.next));
      else if (k === 'k' && nav?.prev) router.push(taskHref(nav.prev));
      else if (k === 'm' && task.access !== 'viewer') activity.current?.focusComment();
      else if (!editable) return;
      else if (k === 'e') setEditingDescription(true);
      else if (k === 's') setOpenProperty('status');
      else if (k === 'a') setOpenProperty('assignee');
      else if (k === 'p') setOpenProperty('priority');
      else if (k === 'l') setOpenProperty('labels');
      else return;
      e.preventDefault();
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  if (!task) {
    if (embedded) {
      return (
        <div className="p-6">
          {error ? <EmptyState icon="task_alt" title="This task can't be opened" description={error} /> : <p role="status" className="text-sm text-muted-foreground">Loading…</p>}
        </div>
      );
    }
    return (
      <Page title={taskKey.toUpperCase()} breadcrumb={<Link href="/work/my-tasks" className="hover:underline">My tasks</Link>}>
        {error ? <EmptyState icon="task_alt" title="This task can't be opened" description={error} cta={{ label: 'Go to My tasks', href: '/work/my-tasks' }} /> : <p role="status" className="text-sm text-muted-foreground">Loading…</p>}
      </Page>
    );
  }

  async function remove() {
    const t = task!;
    if (!window.confirm(`Move ${t.key}${t.subtaskCount > 0 ? ' and its sub-tasks' : ''} to the trash?`)) return;
    try {
      await deleteTask(t.id);
      toast.success('Moved to the trash.', {
        description: 'You can restore it from Work › Trash.',
        action: {
          label: 'Undo',
          onClick: () =>
            void restoreTask(t.id)
              .then(() => router.push(taskHref(t.key)))
              .catch((e) => toast(errorMessage(e))),
        },
      });
      router.push(`/work/projects/${t.projectId}`);
    } catch (e) {
      toast(errorMessage(e));
    }
  }

  async function duplicate() {
    try {
      const made = await createTask(task!.projectId, {
        title: `${task!.title} (copy)`.slice(0, 300), description: task!.description || undefined, priority: task!.priority, status: task!.status,
        parentId: task!.parentId ?? undefined, labels: task!.labels, kind: task!.kind, dueDate: task!.dueDate ?? undefined,
      });
      router.push(taskHref(made.key));
    } catch (e) {
      toast(errorMessage(e));
    }
  }

  const kind = kindOf(task.kind);
  const breadcrumb = (
      <nav aria-label="Breadcrumb" className="flex flex-wrap items-center gap-1.5">
        <Link href={`/work/projects/${task.projectId}`} className="hover:underline">{task.projectName}</Link>
        {parent.data && <><Icon name="chevron_right" size={16} className="text-faint-foreground" /><Link href={taskHref(parent.data.key)} className="hover:underline">{parent.data.key}</Link></>}
        <Icon name="chevron_right" size={16} className="text-faint-foreground" />
        <span className="inline-flex items-center gap-1"><Icon name={kind.icon} size={14} className={kind.className} />{task.key}</span>
      </nav>
  );
  const titleNode = <Title key={task.id} task={task} editable={editable} onSave={async (title) => { try { await updateTask(task.id, { title }); await reload(); } catch (e) { toast(errorMessage(e)); } }} />;
  const taskActions = (
      <div className="flex items-center gap-1">
        {nav && !embedded && (
          <div className="mr-1 flex items-center gap-0.5" aria-label={`Task ${nav.index + 1} of ${nav.list.keys.length} in ${nav.list.label}`} role="group">
            <Tooltip>
              <TooltipTrigger asChild>
                <Button variant="ghost" size="icon-sm" aria-label="Previous task (K)" disabled={!nav.prev} onClick={() => nav.prev && router.push(taskHref(nav.prev))}><Icon name="keyboard_arrow_up" size={18} /></Button>
              </TooltipTrigger>
              <TooltipContent>Previous (K)</TooltipContent>
            </Tooltip>
            <Tooltip>
              <TooltipTrigger asChild>
                <Button variant="ghost" size="icon-sm" aria-label="Next task (J)" disabled={!nav.next} onClick={() => nav.next && router.push(taskHref(nav.next))}><Icon name="keyboard_arrow_down" size={18} /></Button>
              </TooltipTrigger>
              <TooltipContent>Next (J)</TooltipContent>
            </Tooltip>
            <span className="px-1 text-xs text-muted-foreground tabular-nums">{nav.index + 1} / {nav.list.keys.length}</span>
          </div>
        )}
        <Tooltip>
          <TooltipTrigger asChild>
            <Button variant="ghost" size="icon-sm" aria-label="Copy link" onClick={copyLink}><Icon name="link" size={18} /></Button>
          </TooltipTrigger>
          <TooltipContent>Copy link (⌘.)</TooltipContent>
        </Tooltip>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="icon-sm" aria-label="Task actions"><Icon name="more_horiz" size={18} /></Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem onSelect={() => void navigator.clipboard?.writeText(task.key).then(() => toast(`${task.key} copied.`))}><Icon name="tag" size={16} /> Copy key</DropdownMenuItem>
            <DropdownMenuItem onSelect={copyLink}><Icon name="link" size={16} /> Copy link</DropdownMenuItem>
            {editable && <DropdownMenuItem onSelect={() => void duplicate()}><Icon name="content_copy" size={16} /> Duplicate</DropdownMenuItem>}
            <DropdownMenuItem onSelect={() => setHelp(true)}><Icon name="keyboard" size={16} /> Keyboard shortcuts</DropdownMenuItem>
            {editable && (
              <>
                <DropdownMenuSeparator />
                <DropdownMenuItem variant="danger" onSelect={() => void remove()}><Icon name="delete" size={16} /> Delete task</DropdownMenuItem>
              </>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
  );
  const content = (
    <>
      <TaskBody key={task.id} task={task} onChanged={reload} editingDescription={editingDescription} setEditingDescription={setEditingDescription}
        openProperty={openProperty} setOpenProperty={setOpenProperty} activity={activity} />
      {help && <ShortcutsDialog onClose={() => setHelp(false)} />}
    </>
  );

  if (embedded) {
    return (
      <div className="flex h-full min-h-0 flex-col">
        <div className="flex h-12 shrink-0 items-center gap-2 border-b border-border px-3 text-xs text-muted-foreground sm:px-5">
          <div className="min-w-0 flex-1 truncate">{breadcrumb}</div>
          <Tooltip>
            <TooltipTrigger asChild>
              <Button asChild variant="ghost" size="icon-sm" aria-label="Open as a page"><Link href={taskHref(task.key)}><Icon name="open_in_full" size={16} /></Link></Button>
            </TooltipTrigger>
            <TooltipContent>Open as a page</TooltipContent>
          </Tooltip>
          {taskActions}
          {onClose && (
            <span className="max-md:hidden"><Tooltip>
              <TooltipTrigger asChild>
                <Button variant="ghost" size="icon-sm" aria-label="Close (Esc)" onClick={onClose}><Icon name="close" size={18} /></Button>
              </TooltipTrigger>
              <TooltipContent>Close (Esc)</TooltipContent>
            </Tooltip></span>
          )}
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-10 pt-5 sm:px-6 sm:pt-6">
          <Heading size="page" className="mb-6">{titleNode}</Heading>
          {content}
        </div>
      </div>
    );
  }

  return (
    <Page breadcrumb={breadcrumb} title={titleNode} actions={taskActions}>
      {content}
    </Page>
  );
}
