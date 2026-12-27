'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Avatar,
  AvatarFallback,
  AvatarPlaceholder,
  Badge,
  Button,
  Checkbox,
  cn,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
  Icon,
  Input,
  Segmented,
  toast,
} from '@company-brain/design-system';

import { errorMessage } from '@/lib/api';
import { bulk } from '@/lib/engineering';
import { useRealtimeEvent } from '@/lib/realtime';
import { useMe } from '@/lib/session';
import { rememberTaskList, shortcutBlocked } from '@/lib/task-nav';
import { useData } from '@/lib/use-data';
import { useProjectStatuses } from '@/lib/work-statuses';
import {
  canEdit,
  confirmFinish,
  createTask,
  dueLabel,
  filterQuery,
  isFiltered,
  isFinished,
  isOverdue,
  KIND_INFO, statusColor,
  kindOf,
  listTasks,
  listViews,
  moveTask,
  positionBetween,
  PRIORITIES,
  priorityOf,
  TASK_KINDS,
  taskHref,
  updateTask,
  type GroupBy,
  type Kind,
  type SavedView,
  type StatusDef,
  type StatusKey,
  type TaskFilter,
  type ViewQuery,
  type WorkTask,
} from '@/lib/work';
import { NewTaskDialog } from './new-task-dialog';
import { useProject } from './project-shell';
import { ShortcutsDialog } from './shortcuts-dialog';
import { TaskCalendar } from './task-calendar';
import { FilterChips, FilterMenu, GroupMenu, ViewsMenu } from './task-filters';
import { KindIcon, useWorkPeople } from './task-pickers';
import { TaskTable } from './task-table';

type View = 'list' | 'board' | 'table' | 'calendar';
const VIEWS: View[] = ['list', 'board', 'table', 'calendar'];
const GROUP_KEYS: GroupBy[] = ['status', 'assignee', 'priority', 'kind', 'label', 'none'];

/** The filters, grouping and layout, read from and written to the address so a view can be shared as a link. */
function readUrl(): { filter: TaskFilter; group: GroupBy; view: View; saved: string | null; bare: boolean } {
  const p = new URLSearchParams(typeof window === 'undefined' ? '' : window.location.search);
  const list = (k: string) => p.getAll(k).filter(Boolean);
  const view = p.get('view') as View;
  const group = p.get('group') as GroupBy;
  return {
    filter: {
      q: p.get('q') ?? undefined,
      statuses: list('status'),
      assignees: list('assignee'),
      priorities: list('priority').map(Number).filter((n) => n >= 0 && n <= 4),
      kinds: list('kind').filter((k) => TASK_KINDS.some((x) => x.key === k)) as TaskFilter['kinds'],
      labels: list('label'),
      due: (['overdue', 'today', 'week', 'month'] as const).find((d) => d === p.get('due')),
    },
    group: GROUP_KEYS.includes(group) ? group : 'status',
    view: VIEWS.includes(view) ? view : 'list',
    saved: p.get('saved'),
    // A link that names only a saved view, such as a wiki block's heading, opens that view as saved.
    bare: !!p.get('saved') && [...p.keys()].every((k) => k === 'saved'),
  };
}

function writeUrl(filter: TaskFilter, group: GroupBy, view: View, saved: string | null) {
  const p = new URLSearchParams();
  if (saved) p.set('saved', saved);
  if (view !== 'list') p.set('view', view);
  if (group !== 'status') p.set('group', group);
  if (filter.q?.trim()) p.set('q', filter.q.trim());
  for (const s of filter.statuses ?? []) p.append('status', s);
  for (const a of filter.assignees ?? []) p.append('assignee', a);
  for (const x of filter.priorities ?? []) p.append('priority', String(x));
  for (const k of filter.kinds ?? []) p.append('kind', k);
  for (const l of filter.labels ?? []) p.append('label', l);
  if (filter.due) p.set('due', filter.due);
  const qs = p.toString();
  window.history.replaceState(null, '', `${window.location.pathname}${qs ? `?${qs}` : ''}`);
}

function Person({ task }: { task: WorkTask }) {
  if (!task.assigneeName) return <AvatarPlaceholder size="sm" />;
  if (task.assigneeType === 'agent') return <span className="flex size-6 items-center justify-center rounded-full bg-primary-subtle"><Icon name="smart_toy" size={14} className="text-primary" /></span>;
  return <Avatar size="sm"><AvatarFallback name={task.assigneeName} /></Avatar>;
}

