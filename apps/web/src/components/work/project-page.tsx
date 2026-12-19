'use client';

import { useRouter, useSearchParams } from 'next/navigation';
import { useMemo, useRef, useState } from 'react';
import {
  Avatar,
  AvatarFallback,
  AvatarPlaceholder,
  Button,
  cn,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
  Icon,
  Input,
  toast,
} from '@company-brain/design-system';

import { client, errorMessage, unwrap } from '@/lib/api';
import { useRealtimeEvent } from '@/lib/realtime';
import { useData } from '@/lib/use-data';
import { sampleMembers } from '@/lib/sample-data';
import { useProjectStatuses } from '@/lib/work-statuses';
import {
  archiveProject,
  canEdit,
  confirmFinish,
  createTask,
  dueLabel,
  isOverdue,
  getProject,
  listMilestones,
  listTasks,
  moveTask,
  positionBetween,
  priorityOf,
  KIND_INFO,
  isFinished,
  type Kind,
  type StatusDef,
  type StatusKey,
  type WorkTask,
} from '@/lib/work';
import { ProjectDetails } from './project-details';
import { ProjectAi } from './project-ai';
import { ProjectDocuments } from './project-documents';
import { ProjectHealth } from './project-health';
import { ProjectMilestones } from './project-milestones';
import { TaskTable } from './task-table';
import { ProjectShare } from './project-share';
import { Segmented } from './task-list';
import { TaskSheet } from './task-sheet';

type View = 'list' | 'board' | 'table';

function Person({ name }: { name: string | null }) {
  if (!name) return <AvatarPlaceholder size="sm" />;
  return (
    <Avatar size="sm">
      <AvatarFallback name={name} />
    </Avatar>
  );
}

