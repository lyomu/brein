'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import {
  Button,
  Checkbox,
  cn,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  EmptyState,
  Icon,
  Input,
  List,
  ListRow,
  Page,
  Section,
  Segmented,
  Textarea,
  toast,
} from '@company-brain/design-system';

import { FormattedText } from '@/components/formatted-text';
import { timeAgo } from '@/components/notifications/notification-bell';
import { PersonAvatar } from '@/components/people/person-avatar';
import { client, errorMessage, unwrap } from '@/lib/api';
import { shortDate } from '@/lib/dates';
import { addChecklist, deleteChecklist, getChecklist, getCodeLinks, tickChecklist, type ChecklistItem, type CodeLink } from '@/lib/engineering';
import { deleteTime, getEffort, hours, logTime, type TaskEffort } from '@/lib/planning';
import { useRealtimeEvent } from '@/lib/realtime';
import { sampleMembers } from '@/lib/sample-data';
import { useSearch } from '@/lib/search';
import { useMe } from '@/lib/session';
import { useData } from '@/lib/use-data';
import { useProjectStatuses } from '@/lib/work-statuses';
import {
  addBlocker,
  addTaskComment,
  canEdit,
  createTask,
  deleteTask,
  firstOfKind,
  getTask,
  getTaskByKey,
  isFinished,
  listMilestones,
  listSubtasks,
  removeBlocker,
  taskComments,
  taskDependencies,
  taskEvents,
  taskHref,
  updateTask,
  type Dependencies,
  type DepLink,
  type StatusDef,
  type TaskComment,
  type TaskEvent,
  type WorkTask,
} from '@/lib/work';
import { TaskDetails } from './task-details';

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

function AddButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <Button variant="ghost" size="sm" onClick={onClick}>
      <Icon name="add" size={16} /> {label}
    </Button>
  );
}

