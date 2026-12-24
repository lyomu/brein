'use client';

import Link from 'next/link';
import { useMemo, useRef, useState } from 'react';
import {
  Avatar,
  AvatarFallback,
  AvatarPlaceholder,
  Button,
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
import { useRealtimeEvent } from '@/lib/realtime';
import { useData } from '@/lib/use-data';
import { useProjectStatuses } from '@/lib/work-statuses';
import {
  canEdit,
  confirmFinish,
  createTask,
  dueLabel,
  isFinished,
  isOverdue,
  KIND_INFO,
  listTasks,
  moveTask,
  positionBetween,
  priorityOf,
  taskHref,
  type Kind,
  type StatusDef,
  type StatusKey,
  type WorkTask,
} from '@/lib/work';
import { useProject } from './project-shell';
import { TaskTable } from './task-table';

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
  onMove,
}: {
  task: WorkTask;
  statuses: StatusDef[];
  childrenOf: Map<string, WorkTask[]>;
  depth: number;
  onMove: (task: WorkTask, status: StatusKey) => void;
}) {
  const kids = childrenOf.get(t.id) ?? [];
  const p = priorityOf(t.priority);
  return (
    <>
      <li className="flex h-10 items-center gap-3 border-b border-border px-3 text-sm hover:bg-secondary/60" style={{ paddingLeft: 12 + depth * 28 }}>
        {depth > 0 && <Icon name="subdirectory_arrow_right" size={16} className="shrink-0 text-faint-foreground" />}
        <StatusMenu task={t} statuses={statuses} onPick={(st) => onMove(t, st)} />
        <Link href={taskHref(t.key)} className="flex min-w-0 flex-1 items-center gap-3 text-left focus-visible:ring-2 focus-visible:ring-ring">
          <Icon name={p.icon} size={16} label={`Priority: ${p.label}`} className={p.className} />
          <span className="hidden w-16 shrink-0 text-xs text-muted-foreground sm:inline">{t.key}</span>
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
          <span className={cn('shrink-0 text-right text-xs sm:w-28', isOverdue(t.dueDate, t.statusKind) ? 'font-semibold text-destructive' : 'text-muted-foreground')}>
            {dueLabel(t.dueDate, t.statusKind)}
          </span>
        </Link>
      </li>
      {kids.map((k) => (
        <TaskTree key={k.id} task={k} childrenOf={childrenOf} depth={depth + 1} statuses={statuses} onMove={onMove} />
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

/** A project's tasks as a list, a board or a table, with a quick add under each status. */
export function ProjectTasks() {
  const { project, reload: reloadProject, version } = useProject();
  const projectId = project.id;
  const [view, setView] = useState<View>('list');
  const tasks = useData(`work-tasks-${projectId}-${version}`, () => listTasks(projectId), []);
  const { statuses } = useProjectStatuses(projectId);
  const kindOf = (key: StatusKey): Kind => statuses.find((x) => x.key === key)?.kind ?? 'unstarted';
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

  const all = useMemo(() => tasks.data ?? [], [tasks.data]);
  const top = useMemo(() => all.filter((t) => t.parentId === null), [all]);
  const childrenOf = useMemo(() => {
    const m = new Map<string, WorkTask[]>();
    for (const t of all) if (t.parentId) m.set(t.parentId, [...(m.get(t.parentId) ?? []), t].sort((a, b) => a.number - b.number));
    return m;
  }, [all]);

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

  return (
    <>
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
      {tasks.error && <p role="alert" className="text-sm text-destructive">{tasks.error}</p>}

      {view === 'list' ? (
        <div>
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
                    <TaskTree key={t.id} task={t} childrenOf={childrenOf} depth={0} statuses={statuses} onMove={(task, st) => void move(task, st)} />
                  ))}
                </ul>
                {editable && <QuickAdd status={s.key} name={s.name} onAdd={add} />}
              </section>
            );
          })}
        </div>
      ) : view === 'table' ? (
        <TaskTable tasks={all} />
      ) : (
        <div className="flex items-start gap-3 overflow-x-auto pb-3">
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
                <ul className="min-h-12 flex-1 space-y-2 px-2">
                  {items.map((t) => (
                    <li
                      key={t.id}
                      data-card
                      onPointerDown={(e) => editable && e.button === 0 && !(e.target as HTMLElement).closest('button, a') && setDragging(t.id)}
                      className={cn('rounded-md border border-border bg-card p-2 text-sm', dragging === t.id && 'opacity-50')}
                    >
                      <div className="flex items-start gap-1">
                        <Link
                          href={taskHref(t.key)}
                          draggable={false}
                          className="min-w-0 flex-1 text-left text-foreground focus-visible:ring-2 focus-visible:ring-ring"
                        >
                          <span className="block text-xs text-muted-foreground">{t.key}</span>
                          {t.title}
                        </Link>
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

      <p className="sr-only" aria-live="polite">
        {top.length} tasks shown
      </p>
    </>
  );
}