/** A status menu on each card, so moving a task never needs dragging. */
function StatusMenu({ task, statuses, onPick }: { task: WorkTask; statuses: StatusDef[]; onPick: (s: StatusKey) => void }) {
  const s = KIND_INFO[task.statusKind];
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon-sm" aria-label={`Status: ${task.statusName}. Change status of ${task.key}`} disabled={!canEdit(task.access)}>
          <Icon name={s.icon} size={16} className={s.className} />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start">
        <DropdownMenuRadioGroup value={task.status} onValueChange={(v) => onPick(v as StatusKey)}>
          {statuses.map((x) => (
            <DropdownMenuRadioItem key={x.key} value={x.key}>
              {x.name}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** A task row, then its subtasks indented beneath it, however deep they go. */
function TaskTree({
  task: t,
  childrenOf,
  depth,
  statuses,
  onOpen,
  onMove,
}: {
  task: WorkTask;
  statuses: StatusDef[];
  childrenOf: Map<string, WorkTask[]>;
  depth: number;
  onOpen: (id: string) => void;
  onMove: (task: WorkTask, status: StatusKey) => void;
}) {
  const kids = childrenOf.get(t.id) ?? [];
  const p = priorityOf(t.priority);
  return (
    <>
      <li className="flex h-10 items-center gap-3 border-b border-border px-3 text-sm hover:bg-secondary/60" style={{ paddingLeft: 12 + depth * 28 }}>
        {depth > 0 && <Icon name="subdirectory_arrow_right" size={16} className="shrink-0 text-faint-foreground" />}
        <StatusMenu task={t} statuses={statuses} onPick={(st) => onMove(t, st)} />
        <button type="button" onClick={() => onOpen(t.id)} className="flex min-w-0 flex-1 items-center gap-3 text-left focus-visible:ring-2 focus-visible:ring-ring">
          <Icon name={p.icon} size={16} label={`Priority: ${p.label}`} className={p.className} />
          <span className="w-16 shrink-0 text-xs text-muted-foreground">{t.key}</span>
          <span className={cn('min-w-0 flex-1 truncate', isFinished(t.statusKind) ? 'text-muted-foreground line-through' : 'text-foreground')}>
            {t.title}
          </span>
          {t.blockedByCount > 0 && (
            <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
              <Icon name="block" size={14} /> Blocked
            </span>
          )}
          {t.subtaskCount > 0 && (
            <span className="text-xs text-muted-foreground">
              {t.subtasksDone}/{t.subtaskCount}
            </span>
          )}
          <span title={t.assigneeName ?? 'No assignee'}>
            <Person name={t.assigneeName} />
            <span className="sr-only">Assignee: {t.assigneeName ?? 'none'}</span>
          </span>
          <span className={cn('w-28 shrink-0 text-right text-xs', isOverdue(t.dueDate, t.statusKind) ? 'font-semibold text-destructive' : 'text-muted-foreground')}>
            {dueLabel(t.dueDate, t.statusKind)}
          </span>
        </button>
      </li>
      {kids.map((k) => (
        <TaskTree key={k.id} task={k} childrenOf={childrenOf} depth={depth + 1} statuses={statuses} onOpen={onOpen} onMove={onMove} />
      ))}
    </>
  );
}

function QuickAdd({ status, name, onAdd }: { status: StatusKey; name: string; onAdd: (title: string, status: StatusKey) => Promise<void> }) {
  const [title, setTitle] = useState('');
  return (
    <form
      className="flex gap-2 p-2"
      onSubmit={(e) => {
        e.preventDefault();
        if (!title.trim()) return;
        void onAdd(title, status).then(() => setTitle(''));
      }}
    >
      <Input aria-label={`Add task to ${name}`} placeholder="+ Add task" value={title} onChange={(e) => setTitle(e.target.value)} />
    </form>
  );
}

/** A project: its tasks as a list or a board, a quick add, and the task sheet. */
export function ProjectPage({ projectId }: { projectId: string }) {
  const router = useRouter();
  const params = useSearchParams();
  const [view, setView] = useState<View>('list');
  const project = useData(`work-project-${projectId}`, () => getProject(projectId), null);
  const tasks = useData(`work-tasks-${projectId}`, () => listTasks(projectId), []);
  const { statuses } = useProjectStatuses(projectId);
  const kindOf = (key: StatusKey): Kind => statuses.find((x) => x.key === key)?.kind ?? 'unstarted';
  const milestones = useData(`work-milestones-${projectId}`, () => listMilestones(projectId), []);
  const members = useData('members', () => unwrap(client.GET('/api/v1/members')), sampleMembers);
  const [sharing, setSharing] = useState(false);
  const [dragging, setDragging] = useState<string | null>(null);
  const [over, setOver] = useState<{ status: StatusKey; index: number } | null>(null);
  const columns = useRef<Record<string, HTMLElement | null>>({});

  function refresh() {
    void tasks.reload();
    void project.reload();
    void milestones.reload();
  }
  useRealtimeEvent((e) => {
    if ((e.type === 'work.task_changed' || e.type === 'work.project_changed') && (!e.payload.projectId || e.payload.projectId === projectId)) refresh();
  });

  const all = tasks.data ?? [];
  const top = useMemo(() => all.filter((t) => t.parentId === null), [all]);
  const childrenOf = useMemo(() => {
    const m = new Map<string, WorkTask[]>();
    for (const t of all) if (t.parentId) m.set(t.parentId, [...(m.get(t.parentId) ?? []), t].sort((a, b) => a.number - b.number));
    return m;
  }, [all]);
  const openId = params.get('task');
  const open = all.find((t) => t.id === openId) ?? null;
  const isOwner = project.data?.access === 'owner';
  async function setArchived(archive: boolean) {
    try {
      await archiveProject(projectId, archive);
      toast(archive ? 'Project archived. It is now read-only.' : 'Project restored.');
      refresh();
    } catch (e) {
      toast(errorMessage(e));
    }
  }
  const editable = project.data ? canEdit(project.data.access) && !project.data.archived : false;

  function select(id: string | null) {
    router.replace(id ? `/work/projects/${projectId}?task=${id}` : `/work/projects/${projectId}`, { scroll: false });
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
    if (status !== task.status && !confirmFinish(task, kindOf(status))) return;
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

  /** The card slot under a pointer at height `y`, among the column's cards. */
  function indexAt(status: StatusKey, y: number): number {
    const cards = [...(columns.current[status]?.querySelectorAll<HTMLElement>('[data-card]') ?? [])];
    const i = cards.findIndex((c) => y < c.getBoundingClientRect().top + c.getBoundingClientRect().height / 2);
    return i === -1 ? cards.length : i;
  }

  const p = project.data;
  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex h-12 shrink-0 items-center gap-2 border-b border-border px-4">
        <nav aria-label="Breadcrumb" className="flex min-w-0 items-center gap-1.5 text-sm">
          <span className="text-muted-foreground">Projects</span>
          <Icon name="chevron_right" size={16} className="text-faint-foreground" />
          <h1 className="truncate font-semibold text-foreground">{p?.name ?? 'Project'}</h1>
          {p && <span className="rounded-full border border-border px-2 py-0.5 text-xs text-body">{p.key}</span>}
          {p?.archived && <span className="text-xs text-muted-foreground">Archived</span>}
          <a href={`/work/projects/${projectId}/timeline`} className="text-xs text-primary underline">Timeline</a>
          <a href={`/work/projects/${projectId}/backlog`} className="text-xs text-primary underline">Backlog</a>
          <a href={`/work/projects/${projectId}/gallery`} className="text-xs text-primary underline">Gallery</a>
        </nav>
        <div className="ml-auto flex items-center gap-2">
          <Segmented
            label="View"
            value={view}
            onChange={setView}
            options={[
              { value: 'list', label: 'List' },
              { value: 'board', label: 'Board' },
              { value: 'table', label: 'Table' },
            ]}
          />
          {p && !p.archived && <ProjectAi project={p} onCreated={refresh} />}
          {isOwner && (
            <>
              <Button variant="secondary" size="sm" onClick={() => setSharing(true)}>
                <Icon name="share" size={16} /> Share
              </Button>
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="ghost" size="icon-sm" aria-label="Project actions">
                    <Icon name="more_horiz" size={18} />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  <DropdownMenuItem onSelect={() => void setArchived(!p?.archived)}>
                    <Icon name={p?.archived ? 'unarchive' : 'archive'} size={16} /> {p?.archived ? 'Restore project' : 'Archive project'}
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </>
          )}
        </div>
      </div>
      {p && <ProjectDetails project={p} onSaved={refresh} />}
      {p && <ProjectMilestones project={p} milestones={milestones.data ?? []} onChanged={() => void milestones.reload()} />}
      {p && <ProjectDocuments project={p} />}
      {p && <ProjectHealth project={p} />}
      {(project.error || tasks.error) && (
        <p role="alert" className="p-4 text-sm text-destructive">
          {project.error ?? tasks.error}
        </p>
      )}

      {view === 'list' ? (
        <div className="min-h-0 flex-1 overflow-y-auto p-3">
          {statuses.map((s, index) => {
            const items = top.filter((t) => t.status === s.key).sort((a, b) => a.position - b.position);
            if (items.length === 0 && s.kind !== 'unstarted') return null;
            if (items.length === 0 && statuses.findIndex((x) => x.kind === 'unstarted') !== index) return null;
            return (
              <section key={s.key} aria-label={`${s.name}, ${items.length} tasks`} className="mb-3">
                <div className="flex h-9 items-center gap-2 rounded-md bg-secondary px-3">
                  <Icon name={KIND_INFO[s.kind].icon} size={16} className={KIND_INFO[s.kind].className} />
                  <span className="text-sm font-medium text-foreground">{s.name}</span>
                  <span className="text-xs text-muted-foreground">{items.length}</span>
                </div>
                <ul>
                  {items.map((t) => (
                    <TaskTree key={t.id} task={t} childrenOf={childrenOf} depth={0} statuses={statuses} onOpen={select} onMove={(task, st) => void move(task, st)} />
                  ))}
                </ul>
                {editable && <QuickAdd status={s.key} name={s.name} onAdd={add} />}
              </section>
            );
          })}
        </div>
      ) : view === 'table' ? (
        <TaskTable tasks={all} onOpen={select} />
      ) : (
        <div className="flex min-h-0 flex-1 gap-3 overflow-x-auto p-3">
          {statuses.map((s) => {
            const items = top.filter((t) => t.status === s.key).sort((a, b) => a.position - b.position);
            return (
              <section
                key={s.key}
                aria-label={`${s.name}, ${items.length} tasks`}
                ref={(el) => {
                  columns.current[s.key] = el;
                }}
                onPointerMove={(e) => dragging && setOver({ status: s.key, index: indexAt(s.key, e.clientY) })}
                onPointerUp={(e) => {
                  const task = all.find((t) => t.id === dragging);
                  const index = indexAt(s.key, e.clientY);
                  setDragging(null);
                  setOver(null);
                  if (task) void move(task, s.key, index);
                }}
                className={cn('flex w-64 shrink-0 flex-col rounded-lg bg-secondary/60', over?.status === s.key && 'ring-2 ring-ring')}
              >
                <div className="flex h-9 items-center gap-2 px-3">
                  <Icon name={KIND_INFO[s.kind].icon} size={16} className={KIND_INFO[s.kind].className} />
                  <span className="text-sm font-medium text-foreground">{s.name}</span>
                  <span className="text-xs text-muted-foreground">{items.length}</span>
                </div>
                <ul className="min-h-12 flex-1 space-y-2 overflow-y-auto px-2">
                  {items.map((t) => (
                    <li
                      key={t.id}
                      data-card
                      onPointerDown={(e) => editable && e.button === 0 && !(e.target as HTMLElement).closest('button') && setDragging(t.id)}
                      className={cn('rounded-md border border-border bg-card p-2 text-sm', dragging === t.id && 'opacity-50')}
                    >
                      <div className="flex items-start gap-1">
                        <button
                          type="button"
                          onClick={() => select(t.id)}
                          className="min-w-0 flex-1 text-left text-foreground focus-visible:ring-2 focus-visible:ring-ring"
                        >
                          <span className="block text-xs text-muted-foreground">{t.key}</span>
                          {t.title}
                        </button>
                        <StatusMenu task={t} statuses={statuses} onPick={(st) => void move(t, st)} />
                      </div>
                      <div className="mt-1 flex items-center gap-2">
                        <Icon name={priorityOf(t.priority).icon} size={14} label={`Priority: ${priorityOf(t.priority).label}`} className={priorityOf(t.priority).className} />
                        {t.blockedByCount > 0 && (
                          <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
                            <Icon name="block" size={14} /> Blocked
                          </span>
                        )}
                        {t.dueDate && (
                          <span className={cn('text-xs', isOverdue(t.dueDate, t.statusKind) ? 'font-semibold text-destructive' : 'text-muted-foreground')}>
                            {dueLabel(t.dueDate, t.statusKind)}
                          </span>
                        )}
                        <span className="ml-auto" title={t.assigneeName ?? 'No assignee'}>
                          <Person name={t.assigneeName} />
                        </span>
                      </div>
                    </li>
                  ))}
                </ul>
                {editable && <QuickAdd status={s.key} name={s.name} onAdd={add} />}
              </section>
            );
          })}
        </div>
      )}

      <ProjectShare projectId={projectId} open={sharing} members={members.data ?? []} onOpenChange={setSharing} onSaved={refresh} />
      <TaskSheet
        task={open}
        subtasks={all.filter((t) => t.parentId === open?.id)}
        members={members.data ?? []}
        milestones={milestones.data ?? []}
        statuses={statuses}
        onClose={() => select(null)}
        onChanged={refresh}
      />
      <p className="sr-only" aria-live="polite">
        {top.length} tasks shown
      </p>
    </div>
  );
}