function Title({ task, editable, onSave }: { task: WorkTask; editable: boolean; onSave: (title: string) => Promise<void> }) {
  const [draft, setDraft] = useState<string | null>(null);
  if (!editable) return <>{task.title}</>;
  if (draft === null) {
    return (
      <button type="button" title="Click to edit" onClick={() => setDraft(task.title)} className="cursor-text rounded text-left hover:bg-secondary focus-visible:ring-2 focus-visible:ring-ring">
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

function Description({ task, editable, onSave }: { task: WorkTask; editable: boolean; onSave: (text: string) => Promise<void> }) {
  const [draft, setDraft] = useState<string | null>(null);
  if (draft !== null) {
    return (
      <form
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          void onSave(draft).then(() => setDraft(null));
        }}
      >
        <Textarea aria-label="Description" autoFocus rows={8} maxLength={20000} value={draft} onChange={(e) => setDraft(e.target.value)} onKeyDown={(e) => e.key === 'Escape' && setDraft(null)} />
        <div className="flex items-center gap-2">
          <Button type="submit" size="sm">Save</Button>
          <Button type="button" size="sm" variant="ghost" onClick={() => setDraft(null)}>Cancel</Button>
          <span className="text-xs text-muted-foreground">**bold**, *italic*, - lists and links work here.</span>
        </div>
      </form>
    );
  }
  if (!task.description.trim()) {
    return editable ? <AddButton label="Add a description" onClick={() => setDraft('')} /> : <p className="text-sm text-muted-foreground">No description.</p>;
  }
  return (
    <div className="group/desc flex items-start gap-2">
      <FormattedText text={task.description} className="min-w-0 max-w-prose flex-1" />
      {editable && (
        <Button variant="ghost" size="icon-sm" aria-label="Edit description" onClick={() => setDraft(task.description)}>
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
      title={
        link.visible && link.key ? (
          <Link href={taskHref(link.key)} className="hover:underline">{link.key} {link.title}</Link>
        ) : (
          <span className="text-muted-foreground">A task you can&apos;t see</span>
        )
      }
      detail={link.visible && link.projectName !== from ? link.projectName : undefined}
      meta={link.finished ? 'Finished' : 'Not finished'}
      actions={
        onRemove && (
          <Button variant="ghost" size="icon-sm" aria-label={`Remove blocker ${link.visible ? link.key : ''}`.trim()} onClick={onRemove}>
            <Icon name="close" size={16} />
          </Button>
        )
      }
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
        <Input aria-label="Add a blocker" placeholder="Search tasks by name" autoFocus value={query} onChange={(e) => setQuery(e.target.value)} onKeyDown={(e) => e.key === 'Escape' && onClose()} />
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

const FIELD_NAMES: Record<string, string> = { due_date: 'the due date', milestone: 'the milestone', assignee: 'the assignee', status: 'the status', title: 'the title', description: 'the description', priority: 'the priority', labels: 'the tags' };

function eventText(e: TaskEvent): string {
  if (e.field === 'created') return 'created this task';
  const what = FIELD_NAMES[e.field] ?? e.field.replace(/_/g, ' ');
  if (e.field === 'description') return `changed ${what}`;
  return `changed ${what}${e.oldValue ? ` from ${e.oldValue}` : ''}${e.newValue ? ` to ${e.newValue}` : ''}`;
}

type Part = 'subtasks' | 'checklist' | 'blockers' | 'time';

function TaskBody({ task, onChanged }: { task: WorkTask; onChanged: () => Promise<void> }) {
  const me = useMe();
  const editable = canEdit(task.access);
  const commentable = task.access !== 'viewer';
  const subtasks = useData(`subtasks-${task.id}`, () => listSubtasks(task.projectId, task.id), [] as WorkTask[]);
  const members = useData('members', () => unwrap(client.GET('/api/v1/members')), sampleMembers);
  const milestones = useData(`work-milestones-${task.projectId}`, () => listMilestones(task.projectId), []);
  const { statuses } = useProjectStatuses(task.projectId);
  const checklist = useData(`check-${task.id}`, () => getChecklist(task.id), [] as ChecklistItem[]);
  const deps = useData(`deps-${task.id}`, () => taskDependencies(task.id), { blockedBy: [], blocks: [] } as Dependencies);
  const effort = useData(`time-${task.id}`, () => getEffort(task.id), null as TaskEffort | null);
  const code = useData(`code-${task.id}`, () => getCodeLinks(task.id), [] as CodeLink[]);
  const comments = useData(`comments-${task.id}`, () => taskComments(task.id), [] as TaskComment[]);
  const events = useData(`events-${task.id}`, () => taskEvents(task.id), [] as TaskEvent[]);
  const [adding, setAdding] = useState<Part | null>(null);
  const [feed, setFeed] = useState<'comments' | 'history'>('comments');
  const [comment, setComment] = useState('');
  const [minutes, setMinutes] = useState('');
  const [note, setNote] = useState('');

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

  const kids = subtasks.data ?? [];
  const items = Array.isArray(checklist.data) ? checklist.data : [];
  const { blockedBy = [], blocks = [] } = deps.data ?? {};
  const entries = Array.isArray(effort.data?.entries) ? effort.data.entries : [];
  const links = Array.isArray(code.data) ? code.data : [];
  const show = { subtasks: kids.length > 0 || adding === 'subtasks', checklist: items.length > 0 || adding === 'checklist', blockers: blockedBy.length > 0 || adding === 'blockers', time: entries.length > 0 || adding === 'time' };
  const close = () => setAdding(null);
  const canNest = task.parentId === null;
  const quiet = editable && (!show.subtasks || !show.checklist || !show.blockers || !show.time);

  function tick(s: WorkTask, done: boolean, all: StatusDef[]) {
    const to = firstOfKind(all, done ? 'completed' : 'unstarted') ?? firstOfKind(all, 'backlog');
    if (to) void run(updateTask(s.id, { status: to.key }), subtasks.reload, onChanged);
  }

  return (
    <div className="grid items-start gap-x-10 gap-y-6 lg:grid-cols-[minmax(0,1fr)_19rem]">
      <aside aria-label="Details" className="rounded-lg border border-border bg-card p-3 lg:sticky lg:top-0 lg:order-last">
        <TaskDetails task={task} members={members.data ?? []} milestones={milestones.data ?? []} statuses={statuses} editable={editable} onSave={async (patch) => void (await run(updateTask(task.id, patch), onChanged))} />
      </aside>

      <div className="min-w-0 space-y-8">
        <section aria-label="Description">
          <Description task={task} editable={editable} onSave={async (description) => void (await run(updateTask(task.id, { description }), onChanged))} />
        </section>

        {show.subtasks && (
          <Section title="Subtasks" aria-label="Subtasks" description={kids.length > 0 ? `${kids.filter((k) => isFinished(k.statusKind)).length} of ${kids.length} finished` : undefined}
            actions={editable && canNest && adding !== 'subtasks' && <AddButton label="Add subtask" onClick={() => setAdding('subtasks')} />}>
            {kids.length > 0 && (
              <List>
                {kids.map((s) => (
                  <ListRow
                    key={s.id}
                    leading={<Checkbox aria-label={`${s.key} ${s.title}`} checked={s.statusKind === 'completed'} disabled={!canEdit(s.access)} onCheckedChange={(v) => tick(s, v === true, statuses)} />}
                    title={<Link href={taskHref(s.key)} className={cn('hover:underline', isFinished(s.statusKind) && 'text-muted-foreground line-through')}>{s.title}</Link>}
                    meta={<>{s.assigneeName && <span>{s.assigneeName}</span>}<span>{s.statusName}</span></>}
                  />
                ))}
              </List>
            )}
            {adding === 'subtasks' && <AddLine label="Add a subtask" placeholder="What needs doing?" onClose={close} onAdd={(title) => run(createTask(task.projectId, { title, parentId: task.id }), subtasks.reload, onChanged)} />}
          </Section>
        )}

        {show.checklist && (
          <Section title="Checklist" aria-label="Checklist" description={items.length > 0 ? `${items.filter((i) => i.done).length} of ${items.length} done` : undefined}
            actions={editable && adding !== 'checklist' && <AddButton label="Add item" onClick={() => setAdding('checklist')} />}>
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

        {show.blockers && (
          <Section title="Blocked by" aria-label="Blocked by" actions={editable && adding !== 'blockers' && <AddButton label="Add blocker" onClick={() => setAdding('blockers')} />}>
            {blockedBy.length > 0 && (
              <List>
                {blockedBy.map((d) => (
                  <DependencyRow key={d.taskId} link={d} from={task.projectName} onRemove={editable ? () => void run(removeBlocker(task.id, d.taskId), deps.reload, onChanged) : undefined} />
                ))}
              </List>
            )}
            {adding === 'blockers' && <BlockerSearch taskId={task.id} blockers={blockedBy} onClose={close} onPick={(id) => run(addBlocker(task.id, id), deps.reload, onChanged)} />}
          </Section>
        )}

        {blocks.length > 0 && (
          <Section title="Blocks" aria-label="Blocks" description="These wait for this task.">
            <List>{blocks.map((d) => <DependencyRow key={d.taskId} link={d} from={task.projectName} />)}</List>
          </Section>
        )}

        {show.time && (
          <Section title="Time" aria-label="Time" description={`${hours(effort.data?.loggedMinutes ?? 0)} logged${effort.data?.estimateMinutes ? ` of ${hours(effort.data.estimateMinutes)} estimated${effort.data.loggedMinutes > effort.data.estimateMinutes ? ', over the estimate' : ''}` : ''}`}
            actions={editable && adding !== 'time' && <AddButton label="Log time" onClick={() => setAdding('time')} />}>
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

        {quiet && (
          <div role="group" aria-label="Add to this task" className="-ml-3 flex flex-wrap gap-1">
            {canNest && !show.subtasks && <AddButton label="Add subtask" onClick={() => setAdding('subtasks')} />}
            {!show.checklist && <AddButton label="Add checklist" onClick={() => setAdding('checklist')} />}
            {!show.blockers && <AddButton label="Add blocker" onClick={() => setAdding('blockers')} />}
            {!show.time && <AddButton label="Log time" onClick={() => setAdding('time')} />}
          </div>
        )}

        <Section title="Activity" aria-label="Activity" actions={<Segmented label="Show" value={feed} onChange={setFeed} options={[{ value: 'comments', label: 'Comments' }, { value: 'history', label: 'History' }]} />}>
          {feed === 'comments' ? (
            <ul className="space-y-5">
              {(comments.data ?? []).map((c) => (
                <li key={c.id} className="flex gap-3">
                  <PersonAvatar membershipId={c.authorId} name={c.authorName} size="sm" />
                  <div className="min-w-0 flex-1">
                    <p className="text-sm"><span className="font-medium text-foreground">{c.authorName}</span> <span className="text-xs text-muted-foreground">{timeAgo(c.createdAt)}</span></p>
                    <FormattedText text={c.body} className="mt-1" />
                  </div>
                </li>
              ))}
              {comments.data?.length === 0 && <li className="text-sm text-muted-foreground">No comments yet.</li>}
            </ul>
          ) : (
            <ul className="space-y-2">
              {(events.data ?? []).map((e) => (
                <li key={e.id} className="text-sm text-body">
                  <span className="font-medium text-foreground">{e.actorName}</span> {eventText(e)} <span className="text-xs text-muted-foreground">{timeAgo(e.createdAt)}</span>
                </li>
              ))}
            </ul>
          )}
        </Section>

        {commentable && (
          <form
            className="sticky bottom-0 flex gap-2 border-t border-border bg-background py-3"
            onSubmit={(e) => {
              e.preventDefault();
              if (comment.trim()) void run(addTaskComment(task.id, comment.trim()), comments.reload).then((ok) => { if (ok) { setComment(''); setFeed('comments'); } });
            }}
          >
            <Input aria-label="Write a comment" placeholder="Write a comment" maxLength={4000} value={comment} onChange={(e) => setComment(e.target.value)} />
            <Button type="submit" disabled={!comment.trim()}>Send</Button>
          </form>
        )}
      </div>
    </div>
  );
}

/** One task on its own page: read first, click to change. Nothing of its project loads around it. */
export function TaskPage({ taskKey }: { taskKey: string }) {
  const router = useRouter();
  const { data: task, error, reload } = useData(`task-${taskKey}`, () => getTaskByKey(taskKey), null as WorkTask | null);
  const parent = useData(task?.parentId ? `task-parent-${task.parentId}` : null, () => getTask(task!.parentId!), null as WorkTask | null);
  useRealtimeEvent((e) => {
    if (e.type === 'work.task_changed' && (!e.payload.projectId || e.payload.projectId === task?.projectId)) void reload();
  });

  if (!task) {
    return (
      <Page title={taskKey.toUpperCase()} breadcrumb={<Link href="/work/my-tasks" className="hover:underline">My tasks</Link>}>
        {error ? <EmptyState icon="task_alt" title="This task can't be opened" description={error} cta={{ label: 'Go to My tasks', href: '/work/my-tasks' }} /> : <p role="status" className="text-sm text-muted-foreground">Loading…</p>}
      </Page>
    );
  }
  const editable = canEdit(task.access);

  async function remove() {
    if (!window.confirm(`Delete ${task!.key}${task!.subtaskCount > 0 ? ' and its subtasks' : ''}? This can't be undone.`)) return;
    try {
      await deleteTask(task!.id);
      router.push(`/work/projects/${task!.projectId}`);
    } catch (e) {
      toast(errorMessage(e));
    }
  }

  return (
    <Page
      breadcrumb={
        <nav aria-label="Breadcrumb" className="flex flex-wrap items-center gap-1.5">
          <Link href={`/work/projects/${task.projectId}`} className="hover:underline">{task.projectName}</Link>
          {parent.data && <><span aria-hidden="true">/</span><Link href={taskHref(parent.data.key)} className="hover:underline">{parent.data.key} {parent.data.title}</Link></>}
          <span aria-hidden="true">/</span>
          <span>{task.key}</span>
        </nav>
      }
      title={<Title key={task.id} task={task} editable={editable} onSave={async (title) => { try { await updateTask(task.id, { title }); await reload(); } catch (e) { toast(errorMessage(e)); } }} />}
      actions={
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="icon-sm" aria-label="Task actions"><Icon name="more_horiz" size={18} /></Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem onSelect={() => void navigator.clipboard?.writeText(`${window.location.origin}${taskHref(task.key)}`).then(() => toast('Link copied.'))}><Icon name="link" size={16} /> Copy link</DropdownMenuItem>
            {editable && <DropdownMenuItem onSelect={() => void remove()}><Icon name="delete" size={16} /> Delete task</DropdownMenuItem>}
          </DropdownMenuContent>
        </DropdownMenu>
      }
    >
      <TaskBody key={task.id} task={task} onChanged={reload} />
    </Page>
  );
}