/** A status menu on each row and card, so moving a task never needs dragging. */
function StatusMenu({ task, statuses, onPick }: { task: WorkTask; statuses: StatusDef[]; onPick: (s: StatusKey) => void }) {
  const s = KIND_INFO[task.statusKind];
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon-sm" aria-label={`Status: ${task.statusName}. Change status of ${task.key}`} disabled={!canEdit(task.access)}>
          <Icon name={s.icon} size={16} className={statusColor(task.statusKind, task.statusName)} />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start">
        <DropdownMenuRadioGroup value={task.status} onValueChange={(v) => onPick(v as StatusKey)}>
          {statuses.map((x) => <DropdownMenuRadioItem key={x.key} value={x.key}>{x.name}</DropdownMenuRadioItem>)}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** Little signs of what a task holds: comments, files, sub-tasks, blockers. */
function Signs({ t }: { t: WorkTask }) {
  return (
    <>
      {t.blockedByCount > 0 && <span className="inline-flex items-center gap-0.5 text-xs text-muted-foreground"><Icon name="block" size={14} /> Blocked</span>}
      {t.subtaskCount > 0 && <span className="inline-flex items-center gap-0.5 text-xs text-muted-foreground" title="Sub-tasks finished"><Icon name="account_tree" size={14} />{t.subtasksDone}/{t.subtaskCount}</span>}
      {(t.commentCount ?? 0) > 0 && <span className="inline-flex items-center gap-0.5 text-xs text-muted-foreground" title="Comments"><Icon name="chat_bubble" size={14} />{t.commentCount}<span className="sr-only"> comments</span></span>}
      {(t.fileCount ?? 0) > 0 && <span className="inline-flex items-center gap-0.5 text-xs text-muted-foreground" title="Attachments"><Icon name="attach_file" size={14} />{t.fileCount}<span className="sr-only"> files</span></span>}
    </>
  );
}

function TaskRow({ task: t, depth, statuses, cursor, selected, selecting, onMove, onSelect, childrenOf, cursorKey }: {
  task: WorkTask;
  depth: number;
  statuses: StatusDef[];
  cursor: boolean;
  selected: Set<string>;
  selecting: boolean;
  onMove: (task: WorkTask, status: StatusKey) => void;
  onSelect: (id: string) => void;
  childrenOf?: Map<string, WorkTask[]>;
  cursorKey: string | null;
}) {
  const kids = childrenOf?.get(t.id) ?? [];
  const p = priorityOf(t.priority);
  return (
    <>
      <li
        data-task-key={t.key}
        className={cn('group/row flex h-10 items-center gap-2 border-b border-border px-2 text-sm hover:bg-secondary/60', cursor && 'bg-secondary/60 ring-2 ring-inset ring-ring', selected.has(t.id) && 'bg-primary-subtle/60')}
        style={{ paddingLeft: 8 + depth * 24 }}
      >
        <Checkbox aria-label={`Select ${t.key}`} checked={selected.has(t.id)} onCheckedChange={() => onSelect(t.id)}
          className={cn(!selecting && !selected.has(t.id) && 'opacity-0 touch:opacity-100 group-hover/row:opacity-100 focus-visible:opacity-100')} />
        {depth > 0 && <Icon name="subdirectory_arrow_right" size={16} className="shrink-0 text-faint-foreground" />}
        <Icon name={p.icon} size={16} label={`Priority: ${p.label}`} className={cn('shrink-0', p.className)} />
        <span className="hidden w-16 shrink-0 text-xs text-muted-foreground sm:inline">{t.key}</span>
        <StatusMenu task={t} statuses={statuses} onPick={(st) => onMove(t, st)} />
        <Link href={taskHref(t.key)} className="flex min-w-0 flex-1 items-center gap-2 text-left focus-visible:ring-2 focus-visible:ring-ring">
          {t.kind && t.kind !== 'task' && <KindIcon kind={t.kind} />}
          <span className={cn('min-w-0 truncate', isFinished(t.statusKind) ? 'text-muted-foreground line-through' : 'text-foreground')}>{t.title}</span>
          <span className="hidden shrink-0 gap-1 md:flex">{t.labels.slice(0, 2).map((l) => <Badge key={l} variant="outline">{l}</Badge>)}{t.labels.length > 2 && <Badge variant="outline">+{t.labels.length - 2}</Badge>}</span>
          <span className="ml-auto flex shrink-0 items-center gap-2"><Signs t={t} /></span>
          <span title={t.assigneeName ?? 'No assignee'} className="shrink-0">
            <Person task={t} />
            <span className="sr-only">Assignee: {t.assigneeName ?? 'none'}</span>
          </span>
          <span className={cn('w-24 shrink-0 text-right text-xs', isOverdue(t.dueDate, t.statusKind) ? 'font-semibold text-destructive' : 'text-muted-foreground')}>
            {dueLabel(t.dueDate, t.statusKind)}
          </span>
        </Link>
      </li>
      {kids.map((k) => (
        <TaskRow key={k.id} task={k} depth={depth + 1} statuses={statuses} cursor={cursorKey === k.key} cursorKey={cursorKey} selected={selected} selecting={selecting} onMove={onMove} onSelect={onSelect} childrenOf={childrenOf} />
      ))}
    </>
  );
}

function QuickAdd({ status, name, onAdd }: { status: StatusKey; name: string; onAdd: (title: string, status: StatusKey) => Promise<void> }) {
  const [title, setTitle] = useState('');
  return (
    <form className="flex gap-2 p-2" onSubmit={(e) => {
      e.preventDefault();
      if (title.trim()) void onAdd(title, status).then(() => setTitle(''));
    }}>
      <Input aria-label={`Add task to ${name}`} placeholder="+ Add task" value={title} onChange={(e) => setTitle(e.target.value)} />
    </form>
  );
}

interface Group {
  key: string;
  label: string;
  icon?: string;
  iconClass?: string;
  tasks: WorkTask[];
  /** A status group, which can add a task straight into it. */
  status?: StatusDef;
}

function groupTasks(tasks: WorkTask[], by: GroupBy, statuses: StatusDef[], meId: string): Group[] {
  if (by === 'none') return [{ key: 'all', label: 'All tasks', tasks }];
  if (by === 'status') {
    return statuses.map((s) => ({ key: s.key, label: s.name, icon: KIND_INFO[s.kind].icon, iconClass: statusColor(s.kind, s.name), status: s, tasks: tasks.filter((t) => t.status === s.key) }));
  }
  if (by === 'priority') return PRIORITIES.map((p) => ({ key: String(p.key), label: p.label, icon: p.icon, iconClass: p.className, tasks: tasks.filter((t) => t.priority === p.key) }));
  if (by === 'kind') return TASK_KINDS.map((k) => ({ key: k.key, label: k.label, icon: k.icon, iconClass: k.className, tasks: tasks.filter((t) => (t.kind ?? 'task') === k.key) }));
  const m = new Map<string, Group>();
  for (const t of tasks) {
    const keys = by === 'label' ? (t.labels.length ? t.labels : ['']) : [t.assigneeId ?? ''];
    for (const k of keys) {
      const label = by === 'label' ? k || 'No label' : t.assigneeId ? `${t.assigneeName ?? 'Someone'}${t.assigneeId === meId ? ' (you)' : ''}` : 'No assignee';
      if (!m.has(k)) m.set(k, { key: k || 'none', label, icon: by === 'label' ? 'label' : t.assigneeType === 'agent' ? 'smart_toy' : 'person', iconClass: 'text-muted-foreground', tasks: [] });
      m.get(k)!.tasks.push(t);
    }
  }
  return [...m.values()].sort((a, b) => (a.key === 'none' ? 1 : b.key === 'none' ? -1 : a.label.localeCompare(b.label)));
}

/** A project's tasks: search, filters, grouping and saved views; as a list, board, table or calendar. */
export function ProjectTasks() {
  const { project, reload: reloadProject, version } = useProject();
  const router = useRouter();
  const me = useMe();
  const meId = me.user.membershipId;
  const projectId = project.id;
  const [view, setView] = useState<View>('list');
  const [group, setGroup] = useState<GroupBy>('status');
  const [filter, setFilter] = useState<TaskFilter>({});
  const [savedId, setSavedId] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  const applySaved = useRef(false);
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [cursor, setCursor] = useState<number>(-1);
  const [creating, setCreating] = useState<{ status?: string } | null>(null);
  const [help, setHelp] = useState(false);
  const search = useRef<HTMLInputElement>(null);
  const { people, names } = useWorkPeople();
  const { statuses } = useProjectStatuses(projectId);
  const views = useData(`work-views-${projectId}`, () => listViews(projectId), [] as SavedView[]);
  const allViews = Array.isArray(views.data) ? views.data : [];
  const current = allViews.find((v) => v.id === savedId) ?? null;

  useEffect(() => {
    const u = readUrl();
    setFilter(u.filter);
    setGroup(u.group);
    setView(u.view);
    setSavedId(u.saved);
    applySaved.current = u.bare;
    setReady(true);
  }, []);
  useEffect(() => {
    if (!applySaved.current || !views.data) return;
    applySaved.current = false;
    if (current) applyQuery(current.query);
    else setSavedId(null);
  }, [views.data, current]);
  useEffect(() => {
    if (ready) writeUrl(filter, group, view, savedId);
  }, [ready, filter, group, view, savedId]);

  const filtered = isFiltered(filter);
  const query = filterQuery(filter).toString();
  const tasks = useData(ready ? `work-tasks-${projectId}-${version}-${query}` : null, () => listTasks(projectId, filter), []);
  const kindOfStatus = (key: StatusKey): Kind => statuses.find((x) => x.key === key)?.kind ?? 'unstarted';
  const [dragging, setDragging] = useState<string | null>(null);
  const [over, setOver] = useState<{ status: StatusKey; index: number } | null>(null);
  const columns = useRef<Record<string, HTMLElement | null>>({});
  const editable = canEdit(project.access) && !project.archived;

  function refresh() {
    void tasks.reload();
    reloadProject();
  }
  useRealtimeEvent((e) => {
    if (e.type === 'work.task_changed' && (!e.payload.projectId || e.payload.projectId === projectId)) void tasks.reload();
  });

  const all = useMemo(() => {
    const list = Array.isArray(tasks.data) ? tasks.data : [];
    // "Overdue" means still open.
    return filter.due === 'overdue' ? list.filter((t) => !isFinished(t.statusKind)) : list;
  }, [tasks.data, filter.due]);
  // Filtered, every match is a row of its own; otherwise sub-tasks sit under their parents.
  const nested = !filtered && group === 'status' && view === 'list';
  const top = useMemo(() => (nested || view === 'board' ? all.filter((t) => t.parentId === null) : all), [all, nested, view]);
  const childrenOf = useMemo(() => {
    const m = new Map<string, WorkTask[]>();
    if (!nested) return m;
    for (const t of all) if (t.parentId) m.set(t.parentId, [...(m.get(t.parentId) ?? []), t].sort((a, b) => a.number - b.number));
    return m;
  }, [all, nested]);
  const groups = useMemo(() => {
    const gs = groupTasks(top, group, statuses, meId).map((g) => ({ ...g, tasks: [...g.tasks].sort((a, b) => a.position - b.position || a.number - b.number) }));
    // Empty status groups only show the first "not started" one, for adding; other empty groups are hidden.
    const firstOpen = statuses.findIndex((x) => x.kind === 'unstarted');
    return gs.filter((g, i) => g.tasks.length > 0 || (group === 'status' && !filtered && i === firstOpen));
  }, [top, group, statuses, meId, filtered]);
  const labelChoices = useMemo(() => [...new Set([...project.labels, ...all.flatMap((t) => t.labels)])].sort((a, b) => a.localeCompare(b)), [project.labels, all]);

  /** The rows in the order they show, for J/K and for previous/next on a task's page. */
  const order = useMemo(() => {
    if (view !== 'list') return [...all].sort((a, b) => a.number - b.number);
    const out: WorkTask[] = [];
    const walk = (t: WorkTask) => {
      out.push(t);
      (childrenOf.get(t.id) ?? []).forEach(walk);
    };
    for (const g of groups) if (!collapsed.has(g.key)) g.tasks.forEach(walk);
    return out.filter((t, i, a) => a.findIndex((x) => x.id === t.id) === i);
  }, [view, all, groups, childrenOf, collapsed]);
  const cursorKey = order[cursor]?.key ?? null;

  useEffect(() => {
    if (!ready || !tasks.data) return;
    rememberTaskList({ href: `${window.location.pathname}${window.location.search}`, label: current?.name ?? project.name, keys: order.map((t) => t.key) });
  }, [ready, tasks.data, order, current?.name, project.name]);

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (shortcutBlocked(e) || creating || help) return;
      const k = e.key;
      if (k === '?') setHelp(true);
      else if (k === '/') search.current?.focus();
      else if (k === 'c' && editable) setCreating({});
      else if (k === 'j' && view === 'list') setCursor((c) => Math.min(order.length - 1, c + 1));
      else if (k === 'k' && view === 'list') setCursor((c) => Math.max(0, c - 1));
      else if (k === 'Enter' && cursorKey) router.push(taskHref(cursorKey));
      else if (k === 'x' && order[cursor]) toggleSelect(order[cursor]!.id);
      else if (k === 'Escape' && selected.size) setSelected(new Set());
      else return;
      e.preventDefault();
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });
  useEffect(() => {
    if (cursorKey) document.querySelector(`[data-task-key="${cursorKey}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [cursorKey]);

  function toggleSelect(id: string) {
    setSelected((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  }

  function applyQuery(q: ViewQuery | null) {
    setFilter(q?.filter ?? {});
    setGroup(q?.group && GROUP_KEYS.includes(q.group) ? q.group : 'status');
    setView(VIEWS.includes(q?.view as View) ? (q!.view as View) : 'list');
  }

  async function add(title: string, status: StatusKey) {
    try {
      await createTask(projectId, { title, status });
      refresh();
    } catch (e) {
      toast(errorMessage(e));
      throw e;
    }
  }

  async function move(task: WorkTask, status: StatusKey, index?: number) {
    if (status !== task.status && !confirmFinish(task, kindOfStatus(status))) return;
    const column = top.filter((t) => t.status === status && t.id !== task.id).sort((a, b) => a.position - b.position);
    const at = index === undefined ? column.length : Math.min(index, column.length);
    const position = positionBetween(column[at - 1]?.position ?? null, column[at]?.position ?? null);
    try {
      await moveTask(task.id, status, position);
      refresh();
    } catch (e) {
      toast(errorMessage(e));
    }
  }

  async function runBulk(b: Omit<Parameters<typeof bulk>[0], 'taskIds'>, done: string) {
    try {
      const r = await bulk({ taskIds: [...selected], ...b });
      toast(`${done} ${r.changed} ${r.changed === 1 ? 'task' : 'tasks'}.${r.skipped ? ` ${r.skipped} left as they were.` : ''}`);
      setSelected(new Set());
      refresh();
    } catch (e) {
      toast(errorMessage(e));
    }
  }

  /** The card slot under a pointer at height `y`, among the column's cards. */
  function indexAt(status: StatusKey, y: number): number {
    const cards = [...(columns.current[status]?.querySelectorAll<HTMLElement>('[data-card]') ?? [])];
    const i = cards.findIndex((c) => y < c.getBoundingClientRect().top + c.getBoundingClientRect().height / 2);
    return i === -1 ? cards.length : i;
  }

  const viewQuery: ViewQuery = { filter, group, view };
  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        <ViewsMenu projectId={projectId} views={allViews} current={current} query={viewQuery} canShare={editable}
          onPick={(v) => { setSavedId(v?.id ?? null); applyQuery(v?.query ?? null); }}
          onChanged={async (v) => { await views.reload(); if (v !== undefined) setSavedId(v?.id ?? null); }} />
        <div className="relative min-w-48 flex-1 sm:max-w-72">
          <Icon name="search" size={16} className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-muted-foreground" />
          <Input ref={search} aria-label="Search tasks (/)" placeholder="Search tasks" className="h-8 pl-8" value={filter.q ?? ''}
            onChange={(e) => setFilter((f) => ({ ...f, q: e.target.value }))} onKeyDown={(e) => e.key === 'Escape' && e.currentTarget.blur()} />
        </div>
        <FilterMenu filter={filter} onChange={setFilter} statuses={statuses} people={people} labels={labelChoices} meId={meId} />
        {view === 'list' && <GroupMenu group={group} onChange={setGroup} />}
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <Segmented label="View" value={view} onChange={setView}
            options={[{ value: 'list', label: 'List' }, { value: 'board', label: 'Board' }, { value: 'table', label: 'Table' }, { value: 'calendar', label: 'Calendar' }]} />
          {editable && <Button size="sm" onClick={() => setCreating({})}><Icon name="add" size={16} /> New task</Button>}
          <Button variant="ghost" size="icon-sm" className="touch:hidden" aria-label="Keyboard shortcuts (?)" onClick={() => setHelp(true)}><Icon name="keyboard" size={18} /></Button>
        </div>
      </div>
      <div className="mt-2"><FilterChips filter={filter} onChange={setFilter} statuses={statuses} names={names} /></div>
      {tasks.error && <p role="alert" className="text-sm text-destructive">{tasks.error}</p>}

      {selected.size > 0 && (
        <div role="toolbar" aria-label={`${selected.size} selected`} className="sticky top-0 z-10 mt-2 flex flex-wrap items-center gap-2 rounded-lg border border-border bg-card px-3 py-2 shadow-sm">
          <span className="text-sm font-medium text-foreground">{selected.size} selected</span>
          <DropdownMenu>
            <DropdownMenuTrigger asChild><Button size="sm" variant="secondary">Status</Button></DropdownMenuTrigger>
            <DropdownMenuContent>
              <DropdownMenuRadioGroup value="" onValueChange={(v) => void runBulk({ status: v }, 'Moved')}>
                {statuses.map((s) => <DropdownMenuRadioItem key={s.key} value={s.key}>{s.name}</DropdownMenuRadioItem>)}
              </DropdownMenuRadioGroup>
            </DropdownMenuContent>
          </DropdownMenu>
          <DropdownMenu>
            <DropdownMenuTrigger asChild><Button size="sm" variant="secondary">Priority</Button></DropdownMenuTrigger>
            <DropdownMenuContent>
              <DropdownMenuRadioGroup value="" onValueChange={(v) => void runBulk({ priority: Number(v) }, 'Changed')}>
                {PRIORITIES.map((p) => <DropdownMenuRadioItem key={p.key} value={String(p.key)}>{p.label}</DropdownMenuRadioItem>)}
              </DropdownMenuRadioGroup>
            </DropdownMenuContent>
          </DropdownMenu>
          {editable && <Button size="sm" variant="danger" onClick={() => window.confirm(`Delete ${selected.size} tasks and their sub-tasks?`) && void runBulk({ delete: true }, 'Deleted')}>Delete</Button>}
          <Button size="sm" variant="ghost" className="ml-auto" onClick={() => setSelected(new Set())}>Clear</Button>
        </div>
      )}

      <div className="mt-3">
        {tasks.data && all.length === 0 && filtered ? (
          <div className="rounded-lg border border-dashed border-border p-8 text-center">
            <p className="text-sm font-medium text-foreground">No tasks match</p>
            <p className="mt-1 text-sm text-muted-foreground">Try fewer filters or a different search.</p>
            <Button className="mt-3" size="sm" variant="secondary" onClick={() => setFilter({})}>Clear filters</Button>
          </div>
        ) : view === 'list' ? (
          <div>
            {groups.map((g) => {
              const shut = collapsed.has(g.key);
              return (
                <section key={g.key} aria-label={`${g.label}, ${g.tasks.length} tasks`} className="mb-3">
                  <button type="button" aria-expanded={!shut}
                    onClick={() => setCollapsed((c) => { const n = new Set(c); if (n.has(g.key)) n.delete(g.key); else n.add(g.key); return n; })}
                    className="flex h-9 w-full items-center gap-2 rounded-md bg-secondary px-3 text-left hover:bg-secondary/80 focus-visible:ring-2 focus-visible:ring-ring">
                    <Icon name={shut ? 'chevron_right' : 'expand_more'} size={16} className="text-muted-foreground" />
                    {g.icon && <Icon name={g.icon} size={16} className={g.iconClass} />}
                    <span className="text-sm font-medium text-foreground">{g.label}</span>
                    <span className="text-xs text-muted-foreground">{g.tasks.length}</span>
                  </button>
                  {!shut && (
                    <>
                      <ul>
                        {g.tasks.map((t) => (
                          <TaskRow key={t.id} task={t} depth={0} statuses={statuses} cursor={cursorKey === t.key} cursorKey={cursorKey} selected={selected} selecting={selected.size > 0}
                            onMove={(task, st) => void move(task, st)} onSelect={toggleSelect} childrenOf={childrenOf} />
                        ))}
                      </ul>
                      {editable && g.status && !filtered && <QuickAdd status={g.status.key} name={g.label} onAdd={add} />}
                    </>
                  )}
                </section>
              );
            })}
          </div>
        ) : view === 'table' ? (
          <TaskTable tasks={all} />
        ) : view === 'calendar' ? (
          <TaskCalendar tasks={all} editable={editable} onMove={(t, dueDate) => void updateTask(t.id, { dueDate }).then(refresh, (e) => toast(errorMessage(e)))} />
        ) : (
          <div className="flex snap-x snap-mandatory items-start gap-3 overflow-x-auto pb-3 max-sm:-mx-4 max-sm:scroll-px-4 max-sm:px-4 sm:snap-none">
            {statuses.map((s) => {
              const items = top.filter((t) => t.status === s.key).sort((a, b) => a.position - b.position);
              return (
                <section
                  key={s.key}
                  aria-label={`${s.name}, ${items.length} tasks`}
                  ref={(el) => { columns.current[s.key] = el; }}
                  onPointerMove={(e) => dragging && setOver({ status: s.key, index: indexAt(s.key, e.clientY) })}
                  onPointerUp={(e) => {
                    const task = all.find((t) => t.id === dragging);
                    const index = indexAt(s.key, e.clientY);
                    setDragging(null);
                    setOver(null);
                    if (task) void move(task, s.key, index);
                  }}
                  className={cn('flex w-72 shrink-0 snap-start flex-col rounded-lg bg-secondary/60 max-sm:w-[82vw]', over?.status === s.key && 'ring-2 ring-ring')}
                >
                  <div className="flex h-9 items-center gap-2 px-3">
                    <Icon name={KIND_INFO[s.kind].icon} size={16} className={statusColor(s.kind, s.name)} />
                    <span className="text-sm font-medium text-foreground">{s.name}</span>
                    <span className="text-xs text-muted-foreground">{items.length}</span>
                    {editable && (
                      <Button variant="ghost" size="icon-sm" className="ml-auto" aria-label={`New task in ${s.name}`} onClick={() => setCreating({ status: s.key })}>
                        <Icon name="add" size={16} />
                      </Button>
                    )}
                  </div>
                  <ul className="min-h-12 flex-1 space-y-2 px-2 pb-2">
                    {items.map((t) => {
                      const k = kindOf(t.kind);
                      return (
                        <li
                          key={t.id}
                          data-card
                          onPointerDown={(e) => editable && e.button === 0 && !(e.target as HTMLElement).closest('button, a') && setDragging(t.id)}
                          className={cn('rounded-md border border-border bg-card p-2.5 text-sm shadow-xs', dragging === t.id && 'opacity-50')}
                        >
                          <div className="flex items-start gap-1">
                            <Link href={taskHref(t.key)} draggable={false} className="min-w-0 flex-1 text-left text-foreground focus-visible:ring-2 focus-visible:ring-ring">
                              <span className="mb-0.5 flex items-center gap-1 text-xs text-muted-foreground"><Icon name={k.icon} size={12} className={k.className} />{t.key}</span>
                              {t.title}
                            </Link>
                            <StatusMenu task={t} statuses={statuses} onPick={(st) => void move(t, st)} />
                          </div>
                          {t.labels.length > 0 && <div className="mt-1.5 flex flex-wrap gap-1">{t.labels.slice(0, 3).map((l) => <Badge key={l} variant="outline">{l}</Badge>)}</div>}
                          <div className="mt-2 flex items-center gap-2">
                            <Icon name={priorityOf(t.priority).icon} size={14} label={`Priority: ${priorityOf(t.priority).label}`} className={priorityOf(t.priority).className} />
                            <Signs t={t} />
                            {t.dueDate && <span className={cn('text-xs', isOverdue(t.dueDate, t.statusKind) ? 'font-semibold text-destructive' : 'text-muted-foreground')}>{dueLabel(t.dueDate, t.statusKind)}</span>}
                            <span className="ml-auto" title={t.assigneeName ?? 'No assignee'}><Person task={t} /></span>
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                  {editable && !filtered && <QuickAdd status={s.key} name={s.name} onAdd={add} />}
                </section>
              );
            })}
          </div>
        )}
      </div>

      <p className="sr-only" aria-live="polite">{all.length} tasks shown</p>
      {creating && <NewTaskDialog projectId={projectId} status={creating.status} onClose={() => setCreating(null)} onCreated={refresh} />}
      {help && <ShortcutsDialog onClose={() => setHelp(false)} />}
    </>
  );
}
